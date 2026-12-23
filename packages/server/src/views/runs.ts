import {
  accountNames,
  contextFacts,
  isKitStep,
  modelsCost,
  parseTime,
  projectNames,
  projectRoot,
  runFacts,
  sessionRootOf,
  toolCharacters,
  toScoredKind,
  unitPcts,
  weekOf,
  weekStart,
  type AccountsView,
  type Finding,
  type FindingRow,
  type ReportAccount,
  type RunEntry,
  type RunFacts,
  type RunResponse,
  type RunsQuery,
  type RunsResponse,
  type SessionEntry,
  type Step,
  type ScoredKind,
  type TimelineGroup,
  type TimelineStep,
} from '@cwd/shared';
import { categoryLabels, type ActiveList } from '../categories.ts';
import { findingKey, type StoredLabel } from '../db/labels.ts';
import type { StoredUnit, StoredWarning } from '../db/read.ts';
import type { SummaryStore } from '../db/summaries.ts';
import { projectKey } from '../keys.ts';
import { maskText, showFacts, showSession, showWarning, type Scope } from './scope.ts';
import { runSummary, summaryFacts } from './summaries.ts';
import { goalOptions, inGoal, levels, listedGoal, runChange } from './work.ts';

const WEEK = 7 * 24 * 60 * 60 * 1000;

// A logged step, by its place in the exported steps, of a kind the pages show: an implement step and one of a kind
// the loader doesn't know are left out. `cost` is its tied dispatch's, on a kit's own step only.
type KnownStep = Step & { index: number; cost: number | null; step: ScoredKind };

// A finding's label fields: the workflow's it carries, and the app's.
type LabelOf = (
  finding: Finding,
) => Pick<FindingRow, 'category' | 'validity' | 'judge' | 'relevance' | 'labelReason' | 'appCategory' | 'appRelevance'>;

/** What a skill's outcome says, never the outcome itself: a string other than 'ran' is a file path, and a counted
 * outcome (an object of numbers) is 'found something' when any count isn't 0, else 'found nothing'. */
export function skillOutcomeLabel(outcome: unknown): string {
  if (outcome === 'ran') return 'ran';
  if (typeof outcome === 'string') return 'wrote a file';
  if (outcome === true) return 'record written';
  if (outcome === false) return 'no record';
  if (Array.isArray(outcome)) return `${outcome.length} results`;
  if (typeof outcome === 'object' && outcome !== null) {
    const counts = Object.values(outcome);
    if (counts.every((n) => typeof n === 'number')) return counts.some((n) => n !== 0) ? 'found something' : 'found nothing';
  }
  return '–';
}

/** A stored run's project root. */
export function rootOf(unit: StoredUnit<RunEntry>): string {
  return projectRoot(unit.merged.record?.project ?? '');
}

/**
 * A session's project key from its project (sessionRootOf), only when that root is one of `runRoots`, the stored runs'
 * roots (rootOf); else null, "other project".
 */
export function sessionProjectKey(project: string | null | undefined, runRoots: Set<string>): string | null {
  const root = sessionRootOf(project);
  return root && runRoots.has(root) ? projectKey(root) : null;
}

/** The display name of every stored run's project, by root. */
export function storedNames(runs: StoredUnit<RunEntry>[]): Map<string, string> {
  return projectNames(runs.map(rootOf));
}

/** Every stored run's branch, by its project root. */
export function storedBranches(runs: StoredUnit<RunEntry>[]): Map<string, string[]> {
  const branches = new Map<string, string[]>();
  for (const run of runs) {
    const root = rootOf(run);
    const list = branches.get(root) ?? [];
    list.push(run.merged.record?.branch ?? '');
    branches.set(root, list);
  }
  return branches;
}

/** Every stored session's project root, for a session with a project. */
export function storedSessionRoots(sessions: StoredUnit<SessionEntry>[]): string[] {
  return [...new Set(sessions.flatMap(({ merged: { project } }) => sessionRootOf(project) ?? []))];
}

/** A stored run's facts: runFacts plus its stored key, its project's key and its project's name from `names`. */
export function storedFacts(unit: StoredUnit<RunEntry>, names: Map<string, string>): RunFacts {
  const root = rootOf(unit);
  return { ...runFacts(unit.merged), key: unit.key, projectKey: projectKey(root), project: names.get(root) ?? '' };
}

/** A response's accounts: accountNames of the keys it shows, masked with a scope; and `named` when the stored list and
 * the account keys of every stored unit's estimates (unitPcts, an older unit's null) hold two or more distinct
 * accounts. */
export function accountsView(
  listed: ReportAccount[],
  stored: { merged: RunEntry | SessionEntry }[],
  shownKeys: Iterable<string | null>,
  scope: Scope | null,
): AccountsView {
  const keys = new Set([
    ...listed.map((account) => account.key),
    ...stored.flatMap((unit) => unitPcts(unit.merged).map((part) => part.account)),
  ]);
  return { accounts: accountNames(listed, shownKeys, scope !== null), named: keys.size >= 2 };
}

/**
 * The stored warnings that are current, those the latest export still reports: a run's, the texts in its latest
 * merged `warns`, and a session's, the texts in its latest merged `warns` while the latest export holds the session;
 * the store only gives their first-seen times.
 */
export function currentWarnings(
  runs: StoredUnit<RunEntry>[],
  sessions: StoredUnit<SessionEntry>[],
  warnings: StoredWarning[],
): StoredWarning[] {
  const warns = {
    run: new Map(runs.map((run) => [run.key, run.merged.warns ?? []])),
    session: new Map(sessions.filter((s) => s.missingSince === null).map((s) => [s.key, s.merged.warns ?? []])),
  };
  return warnings.filter((w) => warns[w.kind].get(w.key)?.includes(w.text) ?? false);
}

/** Whether what was first seen then is new since the owner last looked, at `seenAt`. */
export function newSince(seenAt: Date | null): (firstSeenAt: Date) => boolean {
  return (firstSeenAt) => seenAt === null || firstSeenAt > seenAt;
}

/** Whether a stored session's warning is listed under `scope`: showSession of the session's project, by its key. */
export function sessionWarningShown(scope: Scope | null, sessions: StoredUnit<SessionEntry>[]): (key: string) => boolean {
  const projects = new Map(sessions.map((unit) => [unit.key, unit.merged.project]));
  return (key) => showSession(scope, projects.get(key));
}

/**
 * A query's period: its last `weeks` weeks (this week and the ones before it, weeks starting Sunday 07:00 UTC), oldest
 * first, each named by weekOf, whether a run's facts match the query's path and project key (`filters`), and whether
 * they are in it (`matches`): finished in one of those weeks, and matching the filters. With a scope, a project key it
 * doesn't show matches nothing, as an unknown key does, so a guessed hidden key confirms nothing.
 */
export function period(
  query: Pick<RunsQuery, 'weeks' | 'path' | 'project'>,
  now: Date,
  scope: Scope | null,
): {
  weeks: string[];
  filters: (row: Pick<RunFacts, 'path' | 'projectKey'>) => boolean;
  matches: (row: RunFacts) => boolean;
} {
  const start = weekStart(now).getTime();
  const weeks = Array.from({ length: query.weeks }, (_, i) => weekOf(new Date(start - (query.weeks - 1 - i) * WEEK)));
  const hiddenProject = !!scope && !!query.project && !scope.shown.has(query.project);
  const filters = (row: Pick<RunFacts, 'path' | 'projectKey'>) =>
    !hiddenProject && (!query.path || row.path === query.path) && (!query.project || row.projectKey === query.project);
  // A stored run always has its finish time (finishedAt), the date its key is made from.
  const matches = (row: RunFacts) => weeks.includes(weekOf(parseTime(row.finishedAt ?? ''))) && filters(row);
  return { weeks, filters, matches };
}

/**
 * The units given with their week start dates, as the reporter's weekly sums place them: a run in its record's week, a
 * session in its start's; a unit with no such time is left out.
 */
export function unitWeeks(
  runs: RunEntry[],
  sessions: SessionEntry[],
): ({ unit: RunEntry; week: string; kind: 'runs' } | { unit: SessionEntry; week: string; kind: 'sessions' })[] {
  return [
    ...runs.flatMap((unit) => (unit.record?.date ? [{ unit, week: weekOf(parseTime(unit.record.date)), kind: 'runs' as const }] : [])),
    ...sessions.flatMap((unit) => (unit.start ? [{ unit, week: weekOf(parseTime(unit.start)), kind: 'sessions' as const }] : [])),
  ];
}

/** Adds `n` to a count record's `key`. */
export function addCount(counts: Record<string, number>, key: string, n = 1): void {
  counts[key] = (counts[key] ?? 0) + n;
}

/**
 * The query's period's stored units and its weeks: its runs (period's `matches`) and its sessions (periodSessions) that
 * match period's filters, a session having no path, so a path filter leaves every session out, and its project's key
 * from its root (sessionRootOf) when that is a stored run's root, else '', which no project filter matches. The one
 * stored-unit period filter, which periodRuns and periodUnits map to merged entries.
 */
export function periodStoredUnits(
  runs: StoredUnit<RunEntry>[],
  sessions: StoredUnit<SessionEntry>[],
  query: Pick<RunsQuery, 'weeks' | 'path' | 'project'>,
  now: Date,
  scope: Scope | null,
): { weeks: string[]; runs: StoredUnit<RunEntry>[]; sessions: StoredUnit<SessionEntry>[] } {
  const { weeks, filters, matches } = period(query, now, scope);
  const names = storedNames(runs);
  const runRoots = new Set(runs.map(rootOf));
  const kept = ({ merged: { project } }: StoredUnit<SessionEntry>) =>
    filters({ path: null, projectKey: sessionProjectKey(project, runRoots) ?? '' });
  return {
    weeks,
    runs: runs.filter((unit) => matches(storedFacts(unit, names))),
    sessions: periodSessions(sessions, weeks).filter(kept),
  };
}

/** A run's finish time, for ordering; a stored run always has one. */
export function finishTime({ finishedAt }: Pick<RunFacts, 'finishedAt'>): number {
  return parseTime(finishedAt ?? '').getTime();
}

/** The stored runs in the query's period (periodStoredUnits), as their merged entries, and its weeks. */
export function periodRuns(
  runs: StoredUnit<RunEntry>[],
  query: Pick<RunsQuery, 'weeks' | 'path' | 'project'>,
  now: Date,
  scope: Scope | null,
): { weeks: string[]; runs: RunEntry[] } {
  const { weeks, runs: inPeriod } = periodStoredUnits(runs, [], query, now, scope);
  return { weeks, runs: inPeriod.map((unit) => unit.merged) };
}

/** The stored sessions that started in one of `weeks` (a period's weeks); a session with no start is in none. */
export function periodSessions(sessions: StoredUnit<SessionEntry>[], weeks: string[]): StoredUnit<SessionEntry>[] {
  return sessions.filter(({ merged: { start } }) => !!start && weeks.includes(weekOf(parseTime(start))));
}

/** The query's period's units (periodStoredUnits), as their merged entries, and its weeks. */
export function periodUnits(
  runs: StoredUnit<RunEntry>[],
  sessions: StoredUnit<SessionEntry>[],
  query: Pick<RunsQuery, 'weeks' | 'path' | 'project'>,
  now: Date,
  scope: Scope | null,
): { weeks: string[]; runs: RunEntry[]; sessions: SessionEntry[] } {
  const units = periodStoredUnits(runs, sessions, query, now, scope);
  return {
    weeks: units.weeks,
    runs: units.runs.map((unit) => unit.merged),
    sessions: units.sessions.map((unit) => unit.merged),
  };
}

/**
 * The runs in the query's period (period) that have a current run warning when it asks "has warnings" and whose
 * change's goal (levels' goalOf) is the goal filter's, newest first, each with its change (runChange), goal
 * (listedGoal) and summary (runSummary, for the listed runs only, since with a scope it reads a page's text); every
 * stored run's project, by name; and the Goal select's options over the runs finished in the period's weeks
 * (goalOptions). With a scope, only the shown projects' runs and projects, and `hidden` counts the matching runs it
 * left out.
 */
export function runsList(
  runs: StoredUnit<RunEntry>[],
  sessions: StoredUnit<SessionEntry>[],
  warnings: StoredWarning[],
  query: RunsQuery,
  now: Date,
  scope: Scope | null,
  accounts: ReportAccount[],
  store: SummaryStore,
): RunsResponse {
  const units = new Map(runs.map((run) => [run.key, run]));
  const names = storedNames(runs);
  const work = levels(runs, sessions, accounts);
  const all = runs.map((run) => storedFacts(run, names));
  const rows = all.flatMap((row) => showFacts(scope, row) ?? []);
  const inPeriod = period(query, now, scope).matches;
  const inWeeks = period({ weeks: query.weeks }, now, null).matches;
  const warned = new Set(currentWarnings(runs, [], warnings).map((w) => w.key));
  const matches = (row: RunFacts) =>
    inPeriod(row) && (!query.warnings || warned.has(row.key)) && inGoal(work, scope, row.key, query.goal);
  const shown = rows.filter(matches);
  return {
    ...accountsView(
      accounts,
      [...runs, ...sessions],
      shown.flatMap((row) => row.pcts.map((part) => part.account)),
      scope,
    ),
    runs: shown
      .sort((a, b) => finishTime(b) - finishTime(a))
      .map((row) => ({
        ...row,
        change: runChange(work, scope, row.key),
        goal: listedGoal(work, scope, row.key),
        summary: summaryFacts(runSummary(units.get(row.key)!, store, scope)),
      })),
    projects: [...new Map(rows.filter((row) => row.project).map((row) => [row.projectKey, row.project]))]
      .map(([key, name]) => ({ key, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    hidden: all.filter(matches).length - shown.length,
    goalOptions: goalOptions(work, scope, all.filter(inWeeks).map((row) => row.key)),
  };
}

function findingRows(step: KnownStep, labelOf: LabelOf): FindingRow[] {
  return (step.findings ?? []).map((f) => ({
    id: f.id ?? null,
    step: step.step,
    kit: step.kit ?? null,
    task: step.task ?? null,
    wave: step.wave ?? null,
    round: step.round ?? null,
    closedRound: f.closed_round ?? null,
    severity: f.severity ?? null,
    kind: f.kind ?? null,
    summary: f.summary ?? null,
    outcome: f.outcome ?? null,
    reason: f.reason ?? null,
    verdicts: f.verdicts ?? [],
    label: f.label ?? null,
    ...labelOf(f),
  }));
}

function timelineSteps(steps: KnownStep[], labelOf: LabelOf): TimelineStep[] {
  return steps.map((step) => ({
    index: step.index,
    step: step.step,
    round: step.round ?? null,
    agent: step.agent ?? null,
    model: step.model ?? null,
    effort: step.effort ?? null,
    kit: step.kit ?? null,
    planEffort: step.plan_effort ?? null,
    cost: step.cost,
    counts: step.counts ?? {},
    findings: findingRows(step, labelOf),
  }));
}

/** A group with no tasks; `at` only for start and end. */
function group(
  kind: TimelineGroup['kind'],
  label: string,
  labelOf: LabelOf,
  steps: KnownStep[] = [],
  at: string | null = null,
) {
  return { kind, label, at, conflicts: null, tasks: [], steps: timelineSteps(steps, labelOf) };
}

/**
 * The untimed timeline, in the workflow's order: start, plan, a group per wave (its tasks' steps, then its wave
 * check's steps, and its conflicts), a wave's also for each wave a step names that `waves` doesn't list, and a group per
 * task in no wave, these in the run's order (by their first step in `steps`, a group with no step after the others),
 * then simplify, final review, end. A kit's review and fix-checks with no task or wave sit in the final group, beside
 * the final review they run with. A plan, simplify or final group with no steps is left out, except a run from before
 * steps, which gets an empty final group between start and end.
 */
function timeline(run: RunEntry, steps: KnownStep[], facts: RunFacts, labelOf: LabelOf): TimelineGroup[] {
  const start = group('start', 'Start', labelOf, [], facts.startedAt);
  const end = group('end', 'End', labelOf, [], facts.finishedAt);
  if (facts.beforeSteps) return [start, group('final', 'Final review', labelOf), end];
  const kinds = (...k: ScoredKind[]) => steps.filter((s) => k.includes(s.step));
  const ofTask = (task: number) => ({ task, steps: timelineSteps(steps.filter((s) => s.task === task), labelOf) });
  const waves = run.waves ?? [];
  const inWave = new Set(waves.flatMap((w) => w.tasks ?? []));
  const loose = [...new Set(steps.map((s) => s.task).filter((t) => t != null && !inWave.has(t)))] as number[];
  const listed = new Set(waves.map((w) => w.wave));
  const unlisted = [...new Set(steps.map((s) => s.wave).filter((w) => w != null && !listed.has(w)))] as string[];
  const rank = (i: number) => (i < 0 ? steps.length : i);
  const ordered = [
    ...[...waves, ...unlisted.map((wave) => ({ wave, tasks: [], conflicts: null }))].map((w) => {
      const tasks = w.tasks ?? [];
      const ofWave = (s: KnownStep) => s.wave != null && s.wave === w.wave;
      return {
        first: steps.findIndex((s) => ofWave(s) || (s.task != null && tasks.includes(s.task))),
        group: {
          ...group('wave', `Wave ${w.wave ?? ''}`, labelOf, steps.filter(ofWave)),
          conflicts: w.conflicts ?? null,
          tasks: tasks.map(ofTask),
        },
      };
    }),
    ...loose.map((task) => ({
      first: steps.findIndex((s) => s.task === task),
      group: { ...group('task', `Task ${task}`, labelOf), tasks: [ofTask(task)] },
    })),
  ].sort((a, b) => rank(a.first) - rank(b.first));
  return [
    start,
    group('plan', 'Plan', labelOf, kinds('plan_simplify', 'plan_review')),
    ...ordered.map((o) => o.group),
    group('simplify', 'Simplify', labelOf, kinds('simplify')),
    group(
      'final',
      'Final review',
      labelOf,
      steps.filter(
        (s) =>
          s.step === 'final_review' ||
          s.step === 'final_fix_check' ||
          (isKitStep(s) && s.task == null && s.wave == null),
      ),
    ),
    end,
  ].filter((g) => !['plan', 'simplify', 'final'].includes(g.kind) || g.steps.length > 0);
}

/** One run: its facts, timeline and findings, each with the workflow's label, which wins, and the app's from `labels`
 * (currentLabels), its review steps' strengths, its skills, models, advisor notes and context, its current warnings, and the
 * display labels of `list`'s (the active list's) categories; its project's name from `names`, every stored run's
 * (storedNames), so it agrees with the Runs list. With a scope, null for a hidden project's run, else its project
 * named by the scope and its findings' texts, checklist lines, label reasons, strengths' summaries, steps' agents, models, efforts,
 * plans' efforts and kits, loaded skills' names and models' ids masked (maskText). A step's model and effort are its tied dispatch's (the one whose `step` is its index), else
 * its own, field by field; a kit's own step's cost is its tied dispatch's (modelsCost), any other's null. */
export function runView(
  run: StoredUnit<RunEntry>,
  warnings: StoredWarning[],
  names: Map<string, string>,
  scope: Scope | null,
  labels: Map<string, StoredLabel>,
  list: ActiveList | null,
): RunResponse | null {
  const entry = run.merged;
  const facts = showFacts(scope, storedFacts(run, names));
  if (!facts) return null;
  const dispatches = entry.dispatches ?? [];
  // A step's dispatch is read before the filter, since its `step` is an index into the exported steps.
  const steps = (entry.steps ?? [])
    .map((s, i): Step & { index: number; cost: number | null } => {
      const dispatch = dispatches.find((d) => d.step === i);
      return {
        ...s,
        index: i,
        cost: isKitStep(s) ? modelsCost(dispatch?.models) : null,
        agent: maskText(scope, s.agent),
        model: maskText(scope, dispatch?.model ?? s.model),
        effort: maskText(scope, dispatch?.effort ?? s.effort),
        plan_effort: maskText(scope, s.plan_effort),
        kit: maskText(scope, s.kit),
        findings: s.findings?.map((f) => ({
          ...f,
          kind: maskText(scope, f.kind),
          summary: maskText(scope, f.summary),
          label: maskText(scope, f.label),
          reason: maskText(scope, f.reason),
          verdicts: f.verdicts?.map((v) => maskText(scope, v)),
        })),
        strengths: s.strengths?.map((strength) => ({ ...strength, summary: maskText(scope, strength.summary) })),
      };
    })
    .filter((s): s is KnownStep => toScoredKind(s.step) != null);
  const labelOf: LabelOf = (f) => {
    const label = f.id ? labels.get(findingKey(run.key, f.id)) : undefined;
    const workflow = f.category ?? null;
    const validity = f.validity ?? null;
    return {
      category: workflow ?? label?.category ?? null,
      validity,
      judge: workflow !== null ? 'workflow' : label ? 'app' : null,
      relevance: label?.relevance ?? null,
      labelReason: maskText(scope, label?.reason ?? null),
      appCategory: workflow !== null && label && label.category !== workflow ? label.category : null,
      appRelevance: validity !== null && label && label.relevance !== validity ? label.relevance : null,
    };
  };
  const calls = entry.advisor?.calls;
  const notes = entry.notes?.notes;
  const context = contextFacts(entry);
  return {
    facts,
    timeline: timeline(entry, steps, facts, labelOf),
    findings: steps.flatMap((step) => findingRows(step, labelOf)),
    strengths: steps.flatMap((s) =>
      (s.strengths ?? []).map((strength) => ({
        step: s.step,
        stepIndex: s.index,
        task: s.task ?? null,
        wave: s.wave ?? null,
        round: s.round ?? null,
        category: strength.category ?? null,
        summary: strength.summary ?? null,
      })),
    ),
    skills: (entry.skills ?? []).map((s) => ({ name: maskText(scope, s.name ?? ''), outcome: skillOutcomeLabel(s.outcome) })),
    models: Object.entries(entry.models ?? {}).map(([model, m]) => ({ model: maskText(scope, model), cost: m.cost ?? null })),
    advisor: calls != null && notes != null ? { calls, notes } : null,
    context: context && { ...context, toolCharacters: toolCharacters(entry.tool_results) },
    warnings: currentWarnings([run], [], warnings).map((w) => showWarning(scope, w.text)),
    categoryLabels: categoryLabels(list),
  };
}
