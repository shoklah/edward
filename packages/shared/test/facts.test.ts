import { describe, expect, test } from 'vitest';
import { estimateSum, modelsCost, runFacts, splitFindings, splitSessionId, unitPcts } from '../src/facts.ts';
import { loadReport } from '../src/load.ts';
import type { Report, ReportAccount, RunEntry } from '../src/report.ts';
import { fixture } from './fixture.ts';

function report(): Report {
  const result = loadReport(fixture('report-full'));
  if (!result.ok) throw new Error('the full fixture does not load');
  return result.report;
}

function run(path: string, schema = 2): RunEntry {
  const found = report().runs.findLast((r) => r.record?.path === path && r.schema === schema);
  if (!found) throw new Error(`no ${path} run with schema ${schema} in the fixture`);
  return found;
}

describe('runFacts', () => {
  test('project is the last path segment', () => {
    const facts = runFacts(run('full'));
    expect(facts.project).toBe('lantern-notes');
    expect(facts.project).not.toContain('/');
  });

  test('cost sums the priced models', () => {
    expect(runFacts(run('full')).cost).toBeCloseTo(9.52 + 4.275, 10);
  });

  test('cost is null with no models', () => {
    const noWindow = report().runs.find((r) => r.record?.branch === 'fix/retry-backoff')!;
    expect(runFacts(noWindow).cost).toBeNull();
  });

  test('cost is null when no model is priced', () => {
    expect(runFacts(run('plan')).cost).toBeNull();
  });

  test("an entry with no pct_by_account reads its usage estimates as the null account, unknown as null", () => {
    expect(runFacts({ ...run('full'), pct_by_account: null, all_pct: 2.25, fable_pct: null }).pcts).toEqual([{ account: null, all: 2.25, fable: null }]);
  });

  test('stops comes from the record', () => {
    const full = run('full');
    expect(runFacts({ ...full, record: { ...full.record, stops: 2 } }).stops).toBe(2);
    expect(runFacts({ ...full, record: { ...full.record, stops: undefined } }).stops).toBeNull();
  });

  test('findings split by outcome', () => {
    expect(runFacts(run('full')).findings).toEqual({ total: 12, actedOn: 5, notActedOn: 5, open: 1 });
  });

  test('a schema 1 run is before steps', () => {
    expect(runFacts(run('full', 1)).beforeSteps).toBe(true);
    expect(runFacts(run('full')).beforeSteps).toBe(false);
  });

  test('waves counts the run\'s waves', () => {
    expect(runFacts(run('full')).waves).toBe(2);
    expect(runFacts(run('small')).waves).toBe(0);
  });

  test("warnings counts the run's distinct warning texts, as the stored warnings do", () => {
    const full = run('full');
    const [w] = full.warns!;
    expect(runFacts({ ...full, warns: [w, w, `${w} again`] }).warnings).toBe(2);
    expect(runFacts({ ...full, warns: null }).warnings).toBe(0);
  });

  test('the record and the entry give the rest', () => {
    const full = run('full');
    expect(runFacts(full)).toMatchObject({
      branch: 'feature/offline-sync',
      path: 'full',
      stage: '2',
      startedAt: '2026-11-10T09:05:00Z',
      finishedAt: '2026-11-10T16:45:00Z',
      minutes: 460,
      warnings: 1,
      tasks: 4,
    });
  });
});

describe('splitFindings', () => {
  // The full run's F6, a finding with no outcome.
  const f6 = () => run('full').steps!.flatMap((s) => s.findings ?? []).find((f) => f.id === 'F6')!;

  test('a finding with no outcome counts in total only', () => {
    expect(f6().outcome ?? null).toBeNull();
    expect(splitFindings([{ findings: [f6()] }])).toEqual({ total: 1, actedOn: 0, notActedOn: 0, open: 0 });
  });

  test("a plan pair's not-built finding is closed, not acted on", () => {
    expect(splitFindings([{ findings: [{ ...f6(), outcome: 'not_built' }] }])).toEqual({ total: 1, actedOn: 0, notActedOn: 1, open: 0 });
  });
});

describe('splitSessionId', () => {
  test('splitSessionId takes the session out of a warning', () => {
    const [warning] = report().sessions[1].warns!;
    expect(splitSessionId(warning)).toEqual({
      text: 'WARN: session {session}: startup guidelines missing',
      sessionId: '0f3c9a2e-5b7d-4c1e-9a8f-2d6b4e1c7a35',
    });
  });

  test('splitSessionId leaves a run warning alone', () => {
    const [warning] = run('full').warns!;
    expect(splitSessionId(warning)).toEqual({ text: warning, sessionId: null });
  });
});

describe('modelsCost', () => {
  test("sums a models map's priced costs, null with none priced or no map", () => {
    const tokens = { input: 1, output: 1, cache_read: 0, cache_write: 0 };
    expect(modelsCost({ a: { ...tokens, cost: 0.24 }, b: { ...tokens, cost: null }, c: { ...tokens, cost: 1 } })).toBeCloseTo(1.24);
    expect(modelsCost({ a: { ...tokens, cost: null } })).toBeNull();
    expect(modelsCost({})).toBeNull();
    expect(modelsCost({ a: { ...tokens, cost: 0 } })).toBe(0);
    expect(modelsCost(null)).toBeNull();
  });
});

const account = (key: string, fable_limit: boolean | null): ReportAccount => ({
  key,
  label: key,
  plan: null,
  fable_limit,
  first: null,
  last: null,
});
const part = (account: string | null, all_pct: number | null, fable_pct: number | null) => ({
  pct_by_account: [{ account, all_pct, fable_pct }],
});

describe('estimateSum', () => {
  test('is unknown with no units', () => {
    expect(estimateSum([], [])).toEqual({ byAccount: [], notEstimated: 0 });
  });

  test('sums the known values and counts the units with either estimate unknown', () => {
    expect(estimateSum([{ all_pct: 1.5, fable_pct: 0 }, { all_pct: null, fable_pct: 0.5 }, {}], [])).toEqual({
      byAccount: [{ account: null, all: 1.5, fable: 0.5 }],
      notEstimated: 2,
    });
  });

  test('sums each account apart', () => {
    const sum = estimateSum([part('a1', 1, 0.5), part('a2', 4, 2), part('a1', 2, 0.25)], [account('a1', true), account('a2', true)]);
    expect(sum.byAccount).toEqual([
      { account: 'a1', all: 3, fable: 0.75 },
      { account: 'a2', all: 4, fable: 2 },
    ]);
  });

  test('orders the accounts by the stored list, an unlisted key after, null last', () => {
    const sum = estimateSum([part(null, 1, 1), part('x', 1, 1), part('a2', 1, 1), part('a1', 1, 1)], [account('a1', true), account('a2', true)]);
    expect(sum.byAccount.map((p) => p.account)).toEqual(['a1', 'a2', 'x', null]);
  });

  test('a null Fable on a fable_limit false account is not "not estimated"', () => {
    const accounts = [account('kestrel', true), account('juniper', false)];
    expect(estimateSum([part('juniper', 1, null)], accounts).notEstimated).toBe(0);
    expect(estimateSum([part('kestrel', 1, null)], accounts).notEstimated).toBe(1);
    expect(estimateSum([part(null, 1, null)], accounts).notEstimated).toBe(1);
    expect(estimateSum([part('juniper', null, null)], accounts).notEstimated).toBe(1);
  });

  test('a unit with an empty list adds nothing, and is not estimated only when one of its plain values is unknown', () => {
    const sum = (all_pct: number | null, fable_pct: number | null) => estimateSum([{ pct_by_account: [], all_pct, fable_pct }], []);
    expect(sum(0, 0)).toEqual({ byAccount: [], notEstimated: 0 });
    expect(sum(null, null)).toEqual({ byAccount: [], notEstimated: 1 });
    expect(sum(null, 0)).toEqual({ byAccount: [], notEstimated: 1 });
    expect(sum(0, null)).toEqual({ byAccount: [], notEstimated: 1 });
  });
});

describe('unitPcts', () => {
  test('reads an older unit as the null account', () => {
    expect(unitPcts({ all_pct: 1.2, fable_pct: 0.4 })).toEqual([{ account: null, all: 1.2, fable: 0.4 }]);
    expect(unitPcts({})).toEqual([{ account: null, all: null, fable: null }]);
  });

  test("reads a unit's own list", () => {
    expect(unitPcts({ pct_by_account: [{ account: 'a1', all_pct: 1, fable_pct: null }], all_pct: 1 })).toEqual([
      { account: 'a1', all: 1, fable: null },
    ]);
  });
});
