import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { loadReport, projectRoot, type SkillsResponse } from '@cwd/shared';
import { fixture } from '../../shared/test/fixture.ts';
import { createApp } from '../src/app.ts';
import { openDb, type Db } from '../src/db/open.ts';
import { importReport } from '../src/db/import.ts';
import { listUnits, setShowing } from '../src/db/read.ts';
import { projectKey } from '../src/keys.ts';
import { forbiddenStrings, leaks } from '../src/views/scope.ts';
import { storedSessionRoots } from '../src/views/runs.ts';
import { skillSums } from '../src/views/skills.ts';

const PORT = 4317;
const NOW = new Date('2026-11-12T12:00:00Z');

// report-v5's projects: every skill load is in the week of 2026-11-08, the session's included.
const LANTERN = '/Users/example/Work/lantern-notes';
const TIDEPOOL = '/Users/example/Work/tidepool-api';

let dir: string;
let db: Db;

/** A fresh database in the test's folder, holding a fixture's import (report-v5 by default), changed first by
 * `change`. */
function dbWith(name: string, change: (raw: any) => void = () => {}, report = 'report-v5'): Db {
  const fresh = openDb(join(dir, name, 'dashboard.sqlite'));
  const raw = fixture(report);
  change(raw);
  const loaded = loadReport(JSON.parse(JSON.stringify(raw)));
  if (!loaded.ok) throw new Error(`${report} does not load`);
  importReport(fresh, loaded.report, { runs: raw.runs, sessions: raw.sessions, totals: raw.totals }, NOW);
  return fresh;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cwd skills '));
  db = dbWith('plain');
});

afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

async function skills(query = ''): Promise<SkillsResponse> {
  const app = createApp({
    db,
    port: PORT,
    requestImport: () => {},
    importing: () => false,
    webDist: null,
    now: () => NOW,
    aliases: {},
    labeller: null,
  });
  const res = await app.request(`/api/skills${query}`, { headers: { Host: `localhost:${PORT}` } });
  expect(res.status).toBe(200);
  return res.json();
}

/** Every stored run's and session's entry. */
const units = () => [...listUnits(db, 'run'), ...listUnits(db, 'session')].map((unit) => unit.merged);

const byName = <T extends { name: string }>(rows: T[]) => new Map(rows.map((row) => [row.name, row]));

test("skillSums over every stored run and session gives the reporter's runs and last load for each skill", () => {
  const totals = fixture('report-v5').totals.skills;
  const rows = skillSums(units());
  expect(rows.map((row) => row.name).sort()).toEqual(Object.keys(totals).sort());
  for (const row of rows) {
    expect({ name: row.name, runs: row.runs, last: row.last }).toEqual({
      name: row.name,
      runs: totals[row.name].runs,
      last: totals[row.name].last,
    });
  }
});

test("skillSums counts a skill's loads by skillOutcomeLabel, and a unit that loads it twice once in runs", () => {
  const rows = byName(skillSums(units()));
  expect(rows.get('subagent-driven-development')?.outcomes).toEqual({ ran: 2, 'record written': 1 });
  expect(rows.get('simplify')?.outcomes).toEqual({ 'found something': 2 });
  expect(rows.get('brainstorming')?.outcomes).toEqual({ 'wrote a file': 1 });

  const twice = skillSums([
    {
      skills: [
        { name: 'simplify', time: '2026-11-10T15:00:00Z', outcome: 'ran' },
        { name: 'simplify', time: '2026-11-10T16:00:00Z', outcome: 'ran' },
      ],
    },
  ]);
  expect(twice).toEqual([{ name: 'simplify', runs: 1, last: '2026-11-10T16:00:00Z', outcomes: { ran: 2 }, missing: 0 }]);
});

test("skillSums over every unit of report-v6 gives the reporter's missing count for each skill", () => {
  db.$client.close();
  db = dbWith('v6', () => {}, 'report-v6');
  const totals = fixture('report-v6').totals.skills;
  const rows = skillSums(units());
  expect(rows.map((row) => row.name).sort()).toEqual(Object.keys(totals).sort());
  for (const row of rows) expect({ name: row.name, missing: row.missing }).toEqual({ name: row.name, missing: totals[row.name].missing });
});

/** A checked skill as the export writes it: every fact null but its name, then `facts`. */
function checked(name: string | null, facts: Record<string, unknown> = {}) {
  return {
    name,
    description: null,
    role: null,
    kind: null,
    source: null,
    version_before: null,
    version_after: null,
    upstream_changed: null,
    decision: null,
    redirect: null,
    overlaps: null,
    conflicts: null,
    lock_updated_at: null,
    ...facts,
  };
}

/** A fresh database in the test's folder `name`, holding `report` with a skills check of `skills`, changed first by
 * `change`. */
function withCheck(name: string, skills: unknown[] | null, change: (raw: any) => void = () => {}, report = 'report-v5'): Db {
  db.$client.close();
  return dbWith(name, (raw) => {
    change(raw);
    raw.skills_check = { last: '2026-11-10T09:20:00Z', due: false, skills };
  }, report);
}

/** The checked skills of a response by name. */
async function checkedSkills(query = '') {
  const rows = (await skills(query)).check?.skills ?? [];
  return new Map(rows.map((skill) => [skill.name, skill]));
}

test('with no skills_check in the last good import, the page has no check', async () => {
  expect(await skills()).toEqual({ check: null });
});

test("each checked skill carries the check's facts and the period's usage", async () => {
  const overlaps = [{ skill: 'grill-me', reason: 'both question a design before approval' }];
  db.$client.close();
  db = dbWith('check', (raw) => {
    raw.skills_check = {
      last: null,
      due: true,
      skills: [
        checked('brainstorming', {
          upstream_changed: true,
          decision: 'held',
          redirect: 'Waits for the plan step.',
          overlaps,
          conflicts: [],
          lock_updated_at: '2026-11-10T09:18:00Z',
        }),
        checked('never-loaded'),
      ],
    };
  });
  const body = await skills();
  expect(body.check?.last).toBeNull();
  expect(body.check?.due).toBe(true);
  const [brainstorming, never] = body.check?.skills ?? [];
  // report-v5's plan run loads brainstorming once, in the week of Nov 8.
  expect(brainstorming).toMatchObject({
    name: 'brainstorming',
    upstreamChanged: true,
    decision: 'held',
    redirect: 'Waits for the plan step.',
    overlaps,
    conflicts: [],
    lockUpdatedAt: '2026-11-10T09:18:00Z',
    runs: 1,
    missing: 0,
    lastLoaded: '2026-11-08T08:12:31.004Z',
  });
  expect(never).toEqual({
    name: 'never-loaded',
    description: null,
    role: null,
    kind: null,
    source: null,
    versionBefore: null,
    versionAfter: null,
    upstreamChanged: null,
    decision: null,
    redirect: null,
    overlaps: null,
    conflicts: null,
    lockUpdatedAt: null,
    runs: 0,
    missing: 0,
    lastLoaded: null,
  });
});

test('the checked skills come by name, a null name last', async () => {
  db = withCheck('order', [checked(null), checked('simplify'), checked('brainstorming'), checked('simplify')]);
  const names = (await skills()).check?.skills?.map((s) => s.name);
  expect(names).toEqual(['brainstorming', 'simplify', 'simplify', null]);
});

test("a nameless checked skill's usage isn't known: runs and missing null, whatever nameless loads exist", async () => {
  db = withCheck('nameless', [checked(null), checked('')], (raw) => {
    // A nameless load and a nameless missing skill, which a nameless checked skill must not join.
    raw.runs[4].skills.push({ name: null, time: '2026-11-10T09:00:00.000Z', outcome: 'ran' });
    raw.runs[6].missing_skills = [''];
  });
  const rows = (await skills()).check?.skills ?? [];
  expect(rows.map(({ name, runs, missing, lastLoaded }) => ({ name, runs, missing, lastLoaded }))).toEqual([
    { name: '', runs: null, missing: null, lastLoaded: null },
    { name: null, runs: null, missing: null, lastLoaded: null },
  ]);
});

test("a check whose skills couldn't be read has skills null, not none", async () => {
  db = withCheck('unread', null);
  expect(await skills()).toEqual({ check: { last: '2026-11-10T09:20:00Z', due: false, skills: null } });
});

test("a load outside the period's weeks doesn't count, and a longer period counts it", async () => {
  db = withCheck('old loads', [checked('subagent-driven-development'), checked('brainstorming')], (raw) => {
    // The session's load and the plan run's brainstorming load, moved to the week of 2026-09-27.
    raw.sessions[0].skills[0].time = '2026-10-01T09:00:00Z';
    raw.runs[3].skills[0].time = '2026-10-01T08:00:00Z';
  });
  const rows = await checkedSkills();
  expect(rows.get('subagent-driven-development')).toMatchObject({ runs: 2, lastLoaded: '2026-11-12T02:41:05.512Z' });
  expect(rows.get('brainstorming')).toMatchObject({ runs: 0, lastLoaded: null });
  const longer = await checkedSkills('?weeks=12');
  expect(longer.get('subagent-driven-development')?.runs).toBe(3);
  expect(longer.get('brainstorming')).toMatchObject({ runs: 1, lastLoaded: '2026-10-01T08:00:00Z' });
});

test("required but missing counts the period's runs by finish and sessions by start", async () => {
  // grill-me, typed and never met in the webhooks run and in the lantern-notes session of Nov 8.
  db = withCheck('v6', [checked('grill-me')], () => {}, 'report-v6');
  expect((await checkedSkills()).get('grill-me')).toMatchObject({ runs: 0, missing: 2, lastLoaded: null });
  // The session, moved to the week of 2026-09-27, is out of the default 4 weeks.
  db = withCheck('v6 old session', [checked('grill-me')], (raw) => {
    raw.sessions[1].start = '2026-10-01T09:00:00Z';
  }, 'report-v6');
  expect((await checkedSkills()).get('grill-me')?.missing).toBe(1);
  expect((await checkedSkills('?weeks=12')).get('grill-me')?.missing).toBe(2);
});

test('missing names and typed triggers go through commandSkill', async () => {
  db = withCheck('command names', [checked('grill-me')], (raw) => {
    raw.runs[6].missing_skills = ['superpowers:grill-me'];
    raw.runs[4].typed = [{ skill: 'superpowers:grill-me', time: '2026-11-10T09:00:00.000Z', met: false }];
  });
  expect((await checkedSkills()).get('grill-me')?.missing).toBe(2);
});

test('a unit loading x:name and name counts once, its last load the later of the two', async () => {
  db = withCheck('x:name times', [checked('brainstorming'), checked('writing-plans')], (raw) => {
    raw.runs[3].skills.push({ name: 'superpowers:brainstorming', time: '2026-11-08T09:30:00.000Z', outcome: 'ran' });
    // The plain name loaded after the x:name one.
    raw.runs[3].skills.push({ name: 'superpowers:writing-plans', time: '2026-11-08T08:00:00.000Z', outcome: 'ran' });
  });
  const rows = await checkedSkills();
  expect(rows.get('brainstorming')).toMatchObject({ runs: 1, lastLoaded: '2026-11-08T09:30:00.000Z' });
  expect(rows.get('writing-plans')).toMatchObject({ runs: 1, lastLoaded: '2026-11-08T08:58:12.660Z' });
});

test('a load recorded as x:name counts under name, a unit once', async () => {
  db = withCheck('x:name once', [checked('brainstorming')], (raw) => {
    raw.runs[4].skills.push(
      { name: 'superpowers:brainstorming', time: '2026-11-10T09:00:00.000Z', outcome: 'ran' },
      { name: 'brainstorming', time: '2026-11-10T09:01:00.000Z', outcome: 'ran' },
    );
  });
  // One more unit than the plan run's one.
  expect((await checkedSkills()).get('brainstorming')?.runs).toBe(2);
});

test('path and project query params are ignored', async () => {
  db = withCheck('filters', [checked('brainstorming'), checked('subagent-driven-development'), checked('grill-me')], () => {}, 'report-v6');
  const plain = await skills('?weeks=4');
  expect(await skills(`?weeks=4&path=full&project=${projectKey(TIDEPOOL)}`)).toEqual(plain);
  expect(await skills(`?weeks=4&path=small&project=${projectKey(LANTERN)}`)).toEqual(plain);
});

/** Showing mode's hidden strings over report-v6's stored runs and sessions, as the leak check reads them. */
function v6Strings() {
  const raw = fixture('report-v6');
  const branches = new Map<string, string[]>();
  for (const run of raw.runs) {
    const root = projectRoot(run.record.project);
    branches.set(root, [...(branches.get(root) ?? []), run.record.branch]);
  }
  const sessionIds = [
    ...new Set(JSON.stringify(raw).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g)),
  ];
  const sessionRoots = storedSessionRoots(listUnits(db, 'session'));
  return forbiddenStrings([...branches.keys()], branches, [LANTERN], sessionIds, sessionRoots);
}

test('with showing on, the usage counts every project', async () => {
  const names = ['brainstorming', 'subagent-driven-development', 'simplify', 'graphify', 'grill-me', 'using-git-worktrees'];
  db = withCheck('showing usage', names.map((name) => checked(name)), () => {}, 'report-v6');
  const usage = async () =>
    [...(await checkedSkills('?weeks=52')).values()].map(({ name, runs, missing }) => ({ name, runs, missing }));
  const off = await usage();
  setShowing(db, [projectKey(LANTERN)]);
  expect(await usage()).toEqual(off);
  // The hidden tidepool-api's webhooks run counts.
  expect(off.find((row) => row.name === 'graphify')?.runs).toBe(1);
});

test("with showing on, the check's texts are masked and hold no hidden project's name", async () => {
  db = withCheck(
    'showing texts',
    [
      checked('tidepool-api-release', {
        description: 'Releases tidepool-api from feature/webhooks.',
        role: 'Ships tidepool-api.',
        source: 'example/tidepool-api-skills',
        redirect: 'Waits for tidepool-api.',
        overlaps: [{ skill: 'lantern-checklist', reason: 'both check the lantern folder' }],
        conflicts: [{ skill: 'tidepool-api-deploy', reason: 'both ship tidepool-api' }],
      }),
    ],
    (raw) => {
      // A project-local skill named after the hidden tidepool-api, loaded by its webhooks run.
      raw.runs[5].skills[1].name = 'tidepool-api-release';
    },
    'report-v6',
  );
  const strings = v6Strings();
  expect(strings.forbidden).toEqual(expect.arrayContaining(['feature/webhooks', 'tidepool-api', 'lantern']));
  setShowing(db, [projectKey(LANTERN)]);
  const body = await skills('?weeks=52');
  expect(body.check?.skills?.[0]).toMatchObject({
    name: 'another project-release',
    runs: 1,
    lastLoaded: '2026-11-12T02:43:30.880Z',
  });
  expect(leaks(body, [...strings.forbidden, '/Users/example'], strings.shown)).toEqual([]);
});
