import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { loadReport, type SummaryResponse } from '@cwd/shared';
import { fixture } from '../../shared/test/fixture.ts';
import { createApp } from '../src/app.ts';
import { importReport } from '../src/db/import.ts';
import { openDb, type Db } from '../src/db/open.ts';
import { listUnits, setShowing, storedAccounts } from '../src/db/read.ts';
import { pageText, savePages, type SummaryStore } from '../src/db/summaries.ts';
import { changeKey, projectKey, sha256 } from '../src/keys.ts';
import { storedBranches, storedSessionRoots } from '../src/views/runs.ts';
import { forbiddenStrings, leaks, scopeOf, type Scope } from '../src/views/scope.ts';
import { runSummary } from '../src/views/summaries.ts';
import { goalHomes, levels } from '../src/views/work.ts';

const HOST = 'localhost:4317';
const NOW = new Date('2026-11-12T12:00:00Z');

// report-work's roots; its third, Scratch/lantern, is a session's only.
const LANTERN = '/Users/example/Work/lantern-notes';
const TIDEPOOL = '/Users/example/Work/tidepool-api';
const SPEC = { project: TIDEPOOL, path: 'docs/superpowers/specs/2026-11-11-webhooks-design.md' };
const WEBHOOKS = changeKey(SPEC, null, '', ''); // a run in tidepool-api, a session in lantern-notes
const WEBHOOKS_RUN = '2e10cc2ee4d14576';
const TIDY_RUN = 'db2cf90d5739f4d0'; // a Small run in lantern-notes, whose page never arrived: its change is itself
const RETRY_RUN = '4ff383286fce4ac9'; // fix/retry-backoff, in tidepool-api, with no summary
const PAGES = fixture('summary-pages');
const RAW = fixture('report-work');

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy':
    "sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src data:; " +
    "style-src 'unsafe-inline'; font-src data:; frame-ancestors 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'private, no-cache',
};

let dir: string;
let db: Db;

const runOf = (raw: any, key: string) => raw.runs.find((run: any) => run.key === key);

/** Imports report-work after `change`, with the given pages under their own hashes beside the fixture's. */
function importWork(change: (raw: any) => void = () => {}, pages: string[] = []): void {
  const raw = fixture('report-work');
  change(raw);
  const loaded = loadReport(JSON.parse(JSON.stringify(raw)));
  if (!loaded.ok) throw new Error('report-work does not load');
  importReport(db, loaded.report, { runs: raw.runs, sessions: raw.sessions, totals: raw.totals }, NOW);
  savePages(db, { pages: { ...PAGES.pages, ...Object.fromEntries(pages.map((html) => [sha256(html), html])) } }, NOW);
}

/** Imports report-work with the webhooks run's page replaced. */
const importRunPage = (html: string) =>
  importWork((raw) => (runOf(raw, WEBHOOKS_RUN).summary.hash = sha256(html)), [html]);

const show = (...roots: string[]) => setShowing(db, roots.map(projectKey));

function get(path: string): Response | Promise<Response> {
  const app = createApp({
    db,
    port: 4317,
    requestImport: () => {},
    importing: () => false,
    webDist: null,
    now: () => NOW,
    aliases: {},
    labeller: null,
  });
  return app.request(`/api/summaries/${path}`, { headers: { Host: HOST } });
}

async function facts(path: string): Promise<SummaryResponse> {
  const res = await get(path);
  expect(res.status, path).toBe(200);
  return (await res.json()) as SummaryResponse;
}

async function expectNoPage(path: string): Promise<void> {
  const res = await get(`${path}/page`);
  expect(res.status, path).toBe(404);
  expect(await res.text(), path).toBe('');
}

/** Checks the facts of every change and run under showing mode of `roots`, and each page served, for hidden strings;
 * returns how many pages were served. */
async function expectNoLeaks(...roots: string[]): Promise<number> {
  const runs = listUnits(db, 'run');
  const sessions = listUnits(db, 'session');
  const branches = storedBranches(runs);
  const work = levels(runs, sessions);
  const sessionRoots = storedSessionRoots(sessions);
  const ids = [...new Set(JSON.stringify(RAW).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g))];
  const accounts = storedAccounts(db);
  const homes = goalHomes(work);
  const strings = forbiddenStrings([...branches.keys()], branches, roots, ids, sessionRoots, homes, accounts);
  const scope = scopeOf(roots.map(projectKey), branches, {}, sessionRoots, homes, accounts)!;
  const inPages = strings.forbidden.filter((s) => strings.kinds.get(s)!.some((kind) => kind !== 'branch'));
  let served = 0;
  for (const path of [...work.changes.map((c) => `change/${c.key}`), ...runs.map((run) => `run/${run.key}`)]) {
    const res = await get(path);
    if (res.status === 200) {
      expect(leaks(await res.json(), [...strings.forbidden, ...scope.homes], strings.shown), path).toEqual([]);
    }
    const page = await get(`${path}/page`);
    if (page.status !== 200) continue;
    served += 1;
    const body = { page: pageText(await page.text()) };
    expect(leaks(body, [...inPages, ...scope.homes], strings.shown, true), path).toEqual([]);
  }
  return served;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cwd summaries view '));
  db = openDb(join(dir, 'dashboard.sqlite'));
});

afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('with showing mode off', () => {
  test("a change's summary has its artifact link, and its page the exact headers and HTML", async () => {
    importWork();
    const [entry] = RAW.change_summaries;
    expect(await facts(`change/${WEBHOOKS}`)).toEqual({
      of: 'change',
      title: 'Send webhooks for note changes',
      summary: { of: 'change', key: WEBHOOKS, arrived: true, writtenAt: entry.written_at, link: entry.link },
    });
    const res = await get(`change/${WEBHOOKS}/page`);
    expect(res.status).toBe(200);
    for (const [name, value] of Object.entries(HEADERS)) expect(res.headers.get(name), name).toBe(value);
    expect(await res.text()).toBe(PAGES.pages[entry.hash]);
  });

  test("a run's summary is its own", async () => {
    importWork();
    const { summary } = runOf(RAW, WEBHOOKS_RUN);
    expect(await facts(`run/${WEBHOOKS_RUN}`)).toEqual({
      of: 'run',
      title: 'Send webhooks for note changes',
      summary: { of: 'run', key: WEBHOOKS_RUN, arrived: true, writtenAt: summary.written_at, link: summary.link },
    });
    expect(await (await get(`run/${WEBHOOKS_RUN}/page`)).text()).toBe(PAGES.pages[summary.hash]);
  });

  test("a change of one run and no spec has that run's summary, whose page hasn't arrived", async () => {
    importWork();
    expect(await facts(`change/${TIDY_RUN}`)).toMatchObject({
      of: 'change',
      summary: { of: 'run', key: TIDY_RUN, arrived: false },
    });
    await expectNoPage(`change/${TIDY_RUN}`);
    await expectNoPage(`run/${TIDY_RUN}`);
  });

  test("a change of several runs with no spec has none, nor does a spec's change with no entry", async () => {
    const plan = 'docs/superpowers/plans/invented.md';
    importWork((raw) => {
      for (const key of [TIDY_RUN, 'd583c5133a67a663']) runOf(raw, key).record.plan = plan;
      raw.change_summaries = [];
    });
    expect((await facts(`change/${changeKey(null, plan, LANTERN, '')}`)).summary).toBeNull();
    expect((await facts(`change/${WEBHOOKS}`)).summary).toBeNull();
  });

  test('a run with no summary, or a malformed one, has none, named by its branch with no headline', async () => {
    importWork((raw) => (runOf(raw, WEBHOOKS_RUN).summary = { hash: 5, link: 'https://claude.ai/x' }));
    expect(await facts(`run/${RETRY_RUN}`)).toEqual({ of: 'run', title: 'fix/retry-backoff', summary: null });
    expect((await facts(`run/${WEBHOOKS_RUN}`)).summary).toBeNull();
    await expectNoPage(`run/${WEBHOOKS_RUN}`);
  });

  test.each(['change/ffffffffffffffff', 'run/ffffffffffffffff', `goal/${WEBHOOKS}`, 'goal/x'])(
    '%s is a 404',
    async (path) => {
      importWork();
      expect((await get(path)).status).toBe(404);
      await expectNoPage(path);
    },
  );
});

describe('with showing mode on', () => {
  test("a change with a unit in a hidden project has none; its shown run's has no link", async () => {
    importWork();
    show(TIDEPOOL);
    expect((await facts(`change/${WEBHOOKS}`)).summary).toBeNull();
    await expectNoPage(`change/${WEBHOOKS}`);
    expect((await facts(`run/${WEBHOOKS_RUN}`)).summary).toMatchObject({ of: 'run', arrived: true, link: null });
    expect((await get(`run/${WEBHOOKS_RUN}/page`)).status).toBe(200);
    expect(await expectNoLeaks(TIDEPOOL)).toBe(1);
  });

  test("a change of one shown run and no spec has none while a session of it ran in a hidden project", async () => {
    const html = '<p>Retries back off</p>';
    importWork((raw) => {
      const run = runOf(raw, RETRY_RUN);
      run.summary = { hash: sha256(html) };
      run.window = { ...run.window, transcript: raw.sessions.find((s: any) => s.project?.endsWith('Scratch/lantern')).file };
    }, [html]);
    show(TIDEPOOL);
    expect((await facts(`run/${RETRY_RUN}`)).summary?.arrived).toBe(true);
    expect((await facts(`change/${RETRY_RUN}`)).summary).toBeNull();
    await expectNoPage(`change/${RETRY_RUN}`);
    setShowing(db, null);
    expect((await facts(`change/${RETRY_RUN}`)).summary?.of).toBe('run');
  });

  test('a change whose every project is shown has its own, with no link', async () => {
    importWork();
    show(TIDEPOOL, LANTERN);
    expect((await facts(`change/${WEBHOOKS}`)).summary).toMatchObject({ of: 'change', arrived: true, link: null });
    expect((await get(`change/${WEBHOOKS}/page`)).status).toBe(200);
    expect(await expectNoLeaks(TIDEPOOL, LANTERN)).toBe(2);
  });

  test("a hidden project's run, and a change Work doesn't list, are 404s", async () => {
    importWork();
    show(LANTERN);
    for (const path of [`run/${WEBHOOKS_RUN}`, `change/${WEBHOOKS}`]) {
      expect((await get(path)).status, path).toBe(404);
      await expectNoPage(path);
    }
  });

  test.each([
    ['names a hidden folder', '<p>As in <b>lantern</b>-notes</p>'],
    ['holds a path under the home folder', '<p>See /Users/example/Work/x</p>'],
  ])("a shown run whose page %s has none", async (_, html) => {
    importRunPage(html);
    show(TIDEPOOL);
    expect((await facts(`run/${WEBHOOKS_RUN}`)).summary).toBeNull();
    await expectNoPage(`run/${WEBHOOKS_RUN}`);
    setShowing(db, null);
    expect((await facts(`run/${WEBHOOKS_RUN}`)).summary?.arrived).toBe(true);
  });

  test('a change whose every project is shown, and whose page names a hidden one, has none', async () => {
    const html = '<p>Drafted in lantern first</p>';
    importWork((raw) => (raw.change_summaries[0].hash = sha256(html)), [html]);
    show(TIDEPOOL, LANTERN);
    expect((await facts(`change/${WEBHOOKS}`)).summary).toBeNull();
    await expectNoPage(`change/${WEBHOOKS}`);
  });

  test("a page naming a hidden project's branch, with a data: image, is shown", async () => {
    importRunPage('<p>Merged after chore/tidy-imports</p><img src="data:image/png;base64,lantern-notes">');
    show(TIDEPOOL);
    expect((await facts(`run/${WEBHOOKS_RUN}`)).summary?.arrived).toBe(true);
    expect((await get(`run/${WEBHOOKS_RUN}/page`)).status).toBe(200);
    expect(await expectNoLeaks(TIDEPOOL)).toBe(1);
  });

  test("a shown run's or change's summary whose page hasn't arrived reads as none", async () => {
    importWork();
    show(LANTERN);
    expect((await facts(`run/${TIDY_RUN}`)).summary).toBeNull();
    expect((await facts(`change/${TIDY_RUN}`)).summary).toBeNull();
    await expectNoPage(`run/${TIDY_RUN}`);
  });

  test("a title is masked as the run's and the change's own pages mask it", async () => {
    importWork((raw) => (runOf(raw, WEBHOOKS_RUN).headline = 'Send webhooks to lantern-notes'));
    show(TIDEPOOL);
    for (const path of [`run/${WEBHOOKS_RUN}`, `change/${WEBHOOKS}`]) {
      expect((await facts(path)).title, path).toBe('Send webhooks to another project');
    }
  });
});

describe("a page's remembered answer", () => {
  // The scope showing tidepool-api alone, made anew as each request makes it, with these strings to test for.
  const scopeWith = (strings: Partial<Scope> = {}): Scope => ({
    ...scopeOf([projectKey(TIDEPOOL)], new Map([[TIDEPOOL, ['main']]]), {}, [])!,
    ...strings,
  });

  /** Whether the webhooks run's summary shows under a scope while its page is `text`, and how often a page was read. */
  function reader() {
    importWork();
    const run = listUnits(db, 'run').find((r) => r.key === WEBHOOKS_RUN)!;
    let reads = 0;
    const shows = (text: string, scope: Scope) => {
      const hash = sha256(text);
      const read = () => {
        reads += 1;
        return text;
      };
      const store: SummaryStore = { changes: [], stored: new Set([hash]), text: read };
      const merged = { ...run.merged, summary: { hash } };
      return runSummary({ ...run, merged }, store, scope) !== null;
    };
    return { shows, reads: () => reads };
  }

  test.each([
    ['shown', 'Read once', true],
    ['held back', 'Read once in /Users/example/x', false],
  ])('a page %s is read once for equal scopes', (_, text, shown) => {
    const { shows, reads } = reader();
    expect([shows(text, scopeWith()), shows(text, scopeWith())]).toEqual([shown, shown]);
    expect(reads()).toBe(1);
  });

  test.each([
    ['hidden', { hidden: ['otter'] }],
    ['goals', { goals: ['otter'] }],
    ['accounts', { accounts: ['otter'] }],
    ['homes', { homes: ['otter'] }],
  ])("is not another scope's, whose %s differ", (field, strings) => {
    const { shows } = reader();
    const text = `An otter page, ${field}`;
    expect(shows(text, scopeWith())).toBe(true);
    expect(shows(text, scopeWith(strings))).toBe(false);
    expect(shows(text, scopeWith())).toBe(true);
  });

  test("is not another scope's, whose kept names differ", () => {
    const { shows } = reader();
    const text = 'An otter-den page';
    expect(shows(text, scopeWith({ hidden: ['otter'], kept: ['otter-den'] }))).toBe(true);
    expect(shows(text, scopeWith({ hidden: ['otter'], kept: [] }))).toBe(false);
  });

  test("is not another scope's, whose names join to the same text", () => {
    const { shows } = reader();
    const text = 'An otter and a heron';
    expect(shows(text, scopeWith({ hidden: ['otter,heron'] }))).toBe(true);
    expect(shows(text, scopeWith({ hidden: ['otter', 'heron'] }))).toBe(false);
    expect(shows(text, scopeWith({ hidden: ['otter","heron'] }))).toBe(true);
  });

  test('follows a change of the shown projects', async () => {
    importRunPage('<p>As in lantern-notes</p>');
    const summary = async () => (await facts(`run/${WEBHOOKS_RUN}`)).summary;
    show(TIDEPOOL, LANTERN);
    expect(await summary()).not.toBeNull();
    show(TIDEPOOL);
    expect(await summary()).toBeNull();
    show(TIDEPOOL, LANTERN);
    expect(await summary()).not.toBeNull();
  });

  test('is forgotten after 10,000 others', () => {
    const { shows, reads } = reader();
    shows('The first page', scopeWith());
    for (let i = 0; i < 10_000; i += 1) shows(`Page ${i}`, scopeWith());
    shows('The first page', scopeWith());
    expect(reads()).toBe(10_002);
  });
});
