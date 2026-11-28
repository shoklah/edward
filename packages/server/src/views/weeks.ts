import {
  parseTime,
  reporterTotals,
  weekOf,
  type FindingsQuery,
  type ReportAccount,
  type RunEntry,
  type RunTime,
  type SessionEntry,
  type UsageWeek,
  type WeeksResponse,
} from '@cwd/shared';
import type { StoredUnit } from '../db/read.ts';
import { coverageFrom, emptyWeek, median, weekSums } from './home.ts';
import { accountsView, periodUnits, unitAccounts } from './runs.ts';
import type { Scope } from './scope.ts';

/** Full runs with waves and without, as the reporter's run_time: how many, how many have minutes, and their median. */
export function runTime(runs: RunEntry[]): RunTime {
  const full = runs.filter((run) => run.record?.path === 'full');
  const group = (of: RunEntry[]) => {
    const minutes = of.map((run) => run.minutes ?? null);
    return { runs: of.length, timed: minutes.filter((m) => m !== null).length, medianMinutes: median(minutes) };
  };
  return {
    withWaves: group(full.filter((run) => (run.waves?.length ?? 0) > 0)),
    withoutWaves: group(full.filter((run) => !run.waves?.length)),
  };
}

/**
 * The Weeks page: over the stored runs and sessions in the query's period (periodUnits), each of its weeks' sums
 * (weekSums), oldest first, a week with no units empty, and the Full runs' run time; and the reporter's calibration
 * (`totals.usage`) rows whose start (parseTime, else their week, an older export's) falls in the period, newest first,
 * which follows no filter. It holds no project text, so the scope changes only its project filter (period): its sums
 * count every project, as every page's do. Its accounts are those
 * its weeks' estimates and its listed usage rows name.
 */
export function weeksView(input: {
  runs: StoredUnit<RunEntry>[];
  sessions: StoredUnit<SessionEntry>[];
  totals: unknown;
  query: FindingsQuery;
  now: Date;
  scope: Scope | null;
  accounts: ReportAccount[];
}): WeeksResponse {
  const { weeks, runs, sessions } = periodUnits(input.runs, input.sessions, input.query, input.now, input.scope);
  const sums = weekSums(runs, sessions, input.accounts);
  const totalsUsage = reporterTotals(input.totals)?.usage ?? [];
  // Each account's rows on its own reset week: a row is in the Period by its start; an older export's, with none,
  // by its week date, which names a Period week.
  const inPeriod = (row: UsageWeek) =>
    row.start ? weeks.includes(weekOf(parseTime(row.start))) : weeks.includes(row.week ?? '');
  const timeOf = (row: UsageWeek) => parseTime(row.start ?? row.week!).getTime();
  const usage = totalsUsage.filter(inPeriod).sort((a, b) => timeOf(b) - timeOf(a));
  return {
    ...accountsView(
      input.accounts,
      unitAccounts([...input.runs, ...input.sessions]),
      [
        ...[...sums.values()].flatMap((sum) => sum.estimates.byAccount.map((part) => part.account)),
        ...usage.map((row) => row.account ?? null),
      ],
      input.scope,
    ),
    weeks: weeks.map((week) => ({ week, ...(sums.get(week) ?? emptyWeek()) })),
    runTime: runTime(runs),
    coverageFrom: coverageFrom(input.runs),
    usage,
    usageSource: 'reporter',
  };
}
