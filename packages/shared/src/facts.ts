import { accountOrder } from './projects.ts';
import {
  toPath,
  type Outcome,
  type Path,
  type PctPart,
  type ReportAccount,
  type RunEntry,
  type SessionEntry,
  type Step,
} from './report.ts';

export type FindingSplit = { total: number; actedOn: number; notActedOn: number; open: number };

export type RunFacts = {
  key: string;
  projectKey: string;
  project: string;
  branch: string | null;
  headline: string | null;
  path: Path | null;
  stage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  minutes: number | null;
  cost: number | null;
  pcts: AccountPct[];
  findings: FindingSplit;
  warnings: number;
  stops: number | null;
  tasks: number | null;
  waves: number;
  beforeSteps: boolean;
};

/** Each outcome's group (`none`: no outcome): acted on, closed with no action or left for later; in the run graph's chip
 * order. Closed with no action is narrower than `splitFindings`' not acted on, which holds deferred and to_owner too. */
export const OUTCOME_GROUPS: Record<Outcome | 'none', 'acted_on' | 'no_action' | 'left_for_later'> = {
  fixed: 'acted_on',
  applied: 'acted_on',
  deferred: 'left_for_later',
  to_owner: 'left_for_later',
  open: 'left_for_later',
  declined: 'no_action',
  ruled: 'no_action',
  not_built: 'no_action',
  none: 'left_for_later',
};

/** A kit's own step: its review, or a re-check that carries the kit. */
export function isKitStep(step: Pick<Step, 'step' | 'kit'>): boolean {
  return step.step === 'kit_review' || step.kit != null;
}

// A session ID, and a session transcript's file name, as the reporter writes it in a session warning.
export const SESSION_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
export const SESSION_FILE = new RegExp(`(${SESSION_ID.source})\\.jsonl`, 'i');

/** Every finding of every step: acted on by its outcome's group, open = open, not acted on = any other outcome; a
 * finding with no outcome counts in total only. */
export function splitFindings(steps: Step[]): FindingSplit {
  const split = { total: 0, actedOn: 0, notActedOn: 0, open: 0 };
  for (const finding of steps.flatMap((step) => step.findings ?? [])) {
    split.total += 1;
    const outcome = finding.outcome;
    if (!outcome) continue;
    if (outcome === 'open') split.open += 1;
    else if (OUTCOME_GROUPS[outcome] === 'acted_on') split.actedOn += 1;
    else split.notActedOn += 1;
  }
  return split;
}

/** A warning's text with its first `<uuid>.jsonl` written `{session}`, and that UUID; the text as is when it has none. */
export function splitSessionId(text: string): { text: string; sessionId: string | null } {
  const match = SESSION_FILE.exec(text);
  if (!match) return { text, sessionId: null };
  return { text: text.replace(match[0], '{session}'), sessionId: match[1] };
}

/** A run's findings, every one; null for a record from before steps, which has no findings to count. */
export function foundFindings(run: Pick<RunFacts, 'findings' | 'beforeSteps'>): number | null {
  return run.beforeSteps ? null : run.findings.total;
}

/** A run's closed findings: acted on + not acted on, the findings with an outcome other than open; null for a record
 * from before steps, which has no findings to count. */
export function closedFindings(run: Pick<RunFacts, 'findings' | 'beforeSteps'>): number | null {
  return run.beforeSteps ? null : run.findings.actedOn + run.findings.notActedOn;
}

// A sum of known values: null until one is known.
export const addKnown = (sum: number | null, value: number | null | undefined) => (value == null ? sum : (sum ?? 0) + value);

/** A unit's `models` map's cost: null with no map or no priced entry, otherwise the sum of its entries' non-null
 * cost. */
export function modelsCost(models: RunEntry['models']): number | null {
  return models ? Object.values(models).reduce<number | null>((sum, m) => addKnown(sum, m.cost), null) : null;
}

/** A unit's or a total's usage estimates on one account (null: no account known), each limit null when not known. */
export type AccountPct = { account: string | null; all: number | null; fable: number | null };

type EstimatedUnit = { pct_by_account?: PctPart[] | null; all_pct?: number | null; fable_pct?: number | null };

/** A unit's estimates per account: its `pct_by_account`, or, for a unit from before accounts, one entry of the null
 * account with its plain values. */
export function unitPcts(unit: EstimatedUnit): AccountPct[] {
  if (!unit.pct_by_account) return [{ account: null, all: unit.all_pct ?? null, fable: unit.fable_pct ?? null }];
  return unit.pct_by_account.map((part) => ({
    account: part.account,
    all: part.all_pct ?? null,
    fable: part.fable_pct ?? null,
  }));
}

/** A total of units' usage estimates: per account (`byAccount`, in the stored list's order), each limit's known values
 * summed (null when none is known); and the units not estimated. */
export type Estimates = { byAccount: AccountPct[]; notEstimated: number };

/** Units' usage estimates summed per account (unitPcts), as the reporter's week_rows sums them; `notEstimated` is its
 * `pct_unknown`: a unit with no part and either plain value unknown, or with a part whose all-models value is unknown,
 * or whose Fable value is unknown on an account whose `fable_limit` isn't false. */
export function estimateSum(units: EstimatedUnit[], accounts: ReportAccount[]): Estimates {
  const sums = new Map<string | null, AccountPct>();
  const noFableLimit = (key: string | null) => accounts.some((a) => a.key === key && a.fable_limit === false);
  let notEstimated = 0;
  for (const unit of units) {
    const parts = unitPcts(unit);
    const unknown = parts.length
      ? parts.some((p) => p.all === null || (p.fable === null && !noFableLimit(p.account)))
      : unit.all_pct == null || unit.fable_pct == null;
    if (unknown) notEstimated += 1;
    for (const part of parts) {
      const sum = sums.get(part.account) ?? { account: part.account, all: null, fable: null };
      sum.all = addKnown(sum.all, part.all);
      sum.fable = addKnown(sum.fable, part.fable);
      sums.set(part.account, sum);
    }
  }
  const byAccount = accountOrder(accounts, sums.keys()).map((key) => sums.get(key)!);
  return { byAccount, notEstimated };
}

/** A unit's or a week's tool results summed over every class, 0 when the map is null. */
export function toolCharacters(toolResults: Record<string, number> | null | undefined): number {
  return Object.values(toolResults ?? {}).reduce((sum, characters) => sum + characters, 0);
}

/** The `read` class's share, as a percent (0 to 100), of a unit's or a week's tool results summed over every class;
 * null when the map is null or sums to 0. */
export function readShare(toolResults: Record<string, number> | null | undefined): number | null {
  const total = toolCharacters(toolResults);
  return total ? ((toolResults?.read ?? 0) / total) * 100 : null;
}

/** A unit's context facts as both its run page and the Context page show them: its main calls, their median and largest
 * tokens, the calls past the cap, the handoff's time, its read share and its sweeps by kind. */
export type ContextFacts = {
  calls: number;
  medianTokens: number | null;
  maxTokens: number | null;
  callsOverCap: number;
  handoff: string | null;
  readShare: number | null;
  sweeps: { inline: number; delegated: number };
};

/** A run's or session's context facts, an unknown count 0; null when the unit has no `context`. */
export function contextFacts(unit: RunEntry | SessionEntry): ContextFacts | null {
  const context = unit.context;
  if (!context) return null;
  return {
    calls: context.calls ?? 0,
    medianTokens: context.median_tokens ?? null,
    maxTokens: context.max_tokens ?? null,
    callsOverCap: context.calls_over_cap ?? 0,
    handoff: context.handoff ?? null,
    readShare: readShare(unit.tool_results),
    sweeps: { inline: unit.sweeps?.inline ?? 0, delegated: unit.sweeps?.delegated ?? 0 },
  };
}

/** A run's facts but its keys, each taken from its run entry as the reporter gives it; a view adds the stored key and
 * the project's key and name. */
export function runFacts(run: RunEntry): Omit<RunFacts, 'key' | 'projectKey'> {
  const record = run.record;
  const path = toPath(record?.path) ?? null;
  return {
    // project: the last segment of record.project, so no path leaves the backend.
    project: (record?.project ?? '').split('/').filter(Boolean).at(-1) ?? '',
    branch: record?.branch ?? null,
    // headline: the run's one-line title.
    headline: run.headline ?? null,
    path,
    stage: record?.stage ?? null,
    startedAt: record?.started ?? null,
    // finishedAt: the record's date, the time the run finished.
    finishedAt: record?.date ?? null,
    // minutes: the reporter's run time, from started to date.
    minutes: run.minutes ?? null,
    // cost: modelsCost, null with no models (no window) or no priced model.
    cost: modelsCost(run.models),
    // pcts: the run's estimates per account (unitPcts), in percent of the weekly limits.
    pcts: unitPcts(run),
    findings: splitFindings(run.steps ?? []),
    // warnings: the number of the run's distinct warns, one per text as the stored warnings are.
    warnings: new Set(run.warns ?? []).size,
    // stops: record.stops.
    stops: record?.stops ?? null,
    tasks: record?.tasks ?? null,
    // waves: the length of waves.
    waves: run.waves?.length ?? 0,
    // beforeSteps: schema < 2, a record from before steps were logged; a missing schema is 1, as in the reporter.
    beforeSteps: (run.schema ?? 1) < 2,
  };
}
