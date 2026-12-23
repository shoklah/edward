import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { loadReport } from '@cwd/shared';
import { fixture, fixturePath } from '../../shared/test/fixture.ts';
import type { Config } from '../src/config.ts';
import { importReport } from '../src/db/import.ts';
import { openDb, type Db } from '../src/db/open.ts';
import { getCursor, lastGoodImport, lastImport, listUnits } from '../src/db/read.ts';
import { missingHashes, summaryPage, summaryStore } from '../src/db/summaries.ts';
import { runKey } from '../src/keys.ts';
import { fetchPages, importOnce, pagesCommand, runReporter } from '../src/reporter.ts';

const AT = new Date('2026-11-10T18:00:00Z');
const TIMEOUT = 10_000;

const dirs: string[] = [];
const dbs: Db[] = [];

/** A fresh temp folder whose path holds a space. */
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cwd reporter '));
  dirs.push(dir);
  return dir;
}

/** A reporter command that runs a small Node script. */
function nodeScript(code: string): string[] {
  return [process.execPath, '-e', code];
}

afterEach(() => {
  for (const db of dbs.splice(0)) db.$client.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('runReporter', () => {
  test('returns the parsed JSON', async () => {
    const result = await runReporter(['cat', fixturePath('report-full')], TIMEOUT);
    expect(result).toEqual({ ok: true, json: fixture('report-full') });
  });

  test('a fixture path with a space works', async () => {
    const file = join(tempDir(), 'report full.json');
    copyFileSync(fixturePath('report-full'), file);
    const result = await runReporter(['cat', file], TIMEOUT);
    expect(result).toEqual({ ok: true, json: fixture('report-full') });
  });

  test('a missing reporter command is an error naming it', async () => {
    const command = join(tempDir(), 'no such reporter');
    const result = await runReporter([command, '--json'], TIMEOUT);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain(command);
    expect(result.error).toContain('ENOENT');
    expect(result.summary).toBe('reporter command failed to start (ENOENT)');
  });

  test("a non-zero exit is an error with its stderr's last line", async () => {
    const result = await runReporter(
      nodeScript('console.error("first line"); console.error("the last line"); process.exit(3)'),
      TIMEOUT,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('3');
    expect(result.error).toContain('the last line');
    expect(result.error).not.toContain('first line');
    expect(result.summary).toBe('reporter exited with 3');
  });

  test("the reporter runs without the labeller's API key in its env", async () => {
    const key = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    try {
      const script = nodeScript('console.log(JSON.stringify("ANTHROPIC_API_KEY" in process.env))');
      expect(await runReporter(script, TIMEOUT)).toEqual({ ok: true, json: false });
    } finally {
      if (key === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = key;
    }
  });

  test("the reporter runs without the collector's token in its env", async () => {
    const token = process.env.EDWARD_TOKEN;
    process.env.EDWARD_TOKEN = 'test-token';
    try {
      const script = nodeScript('console.log(JSON.stringify("EDWARD_TOKEN" in process.env))');
      expect(await runReporter(script, TIMEOUT)).toEqual({ ok: true, json: false });
    } finally {
      if (token === undefined) delete process.env.EDWARD_TOKEN;
      else process.env.EDWARD_TOKEN = token;
    }
  });

  test('exit 0 with empty output is an error "reporter printed no JSON"', async () => {
    expect(await runReporter(nodeScript('process.stdout.write("  \\n")'), TIMEOUT)).toEqual({
      ok: false,
      summary: 'reporter printed no JSON',
      error: 'reporter printed no JSON',
    });
  });

  test('text before the JSON is an error', async () => {
    const result = await runReporter(nodeScript('console.log("warming up"); console.log("{\\"version\\": 1}")'), TIMEOUT);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/not JSON/);
    expect(result.error).not.toContain('warming up');
  });

  test('a reporter past the timeout is killed and reported', async () => {
    const started = Date.now();
    const result = await runReporter(nodeScript('setTimeout(() => console.log("{}"), 5000)'), 200);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('200 ms');
  });
});

/** A fresh database and a config whose reporter is `reporterCommand`. */
function setup(reporterCommand: string[]): { db: Db; config: Config } {
  const dataDir = join(tempDir(), 'data dir');
  const db = openDb(join(dataDir, 'dashboard.sqlite'));
  dbs.push(db);
  const config: Config = {
    dataDir,
    port: 4317,
    reporterCommand,
    pagesCommand: null,
    runLog: join(dataDir, 'workflow-log.jsonl'),
    projectsDir: join(dataDir, 'projects'),
    reporterTimeoutMs: TIMEOUT,
    aliases: {},
    mode: 'local',
    server: null,
  };
  return { db, config };
}

describe('importOnce', () => {
  test('imports the report', async () => {
    const { db, config } = setup(['sh', '-c', 'cat "$0"', fixturePath('report-full')]);
    await importOnce(db, config, () => AT);
    expect(lastGoodImport(db)).toEqual({
      at: AT,
      totals: fixture('report-full').totals,
      categories: null,
      accounts: fixture('report-full').accounts,
      skillsCheck: null,
      changeSummaries: null,
    });
    expect(listUnits(db, 'run')).toHaveLength(5);
  });

  test('the import is timed before the reporter runs', async () => {
    // The reporter leaves a marker before printing, so a time taken after it ran would be LATER.
    const marker = join(tempDir(), 'reporter ran');
    const { db, config } = setup(['sh', '-c', 'touch "$1" && cat "$0"', fixturePath('report-full'), marker]);
    const LATER = new Date(AT.getTime() + 60_000);
    await importOnce(db, config, () => (existsSync(marker) ? LATER : AT));
    expect(lastGoodImport(db)?.at).toEqual(AT);
  });

  test("a reporter error is recorded with its text", async () => {
    const command = join(tempDir(), 'no such reporter');
    const { db, config } = setup([command]);
    await importOnce(db, config, () => AT);
    const last = lastImport(db);
    expect(last).toMatchObject({ at: AT, ok: false });
    expect(last?.error).toContain(command);
    expect(lastGoodImport(db)).toBeNull();
  });

  test('an empty output is a failed import, never an empty one', async () => {
    const { db, config } = setup(['sh', '-c', ':']);
    await importOnce(db, config, () => AT);
    expect(lastImport(db)).toEqual({ at: AT, ok: false, error: 'reporter printed no JSON' });
    expect(listUnits(db, 'run')).toEqual([]);
  });

  test("a bad shape is recorded with its field paths", async () => {
    const { db, config } = setup(['sh', '-c', 'cat "$0"', fixturePath('report-shape')]);
    await importOnce(db, config, () => AT);
    const last = lastImport(db);
    expect(last).toMatchObject({ at: AT, ok: false });
    expect(last?.error).toContain('runs[].steps');
  });

  test('a store that throws during the import is a recorded failure', async () => {
    const { db, config } = setup(['sh', '-c', 'cat "$0"', fixturePath('report-full')]);
    // Any write of a unit fails, as with SQLITE_BUSY when the database is open elsewhere; the failure row still writes.
    db.$client.exec(
      "CREATE TRIGGER fail_import BEFORE INSERT ON unit_versions BEGIN SELECT RAISE(ABORT, 'database is locked'); END",
    );
    await importOnce(db, config, () => AT);
    expect(lastImport(db)).toEqual({ at: AT, ok: false, error: 'import failed: database is locked' });
    expect(listUnits(db, 'run')).toEqual([]);
  });

  /**
   * A reporter stand-in that records its appended arguments in `argsFile` and prints `file`, which `write` fills with
   * a fixture's content and a cursor.
   */
  function recording(): {
    command: string[];
    write: (name: string, cursor: string, change?: (raw: any) => void) => void;
    sent: () => string[];
  } {
    const dir = tempDir();
    const file = join(dir, 'report.json');
    const argsFile = join(dir, 'args.txt');
    return {
      command: ['sh', '-c', 'echo "$2 $3" >> "$1"; cat "$0"', file, argsFile],
      write: (name, cursor, change) => {
        const raw = { ...fixture(name), cursor };
        change?.(raw);
        writeFileSync(file, JSON.stringify(raw));
      },
      sent: () => readFileSync(argsFile, 'utf8').trim().split('\n'),
    };
  }

  test('an incremental export marks only its removed units missing', async () => {
    const reporter = recording();
    const { db, config } = setup(reporter.command);
    reporter.write('report-full', 's1:1');
    await importOnce(db, config, () => AT);
    const runs = listUnits(db, 'run').map((u) => u.key);
    const removed = runKey(fixture('report-full').runs[1]) as string;
    reporter.write('report-full', 's1:2', (raw) => {
      raw.runs = [raw.runs[0]];
      raw.sessions = [];
      raw.removed = { runs: [removed], sessions: [] };
    });
    const LATER = new Date(AT.getTime() + 60_000);
    await importOnce(db, config, () => LATER);
    expect(lastImport(db)).toMatchObject({ ok: true });
    expect(Object.fromEntries(listUnits(db, 'run').map((u) => [u.key, u.missingSince]))).toEqual(
      Object.fromEntries(runs.map((key) => [key, key === removed ? LATER : null])),
    );
    expect(listUnits(db, 'session').map((u) => u.missingSince)).toEqual([null, null]);
  });

  test('sends 0 when no cursor is stored, then the stored cursor', async () => {
    const reporter = recording();
    const { db, config } = setup(reporter.command);
    reporter.write('report-full', 's1:1');
    await importOnce(db, config, () => AT);
    reporter.write('report-full', 's1:2');
    await importOnce(db, config, () => AT);
    expect(reporter.sent()).toEqual(['--changed-since 0', '--changed-since s1:1']);
    expect(getCursor(db)).toBe('s1:2');
  });

  test('a failed import keeps the cursor', async () => {
    const reporter = recording();
    const { db, config } = setup(reporter.command);
    reporter.write('report-full', 's1:1');
    await importOnce(db, config, () => AT);
    reporter.write('report-shape', 's1:2');
    await importOnce(db, config, () => AT);
    expect(lastImport(db)).toMatchObject({ ok: false });
    expect(getCursor(db)).toBe('s1:1');
    await importOnce(db, config, () => AT);
    expect(reporter.sent().at(-1)).toBe('--changed-since s1:1');
  });

  test('a store that throws keeps the cursor', async () => {
    const reporter = recording();
    const { db, config } = setup(reporter.command);
    reporter.write('report-full', 's1:1');
    await importOnce(db, config, () => AT);
    const units = listUnits(db, 'run');
    db.$client.exec(
      'CREATE TRIGGER fail_import BEFORE INSERT ON imports WHEN NEW.ok = 1 ' +
        "BEGIN SELECT RAISE(ABORT, 'database is locked'); END",
    );
    reporter.write('report-later', 's1:2');
    await importOnce(db, config, () => AT);
    expect(lastImport(db)).toEqual({ at: AT, ok: false, error: 'import failed: database is locked' });
    expect(getCursor(db)).toBe('s1:1');
    expect(listUnits(db, 'run')).toEqual(units);
  });

  test('an empty reporter command is a recorded failure', async () => {
    const { db, config } = setup([]);
    await importOnce(db, config, () => AT);
    const last = lastImport(db);
    expect(last).toMatchObject({ at: AT, ok: false });
    expect(last?.error).toMatch(/^import failed: /);
  });

  test('fetches the summary pages the export names', async () => {
    const { db, config } = setup(['sh', '-c', 'cat "$0"', fixturePath('report-work')]);
    const pages = ['sh', '-c', 'cat "$0"', fixturePath('summary-pages')];
    await importOnce(db, { ...config, pagesCommand: pages }, () => AT);
    expect(lastImport(db)).toEqual({ at: AT, ok: true, error: null });
    expect(missingHashes(db)).toEqual(['0'.repeat(64)]);
    const { pages: written } = fixture('summary-pages') as { pages: Record<string, string> };
    expect(Object.keys(written)).toHaveLength(2);
    for (const [hash, html] of Object.entries(written)) expect(summaryPage(db, hash)).toBe(html);
  });

  test('a failing page command is only logged, without its output, and the import stays good', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { db, config } = setup(['sh', '-c', 'cat "$0"', fixturePath('report-work')]);
      await importOnce(db, { ...config, pagesCommand: ['sh', '-c', 'echo nope; exit 3'] }, () => AT);
      expect(lastImport(db)).toEqual({ at: AT, ok: true, error: null });
      expect(summaryStore(db).stored.size).toBe(0);
      expect(log.mock.calls).toEqual([['summary pages: reporter exited with 3']]);
    } finally {
      log.mockRestore();
    }
  });

  test('a failed import asks for no page', async () => {
    const marker = join(tempDir(), 'pages asked');
    const { db, config } = setup(['sh', '-c', 'cat "$0"', fixturePath('report-work')]);
    await importOnce(db, config, () => AT);
    const pages = ['sh', '-c', 'touch "$0"', marker];
    await importOnce(db, { ...config, reporterCommand: ['sh', '-c', ':'], pagesCommand: pages }, () => AT);
    expect(lastImport(db)?.ok).toBe(false);
    expect(existsSync(marker)).toBe(false);
  });
});

describe('pagesCommand', () => {
  const hashes = ['a'.repeat(64), 'b'.repeat(64)];

  test("is the reporter's with --summary-pages and the hashes", () => {
    const { config } = setup(['python3', 'report.py', '--json']);
    expect(pagesCommand(config, hashes)).toEqual(['python3', 'report.py', '--json', '--summary-pages', ...hashes]);
  });

  test("is the config's own when it names one, followed by the hashes", () => {
    const { config } = setup(['python3', 'report.py', '--json']);
    expect(pagesCommand({ ...config, pagesCommand: ['cat', 'pages.json'] }, hashes)).toEqual([
      'cat',
      'pages.json',
      ...hashes,
    ]);
  });
});

describe('fetchPages', () => {
  const html = Array.from({ length: 45 }, (_, i) => `<p>Invented page ${i}</p>`);
  const pages = Object.fromEntries(html.map((page) => [createHash('sha256').update(page).digest('hex'), page]));

  /** A database whose last import names the 45 pages, and a page command that logs each call's hashes, fails its second
   * call and otherwise prints the asked pages. */
  function setupPages(): { db: Db; config: Config; calls: () => string[][] } {
    const { db, config } = setup([]);
    const raw = fixture('report-full');
    const spec = { project: '/invented/harbor', path: 'docs/specs/pages-design.md' };
    raw.change_summaries = Object.keys(pages).map((hash) => ({ spec, hash }));
    const loaded = loadReport(raw);
    if (!loaded.ok) throw new Error('the fixture does not load');
    importReport(db, loaded.report, { runs: raw.runs, sessions: raw.sessions, totals: raw.totals }, AT);
    const dir = tempDir();
    const file = join(dir, 'pages.json');
    const callsFile = join(dir, 'calls.txt');
    writeFileSync(file, JSON.stringify(pages));
    const script = `
      const { appendFileSync, readFileSync } = require('node:fs');
      const [file, callsFile, ...hashes] = process.argv.slice(1);
      appendFileSync(callsFile, hashes.join(' ') + '\\n');
      if (readFileSync(callsFile, 'utf8').trim().split('\\n').length === 2) {
        console.error('call two');
        process.exit(4);
      }
      const pages = JSON.parse(readFileSync(file, 'utf8'));
      console.log(JSON.stringify({ pages: Object.fromEntries(hashes.map((hash) => [hash, pages[hash]])) }));
    `;
    return {
      db,
      config: { ...config, pagesCommand: [...nodeScript(script), file, callsFile] },
      calls: () =>
        readFileSync(callsFile, 'utf8')
          .trim()
          .split('\n')
          .map((line) => line.split(' ')),
    };
  }

  test('asks for 20 at a time and goes on after a failed call', async () => {
    const { db, config, calls } = setupPages();
    const hashes = missingHashes(db);
    expect(await fetchPages(db, config, () => AT)).toEqual({ stored: 25, failed: 'reporter exited with 4: call two' });
    expect(calls()).toEqual([hashes.slice(0, 20), hashes.slice(20, 40), hashes.slice(40)]);
    expect(missingHashes(db)).toEqual(hashes.slice(20, 40));
  });

  test('with nothing missing, runs no command', async () => {
    const { db, config } = setup([]);
    expect(await fetchPages(db, config, () => AT)).toEqual({ stored: 0, failed: null });
  });

  test("a store that throws is a failed call, named by the error's name only", async () => {
    const { db, config, calls } = setupPages();
    db.$client.exec(
      "CREATE TRIGGER fail_page BEFORE INSERT ON summary_pages BEGIN SELECT RAISE(ABORT, 'database is locked'); END",
    );
    const { stored, failed } = await fetchPages(db, config, () => AT);
    expect(stored).toBe(0);
    expect(failed).toBe('pages not stored (SqliteError)');
    expect(calls()).toHaveLength(3);
  });
});
