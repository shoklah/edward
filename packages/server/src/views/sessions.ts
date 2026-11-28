import {
  parseTime,
  sessionRootOf,
  splitSessionId,
  unitPcts,
  type ReportAccount,
  type RunEntry,
  type RunFacts,
  type SessionEntry,
  type SessionRow,
  type SessionsQuery,
  type SessionsResponse,
} from '@cwd/shared';
import type { StoredUnit, StoredWarning } from '../db/read.ts';
import {
  accountsView,
  currentWarnings,
  period,
  periodSessions,
  rootOf,
  sessionProjectKey,
  skillOutcomeLabel,
  storedFacts,
  storedNames,
} from './runs.ts';
import { maskText, showFacts, showSession, type Scope } from './scope.ts';
import { commandSkill } from './skills.ts';
import { goalOptions, inGoal, levels, listedChange, listedGoal } from './work.ts';

const time = (at: string) => parseTime(at).getTime();

/** Whether a time is in a run's window, (start, end] as the reporter's in_window, a null start or end open. */
const inWindow = (at: string, window: RunEntry['window']) =>
  (!window?.start || time(at) > time(window.start)) && (!window?.end || time(at) <= time(window.end));

/**
 * A session's timeline, in time order: its skill loads with their outcome (skillOutcomeLabel), its commands, a command
 * `x:y` never loaded when an unmet typed trigger in `typed` (the session's and its held runs') has skill `y` and its
 * time, and its shown held runs' window starts (the session's start for a run with none), with their headlines; an
 * untimed load or command is left out, and so is a command in the window (inWindow) of one of `hidden`, the held runs
 * a scope hides. Names are masked (maskText).
 */
function timelineOf(
  session: SessionEntry,
  typed: NonNullable<SessionEntry['typed']>,
  runs: { run: StoredUnit<RunEntry>; facts: RunFacts }[],
  hidden: StoredUnit<RunEntry>[],
  scope: Scope | null,
): SessionRow['timeline'] {
  const unmet = typed.filter((t) => t.met === false);
  const neverLoaded = (name: string, at: string) => unmet.some((t) => t.skill === commandSkill(name) && t.time === at);
  const inHidden = (at: string) => hidden.some((run) => inWindow(at, run.merged.window));
  const item = (at: string, kind: 'skill' | 'command' | 'run', name: string) => ({
    at,
    kind,
    name,
    outcome: null,
    neverLoaded: false,
    runKey: null,
  });
  return [
    ...(session.skills ?? []).flatMap((s) =>
      s.time ? [{ ...item(s.time, 'skill', maskText(scope, s.name ?? '')), outcome: skillOutcomeLabel(s.outcome) }] : [],
    ),
    ...(session.commands ?? []).flatMap((c) =>
      c.time && !inHidden(c.time)
        ? [{ ...item(c.time, 'command', maskText(scope, c.name ?? '')), neverLoaded: neverLoaded(c.name ?? '', c.time) }]
        : [],
    ),
    ...runs.flatMap(({ run, facts }) => {
      const at = run.merged.window?.start ?? session.start;
      return at ? [{ ...item(at, 'run', facts.branch ?? ''), runKey: run.key }] : [];
    }),
  ].sort((a, b) => time(a.at) - time(b.at));
}

/**
 * A session's title (masked, maskText), session ID (null with a scope), project key (sessionProjectKey over the stored
 * runs' roots) and project name (the scope's, else the stored one; null for "other project"), for the Sessions and
 * Context views.
 */
export function sessionFacts(
  session: SessionEntry,
  runRoots: Set<string>,
  names: Map<string, string>,
  scope: Scope | null,
): { title: string | null; sessionId: string | null; projectKey: string | null; project: string | null } {
  const key = sessionProjectKey(session.project, runRoots);
  return {
    title: maskText(scope, session.title ?? null),
    sessionId: scope ? null : splitSessionId(session.file).sessionId,
    projectKey: key,
    project: key === null ? null : (scope?.names.get(key) ?? names.get(sessionRootOf(session.project)!) ?? null),
  };
}

/** A stored session as another page names it: sessionFacts' title and session ID while showSession holds of its
 * project, else null, as for a session that isn't stored. */
export function shownSession(
  session: SessionEntry | undefined,
  runRoots: Set<string>,
  names: Map<string, string>,
  scope: Scope | null,
): { title: string | null; sessionId: string | null } | null {
  if (!session || !showSession(scope, session.project)) return null;
  const { title, sessionId } = sessionFacts(session, runRoots, names, scope);
  return { title, sessionId };
}

/**
 * A dated session's row facts, for the Sessions view and the Work pages alike: its key, sessionFacts, start, end,
 * length in minutes, models by cost with each one's most-used effort (masked, maskText) and its own usage
 * estimates, plain and per account (unitPcts).
 */
export function sessionRow(
  unit: StoredUnit<SessionEntry>,
  runRoots: Set<string>,
  names: Map<string, string>,
  scope: Scope | null,
): Pick<
  SessionRow,
  | 'key'
  | 'title'
  | 'sessionId'
  | 'projectKey'
  | 'project'
  | 'start'
  | 'end'
  | 'minutes'
  | 'models'
  | 'pcts'
> {
  const session = unit.merged;
  // Only a session with a start is listed.
  const start = session.start!;
  const efforts = session.efforts ?? {};
  const mostUsed = (model: string) => Object.entries(efforts[model] ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const models = Object.entries(session.models ?? {}).sort((a, b) => (b[1].cost ?? 0) - (a[1].cost ?? 0));
  const end = session.end ?? null;
  return {
    key: unit.key,
    ...sessionFacts(session, runRoots, names, scope),
    start,
    end,
    minutes: end === null ? null : (time(end) - time(start)) / 60000,
    models: models.map(([model]) => ({ model: maskText(scope, model), effort: maskText(scope, mostUsed(model)) })),
    pcts: unitPcts(session),
  };
}

/** The runs each session holds, by its transcript file: the runs whose window is in that transcript. */
export function heldRuns(runs: StoredUnit<RunEntry>[]): Map<string, StoredUnit<RunEntry>[]> {
  const byTranscript = new Map<string, StoredUnit<RunEntry>[]>();
  for (const run of runs) {
    const file = run.merged.window?.transcript;
    if (file) byTranscript.set(file, [...(byTranscript.get(file) ?? []), run]);
  }
  return byTranscript;
}

/**
 * The Sessions page: the sessions that started in the query's period (periodSessions), newest start first. The
 * project filter keeps a session whose root is that project's (a session in no stored run's root is "other project",
 * with no key, which no project filter matches), the path filter one holding a run of that path, "has warnings"
 * one with a current warning (currentWarnings), and the goal filter one whose change's goal, else its own (levels'
 * goalOf), is that goal; `session` keeps that stored session alone, whatever the period and the other filters. A
 * session holds the runs whose window is in its transcript, by window start, a run with none at the session's start;
 * its change and goal are Work's (listedChange, listedGoal). `goalOptions` covers the sessions that started in the
 * period's weeks (goalOptions). With a scope, only sessions in a shown project are listed (showSession), named by the
 * scope, with no session ID; a hidden held run is left out of its holds, timeline (the commands typed in its window
 * too) and path filter, the shown ones as showFacts gives them; titles and names are masked (maskText); `hidden` counts
 * the sessions that match the filters but aren't shown.
 */
export function sessionsView(input: {
  runs: StoredUnit<RunEntry>[];
  sessions: StoredUnit<SessionEntry>[];
  warnings: StoredWarning[];
  query: SessionsQuery;
  now: Date;
  scope: Scope | null;
  accounts: ReportAccount[];
}): SessionsResponse {
  const { query, scope, accounts } = input;
  const { weeks, filters } = period(query, input.now, scope);
  const names = storedNames(input.runs);
  const runRoots = new Set(input.runs.map(rootOf));
  const warned = new Map<string, number>();
  for (const w of currentWarnings([], input.sessions, input.warnings)) warned.set(w.key, (warned.get(w.key) ?? 0) + 1);
  const byTranscript = heldRuns(input.runs);
  const work = levels(input.runs, input.sessions, accounts);
  const inWeeks = periodSessions(input.sessions, weeks);
  const sessions: SessionRow[] = [];
  let hidden = 0;

  // A session is listed only with its start.
  const candidates = query.session
    ? input.sessions.filter((s) => s.key === query.session && s.merged.start)
    : inWeeks;
  for (const unit of candidates) {
    const session = unit.merged;
    const key = sessionProjectKey(session.project, runRoots);
    // A session in a period always has its start.
    const start = session.start!;
    const runStart = ({ run }: { run: StoredUnit<RunEntry> }) => time(run.merged.window?.start ?? start);
    const held = (byTranscript.get(session.file) ?? [])
      .map((run) => ({ run, facts: storedFacts(run, names) }))
      .sort((a, b) => runStart(a) - runStart(b));
    const warnings = warned.get(unit.key) ?? 0;
    // period's filters over the held runs, a session holding none matching no path filter.
    const matches = (holds: Pick<RunFacts, 'path'>[]) =>
      !!query.session ||
      ((query.path ? holds : [{ path: null }]).some((h) => filters({ path: h.path, projectKey: key ?? '' })) &&
        (!query.warnings || warnings > 0) &&
        inGoal(work, scope, unit.key, query.goal));

    if (!showSession(scope, session.project)) {
      if (matches(held.map((h) => h.facts))) hidden += 1;
      continue;
    }
    const shown = held.flatMap(({ run, facts }) => {
      const show = showFacts(scope, facts);
      return show ? [{ run, facts: show }] : [];
    });
    if (!matches(shown.map((s) => s.facts))) continue;
    const hiddenRuns = held.map(({ run }) => run).filter((run) => !shown.some((s) => s.run === run));

    sessions.push({
      ...sessionRow(unit, runRoots, names, scope),
      startup: session.startup ?? null,
      warnings,
      change: listedChange(work, scope, unit.key),
      goal: listedGoal(work, scope, unit.key),
      holds: shown.map(({ run, facts }) => ({
        runKey: run.key,
        project: facts.project,
        branch: facts.branch,
        headline: facts.headline,
        path: facts.path,
      })),
      timeline: timelineOf(
        session,
        [session, ...held.map((h) => h.run.merged)].flatMap((u) => u.typed ?? []),
        shown,
        hiddenRuns,
        scope,
      ),
    });
  }

  return {
    ...accountsView(
      accounts,
      [...input.runs, ...input.sessions],
      sessions.flatMap((row) => row.pcts.map((part) => part.account)),
      scope,
    ),
    sessions: sessions.sort((a, b) => time(b.start) - time(a.start)),
    hidden,
    goalOptions: goalOptions(work, scope, inWeeks.map((s) => s.key)),
  };
}
