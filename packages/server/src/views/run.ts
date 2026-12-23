import {
  modelsCost,
  parseTime,
  runFacts,
  type ReportAccount,
  type RunEntry,
  type RunPageResponse,
  type SessionEntry,
} from '@cwd/shared';
import type { ActiveList } from '../categories.ts';
import type { StoredLabel } from '../db/labels.ts';
import type { StoredUnit, StoredWarning } from '../db/read.ts';
import type { SummaryStore } from '../db/summaries.ts';
import { maskKits } from './kits.ts';
import { agentRows, maskModels, modelSums } from './models.ts';
import { accountsView, rootOf, runView } from './runs.ts';
import { maskOffers, maskText, type Scope } from './scope.ts';
import { shownSession } from './sessions.ts';
import { runSummary, summaryFacts } from './summaries.ts';
import { levels, listedGoal, runChange } from './work.ts';
import { maskPhase } from './spend.ts';

/** A finish time's milliseconds, Infinity when unknown, to sort runs by it. */
function finished(at: string | null): number {
  return at === null ? Infinity : parseTime(at).getTime();
}

/**
 * The run page: runView of the run (null when its project is hidden), with its change (runChange), goal
 * (listedGoal) and summary (runSummary), its session (the stored one whose file is its transcript, with its key) and the one it handed off to (its context's
 * `handoff_to`), each as shownSession names it; the other stored runs of
 * its project root and branch, in the order they finished (none without a branch); its offers, later fixes (no sha), agents (agentRows over modelSums), main session, phases'
 * costs (modelsCost) and kits with their last check results (maskKits), never a kit's files. With a scope, offers' skills (maskOffers) and fixes' subjects (maskText) are masked, agents and the main session
 * (`sessionModel`) as Models masks them (maskModels), and phase names as Spend does (maskPhase).
 */
export function runPageView(input: {
  run: StoredUnit<RunEntry>;
  runs: StoredUnit<RunEntry>[];
  sessions: StoredUnit<SessionEntry>[];
  warnings: StoredWarning[];
  names: Map<string, string>;
  scope: Scope | null;
  labels: Map<string, StoredLabel>;
  list: ActiveList | null;
  accounts: ReportAccount[];
  store: SummaryStore;
}): RunPageResponse | null {
  const { run, runs, sessions, names, scope } = input;
  const view = runView(run, input.warnings, names, scope, input.labels, input.list);
  if (!view) return null;
  const entry = run.merged;
  const runRoots = new Set(runs.map(rootOf));
  const sessionOf = (found: StoredUnit<SessionEntry> | undefined) =>
    shownSession(found?.merged, runRoots, names, scope);
  const transcript = entry.window?.transcript;
  const held = transcript ? sessions.find((s) => s.merged.file === transcript) : undefined;
  const shownHeld = sessionOf(held);
  const handoffTo = entry.context?.handoff_to;
  const work = levels(runs, sessions, input.accounts);
  const root = rootOf(run);
  const branch = entry.record?.branch ?? null;
  const masked = maskModels(scope, entry);
  const { kits, kit_checks: kitChecks } = maskKits(scope, entry);
  return {
    ...view,
    ...accountsView(
      input.accounts,
      [...runs, ...sessions],
      view.facts.pcts.map((part) => part.account),
      scope,
    ),
    change: runChange(work, scope, run.key),
    goal: listedGoal(work, scope, run.key),
    summary: summaryFacts(runSummary(run, input.store, scope)),
    session: held && shownHeld ? { key: held.key, ...shownHeld } : null,
    handoffTo: sessionOf(handoffTo ? sessions.find((s) => s.key === handoffTo) : undefined),
    // A run with no branch has no branch to share; the others come in the order they finished, unknown times last.
    related: branch === null ? [] : runs
      .filter((u) => u.key !== run.key && rootOf(u) === root && u.merged.record?.branch === branch)
      .map((u) => {
        const { path, finishedAt } = runFacts(u.merged);
        return { key: u.key, path, finishedAt };
      })
      .sort((a, b) => finished(a.finishedAt) - finished(b.finishedAt) || 0),
    offers: (maskOffers(scope, entry.offers) ?? []).map((o) => ({ skill: o.skill ?? '', outcome: o.outcome ?? '' })),
    laterFixes: (entry.later_fixes ?? []).map((f) => ({ date: f.date ?? null, subject: maskText(scope, f.subject ?? '') })),
    agents: agentRows(modelSums([masked])).map(({ name, actual }) => ({ name, actual })),
    sessionModel: masked.main ? { model: masked.main.model ?? null, effort: masked.main.effort ?? null } : null,
    phases: (entry.phases ?? []).map((p) => ({ name: maskPhase(scope, p.name), cost: modelsCost(p.models) })),
    kits: (kits ?? []).map((k) => ({ name: k.name ?? '', version: k.version ?? null, tasks: k.tasks ?? [] })),
    kitChecks: (kitChecks ?? []).map((c) => ({ kit: c.kit ?? '', task: c.task ?? null, result: c.result ?? '' })),
  };
}
