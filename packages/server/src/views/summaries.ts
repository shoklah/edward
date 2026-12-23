import { projectRoot } from '@cwd/shared';
import type { RunEntry, SessionEntry, SummaryFacts, SummaryRef, SummaryResponse } from '@cwd/shared';
import type { StoredUnit } from '../db/read.ts';
import type { SummaryStore } from '../db/summaries.ts';
import { sha256 } from '../keys.ts';
import { rootOf } from './runs.ts';
import { maskText, showSession, summaryShown, type Scope } from './scope.ts';
import { changeTitle, levels, type Change } from './work.ts';

/** A unit's summary: the facts a response carries, and beside them its page's hash, which none does. */
type FoundSummary = { facts: SummaryFacts; hash: string };

// summaryShown's answers, by page hash and every string of the scope it tests, so a repeat request neither reads nor
// tests a page; emptied when full. A page's text depends on its hash alone, so accounts can share them.
const ANSWERS = new Map<string, boolean>();
const MAX_ANSWERS = 10_000;

function pageShown(scope: Scope, hash: string, store: SummaryStore): boolean {
  const { hidden, goals, accounts, kept, homes } = scope;
  // As JSON, so no two scopes make one key.
  const key = sha256(JSON.stringify([hash, hidden, goals, accounts, kept, homes]));
  const known = ANSWERS.get(key);
  if (known !== undefined) return known;
  const shown = summaryShown(scope, store.text(hash));
  if (ANSWERS.size >= MAX_ANSWERS) ANSWERS.clear();
  ANSWERS.set(key, shown);
  return shown;
}

// A reference's facts; with a scope, null unless its page is stored and summaryShown passes its text, and no link.
function factsOf(
  ref: SummaryRef,
  of: SummaryFacts['of'],
  key: string,
  store: SummaryStore,
  scope: Scope | null,
): FoundSummary | null {
  const arrived = store.stored.has(ref.hash);
  if (scope && !(arrived && pageShown(scope, ref.hash, store))) return null;
  const link = scope ? null : (ref.link ?? null);
  return { facts: { of, key, arrived, writtenAt: ref.written_at ?? null, link }, hash: ref.hash };
}

/** A run's own summary; null without one or, with a scope, when its project is hidden or its page isn't stored or is
 * held back (summaryShown), which read alike. */
export function runSummary(
  run: StoredUnit<RunEntry>,
  store: SummaryStore,
  scope: Scope | null,
): FoundSummary | null {
  const ref = run.merged.summary;
  return ref && showSession(scope, rootOf(run)) ? factsOf(ref, 'run', run.key, store, scope) : null;
}

/** A change's summary: its spec's entry of the store's `changes`, or, for a change of one run with no spec, that run's;
 * with a scope, null as runSummary's and when any unit of the change ran in a hidden project. */
export function changeSummary(change: Change, store: SummaryStore, scope: Scope | null): FoundSummary | null {
  if (!change.roots.every((root) => showSession(scope, root))) return null;
  const { spec, home } = change;
  if (!spec) return change.runs.length === 1 ? runSummary(change.runs[0]!, store, scope) : null;
  // A change with a spec has its spec's root as its home.
  const ref = store.changes.find((entry) => entry.spec.path === spec.path && projectRoot(entry.spec.project) === home);
  return ref ? factsOf(ref, 'change', change.key, store, scope) : null;
}

/**
 * A summary page's facts, its change's title (changeTitle) or its run's name (its headline, else its branch, masked),
 * with the hash of the page to serve, null when there is none; null for an unknown key, a change Work doesn't list or a
 * run the scope hides.
 */
export function summaryView(input: {
  of: 'change' | 'run';
  key: string;
  runs: StoredUnit<RunEntry>[];
  sessions: StoredUnit<SessionEntry>[];
  store: SummaryStore;
  scope: Scope | null;
}): { response: SummaryResponse; hash: string | null } | null {
  const { of, key, runs, sessions, store, scope } = input;
  const answer = (title: string, found: FoundSummary | null) => ({
    response: { of, title, summary: found?.facts ?? null },
    hash: found?.facts.arrived ? found.hash : null,
  });
  if (of === 'change') {
    const change = levels(runs, sessions).changes.find((c) => c.key === key);
    if (!change || !showSession(scope, change.home)) return null;
    return answer(changeTitle(change, scope), changeSummary(change, store, scope));
  }
  const run = runs.find((r) => r.key === key);
  if (!run || !showSession(scope, rootOf(run))) return null;
  const { headline, record } = run.merged;
  return answer(maskText(scope, headline || record?.branch || ''), runSummary(run, store, scope));
}
