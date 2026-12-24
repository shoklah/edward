import { spawn } from 'node:child_process';
import { loadReport } from '@cwd/shared';
import type { Config } from './config.ts';
import type { Db } from './db/open.ts';
import { importReport, recordImportFailure } from './db/import.ts';
import { getCursor } from './db/read.ts';
import { missingHashes, savePages } from './db/summaries.ts';

/** The most pages one page command is asked for. */
export const PAGES_PER_CALL = 20;

// On failure, `summary` is a fixed message for the kind of failure (no command, no stderr); `error` adds the command or
// stderr's last line, which may hold a path or session ID.
export type ReporterResult = { ok: true; json: unknown } | { ok: false; summary: string; error: string };

function failure(summary: string, detail = ''): ReporterResult {
  return { ok: false, summary, error: detail ? `${summary}: ${detail}` : summary };
}

/**
 * Runs the reporter, with the env but `ANTHROPIC_API_KEY` and `EDWARD_TOKEN`, and parses its whole output as JSON. Every failure is a
 * result, never a throw: a command that can't start, a non-zero exit (with stderr's last line), no output, output that
 * isn't JSON, or a run past the timeout, which is killed. The error text never quotes stdout, which holds the data.
 */
export function runReporter(cmd: string[], timeoutMs: number): Promise<ReporterResult> {
  return new Promise((resolve) => {
    const [command, ...args] = cmd;
    // The labeller's key and the collector's token, which main.ts loads into process.env, stay out of the reporter's env.
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;
    delete env.EDWARD_TOKEN;
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], env });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    const timer = setTimeout(() => {
      child.kill();
      resolve(failure(`reporter took longer than ${timeoutMs} ms and was stopped`));
    }, timeoutMs);
    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      resolve(failure(`reporter command failed to start (${error.code})`, command));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code !== 0) {
        const last = stderr.trim().split('\n').at(-1) ?? '';
        resolve(failure(`reporter exited with ${code ?? signal}`, last));
        return;
      }
      const text = stdout.trim();
      if (!text) {
        resolve(failure('reporter printed no JSON'));
        return;
      }
      try {
        resolve({ ok: true, json: JSON.parse(text) });
      } catch {
        resolve(failure('reporter output is not JSON'));
      }
    });
  });
}

/** The reporter's command with `--changed-since` the cursor, `0` when none; throws with no command. */
export function reporterCommand(config: Config, cursor: string | null): string[] {
  if (config.reporterCommand.length === 0) throw new Error('no reporter command');
  return [...config.reporterCommand, '--changed-since', cursor ?? '0'];
}

/** The command that prints the pages of `hashes`: the config's own, else the reporter's with
 * `--summary-pages` in place of `--json`, since it refuses both together. */
export function pagesCommand(config: Config, hashes: string[]): string[] {
  const reporter = config.reporterCommand.filter((arg) => arg !== '--json');
  return [...(config.pagesCommand ?? [...reporter, '--summary-pages']), ...hashes];
}

/**
 * Asks the page command for the summary pages the database lacks and stores them, going on after a failed call;
 * the last failed call's error text, which quotes neither stdout nor a page, or null.
 */
export async function fetchPages(db: Db, config: Config, now: () => Date): Promise<string | null> {
  const hashes = missingHashes(db);
  let failed: string | null = null;
  for (let i = 0; i < hashes.length; i += PAGES_PER_CALL) {
    try {
      const command = pagesCommand(config, hashes.slice(i, i + PAGES_PER_CALL));
      const result = await runReporter(command, config.reporterTimeoutMs);
      if (result.ok) savePages(db, result.json, now());
      else failed = result.error;
    } catch (error) {
      failed = `pages not stored (${error instanceof Error ? error.name : 'unknown error'})`;
    }
  }
  return failed;
}

/**
 * Runs the reporter once and imports its report, or records the failure with its error text, a throw included (an
 * empty command, a locked database). The import is timed before the reporter runs, so a transcript that changes
 * during the run is still newer than the import. The reporter gets `--changed-since` with the stored cursor, `0` when
 * none is stored; the export's cursor is stored only with a good import, so after a failure the next run asks again
 * from the same cursor and misses no change. A good import then fetches the summary pages it lacks, whose failure is
 * only logged.
 */
export async function importOnce(db: Db, config: Config, now: () => Date): Promise<void> {
  const at = now();
  try {
    const sent = getCursor(db);
    const result = await runReporter(reporterCommand(config, sent), config.reporterTimeoutMs);
    if (!result.ok) return recordImportFailure(db, result.error, at);
    if (!importJson(db, result.json, sent, at)) return;
  } catch (error) {
    return recordImportFailure(db, `import failed: ${error instanceof Error ? error.message : String(error)}`, at);
  }
  const failed = await fetchPages(db, config, now);
  if (failed) console.error(`summary pages: ${failed}`);
}

/**
 * Imports an export's parsed JSON, `sent` the cursor its reporter ran with, or records the failure: a version or
 * fields the loader refuses, or a throw, as `import failed: <message>`. True when it was stored.
 */
export function importJson(db: Db, json: unknown, sent: string | null, at: Date): boolean {
  try {
    const loaded = loadReport(json);
    if (!loaded.ok) {
      const error =
        loaded.reason === 'version' ? 'report version is not 1' : `report fields don't match: ${loaded.fields.join(', ')}`;
      recordImportFailure(db, error, at);
      return false;
    }
    const { runs, sessions, totals } = json as { runs: unknown[]; sessions: unknown[]; totals: unknown };
    importReport(db, loaded.report, { runs, sessions, totals }, at, sent);
    return true;
  } catch (error) {
    recordImportFailure(db, `import failed: ${error instanceof Error ? error.message : String(error)}`, at);
    return false;
  }
}
