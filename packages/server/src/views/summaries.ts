import type { RunEntry, SessionEntry, SummaryFacts, SummaryRef, SummaryResponse } from '@cwd/shared';
import type { StoredUnit } from '../db/read.ts';
import type { SummaryStore } from '../db/summaries.ts';
import { changeKey } from '../keys.ts';
import { rootOf } from './runs.ts';
import { maskText, showSession, summaryShown, type Scope } from './scope.ts';
import { changeTitle, levels, type Change } from './work.ts';

/** A unit's summary with its page's hash, which no response holds. */
type HashedSummary = SummaryFacts & { hash: string };

// A reference's facts; with a scope, null unless its page is stored and summaryShown passes its text, and no link.
function factsOf(
  ref: SummaryRef,
  of: SummaryFacts['of'],
  key: string,
  store: SummaryStore,
  scope: Scope | null,
): HashedSummary | null {
  const arrived = store.stored.has(ref.hash);
  if (scope && !(arrived && summaryShown(scope, store.text(ref.hash)))) return null;
  return { of, key, arrived, writtenAt: ref.written_at ?? null, link: scope ? null : (ref.link ?? null), hash: ref.hash };
}

/** A run's own summary; null without one or, with a scope, when its project is hidden or its page isn't stored or is
 * held back (summaryShown), which read alike. */
export function runSummary(
  run: StoredUnit<RunEntry>,
  store: SummaryStore,
  scope: Scope | null,
): HashedSummary | null {
  const ref = run.merged.summary;
  return ref && showSession(scope, rootOf(run)) ? factsOf(ref, 'run', run.key, store, scope) : null;
}

/** A change's summary: its spec's entry of the store's `changes`, or, for a change of one run with no spec, that run's;
 * with a scope, null as runSummary's and when any unit of the change ran in a hidden project. */
export function changeSummary(change: Change, store: SummaryStore, scope: Scope | null): HashedSummary | null {
  if (!change.roots.every((root) => showSession(scope, root))) return null;
  if (!change.spec) return change.runs.length === 1 ? runSummary(change.runs[0]!, store, scope) : null;
  const ref = store.changes.find((entry) => changeKey(entry.spec, null, '', '') === change.key);
  return ref ? factsOf(ref, 'change', change.key, store, scope) : null;
}

/** A summary's facts as a response carries them: without its page's hash. */
export function summaryFacts(found: HashedSummary | null): SummaryFacts | null {
  if (!found) return null;
  const { hash, ...facts } = found;
  return facts;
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
  const answer = (title: string, found: HashedSummary | null) => ({
    response: { of, title, summary: summaryFacts(found) },
    hash: found?.arrived ? found.hash : null,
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
