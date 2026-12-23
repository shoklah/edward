// The collector: on the machine where Claude Code runs, asks the hosted server for the account's cursor, runs the
// reporter and sends its export, then the summary pages the server lacks, gzipped, with the account's bearer token. It
// holds no database, and it logs only a step and a status: never a body, a page's hash, the server's URL or the token.
import { gzipSync } from 'node:zlib';
import { SUMMARY_HASH } from '@cwd/shared';
import type { Config } from './config.ts';
import { SUMMARY_MAX_BYTES } from './db/summaries.ts';
import { createQueue } from './queue.ts';
import { PAGES_PER_CALL, pagesCommand, reporterCommand, runReporter } from './reporter.ts';
import { startTriggers } from './triggers.ts';

// The longest error text a collector may record: the collector cuts to it and `/api/collect/failure` refuses past it.
export const COLLECT_MAX_ERROR = 2000;
const CONFLICT_LINE =
  "collect: export answered 409: the account's cursor changed (after Reset collector the next collect resyncs; if another machine feeds this account, Reset collector on the Account page)";

/** Logs a step's thrown error by its name only, since its message can quote the URL. */
function logFailed(step: string, error: unknown): null {
  console.error(`collect: ${step} failed (${error instanceof Error ? error.name : typeof error})`);
  return null;
}

/** One request to the server, or null after logging its step and status (or its error's name). */
async function send(
  fetch: typeof globalThis.fetch,
  step: string,
  url: URL,
  init: RequestInit,
): Promise<Response | null> {
  let response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    return logFailed(step, error);
  }
  if (response.ok) return response;
  console.error(response.status === 409 && step === 'export' ? CONFLICT_LINE : `collect: ${step} answered ${response.status}`);
  return null;
}

/** The hashes of the summary pages the server lacks: none from an older server or any answer but a 200 with a `pages`
 * list, and never an entry that isn't a hash, since they go on a command line. */
async function missingPages(
  fetch: typeof globalThis.fetch,
  url: URL,
  headers: Record<string, string>,
): Promise<string[]> {
  const response = await send(fetch, 'missing', url, { headers });
  if (response?.status !== 200) return [];
  try {
    const pages = ((await response.json()) as { pages?: unknown } | null)?.pages;
    if (!Array.isArray(pages)) return [];
    return pages.filter((hash): hash is string => typeof hash === 'string' && SUMMARY_HASH.test(hash));
  } catch (error) {
    logFailed('missing', error);
    return [];
  }
}

/** Sends the server the summary pages it lacks, each in a request of its own so none passes the server's limits. It
 * never rejects: a failed page command or request is logged and the next still goes. */
async function sendPages(
  fetch: typeof globalThis.fetch,
  config: Config,
  server: string,
  auth: Record<string, string>,
): Promise<void> {
  const hashes = await missingPages(fetch, new URL('/api/collect/pages/missing', server), auth);
  for (let i = 0; i < hashes.length; i += PAGES_PER_CALL) {
    const asked = hashes.slice(i, i + PAGES_PER_CALL);
    try {
      const result = await runReporter(pagesCommand(config, asked), config.reporterTimeoutMs);
      if (!result.ok) {
        // The summary only: `error` adds stderr's last line, which can name a hash.
        console.error(`collect: pages failed (${result.summary})`);
        continue;
      }
      const pages = (result.json as { pages?: Record<string, unknown> | null } | null)?.pages;
      for (const hash of asked) {
        const html = pages?.[hash];
        if (typeof html !== 'string' || Buffer.byteLength(html) > SUMMARY_MAX_BYTES) continue;
        await send(fetch, 'pages', new URL('/api/collect/pages', server), {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' },
          body: gzipSync(JSON.stringify({ pages: { [hash]: html } })),
        });
      }
    } catch (error) {
      logFailed('pages', error);
    }
  }
}

/**
 * Collects once: the account's cursor, the reporter run with `--changed-since` it (`0` when none), then the export or
 * the reporter's failure sent to the server, and after a stored export the summary pages the server lacks. Resolves
 * the time it started when the export was stored (a 204), whatever happens to the pages, else null, so the next
 * trigger retries.
 */
export async function collectOnce(opts: {
  config: Config;
  token: string;
  fetch?: typeof globalThis.fetch;
  now: () => Date;
}): Promise<Date | null> {
  const { config, token, fetch = globalThis.fetch } = opts;
  const at = opts.now();
  const server = config.server ?? '';
  const auth = { Authorization: `Bearer ${token}` };
  const cursorResponse = await send(fetch, 'cursor', new URL('/api/collect/cursor', server), { headers: auth });
  if (!cursorResponse) return null;
  let cursor: string | null;
  try {
    ({ cursor } = (await cursorResponse.json()) as { cursor: string | null });
  } catch (error) {
    return logFailed('cursor', error);
  }
  let command;
  try {
    command = reporterCommand(config, cursor);
  } catch (error) {
    return logFailed('reporter', error);
  }
  const result = await runReporter(command, config.reporterTimeoutMs);
  if (!result.ok) {
    await send(fetch, 'failure', new URL('/api/collect/failure', server), {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: result.error.slice(0, COLLECT_MAX_ERROR) }),
    });
    return null;
  }
  const response = await send(fetch, 'export', new URL('/api/collect', server), {
    method: 'POST',
    headers: {
      ...auth,
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip',
      // The cursor the reporter ran with, so the server refuses the export if the stored one moved since.
      ...(cursor === null ? {} : { 'X-Collector-Cursor': cursor }),
    },
    body: gzipSync(JSON.stringify(result.json)),
  });
  if (response?.status !== 204) return null;
  await sendPages(fetch, config, server, auth);
  return at;
}

/** Whether the token may go to `server`: https://, or http:// only to this machine. */
function safeServer(server: string): boolean {
  try {
    const url = new URL(server);
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
  } catch {
    return false;
  }
}

/**
 * Starts the collector: collects at start and on each trigger, one at a time through the queue. Without a server, a
 * token or a safe server URL it logs a fixed line, sets the exit code to 1 and starts nothing.
 */
export function runCollector(config: Config, env: Record<string, string | undefined>): void {
  const token = env.EDWARD_TOKEN;
  const refuse = (line: string) => {
    console.error(line);
    process.exitCode = 1;
  };
  if (!config.server) return refuse('collector: server is not set in the config');
  if (!token) return refuse("collector: EDWARD_TOKEN is not set in the data folder's .env");
  if (!safeServer(config.server)) return refuse('collector: server must be an https:// URL (http:// only to localhost)');
  const now = () => new Date();
  let lastSent: Date | null = null;
  const queue = createQueue(async () => {
    lastSent = (await collectOnce({ config, token, now })) ?? lastSent;
  }, 'collect');
  // The last stored export, not the last attempt, so a failed one doesn't hold back the transcript timer.
  startTriggers(config, queue.request, () => lastSent);
  queue.request();
}
