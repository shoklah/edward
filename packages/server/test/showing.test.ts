import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import {
  loadReport,
  projectRoot,
  sessionRootOf,
  type HomeResponse,
  type RunFacts,
  type RunsResponse,
  type ShowingResponse,
} from '@cwd/shared';
import { fixture } from '../../shared/test/fixture.ts';
import { createApp } from '../src/app.ts';
import { openDb, type Db } from '../src/db/open.ts';
import { importReport, recordImportFailure } from '../src/db/import.ts';
import { getShowing, getShownProjects, setSeenAt, setShowing } from '../src/db/read.ts';
import { state } from '../src/db/schema.ts';
import { pageText } from '../src/db/summaries.ts';
import { projectKey, runKey } from '../src/keys.ts';
import { forbiddenStrings, leaks, maskText, readable, scopeOf, showFacts, summaryShown, type Scope } from '../src/views/scope.ts';

const PORT = 4317;
const HOST = `localhost:${PORT}`;
const NOW = new Date('2026-11-12T12:00:00Z');

// report-projects' roots: the shown one (Work lantern-notes, with its worktree's run), and two hidden ones.
const WORK = '/Users/example/Work/lantern-notes';
const ARCHIVE = '/Users/example/Archive/lantern-notes';
const TIDEPOOL = '/Users/example/Work/tidepool-api';
const ROOTS = [ARCHIVE, TIDEPOOL, WORK];
const RAW = fixture('report-projects');
const TIDEPOOL_RUN = runKey(RAW.runs[1])!;

// The fixture's branches by root, and every session ID it holds (session files and run warnings).
const BRANCHES = new Map<string, string[]>();
for (const run of RAW.runs) {
  const root = projectRoot(run.record.project);
  BRANCHES.set(root, [...(BRANCHES.get(root) ?? []), run.record.branch]);
}
const SESSION_IDS = [
  ...new Set(JSON.stringify(RAW).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g)),
];
const SESSION_ROOTS: string[] = RAW.sessions.flatMap((s: any) => sessionRootOf(s.project) ?? []);
const STRINGS = forbiddenStrings(ROOTS, BRANCHES, [WORK], SESSION_IDS, SESSION_ROOTS);
const FORBIDDEN = [...STRINGS.forbidden, '/Users/example'];
// An invented account, as report-work's.
const KESTREL = { key: '4b1d9e0c7a2f5e81', label: 'Kestrel', plan: 'Max' };

let dir: string;
let file: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cwd showing '));
  file = join(dir, 'dashboard.sqlite');
  db = openDb(file);
  const raw = fixture('report-projects');
  // A shown run whose finding and warning name the hidden tidepool-api, its path and branch, and a session.
  const shown = raw.runs[2];
  shown.steps[0].findings[0].summary +=
    ' (as tidepool-api does on fix/retry-backoff in /Users/example/Work/tidepool-api/src/retry.ts,' +
    ' session 0f3c9a2e-5b7d-4c1e-9a8f-2d6b4e1c7a35)';
  shown.warns = ['WARN: chore/tidy-imports (2026-11-03): 0f3c9a2e-5b7d-4c1e-9a8f-2d6b4e1c7a35.jsonl ended early'];
  const loaded = loadReport(JSON.parse(JSON.stringify(raw)));
  if (!loaded.ok) throw new Error('report-projects does not load');
  importReport(db, loaded.report, { runs: raw.runs, sessions: raw.sessions, totals: raw.totals }, NOW);
  setShowing(db, [projectKey(WORK)]);
  // Everything was seen before the import, so the home feed holds every run and warning.
  setSeenAt(db, new Date('2026-01-01T00:00:00Z'));
});

afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

function app() {
  return createApp({
    db,
    port: PORT,
    requestImport: () => {},
    importing: () => false,
    webDist: null,
    now: () => NOW,
    aliases: { [WORK]: 'Notes app' },
    labeller: null,
  });
}

async function get<T>(path: string): Promise<T> {
  const res = await app().request(path, { headers: { Host: HOST } });
  expect(res.status).toBe(200);
  return res.json();
}

async function post(projects: string[], path = '/api/showing'): Promise<Response> {
  return app().request(path, {
    method: 'POST',
    headers: { Host: HOST, 'X-Dashboard-Refresh': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ projects }),
  });
}

test('the leak check looks for the hidden names, branches and session IDs, not the shown ones', () => {
  expect(FORBIDDEN).toEqual(
    expect.arrayContaining([TIDEPOOL, 'tidepool-api', 'fix/retry-backoff', ARCHIVE, 'feature/tag-search']),
  );
  expect(FORBIDDEN).toContain('0f3c9a2e-5b7d-4c1e-9a8f-2d6b4e1c7a35');
  expect(FORBIDDEN).not.toContain('lantern-notes');
  expect(FORBIDDEN).not.toContain('feature/offline-sync');
  // Each named by its kinds, for check:real's lines: Archive and Work lantern-notes share a folder name, so only the
  // Archive root is forbidden of the two.
  expect(STRINGS.kinds.get(TIDEPOOL)).toEqual(['project path']);
  expect(STRINGS.kinds.get('tidepool-api')).toEqual(['project folder name']);
  expect(STRINGS.kinds.get('fix/retry-backoff')).toEqual(['branch']);
  expect(STRINGS.kinds.get('0f3c9a2e-5b7d-4c1e-9a8f-2d6b4e1c7a35')).toEqual(['session ID']);
  expect([...STRINGS.kinds.keys()]).toEqual(STRINGS.forbidden);
});

test("with showing on, no response holds a path, a session ID or a hidden project's name or branch", async () => {
  recordImportFailure(
    db,
    'reporter failed: /Users/example/Work/tidepool-api/x.py: 0f3c9a2e-5b7d-4c1e-9a8f-2d6b4e1c7a35.jsonl unreadable' +
      " in '/Users/example/.claude/projects/-Users-example-Work-tidepool-api'",
    NOW,
  );
  const list = await get<RunsResponse>('/api/runs?weeks=52');
  const bodies: unknown[] = [list, await get('/api/home'), await get('/api/showing'), await get('/api/status')];
  bodies.push(await get('/api/findings?weeks=52'));
  for (const row of list.runs) bodies.push(await get(`/api/runs/${row.key}`));
  expect(list.runs).toHaveLength(2);
  for (const body of bodies) expect(leaks(body, FORBIDDEN, STRINGS.shown)).toEqual([]);
});

test('the Runs list counts the hidden runs and names the shown ones by alias', async () => {
  const list = await get<RunsResponse>('/api/runs?weeks=52');
  expect(list.hidden).toBe(2);
  expect(list.runs.map((r) => r.project)).toEqual(['Notes app', 'Notes app']);
  expect(list.projects).toEqual([{ key: projectKey(WORK), name: 'Notes app' }]);
});

test("a hidden run's page is a 404", async () => {
  const res = await app().request(`/api/runs/${TIDEPOOL_RUN}`, { headers: { Host: HOST } });
  expect(res.status).toBe(404);
});

test("maskText masks a hidden project's name and path inside a shown project's text", () => {
  const scope = scopeOf([projectKey(TIDEPOOL)], BRANCHES, {}, [])!;
  const summary: string = RAW.runs[1].steps[2].findings[0].summary;
  expect(summary).toContain('lantern-notes');
  const masked = maskText(scope, summary);
  expect(masked).toContain('another project');
  expect(masked).not.toContain('/Users/');
  expect(masked).not.toContain('lantern-notes');
});

test('maskText replaces only whole words', () => {
  const scope = {
    shown: new Set<string>(),
    names: new Map<string, string>(),
    kept: [],
    hidden: ['api'],
    branches: [],
    goals: [],
    accounts: [],
    homes: [],
  };
  expect(maskText(scope, 'rapid api')).toBe('rapid another project');
  expect(maskText(scope, 'rapid-api')).toBe('rapid-another project');
});

test("maskText masks a hidden name that '-' joins to other words", () => {
  const scope = scopeOf([projectKey(WORK)], BRANCHES, {}, [])!;
  expect(maskText(scope, 'bump tidepool-api-client to 2')).toBe('bump another project-client to 2');
  // A Claude Code transcript folder, as trimPaths leaves it.
  expect(maskText(scope, 'folder -Users-example-Work-tidepool-api')).toBe('folder -Users-example-Work-another project');
});

test('maskText writes a hidden goal name "another goal"; a goal with one shown home is not hidden', () => {
  const goals = new Map([
    ['Ship search', [TIDEPOOL]],
    ['Shared cleanup', [TIDEPOOL, WORK]],
  ]);
  const scope = scopeOf([projectKey(WORK)], BRANCHES, {}, [], goals)!;
  expect(scope.goals).toEqual(['Ship search']);
  expect(maskText(scope, 'toward SHIP SEARCH and Shared cleanup')).toBe('toward another goal and Shared cleanup');
  const { forbidden, kinds } = forbiddenStrings(ROOTS, BRANCHES, [WORK], [], [], goals);
  expect(kinds.get('Ship search')).toEqual(['goal name']);
  expect(forbidden).not.toContain('Shared cleanup');
});

test('maskText writes an account label "another account"', () => {
  const scope = scopeOf([projectKey(WORK)], BRANCHES, {}, [], new Map(), [KESTREL])!;
  expect(maskText(scope, 'Hand off to kestrel')).toBe('Hand off to another account');
});

test('a plan-name label is neither masked nor forbidden', () => {
  const plan = { key: '0a1b2c3d4e5f6a7b', label: 'Pro 2', plan: 'Pro' };
  const scope = scopeOf([projectKey(WORK)], BRANCHES, {}, [], new Map(), [plan])!;
  expect(maskText(scope, 'project Pro 2')).toBe('project Pro 2');
  expect(forbiddenStrings(ROOTS, BRANCHES, [WORK], [], [], new Map(), [plan]).forbidden).not.toContain('Pro 2');
});

test('forbiddenStrings names account labels', () => {
  const { kinds } = forbiddenStrings(ROOTS, BRANCHES, [WORK], [], [], new Map(), [KESTREL]);
  expect(kinds.get('Kestrel')).toEqual(['account label']);
});

test('maskText turns a session file into "a session"', () => {
  const scope = scopeOf([projectKey(WORK)], BRANCHES, {}, [])!;
  expect(maskText(scope, 'WARN: 0f3c9a2e-5b7d-4c1e-9a8f-2d6b4e1c7a35.jsonl ended early')).toBe(
    'WARN: a session ended early',
  );
});

test("maskText masks a hidden run's branch and a bare session ID, not a shown run's branch", () => {
  const scope = scopeOf([projectKey(WORK)], BRANCHES, {}, [])!;
  expect(
    maskText(scope, 'as on fix/retry-backoff and chore/tidy-imports, see 0f3c9a2e-5b7d-4c1e-9a8f-2d6b4e1c7a35'),
  ).toBe('as on another branch and chore/tidy-imports, see a session');
});

// Invented prefix-related roots: the hidden lantern, whose name is the start of the shown lantern-notes.
const LANTERN = '/Users/example/Work/lantern';
const PREFIX_BRANCHES = new Map([
  [LANTERN, ['fix/lamp-wick']],
  [WORK, ['feature/offline-sync']],
]);

test('maskText keeps a shown name that holds a hidden one, and masks the bare hidden one', () => {
  const scope = scopeOf([projectKey(WORK)], PREFIX_BRANCHES, {}, [])!;
  expect(maskText(scope, 'lantern-notes reads Lantern on fix/lamp-wick')).toBe(
    'lantern-notes reads another project on another branch',
  );
});

test('leaks skips a hidden name inside a shown one, and finds it alone', () => {
  const { forbidden, shown } = forbiddenStrings([LANTERN, WORK], PREFIX_BRANCHES, [WORK], [], []);
  expect(leaks({ project: 'lantern-notes' }, forbidden, shown)).toEqual([]);
  expect(leaks('see lantern', forbidden, shown)).toEqual(['lantern']);
  // A hidden string that holds a shown one is still found.
  expect(leaks('lantern-notes-v2', ['lantern-notes-v2'], shown)).toEqual(['lantern-notes-v2']);
});

test('leaks finds a hidden name holding a character JSON escapes, and names it as it is', () => {
  for (const name of ['x"y', 'x\\y', 'x\ty']) {
    expect(leaks({ a: `see ${name} here` }, [name], [])).toEqual([name]);
    expect(leaks({ a: `see ${name} here` }, [name], [], true)).toEqual([name]);
  }
  expect(leaks({ a: 'x"y-notes' }, ['x"y'], ['x"y-notes'])).toEqual([]);
});

test('leaks reads keys and strings as written: a name after an escape is a whole word, an escape is none', () => {
  expect(leaks({ a: 'line one\nlantern is hidden' }, ['lantern'], [], true)).toEqual(['lantern']);
  expect(leaks({ a: 'esc \u001b here' }, ['u001b'], [], true)).toEqual([]);
});

test('leaks finds a hidden name in any case, as maskText masks it, and names it as given', () => {
  expect(leaks({ a: 'see Tidepool-API here' }, ['tidepool-api'], [])).toEqual(['tidepool-api']);
  expect(leaks({ a: 'see LANTERN-notes' }, ['lantern'], ['lantern-notes'])).toEqual([]);
});

test("leaks skips the reporter's own advisor roles as a byRole's keys, and only there", () => {
  const roles = { main: { calls: 1 }, 'main on Fable': { calls: 1 }, subagent: { calls: 1 } };
  expect(leaks({ byRole: roles }, ['main', 'subagent'], [])).toEqual([]);
  expect(leaks(roles, ['main', 'subagent'], [])).toEqual(['main', 'subagent']);
  expect(leaks({ byRole: { 'main-helper': { calls: 1 } } }, ['main'], [])).toEqual(['main']);
  expect(leaks({ byRole: { implementer: { main: 1 } } }, ['main'], [])).toEqual(['main']);
  expect(leaks({ byRole: { implementer: 'main' } }, ['main'], [])).toEqual(['main']);
});

test('leaks finds a hidden name of four letters or fewer only as a whole word, a longer one inside words too', () => {
  expect(leaks({ a: 'development', reporter: 'noneText' }, ['dev', 'repo', 'none'], [])).toEqual([]);
  expect(leaks({ a: 'on Dev', repo: 1, b: 'fix/none-left' }, ['dev', 'repo', 'none'], [])).toEqual(['dev', 'repo', 'none']);
  expect(leaks({ a: 'lanterns' }, ['lantern'], [])).toEqual(['lantern']);
  // Only letters make a short name.
  expect(leaks({ a: 'app2x', b: 'v_2x' }, ['app2', 'v_2'], [])).toEqual(['app2', 'v_2']);
  expect(leaks({ a: '/a/bc' }, ['/a/b'], [])).toEqual(['/a/b']);
});

test("leaks skips the app's own kits lists' key and rule families, and only there", () => {
  expect(leaks({ kits: [{ name: 'ui' }], rows: [{ family: 'kits' }] }, ['kits'], [])).toEqual([]);
  expect(leaks({ kits: ['kits'] }, ['kits'], [])).toEqual(['kits']);
  expect(leaks({ actual: { kits: 1 } }, ['kits'], [])).toEqual(['kits']);
  expect(leaks({ goal: 'kits' }, ['kits'], [])).toEqual(['kits']);
  expect(leaks({ family: 'lantern' }, ['lantern'], [])).toEqual(['lantern']);
});

test("leaks' whole words: only the matches maskText's word rule would mask, a shown name still winning", () => {
  const { forbidden, shown } = forbiddenStrings([LANTERN, WORK], PREFIX_BRANCHES, [WORK], [], []);
  expect(leaks({ lanterns: 'see lantern' }, forbidden, shown)).toEqual(['lantern']);
  expect(leaks({ lanterns: 'see lantern' }, forbidden, shown, true)).toEqual(['lantern']);
  expect(leaks({ lanterns: 'lanternfish' }, forbidden, shown, true)).toEqual([]);
  expect(leaks({ project: 'lantern-notes' }, forbidden, shown, true)).toEqual([]);
});

test("showFacts masks a hidden project's name in a shown run's branch", () => {
  const scope = scopeOf([projectKey(WORK)], BRANCHES, {}, [])!;
  const facts = { projectKey: projectKey(WORK), project: 'lantern-notes', branch: 'fix/tidepool-api-client' };
  expect(showFacts(scope, facts as RunFacts)?.branch).toBe('fix/another project-client');
});

test('a folder name a shown project also has is not hidden', () => {
  const scope = scopeOf([projectKey(ARCHIVE)], BRANCHES, {}, [])!;
  expect(scope.hidden).not.toContain('lantern-notes');
  expect(scope.hidden).toContain('tidepool-api');
});

test("the home feed holds only the shown projects' runs, and no session warning", async () => {
  const { feed } = await get<HomeResponse>('/api/home');
  expect(feed.length).toBeGreaterThan(0);
  expect(feed.every((item) => item.project === 'Notes app' && item.sessionId === null)).toBe(true);
});

test('the home tiles and charts count every run, as with showing off', async () => {
  const on = await get<HomeResponse>('/api/home');
  setShowing(db, null);
  const off = await get<HomeResponse>('/api/home');
  expect({ thisWeek: on.thisWeek, lastWeek: on.lastWeek, charts: on.charts }).toEqual({
    thisWeek: off.thisWeek,
    lastWeek: off.lastWeek,
    charts: off.charts,
  });
});

test('GET /api/showing lists only the picked projects while on', async () => {
  expect(await get<ShowingResponse>('/api/showing')).toEqual({
    on: true,
    projects: [{ key: projectKey(WORK), name: 'Notes app', picked: true }],
  });
});

test('POST /api/showing with a key that is not stored answers 400 and changes nothing', async () => {
  expect((await post([projectKey(TIDEPOOL), 'ffffffffffffffff'])).status).toBe(400);
  expect(getShowing(db)).toEqual([projectKey(WORK)]);
});

test('POST /api/showing picks the given projects', async () => {
  expect((await post([projectKey(TIDEPOOL)])).ok).toBe(true);
  expect(getShowing(db)).toEqual([projectKey(TIDEPOOL)]);
});

test('showing mode survives reopening the database', () => {
  db.$client.close();
  db = openDb(file);
  expect(getShowing(db)).toEqual([projectKey(WORK)]);
});

test('an empty list turns showing off, keeping its list, and GET then lists every stored project', async () => {
  expect((await post([])).ok).toBe(true);
  expect(getShowing(db)).toBeNull();
  expect(getShownProjects(db)).toEqual([projectKey(WORK)]);
  const showing = await get<ShowingResponse>('/api/showing');
  expect(showing.on).toBe(false);
  expect(showing.projects).toHaveLength(3);
  expect(showing.projects.filter((p) => p.picked).map((p) => p.key)).toEqual([projectKey(WORK)]);
});

test('turning showing mode off keeps its project list', () => {
  setShowing(db, [projectKey(WORK), projectKey(TIDEPOOL)]);
  setShowing(db, null);
  expect(getShowing(db)).toBeNull();
  expect(getShownProjects(db)).toEqual([projectKey(WORK), projectKey(TIDEPOOL)]);
});

test('POST /api/showing/projects while off changes the kept list and leaves showing off', async () => {
  setShowing(db, null);
  expect((await post([projectKey(TIDEPOOL)], '/api/showing/projects')).status).toBe(204);
  expect(getShowing(db)).toBeNull();
  expect(getShownProjects(db)).toEqual([projectKey(TIDEPOOL)]);
});

test('POST /api/showing/projects while on changes the shown projects too', async () => {
  expect((await post([projectKey(TIDEPOOL), projectKey(TIDEPOOL)], '/api/showing/projects')).status).toBe(204);
  expect(getShowing(db)).toEqual([projectKey(TIDEPOOL)]);
  expect(getShownProjects(db)).toEqual([projectKey(TIDEPOOL)]);
});

test('POST /api/showing/projects with a key that is not stored answers 400 and changes nothing', async () => {
  expect((await post(['ffffffffffffffff'], '/api/showing/projects')).status).toBe(400);
  expect(getShownProjects(db)).toEqual([projectKey(WORK)]);
  expect(getShowing(db)).toEqual([projectKey(WORK)]);
});

test('POST /api/showing/projects answers any other method with 405', async () => {
  const res = await app().request('/api/showing/projects', { headers: { Host: HOST } });
  expect(res.status).toBe(405);
});

test('POST /api/showing/projects with an empty list while off empties the kept list', async () => {
  setShowing(db, null);
  expect((await post([], '/api/showing/projects')).status).toBe(204);
  expect(getShownProjects(db)).toEqual([]);
  expect(getShowing(db)).toBeNull();
});

test('POST /api/showing/projects with an empty list while on turns showing off with an empty kept list', async () => {
  expect((await post([], '/api/showing/projects')).status).toBe(204);
  expect(getShowing(db)).toBeNull();
  expect(getShownProjects(db)).toEqual([]);
});

test('a database with only a showing row reads as on, and turned off keeps its list', () => {
  db.delete(state).run();
  db.insert(state).values({ name: 'showing', value: JSON.stringify([projectKey(WORK)]) }).run();
  expect(getShowing(db)).toEqual([projectKey(WORK)]);
  expect(getShownProjects(db)).toEqual([projectKey(WORK)]);
  setShowing(db, null);
  expect(getShowing(db)).toBeNull();
  expect(getShownProjects(db)).toEqual([projectKey(WORK)]);
});

test('GET /api/showing while off marks the kept projects picked', async () => {
  setShowing(db, null);
  const showing = await get<ShowingResponse>('/api/showing');
  expect(showing.on).toBe(false);
  expect(showing.projects.filter((p) => p.picked).map((p) => p.key)).toEqual([projectKey(WORK)]);
  expect(showing.projects).toHaveLength(3);
});

// report-v6: lantern-notes and tidepool-api runs, and sessions in lantern-notes (one in a worktree), tidepool-api, the
// Scratch lantern folder (no run's root, its name the start of the shown lantern-notes) and no project.
const V6 = fixture('report-v6');
const V6_BRANCHES = new Map<string, string[]>();
for (const run of V6.runs) {
  const root = projectRoot(run.record.project);
  V6_BRANCHES.set(root, [...(V6_BRANCHES.get(root) ?? []), run.record.branch]);
}
const V6_SESSION_ROOTS: string[] = V6.sessions.flatMap((s: any) => sessionRootOf(s.project) ?? []);

/** Replaces the test's database with report-v6's import, showing lantern-notes, everything seen before it. */
function useV6(): void {
  db.$client.close();
  db = openDb(join(dir, 'v6', 'dashboard.sqlite'));
  const loaded = loadReport(JSON.parse(JSON.stringify(V6)));
  if (!loaded.ok) throw new Error('report-v6 does not load');
  importReport(db, loaded.report, { runs: V6.runs, sessions: V6.sessions, totals: V6.totals }, NOW);
  setShowing(db, [projectKey(WORK)]);
  setSeenAt(db, new Date('2026-01-01T00:00:00Z'));
}

test("maskText masks a session root's folder name that no run has, and keeps the shown name holding it", () => {
  const scope = scopeOf([projectKey(WORK)], V6_BRANCHES, {}, V6_SESSION_ROOTS)!;
  expect(maskText(scope, 'lantern-notes copies lantern')).toBe('lantern-notes copies another project');
});

test('with report-v6 and showing on, home and compliance hold no hidden root, branch or session ID', async () => {
  useV6();
  const ids = [...new Set(JSON.stringify(V6).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g))];
  const strings = forbiddenStrings([...V6_BRANCHES.keys()], V6_BRANCHES, [WORK], ids, V6_SESSION_ROOTS);
  expect(strings.forbidden).toEqual(expect.arrayContaining(['/Users/example/Scratch/lantern', 'lantern']));
  const home = await get<HomeResponse>('/api/home');
  expect(home.feed.some((item) => item.type === 'warning' && item.runKey === null)).toBe(true);
  for (const body of [home, await get('/api/compliance?resolved=1&weeks=52')]) {
    expect(leaks(body, [...strings.forbidden, '/Users/example'], strings.shown)).toEqual([]);
  }
});

// What a summary page is tested against: a hidden project, goal and branch, a shown project and the owner's home.
const PAGE_SCOPE: Scope = {
  shown: new Set(),
  names: new Map(),
  kept: ['tidepool-api'],
  hidden: ['lantern-notes'],
  branches: ['main'],
  goals: ['Offline sync'],
  accounts: [],
  homes: ['/Users/example'],
};

test("scopeOf holds the home folders of every stored root, runs' and sessions' alike", () => {
  expect(scopeOf([projectKey(WORK)], BRANCHES, {}, SESSION_ROOTS)!.homes).toEqual(['/Users/example']);
  const sessions = ['/home/mika/notes', '/home/mika/Work/x', '/srv/notes'];
  expect(scopeOf([projectKey(WORK)], BRANCHES, {}, sessions)!.homes).toEqual(['/Users/example', '/home/mika', '/srv/notes']);
});

test.each([
  ['/var/home/mika/Work/app', '/var/home/mika'],
  ['/mnt/c/Users/mika/app', '/mnt/c/Users/mika'],
  ['/Volumes/Data/Users/mika/Work/app', '/Volumes/Data/Users/mika'],
  // The first one wins: a longer prefix would let the owner's other paths through.
  ['/home/mika/Work/home/app', '/home/mika'],
  ['/root/app', '/root/app'],
  ['/srv/code/app', '/srv/code'],
])('with a root %s, a page holding a path under %s is held back', (root, home) => {
  const scope = scopeOf([projectKey(root)], new Map([[root, ['main']]]), {}, [])!;
  expect(scope.homes).toEqual([home]);
  expect(summaryShown(scope, `<code>cd ${home}/src</code>`)).toBe(false);
  expect(summaryShown(scope, '<p>Merged into main</p>')).toBe(true);
});

test.each([
  'merged into main',
  'lantern-notesy',
  'a tidepool-api page',
  '<p>x < y, offline and sync</p>',
  pageText('<img src="data:image/png;base64,lantern-notes">ok'),
  '<p class="lead" title="Notes &amp; more">Q&amp;A,&nbsp;offline</p><img alt="The team&#39;s\n sync">',
  '<a href="https://x.test/a%2Fb?q=Notes%20and+offline%2Fqueue">100%</a>',
  // Not UTF-8, so left as written.
  '100%ff done',
])('a summary page holding %j is shown', (text) => {
  expect(summaryShown(PAGE_SCOPE, text)).toBe(true);
});

test.each([
  'for Lantern-Notes users',
  '<p class="lantern-notes">',
  'Offline sync is next',
  'see /users/example/Work/x',
  'session 0f3c9a2e-5b7d-4c1e-9a8f-2d6b4e1c7a35',
  '0f3c9a2e-5b7d-<b>4c1e</b>-9a8f-2d6b4e1c7a35',
  'Offline\n   sync',
  'Offline&nbsp;sync',
  '<b>lantern</b>-notes',
  '&#x2F;Users&#x2F;example&#x2F;x',
  pageText('<td>data:lantern-notes</td>'),
  // A bare `<` opens no tag, so the text after it is read.
  '<p>x < Offline&nbsp;sync</p>',
  // A tag can part two words as well as join one.
  'Offline<br>sync',
  '<tspan>Offline</tspan><tspan>sync</tspan>',
  // An attribute a reader sees (a tooltip, an image's text), its entities decoded too.
  '<svg aria-label="Offline&nbsp;sync">',
  '<p title="Offline\n sync">',
  // A link's percent escapes, and its `+` for a space.
  '<a href="claude-cli://open?cwd=%2FUsers%2Fexample%2FWork%2Fx">Resume here</a>',
  '<a href="https://x.test/?p=a%2Flantern-notes">',
  '<a href="https://github.com/o/r/issues?q=Offline%20sync">',
  '<a href="https://x.test/?q=Offline+sync">',
])('a summary page holding %j is held back', (text) => {
  expect(summaryShown(PAGE_SCOPE, text)).toBe(false);
});

test.each(['Rowan&#39;s team', 'R&amp;D', '<img alt="R&amp;D">'])('a summary page writing a hidden name as %j is held back', (text) => {
  const scope = { ...PAGE_SCOPE, accounts: ["Rowan's team"], hidden: ['lantern-notes', 'R&D'] };
  expect(summaryShown(scope, text)).toBe(false);
});

test('a hidden name holding two spaces is found as written', () => {
  expect(summaryShown({ ...PAGE_SCOPE, goals: ['Big  launch'] }, '<p>Big  launch</p>')).toBe(false);
});

test('a hidden name holding a `+` is found in an attribute as in a link', () => {
  const scope = { ...PAGE_SCOPE, goals: ['C++ port'] };
  expect(summaryShown(scope, '<img alt="C++&nbsp;port">')).toBe(false);
  expect(summaryShown(scope, '<a href="https://x.test/?q=C%2B%2B+port">')).toBe(false);
});

test('every summary page is shown with no scope', () => {
  expect(summaryShown(null, 'lantern-notes in /Users/example/Work/lantern-notes')).toBe(true);
});

test.each([
  ['<b>lantern</b>-notes', '', 'lantern-notes'],
  ['a<br/>b<!-- c --><?d?></p>e', ' ', 'a b e'],
  ['1 < 2 <3', '', '1 < 2 <3'],
  ['<p title="a&amp;b">c\n d</p>', undefined, '<p title="a&b">c d</p>'],
  ['kept <p never closed', '', 'kept '],
  ['&lt;b&gt; &quot;x&quot; &apos;y&apos; &amp;lt; &#65;&#x42;&#X43;', '', `<b> "x" 'y' &lt; ABC`],
  // A browser reads these with no `;` too.
  ['R&ampD &#82&#x44', '', 'R&D RD'],
  ['a &nbsp;\n\u00a0 b', '', 'a b'],
  // Not a character, or a name this doesn't decode: as written.
  ['&#1114112; &#x110000; &eacute;', '', '&#1114112; &#x110000; &eacute;'],
])('readable reads %j with a tag as %j', (text, tag, read) => {
  expect(readable(text, tag)).toBe(read);
});

// A tag pattern that needs its `>` is quadratic on the first three, and would take minutes; `%ff ` is the slowest, so
// its text is the shorter one.
test.each([
  ['<', 1024 * 1024],
  ['<a ', 1024 * 1024],
  ['<!--', 1024 * 1024],
  ['&#', 1024 * 1024],
  ['&#x1', 1024 * 1024],
  [' ', 1024 * 1024],
  ['%2F', 1024 * 1024],
  ['%ff ', 256 * 1024],
])('summaryShown takes linear time on %j repeated', (opener, length) => {
  const text = opener.repeat(length / opener.length);
  const start = performance.now();
  summaryShown(PAGE_SCOPE, text);
  expect(performance.now() - start).toBeLessThan(2000);
});
