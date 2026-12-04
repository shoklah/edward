// The owner's time zone, set before any date is built: a reporter time with no zone must still be UTC.
process.env.TZ = 'Europe/Paris';

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  estimateSum,
  loadReport,
  parseTime,
  projectRoot,
  SCORED_KINDS,
  weekOf,
  type HomeResponse,
  type UsageRow,
  unitPcts,
} from '@cwd/shared';
import { fixture, reportFixtures } from '../../shared/test/fixture.ts';
import { createApp } from '../src/app.ts';
import { openDb, type Db } from '../src/db/open.ts';
import { importReport } from '../src/db/import.ts';
import { listUnits, setSeenAt, setShowing } from '../src/db/read.ts';
import { projectKey } from '../src/keys.ts';
import { weekSums } from '../src/views/home.ts';
import { storedBranches, storedSessionRoots } from '../src/views/runs.ts';
import { forbiddenStrings, leaks } from '../src/views/scope.ts';
import { goalHomes, levels } from '../src/views/work.ts';

const PORT = 4317;
const NOW = new Date('2026-11-12T12:00:00Z');
const FIRST = new Date('2026-11-12T10:00:00Z');
const SECOND = new Date('2026-11-12T11:00:00Z');

const dirs: string[] = [];
const dbs: Db[] = [];

function freshDb(): Db {
  const dir = mkdtempSync(join(tmpdir(), 'cwd home '));
  dirs.push(dir);
  const db = openDb(join(dir, 'data dir', 'dashboard.sqlite'));
  dbs.push(db);
  return db;
}

/** Imports a fixture's JSON (a fixture, or a changed copy of one) as the server does. */
function importRaw(db: Db, raw: any, at: Date): void {
  const loaded = loadReport(JSON.parse(JSON.stringify(raw)));
  if (!loaded.ok) throw new Error('the fixture does not load');
  importReport(db, loaded.report, { runs: raw.runs, sessions: raw.sessions, totals: raw.totals }, at);
}

/** A database holding the named fixtures, imported in order at FIRST, then SECOND. */
function dbWith(...raws: any[]): Db {
  const db = freshDb();
  raws.forEach((raw, i) => importRaw(db, raw, [FIRST, SECOND][i]));
  return db;
}

async function home(db: Db): Promise<HomeResponse> {
  const app = createApp({ db, port: PORT, requestImport: () => {}, importing: () => false, webDist: null, now: () => NOW, aliases: {}, labeller: null });
  const res = await app.request('/api/home', { headers: { Host: `localhost:${PORT}` } });
  expect(res.status).toBe(200);
  return res.json();
}

afterEach(() => {
  for (const db of dbs.splice(0)) db.$client.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('week numbers', () => {
  test('this week counts runs by path', async () => {
    expect((await home(dbWith(fixture('report-full')))).thisWeek.runs).toEqual({ small: 0, full: 1, plan: 1 });
    const later = await home(dbWith(fixture('report-full'), fixture('report-later')));
    expect(later.thisWeek.runs).toEqual({ small: 1, full: 1, plan: 1 });
  });

  test('last week is the week before', async () => {
    expect((await home(dbWith(fixture('report-full')))).lastWeek.runs).toEqual({ small: 1, full: 0, plan: 0 });
  });

  test("findings sum the week's runs", async () => {
    const { thisWeek, lastWeek } = await home(dbWith(fixture('report-full')));
    // The plan record's 5 findings and the Full run's 12.
    expect(thisWeek.findings).toEqual({ total: 17, actedOn: 8, notActedOn: 7, open: 1 });
    expect(lastWeek.findings).toEqual({ total: 4, actedOn: 2, notActedOn: 2, open: 0 });
  });

  test('new warnings are those first seen after seenAt', async () => {
    const first = await home(dbWith(fixture('report-full')));
    // The Full run's warning, and the session warning first seen at the import.
    expect(first.thisWeek).toMatchObject({ warnings: 2, newWarnings: 0 });
    expect(first.lastWeek).toMatchObject({ warnings: 0, newWarnings: 0 });
    const later = await home(dbWith(fixture('report-full'), fixture('report-later')));
    // report-later no longer holds the session, so its warning isn't current.
    expect(later.thisWeek).toMatchObject({ warnings: 1, newWarnings: 0 });
    // The Small run's new warning counts in its run's week.
    expect(later.lastWeek).toMatchObject({ warnings: 1, newWarnings: 1 });
  });
});

describe('the diagram', () => {
  test('the full diagram lists plan steps then implementation steps', async () => {
    expect((await home(dbWith(fixture('report-full')))).diagram.full).toEqual([
      { step: 'plan_simplify', ran: 1, findings: 3, actedOn: 2, warnings: 0 },
      { step: 'plan_review', ran: 1, findings: 2, actedOn: 1, warnings: 0 },
      { step: 'task_review', ran: 6, findings: 6, actedOn: 2, warnings: 0 },
      { step: 'simplify', ran: 1, findings: 3, actedOn: 2, warnings: 0 },
      { step: 'final_review', ran: 1, findings: 3, actedOn: 1, warnings: 0 },
    ]);
  });

  test('the small diagram lists only its three steps', async () => {
    // The Small run of 2026-11-03 is older than 7 days; report-later's Small run is in.
    expect((await home(dbWith(fixture('report-full')))).diagram.small.map((s) => s.ran)).toEqual([0, 0, 0]);
    expect((await home(dbWith(fixture('report-full'), fixture('report-later')))).diagram.small).toEqual([
      { step: 'task_review', ran: 1, findings: 0, actedOn: 0, warnings: 0 },
      { step: 'simplify', ran: 1, findings: 0, actedOn: 0, warnings: 0 },
      { step: 'final_review', ran: 1, findings: 0, actedOn: 0, warnings: 0 },
    ]);
  });

  test('a schema 1 run only adds to beforeSteps', async () => {
    const before = await home(dbWith(fixture('report-full')));
    expect(before.diagram.beforeSteps).toBe(0);
    const raw = fixture('report-full');
    raw.runs[0].record.date = '2026-11-11T08:00:00Z';
    raw.runs[0].steps = structuredClone(raw.runs[4].steps);
    const { diagram } = await home(dbWith(raw));
    expect(diagram.beforeSteps).toBe(1);
    expect(diagram.full).toEqual(before.diagram.full);
    expect(diagram.fixChecks).toEqual(before.diagram.fixChecks);
  });

  test("a box counts the current warnings naming its step, of the diagram's runs", async () => {
    // report-v5's simplify warning on the Full run of 2026-11-10, and step_agent_missing on the webhooks run.
    const { diagram } = await home(dbWith(fixture('report-full'), fixture('report-v5')));
    expect(diagram.full.map((s) => [s.step, s.warnings])).toEqual([
      ['plan_simplify', 0],
      ['plan_review', 0],
      ['task_review', 0],
      ['simplify', 1],
      ['final_review', 1],
    ]);
    expect(diagram.small.map((s) => s.warnings)).toEqual([0, 0, 0]);
  });

  test('a box counts the session warnings first seen in its 7 days, with showing on too', async () => {
    const raw = fixture('report-v5');
    const text = `WARN: session ${raw.sessions[0].file.split('/').pop()}: plan review without plan-simplifier: an invented plan`;
    raw.sessions[0].warns = [text];
    raw.sessions[0].warnings = [{ text, kind: 'plan_review_without_simplify', step: { step: 'plan_review' } }];
    const db = dbWith(raw);
    expect((await home(db)).diagram.full.find((s) => s.step === 'plan_review')?.warnings).toBe(1);
    // Counts include everything; only lists are filtered.
    setShowing(db, [projectKey('/Users/example/Work/lantern-notes')]);
    expect((await home(db)).diagram.full.find((s) => s.step === 'plan_review')?.warnings).toBe(1);
  });

  test("a session warning stops counting once the latest export drops its line or its session", async () => {
    const raw = fixture('report-v5');
    const text = `WARN: session ${raw.sessions[0].file.split('/').pop()}: plan review without plan-simplifier: an invented plan`;
    raw.sessions[0].warns = [text];
    raw.sessions[0].warnings = [{ text, kind: 'plan_review_without_simplify', step: { step: 'plan_review' } }];
    const box = async (db: Db) => (await home(db)).diagram.full.find((s) => s.step === 'plan_review')?.warnings;
    // The next export still holds the session, without the line.
    expect(await box(dbWith(raw, fixture('report-v5')))).toBe(0);
    // The next export no longer holds the session.
    const gone = fixture('report-v5');
    gone.sessions = [];
    expect(await box(dbWith(raw, gone))).toBe(0);
  });

  test('fix-checks count open and round 3', async () => {
    expect((await home(dbWith(fixture('report-full')))).diagram.fixChecks).toEqual({
      // Five fix_check steps and the final_fix_check; wave A's three rounds left one open.
      full: { ran: 6, open: 3, roundThree: 1 },
      small: { ran: 0, open: 0, roundThree: 0 },
    });
  });
});

describe('the charts', () => {
  test('charts have 12 weeks oldest first', async () => {
    const { charts } = await home(dbWith(fixture('report-full')));
    expect(charts.weeks).toHaveLength(12);
    expect(charts.weeks[0]).toBe('2026-08-23');
    expect(charts.weeks[11]).toBe('2026-11-08');
    expect(Object.keys(charts.findingsByStep).sort()).toEqual([...SCORED_KINDS].sort());
    for (const series of Object.values(charts.findingsByStep)) expect(series).toHaveLength(12);
    expect(charts.findingsByStep.task_review.slice(8)).toEqual([0, 0, 2, 6]);
    expect(charts.findingsByStep.final_review.slice(8)).toEqual([1, 0, 1, 3]);
    expect(charts.warnings).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 2]);
  });
});

describe('the feed', () => {
  test('the feed is empty after the first import', async () => {
    expect((await home(dbWith(fixture('report-full')))).feed).toEqual([]);
  });

  test('the feed lists a new run and a new warning after a second import', async () => {
    const db = dbWith(fixture('report-full'), fixture('report-later'));
    const { feed } = await home(db);
    expect(feed).toHaveLength(2);
    expect(feed[0]).toMatchObject({
      at: SECOND.toISOString(),
      type: 'warning',
      project: 'lantern-notes',
      branch: 'chore/tidy-imports',
      text: 'WARN: chore/tidy-imports (2026-11-03): no session transcript found',
      sessionId: null,
      findings: null,
    });
    expect(feed[0].runKey).toMatch(/^[0-9a-f]{16}$/);
    expect(feed[1]).toEqual({
      at: '2026-11-12T09:20:00.000Z',
      type: 'run',
      runKey: expect.stringMatching(/^[0-9a-f]{16}$/),
      project: 'lantern-notes',
      branch: '<img src=x onerror=alert(1)>',
      headline: null,
      path: 'small',
      text: null,
      sessionId: null,
      findings: { total: 0, actedOn: 0, notActedOn: 0, open: 0 },
      minutes: 30,
      pcts: [{ account: null, all: 0.06, fable: expect.anything() }],
    });
  });

  test("with showing on, the feed holds the shown project's session warnings only, masked", async () => {
    const db = dbWith(fixture('report-v6'));
    setSeenAt(db, new Date(0));
    setShowing(db, [projectKey('/Users/example/Work/lantern-notes')]);
    const { feed } = await home(db);
    // The lantern-notes session's two warnings share their text, so they are stored as one.
    expect(feed.filter((item) => item.type === 'warning' && item.runKey === null)).toEqual([
      expect.objectContaining({
        text: "WARN: session a session: typed 'grill-me' but grill-me never loaded",
        sessionId: null,
      }),
    ]);
  });
  test("a run's item carries its headline, masked with showing on, and nothing leaks", async () => {
    // report-work's offline-sync full run.
    const offline = '97d6367dec7d9739';
    const lantern = '/Users/example/Work/lantern-notes';
    const plain = dbWith(fixture('report-work'));
    setSeenAt(plain, new Date(0));
    const item = (await home(plain)).feed.find((i) => i.type === 'run' && i.runKey === offline);
    expect(item?.headline).toBe('Queue edits offline and replay them on reconnect');

    const raw = fixture('report-work');
    raw.runs.find((r: any) => r.key === offline).headline = 'Queue edits as tidepool-api does';
    const db = dbWith(raw);
    setSeenAt(db, new Date(0));
    setShowing(db, [projectKey(lantern)]);
    const body = await home(db);
    const masked = body.feed.filter((i) => i.runKey === offline);
    expect(masked.map((i) => i.headline)).toEqual(masked.map(() => 'Queue edits as another project does'));
    expect(masked.length).toBeGreaterThan(0);

    const runs = listUnits(db, 'run');
    const sessions = listUnits(db, 'session');
    const branches = storedBranches(runs);
    const sessionIds = sessions.flatMap((s) => s.merged.file.match(/[0-9a-f]{8}-[0-9a-f-]{27}/) ?? []);
    const strings = forbiddenStrings(
      [...branches.keys()],
      branches,
      [lantern],
      sessionIds,
      storedSessionRoots(sessions),
      goalHomes(levels(runs, sessions)),
    );
    expect(leaks(body, [...strings.forbidden, '/Users/example'], strings.shown)).toEqual([]);
  });
});

describe('skills and commands', () => {
  const row = (rows: UsageRow[], name: string) => rows.find((r) => r.name === name);

  test("this week's sessions and runs are period(1)'s, the last four weeks' period(4)'s", async () => {
    const { usage } = await home(dbWith(fixture('report-v6')));
    // Sessions by start: the lantern-notes two-run session, the offline-sync one and the tidepool one of Nov 9; the
    // Scratch one of Nov 5 adds in the last four weeks, and the session with no start counts in neither.
    expect(usage.thisWeek).toMatchObject({ sessions: 3, runs: 4 });
    expect(usage.lastFourWeeks).toMatchObject({ sessions: 4, runs: 6 });
    expect(row(usage.lastFourWeeks.rows, 'compact')).toEqual({
      name: 'compact',
      kind: 'command',
      sessions: 1,
      runs: null,
      typed: 1,
      typedNeverLoaded: null,
    });
    expect(row(usage.thisWeek.rows, 'compact')).toBeUndefined();
  });

  test("grill-me's typed triggers never met count once on the session and once on the tidepool run", async () => {
    const { usage } = await home(dbWith(fixture('report-v6')));
    // The two-run session typed /grill-me twice, once inside the webhooks run's window: it counts once. Each command
    // has its typed trigger at its time (the session's, then the webhooks run's), so each typing counts once.
    expect(row(usage.thisWeek.rows, 'grill-me')).toEqual({
      name: 'grill-me',
      kind: 'skill',
      sessions: 1,
      runs: 0,
      typed: 2,
      typedNeverLoaded: 2,
    });
  });

  test('a command no skill has is a command row, with no runs and no never-loaded count', async () => {
    const { usage } = await home(dbWith(fixture('report-v6')));
    expect(row(usage.thisWeek.rows, 'model')).toEqual({
      name: 'model',
      kind: 'command',
      sessions: 1,
      runs: null,
      typed: 1,
      typedNeverLoaded: null,
    });
  });

  test('a plugin command x:y counts on skill y as typed, its session counted once', async () => {
    const raw = fixture('report-v6');
    // The tidepool session of Nov 9 typed /superpowers:brainstorming and now never loads it.
    raw.sessions[3].skills = [];
    const { usage } = await home(dbWith(raw));
    expect(row(usage.thisWeek.rows, 'superpowers:brainstorming')).toBeUndefined();
    // The plan run of Nov 8 loaded brainstorming; the command counts as typed, with no trigger to stay never loaded.
    expect(row(usage.thisWeek.rows, 'brainstorming')).toEqual({
      name: 'brainstorming',
      kind: 'skill',
      sessions: 1,
      runs: 1,
      typed: 1,
      typedNeverLoaded: 0,
    });
  });

  test('a command whose skill loaded only outside the period still lands on the skill row', async () => {
    const raw = fixture('report-v6');
    // The Scratch session of Nov 5, last week, loads release-notes; the tidepool session of Nov 9 types its command.
    raw.sessions[0].skills = [{ name: 'release-notes', time: '2026-11-05T21:20:00.000Z', outcome: 'ran' }];
    raw.sessions[3].commands.push({ name: 'notes-kit:release-notes', time: '2026-11-09T13:50:00.000Z' });
    const { usage } = await home(dbWith(raw));
    expect(row(usage.thisWeek.rows, 'notes-kit:release-notes')).toBeUndefined();
    expect(row(usage.thisWeek.rows, 'release-notes')).toEqual({
      name: 'release-notes',
      kind: 'skill',
      sessions: 1,
      runs: 0,
      typed: 1,
      typedNeverLoaded: 0,
    });
  });

  test("a command at no time of its skill's triggers counts as typed, never loaded only the triggers", async () => {
    const raw = fixture('report-v6');
    // The two-run session also types /grill-me on Nov 9, with no trigger at that time.
    raw.sessions[1].commands.push({ name: 'grill-me', time: '2026-11-09T10:00:00.000Z' });
    const { usage } = await home(dbWith(raw));
    expect(row(usage.thisWeek.rows, 'grill-me')).toMatchObject({ sessions: 1, typed: 3, typedNeverLoaded: 2 });
  });

  test("a command whose trigger sits on a run finished in a later session of its chain still counts once", async () => {
    const raw = fixture('report-v6');
    // The webhooks run, holding the second /grill-me's trigger, finished in the session it handed off to.
    raw.runs[5].window.transcript = raw.sessions[2].file;
    const { usage } = await home(dbWith(raw));
    expect(row(usage.thisWeek.rows, 'grill-me')).toMatchObject({ typed: 2, typedNeverLoaded: 2 });
  });

  test("a session's own typed trigger counts it among the skill's sessions", async () => {
    const raw = fixture('report-v6');
    // The tidepool session of Nov 9 typed a phrase asking for systematic-debugging, which never loaded.
    raw.sessions[3].typed = [{ skill: 'systematic-debugging', time: '2026-11-09T14:00:00.000Z', met: false }];
    const { usage } = await home(dbWith(raw));
    expect(row(usage.thisWeek.rows, 'systematic-debugging')).toEqual({
      name: 'systematic-debugging',
      kind: 'skill',
      sessions: 1,
      runs: 0,
      typed: 1,
      typedNeverLoaded: 1,
    });
  });

  test('rows are ordered by sessions, most first', async () => {
    const { usage } = await home(dbWith(fixture('report-v6')));
    const sessions = usage.lastFourWeeks.rows.map((r) => r.sessions);
    expect(sessions).toEqual([...sessions].sort((a, b) => b - a));
    expect(sessions[0]).toBeGreaterThan(0);
  });

  test("with showing on, usage counts every project and holds no hidden project's name, path or session ID", async () => {
    const change = (raw: any) => {
      // A skill and a command named after the hidden tidepool-api, and a command named after the session-only
      // Scratch lantern folder.
      raw.sessions[3].commands.push({ name: 'tidepool-api-deploy', time: '2026-11-09T13:50:00.000Z' });
      raw.runs[5].skills[1].name = 'tidepool-api-release';
      raw.sessions[0].commands.push({ name: 'lantern', time: '2026-11-09T08:20:00.000Z' });
    };
    const raw = fixture('report-v6');
    change(raw);
    const db = dbWith(raw);
    const off = await home(db);
    setSeenAt(db, new Date(0));
    setShowing(db, [projectKey('/Users/example/Work/lantern-notes')]);
    const body = await home(db);
    const usage = body.usage.lastFourWeeks;
    expect(row(usage.rows, 'another project-deploy')).toMatchObject({ kind: 'command', sessions: 1 });
    expect(row(usage.rows, 'another project-release')).toMatchObject({ kind: 'skill', runs: 1 });
    expect(row(usage.rows, 'another project')).toMatchObject({ kind: 'command', sessions: 1 });
    const sum = (rows: UsageRow[], key: 'sessions' | 'typed') => rows.reduce((n, r) => n + r[key], 0);
    for (const key of ['sessions', 'typed'] as const) {
      expect(sum(usage.rows, key)).toBe(sum(off.usage.lastFourWeeks.rows, key));
    }
    const branches = new Map<string, string[]>();
    for (const run of raw.runs) {
      const root = projectRoot(run.record.project);
      branches.set(root, [...(branches.get(root) ?? []), run.record.branch]);
    }
    const sessionIds = [
      ...new Set(JSON.stringify(raw).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g)),
    ];
    const sessionRoots = storedSessionRoots(listUnits(db, 'session'));
    const strings = forbiddenStrings(
      [...branches.keys()],
      branches,
      ['/Users/example/Work/lantern-notes'],
      sessionIds,
      sessionRoots,
    );
    expect(strings.forbidden).toEqual(expect.arrayContaining(['tidepool-api', 'lantern']));
    expect(leaks(body, [...strings.forbidden, '/Users/example'], strings.shown)).toEqual([]);
  });
});

test('coverageFrom is the earliest readable run', async () => {
  expect((await home(dbWith(fixture('report-full')))).coverageFrom).toBe('2026-11-03T10:40:00Z');
  // report-later loses the Small run's window, so the plan record is the earliest readable run.
  const later = await home(dbWith(fixture('report-full'), fixture('report-later')));
  expect(later.coverageFrom).toBe('2026-11-08T09:30:00Z');
});

test("weekSums matches the fixture's totals.weeks", () => {
  // Every export fixture but report-shape, a deliberate shape failure.
  for (const name of reportFixtures().filter((n) => n !== 'report-shape')) {
    const loaded = loadReport(fixture(name));
    if (!loaded.ok) throw new Error(`fixture ${name} does not load`);
    const sums = weekSums(loaded.report.runs, [], loaded.report.accounts ?? []);
    const weeks = loaded.report.totals.weeks ?? [];
    expect(weeks.length).toBeGreaterThan(0);
    expect(sums.size).toBe(weeks.length);
    for (const week of weeks) {
      const sum = sums.get(week.week!);
      expect(sum?.runs).toEqual({ small: week.runs?.small ?? 0, full: week.runs?.full ?? 0, plan: week.runs?.plan ?? 0 });
      if (week.cost == null) expect(sum?.cost).toBeNull();
      else expect(sum?.cost).toBeCloseTo(week.cost, 10);
      // Called with runs only, as check:real does, the estimates are the runs' alone, as the reporter's: each account's
      // sums in the export's order (a row with no pct_by_account read as the null account, as unitPcts reads a unit).
      expect(sum?.estimates.notEstimated).toBe(week.pct_unknown ?? 0);
      const parts = unitPcts(week);
      expect(sum?.estimates.byAccount.map((part) => part.account)).toEqual(parts.map((p) => p.account));
      parts.forEach((theirs, i) => {
        const mine = sum!.estimates.byAccount[i];
        for (const [value, want] of [[mine.all, theirs.all], [mine.fable, theirs.fable]] as const) {
          if (want == null) expect(value).toBeNull();
          else expect(value).toBeCloseTo(want, 10);
        }
      });
    }
  }
});

test('a week with sessions and no runs has its estimates and no minutes', () => {
  const session = { file: 'a.jsonl', start: '2026-11-15T09:00:00Z', all_pct: 0.2, fable_pct: 0.1 };
  const row = weekSums([], [session], []).get('2026-11-15');
  expect(row?.estimates).toEqual({ byAccount: [{ account: null, all: 0.2, fable: 0.1 }], notEstimated: 0 });
  expect(row?.minutesPerRun).toBeNull();
  expect(row?.runs).toEqual({ small: 0, full: 0, plan: 0 });
});

describe('usage estimates', () => {
  const thisWeek = (units: any[], time: (u: any) => string | undefined) =>
    units.filter((u) => time(u) && weekOf(parseTime(time(u)!)) === '2026-11-08');

  test("this week's estimates count its runs and its sessions", async () => {
    const raw = fixture('report-work');
    const body = await home(dbWith(raw));
    const runs = thisWeek(raw.runs, (r) => r.record?.date);
    const sessions = thisWeek(raw.sessions, (s) => s.start);
    expect(sessions.length).toBeGreaterThan(0);
    expect(body.thisWeek.estimates).toEqual(estimateSum([...runs, ...sessions], raw.accounts));
  });

  test("usage per run is the week's runs' known sum over the runs that have one", async () => {
    const raw = fixture('report-full');
    const body = await home(dbWith(raw));
    const runs = thisWeek(raw.runs, (r) => r.record?.date);
    const known = (key: 'all_pct' | 'fable_pct') => runs.filter((r) => r[key] != null);
    expect(known('all_pct').length).toBeLessThan(runs.length);
    const sum = (key: 'all_pct' | 'fable_pct') => known(key).reduce((n, r) => n + r[key], 0);
    expect(body.thisWeek.perRun).toHaveLength(1);
    expect(body.thisWeek.perRun[0].account).toBe(raw.accounts[0].key);
    expect(body.thisWeek.perRun[0].all).toBeCloseTo(sum('all_pct') / known('all_pct').length, 10);
    expect(body.thisWeek.perRun[0].fable).toBeCloseTo(sum('fable_pct') / known('fable_pct').length, 10);
  });

  test("perRun sums each account over the week's runs with a known value on it", async () => {
    const raw = fixture('report-work');
    const body = await home(dbWith(raw));
    const runs = thisWeek(raw.runs, (r) => r.record?.date);
    // The week holds both accounts.
    expect(body.thisWeek.perRun.map((part) => part.account)).toEqual(raw.accounts.map((a: any) => a.key));
    for (const part of body.thisWeek.perRun) {
      const on = runs.flatMap((r) => (r.pct_by_account ?? []).filter((p: any) => p.account === part.account));
      const mean = (key: 'all_pct' | 'fable_pct') => {
        const values = on.map((p: any) => p[key]).filter((v: any) => v != null);
        return values.length === 0 ? null : values.reduce((n: number, v: number) => n + v, 0) / values.length;
      };
      expect(part.all).toBeCloseTo(mean('all_pct')!, 10);
      if (mean('fable_pct') === null) expect(part.fable).toBeNull();
      else expect(part.fable).toBeCloseTo(mean('fable_pct')!, 10);
    }
    // Juniper has no Fable limit, so no Fable value per run.
    expect(body.thisWeek.perRun[1].fable).toBeNull();
    // A week with no known estimate has none per run.
    expect(body.lastWeek.perRun).toEqual([]);
  });

  test('a feed run carries its estimates per account, each account named in the response', async () => {
    const db = dbWith(fixture('report-work'));
    setSeenAt(db, new Date(0));
    const body = await home(db);
    const runs = body.feed.filter((i) => i.type === 'run');
    const byKey = new Map(listUnits(db, 'run').map((u) => [u.key, unitPcts(u.merged)]));
    for (const item of runs) expect(item.pcts).toEqual(byKey.get(item.runKey!));
    expect(runs.find((i) => i.runKey === '97d6367dec7d9739')?.pcts).toHaveLength(2);
    const named = new Set(body.accounts.map((a) => a.key));
    for (const item of runs) for (const part of item.pcts) expect(named.has(part.account)).toBe(true);
  });

  test('the charts have one estimate per week', async () => {
    const { charts } = await home(dbWith(fixture('report-work')));
    expect(charts.estimates).toHaveLength(charts.weeks.length);
    expect(charts.estimates.at(-1)!.byAccount.map((part) => part.all)).not.toContain(null);
  });
});

test('a run date with no zone is UTC, so Sunday 07:00 starts its week', () => {
  expect([...weekSums([{ record: { date: '2026-11-08T07:00:00' } }], [], []).keys()]).toEqual(['2026-11-08']);
});

test('no response field holds a slash-containing project or a transcript path', async () => {
  // report-later keeps report-full's warned session, so its warning stays current.
  const later = fixture('report-later');
  later.sessions.push(fixture('report-full').sessions[1]);
  const db = dbWith(fixture('report-full'), later);
  // Everything ever seen goes to the feed, the session warning included.
  setSeenAt(db, new Date(0));
  const response = await home(db);
  expect(response.feed.some((item) => item.sessionId !== null)).toBe(true);
  const text = JSON.stringify(response);
  const projects = new Set<string>();
  for (const name of ['report-full', 'report-later']) {
    for (const run of fixture(name).runs) if (run.record?.project) projects.add(run.record.project);
  }
  expect(projects.size).toBeGreaterThan(0);
  for (const project of projects) expect(text).not.toContain(project);
  expect(text).not.toContain('.jsonl');
});
