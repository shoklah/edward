import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { loadReport, projectRoot, SCORED_KINDS, type SessionEntry, type StepRow, type StepsResponse } from '@cwd/shared';
import { fixture } from '../../shared/test/fixture.ts';
import { createApp } from '../src/app.ts';
import { openDb, type Db } from '../src/db/open.ts';
import { importReport } from '../src/db/import.ts';
import { listUnits, setShowing } from '../src/db/read.ts';
import { projectKey } from '../src/keys.ts';
import { forbiddenStrings, leaks } from '../src/views/scope.ts';
import { storedSessionRoots } from '../src/views/runs.ts';
import { cr6Of, ruleSums, stepSums, unitSums } from '../src/views/steps.ts';

const PORT = 4317;
const NOW = new Date('2026-11-12T12:00:00Z');

let dir: string;
let db: Db;

/** A fresh database in the test's folder, holding the named fixture's import, changed first by `change`. */
function dbWith(name: string, change: (raw: any) => void = () => {}): Db {
  const fresh = openDb(join(dir, name, 'dashboard.sqlite'));
  const raw = fixture(name);
  change(raw);
  const loaded = loadReport(JSON.parse(JSON.stringify(raw)));
  if (!loaded.ok) throw new Error(`${name} does not load`);
  importReport(fresh, loaded.report, { runs: raw.runs, sessions: raw.sessions, totals: raw.totals }, NOW);
  return fresh;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cwd steps '));
  db = dbWith('report-v5');
});

afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

async function steps(query = ''): Promise<StepsResponse> {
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
  const res = await app.request(`/api/steps${query}`, { headers: { Host: `localhost:${PORT}` } });
  expect(res.status).toBe(200);
  return res.json();
}

const board = fixture('report-v5').totals.scoreboard;
const NO_TOKENS = { input: 0, output: 0, cache_read: 0, cache_write: 0 };

/** A step row as the reporter's scoreboard row for its kind reads, with the static page's outcome columns. */
function scoreRow(kind: string) {
  const row = board[kind];
  const out = (key: string) => row.outcomes[key] ?? 0;
  return {
    step: kind,
    ran: row.ran,
    found: row.found,
    counts: row.counts,
    fixedOrApplied: out('fixed') + out('applied'),
    declined: out('declined'),
    deferred: out('deferred'),
    openOrToOwner: out('open') + out('to_owner'),
  };
}

function expectScoreboard(rows: StepsResponse['steps']): void {
  expect(rows.map((r) => r.step)).toEqual([...SCORED_KINDS]);
  for (const row of rows) {
    const { cost, tokens, ...rest } = row;
    expect(rest).toEqual(scoreRow(row.step));
    // Costs to the cent: the reporter's are float sums.
    // The reporter writes 0.0 and zeros where no dispatched model has a price or no dispatch carries models, and the
    // dashboard null.
    if (row.step === 'simplify') {
      expect(cost).toBeNull();
      expect(tokens).toBeNull();
    } else {
      expect(cost ?? 0).toBeCloseTo(board[row.step].cost, 2);
      expect(tokens ?? NO_TOKENS).toEqual(board[row.step].tokens);
    }
  }
}

const rules = {
  failingTest: board.failing_test,
  fixRoundCap: board.fix_round_cap,
  stopRule: board.stop_rule.stops,
  offers: fixture('report-v5').totals.offers,
};

test("stepSums over every stored run equals the reporter's scoreboard, per step kind", () => {
  expectScoreboard(stepSums(listUnits(db, 'run').map((unit) => unit.merged)));
});

test("a step kind's tokens are null until a dispatch carries models, and its cost until one has a price", () => {
  const unpriced = { kind: 'plan_simplify', models: { a: { input: 10, cost: null } } };
  const priced = { kind: 'plan_simplify', models: { b: { input: 5, cost: 1.25 } } };
  const planSimplify = (rows: StepRow[]) => rows.find((r) => r.step === 'plan_simplify')!;
  expect(planSimplify(stepSums([{ schema: 2, dispatches: [unpriced] }]))).toMatchObject({
    cost: null,
    tokens: { ...NO_TOKENS, input: 10 },
  });
  const rows = stepSums([{ schema: 2, dispatches: [unpriced, priced] }]);
  expect(planSimplify(rows)).toMatchObject({ cost: 1.25, tokens: { input: 15 } });
  for (const r of rows) {
    if (r.step === 'plan_simplify') continue;
    expect(r).toMatchObject({ cost: null, tokens: null });
  }
  const simplify = stepSums([{ schema: 2, dispatches: [{ kind: 'simplify', models: { a: { input: 3, cost: 1 } } }] }]);
  expect(simplify.find((r) => r.step === 'simplify')).toMatchObject({ tokens: null, cost: null });
  // A dispatch without models leaves its kind's tokens unknown; an empty models map makes them known zeros.
  const bare = stepSums([{ schema: 2, dispatches: [{ kind: 'plan_review' }, { kind: 'task_review', models: {} }] }]);
  expect(bare.find((r) => r.step === 'plan_review')!.tokens).toBeNull();
  expect(bare.find((r) => r.step === 'task_review')!.tokens).toEqual(NO_TOKENS);
});

test("a final review pair's second half adds no tokens or cost, as the reporter's scoreboard skips it", () => {
  const models = { a: { input: 7, cost: 2 } };
  const rows = stepSums([{ schema: 2, dispatches: [{ kind: 'final_review', models, pair: true }] }]);
  expect(rows.find((r) => r.step === 'final_review')).toMatchObject({ tokens: null, cost: null });
});

test("ruleSums over every stored run equals the scoreboard's rules and the offers' totals", () => {
  expect(ruleSums(listUnits(db, 'run').map((unit) => unit.merged))).toEqual(rules);
});

test("over a 52-week period, the steps and rules are the reporter's", async () => {
  const body = await steps('?weeks=52');
  expectScoreboard(body.steps);
  expect(body.rules).toMatchObject(rules);
});

const V6 = fixture('report-v6').totals;
const LANTERN = '/Users/example/Work/lantern-notes';
const TIDEPOOL = '/Users/example/Work/tidepool-api';

test("unitSums over every unit of report-v6 equals the reporter's dispatch guard, startup and advisor", () => {
  db.$client.close();
  db = dbWith('report-v6');
  const runs = listUnits(db, 'run').map((unit) => unit.merged);
  const sessions = listUnits(db, 'session').map((unit) => unit.merged);
  const sums = unitSums(runs, sessions, cr6Of(runs, sessions));
  expect(sums.dispatchGuard).toEqual(V6.scoreboard.dispatch_guard);
  expect(sums.startup).toEqual(V6.scoreboard.startup);
  const { cost, share, ...rest } = sums.advisor!;
  const totals = V6.advisor;
  expect(rest).toEqual({
    calls: totals.calls,
    tokens: totals.tokens,
    byRole: totals.by_role,
    failed: totals.failed,
    notes: totals.notes,
    changed: totals.changed,
    missing: totals.missing,
  });
  expect({ calls: rest.calls, notes: rest.notes, changed: rest.changed }).toEqual({
    calls: V6.scoreboard.advisor.calls,
    notes: V6.scoreboard.advisor.notes,
    changed: V6.scoreboard.advisor.changed,
  });
  // Cost to the cent and share to 0.01 points: the reporter's are float sums.
  expect(cost).toBeCloseTo(totals.cost, 2);
  expect(cost).toBeCloseTo(V6.scoreboard.advisor.cost, 2);
  expect(share).toBeCloseTo(V6.scoreboard.advisor.share, 2);
});

test('the share is 0 when the advisor and Fable dollars are both 0', () => {
  const advisor = { calls: 0, cost: 0, tokens: {}, by_role: {}, failed: {}, weeks: [] };
  const sessions = [{ file: 'a', refusals: {}, startup: true, advisor }];
  expect(unitSums([], sessions, cr6Of([], sessions)).advisor?.share).toBe(0);
});

test("a stored advisor from before CR6, with no by_role, is not summed beside CR6's", () => {
  const advisor = { calls: 2, cost: 1, tokens: { input: 10 }, by_role: { 'task-reviewer': { calls: 2 } }, weeks: [] };
  // A pre-CR6 advisor still stored on another unit: its calls, cost, tokens, failed codes and Fable are left out.
  const old = { calls: 5, cost: 3, tokens: { input: 40 }, failed: { overloaded: 1 }, weeks: [{ fable: 9 }] };
  const sessions = [
    { file: 'a', refusals: {}, startup: true, advisor },
    { file: 'b', refusals: {}, startup: true, advisor: old },
  ];
  const sums = unitSums([], sessions as SessionEntry[], cr6Of([], sessions as SessionEntry[])).advisor!;
  expect(sums).toMatchObject({ calls: 2, cost: 1, failed: {}, share: 100 });
  expect(sums.tokens.input).toBe(10);
  // Its calls then equal its roles' sum, as the Models page shows them.
  expect(Object.values(sums.byRole).reduce((n, role) => n + role.calls, 0)).toBe(sums.calls);
});

test('on an export from before CR6, the dispatch guard, startup and advisor are null, never partial sums', () => {
  db.$client.close();
  db = dbWith('report-full');
  const runs = listUnits(db, 'run').map((unit) => unit.merged);
  const sessions = listUnits(db, 'session').map((unit) => unit.merged);
  const sums = unitSums(runs, sessions, cr6Of(runs, sessions));
  expect(sums).toEqual({ dispatchGuard: null, startup: null, advisor: null });
});

test("the Steps page's rules sum the period's runs, by finish, and sessions, by start", async () => {
  db.$client.close();
  db = dbWith('report-v6');
  const { rules } = await steps('?weeks=52');
  expect(rules.dispatchGuard).toEqual({ no_model: 2, no_simplify: 1 });
  // The session with no start is in no period.
  expect(rules.startup).toEqual({ with: 1, without: 3 });
  expect(rules.advisor).toMatchObject({ calls: 10, notes: 10, changed: 4 });
  expect(rules.advisor?.cost).toBeCloseTo(0.78, 2);
  expect(rules.advisor?.share).toBeCloseTo(V6.scoreboard.advisor.share, 2);
  expect(Object.keys(rules.advisor!).sort()).toEqual(['calls', 'changed', 'cost', 'notes', 'share']);
  // This week leaves out the Scratch session of Nov 5.
  expect((await steps('?weeks=1')).rules.startup).toEqual({ with: 1, without: 2 });
});

test('a project filter keeps the sessions whose root has its key', async () => {
  db.$client.close();
  db = dbWith('report-v6');
  // tidepool-api: the webhooks run's no_simplify and its advisor's 3 calls, the Nov 9 session's no_model and 1 call.
  const tidepool = (await steps(`?project=${projectKey(TIDEPOOL)}`)).rules;
  expect(tidepool.dispatchGuard).toEqual({ no_model: 1, no_simplify: 1 });
  expect(tidepool.startup).toEqual({ with: 0, without: 1 });
  expect(tidepool.advisor?.calls).toBe(4);
  // lantern-notes: its worktree's session folds into it.
  expect((await steps(`?project=${projectKey(LANTERN)}`)).rules.startup).toEqual({ with: 1, without: 1 });
});

test("a session-only root has no key, so its root's key as a project filter keeps no session", async () => {
  db.$client.close();
  db = dbWith('report-v6');
  const scratch = (await steps(`?weeks=52&project=${projectKey('/Users/example/Scratch/lantern')}`)).rules;
  expect(scratch.startup).toEqual({ with: 0, without: 0 });
});

test('a path filter leaves the sessions out', async () => {
  db.$client.close();
  db = dbWith('report-v6');
  // The full runs' advisors and refusals only: 5 and 3 calls and the webhooks runs' refusals, not the Nov 9 session's.
  const full = (await steps('?path=full')).rules;
  expect(full.advisor?.calls).toBe(8);
  expect(full.dispatchGuard).toEqual({ no_model: 1, no_simplify: 1 });
  // A session has no path.
  expect(full.startup).toBeNull();
});

test('whether the export is CR6 is decided over every stored unit: a CR6 period with no units sums to zeros', async () => {
  db.$client.close();
  db = dbWith('report-v6');
  // A project key no unit has: no run and no session, so every figure is 0, as the Steps page's Empty story shows.
  const { rules } = await steps('?project=0000000000000000');
  expect({ dispatchGuard: rules.dispatchGuard, startup: rules.startup, advisor: rules.advisor }).toEqual({
    dispatchGuard: {},
    startup: { with: 0, without: 0 },
    advisor: { calls: 0, notes: 0, changed: 0, cost: 0, share: 0 },
  });
});

test('on an export from before CR6 the period sums are null too, whatever the filters', async () => {
  db.$client.close();
  db = dbWith('report-full');
  for (const query of ['?weeks=52', '?weeks=52&path=full']) {
    const { rules } = await steps(query);
    expect({ dispatchGuard: rules.dispatchGuard, startup: rules.startup, advisor: rules.advisor }).toEqual({
      dispatchGuard: null,
      startup: null,
      advisor: null,
    });
  }
});

test('the period and path filters choose the runs summed', async () => {
  const final = (body: StepsResponse) => body.steps.find((r) => r.step === 'final_review')!.ran;
  // The default 4 weeks leave out the schema 1 run of Oct 6, whose final review the reporter adds from its totals.
  expect(final(await steps())).toBe(board.final_review.ran - 1);
  // The plan record has only plan steps.
  const plan = await steps('?weeks=52&path=plan');
  expect(plan.steps.filter((r) => r.ran > 0).map((r) => r.step)).toEqual(['plan_simplify', 'plan_review']);
  expect(plan.rules.failingTest).toEqual({ passed: 0, failed: 0, no_tests: 0, couldnt_run: 0, exempt: 0 });
});

test("ruleSums counts only the reporter's five failing-test results", () => {
  const runs = [{ record: { failing_test: [{ result: 'passed' }, { result: 'flaky' }, { result: null }] } }];
  expect(ruleSums(runs).failingTest).toEqual({ passed: 1, failed: 0, no_tests: 0, couldnt_run: 0, exempt: 0 });
});

test('with showing on, the response holds no hidden project text and no session ID', async () => {
  setShowing(db, [projectKey('/Users/example/Work/lantern-notes')]);
  const body = await steps('?weeks=52');
  // Sums still count every project.
  expectScoreboard(body.steps);
  const hidden = ['/Users/example', 'tidepool-api', 'fix/retry-backoff', 'feature/rate-limits', 'feature/webhooks'];
  expect(leaks(body, [...hidden, '7d1e4b90-3c2a-4f6e-8b5d-1a9c0e2f6b47'], [])).toEqual([]);
});

test("with showing on, an offered skill named after a hidden project is masked, and the offers still count it", async () => {
  db.$client.close();
  db = dbWith('report-v6', (raw) => {
    // A project-local skill named after the hidden tidepool-api, offered in its webhooks run.
    raw.runs[5].offers[1].skill = 'tidepool-api-release';
  });
  const strings = v6Strings(LANTERN);
  expect(strings.forbidden).toContain('tidepool-api');
  setShowing(db, [projectKey(LANTERN)]);
  const body = await steps('?weeks=52');
  expect(body.rules.offers['another project-release']).toMatchObject({ offered: 1, skipped: 1 });
  expect(leaks(body, [...strings.forbidden, '/Users/example'], strings.shown)).toEqual([]);
  // The session-only root is hidden too.
  expect(strings.forbidden).toEqual(expect.arrayContaining(['/Users/example/Scratch/lantern', 'lantern']));
});

test('with showing on, a refusal key named after a hidden project is masked, and the refusals still count it', async () => {
  db.$client.close();
  db = dbWith('report-v6', (raw) => {
    raw.sessions[3].refusals = { 'tidepool-api-guard': 1 };
  });
  setShowing(db, [projectKey(LANTERN)]);
  const body = await steps('?weeks=52');
  expect(body.rules.dispatchGuard?.['another project-guard']).toBe(1);
  expect(leaks(body, [...v6Strings(LANTERN).forbidden, '/Users/example'], v6Strings(LANTERN).shown)).toEqual([]);
});

/** What a showing-mode response over report-v6, stored in `db`, may not hold with `shown` picked: its runs' and
 * sessions' hidden roots, folder names and branches, and every session ID. */
function v6Strings(shown: string): { forbidden: string[]; shown: string[] } {
  const raw = fixture('report-v6');
  const branches = new Map<string, string[]>();
  for (const run of raw.runs) {
    const root = projectRoot(run.record.project);
    branches.set(root, [...(branches.get(root) ?? []), run.record.branch]);
  }
  const ids = [...new Set(JSON.stringify(raw).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g))];
  return forbiddenStrings([...branches.keys()], branches, [shown], ids, storedSessionRoots(listUnits(db, 'session')));
}

test('the fix round cap counts no run for a round 3 implement step, as the reporter', () => {
  const implement = { step: 'implement' as const, task: 1, round: 3 };
  expect(ruleSums([{ schema: 10, steps: [implement] }]).fixRoundCap.runs).toBe(0);
  expect(ruleSums([{ schema: 10, steps: [implement, { step: 'fix_check', round: 3 }] }]).fixRoundCap.runs).toBe(1);
});
