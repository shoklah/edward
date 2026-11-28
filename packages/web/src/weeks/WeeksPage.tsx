import { useState } from 'react';
import { cn } from 'cn';
import { History } from 'lucide-react';
import type { AccountsView, FindingsQuery, RunTime, UsageWeek, WeeksResponse } from '@cwd/shared';
import { useLiveQuery } from '../api.ts';
import { GroupHead, NUM, Num, PlainLines, SUB, Unknown } from '../components/Num.tsx';
import { ColumnHead, IconTerm, Line, PageTitle, Panel, ScrollTable, Section, State } from '../components/Panel.tsx';
import { ReporterMark } from '../components/ReporterMark.tsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table.tsx';
import { Chart, CoverageNote, singleBars, usageChartTitle } from '../home/WeeklyCharts.tsx';
import {
  PATH_LABELS,
  countName,
  formatDollars,
  formatUsage,
  formatUsagePercent,
  total,
  usageMark,
  weekLabel,
} from '../lib/format.ts';
import { ListFilters, listPath, useProjects } from '../runs/RunsPage.tsx';
import { isNamed, limitLabel, listedAccounts, usageEntries } from '../runs/RunsTable.tsx';

type Week = WeeksResponse['weeks'][number];

// The sub-columns before the usage groups'.
const SUBS = [...Object.values(PATH_LABELS), ...['critical', 'important', 'minor', 'unneeded'].map(countName)];

const RUN_TIMES: { key: keyof RunTime; label: string }[] = [
  { key: 'withWaves', label: 'With waves' },
  { key: 'withoutWaves', label: 'Without waves' },
];

/** The small multiples, one measure each on its own axis, its unit in its title, the weeks oldest first as the API
 * gives them: runs, findings, an all-models usage chart per account of `accounts` (`usageEntries`, titled as Home's)
 * and time per run; the week table is their table view. */
function SmallMultiples({ weeks, accounts }: { weeks: Week[]; accounts: AccountsView }) {
  const names = weeks.map((w) => w.week);
  const charts: { title: string; data: (number | null)[]; format?: (value: number | null) => string }[] = [
    { title: 'Runs', data: weeks.map((w) => total(w.runs)) },
    { title: 'Final review findings', data: weeks.map((w) => total(w.findings)) },
    ...usageEntries(accounts)
      .filter((entry) => entry.limit === 'all')
      .map((entry) => ({
        title: usageChartTitle(entry),
        data: weeks.map((w) => entry.of(w.estimates.byAccount)),
        format: formatUsagePercent,
      })),
    // A duration is rounded to whole minutes first.
    {
      title: 'Time per run (min)',
      data: weeks.map((w) => (w.minutesPerRun === null ? null : Math.round(w.minutesPerRun))),
    },
  ];
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
      {charts.map((chart, i) => (
        <Chart
          key={i}
          title={chart.title}
          option={singleBars(names, chart.title, chart.data, { format: chart.format })}
          height={180}
        />
      ))}
    </div>
  );
}

/** A week's estimate for one limit: its value, after the borrowed marker when the reporter used another week's rates
 * for that limit (`from`, the week it borrowed them from). */
function Estimate({ value, from }: { value: number | null; from: string | null | undefined }) {
  const label = from ? `Rates borrowed from the week of ${weekLabel(from)}` : null;
  return (
    <span className="inline-flex items-center gap-1.5">
      {label && <IconTerm icon={History} label={label} className="text-muted-foreground" />}
      <Num value={value} format={formatUsage} />
    </span>
  );
}

/** The week table, newest first for display, one value per cell under its group; its usage under "Est. usage (%)"
 * while accounts aren't named, else a group per account ("<label> (%)", `usageEntries`' limits) before Not estimated;
 * an account's week's estimate is marked where its calibration row (`usage`, the same account, or none named, and
 * week) says its rates were borrowed. */
function WeeksTable({ weeks, usage, accounts }: { weeks: Week[]; usage: UsageWeek[]; accounts: AccountsView }) {
  const entries = usageEntries(accounts);
  const named = isNamed(accounts);
  return (
    <Table containerProps={{ tabIndex: 0, role: 'region', 'aria-label': 'By week table' }}>
      <TableHeader>
        <TableRow>
          <TableHead rowSpan={2}>Week</TableHead>
          <GroupHead span={3}>Runs</GroupHead>
          <TableHead rowSpan={2} className={NUM}>
            Tasks
          </TableHead>
          <GroupHead span={4}>Final review findings</GroupHead>
          <TableHead rowSpan={2} className={NUM}>
            Fix rounds
          </TableHead>
          <TableHead rowSpan={2} className={NUM}>
            Stops
          </TableHead>
          {named ? (
            <>
              {listedAccounts(accounts).map((account, index) => (
                <GroupHead key={index} span={entries.filter((entry) => entry.index === index).length}>
                  {account.label} (%)
                </GroupHead>
              ))}
              <TableHead rowSpan={2} className={NUM}>
                Not estimated
              </TableHead>
            </>
          ) : (
            <GroupHead span={entries.length + 1}>Est. usage (%)</GroupHead>
          )}
          <TableHead rowSpan={2} className={NUM}>
            Time per run (min)
          </TableHead>
          <TableHead rowSpan={2} className={NUM}>
            Later fix commits
          </TableHead>
        </TableRow>
        <TableRow>
          {[...SUBS, ...entries.map((entry) => limitLabel(entry.limit)), ...(named ? [] : ['Not estimated'])].map(
            (column, i) => (
              <TableHead key={i} className={cn(SUB, NUM)}>
                {column}
              </TableHead>
            ),
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {weeks.toReversed().map((w) => {
          // An account's calibration of the week, naming the week each limit's rates were borrowed from; an account
          // whose reset week isn't the Sunday week has none.
          const rates = (key: string | null) => usage.find((u) => (u.account ?? key) === key && u.week === w.week);
          return (
            <TableRow key={w.week}>
              <TableHead scope="row">{weekLabel(w.week)}</TableHead>
              {[
                w.runs.small,
                w.runs.full,
                w.runs.plan,
                w.tasks,
                w.findings.critical,
                w.findings.important,
                w.findings.minor,
                w.findings.unneeded,
                w.fixRounds,
                w.stops,
              ].map((value, i) => (
                <TableCell key={i} className={NUM}>
                  <Num value={value} />
                </TableCell>
              ))}
              {entries.map(({ account, index, limit, of }) => (
                <TableCell key={`${index}-${limit}`} className={NUM}>
                  <Estimate value={of(w.estimates.byAccount)} from={rates(account.key)?.[limit]?.borrowed_from} />
                </TableCell>
              ))}
              <TableCell className={NUM}>
                <Num value={w.estimates.notEstimated} />
              </TableCell>
              <TableCell className={NUM}>
                <Num value={w.minutesPerRun} />
              </TableCell>
              <TableCell className={NUM}>
                <Num value={w.laterFixes} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** The week a limit's rates were borrowed from; the dash read "not borrowed" for its own, "not known" with no rates. */
function From({ rates }: { rates: { borrowed_from?: string | null } | null | undefined }) {
  if (!rates) return <Unknown />;
  return rates.borrowed_from ? weekLabel(rates.borrowed_from) : <Unknown label="not borrowed" />;
}

/** The reporter's weekly calibration of the period's weeks, newest first as the API gives them: per limit, its points,
 * rates, fit error and the week its rates were borrowed from, an account with no Fable limit one cell across the
 * Fable group; while accounts are named, rows by account (`PlainLines`, its label a row header over its weeks);
 * account-wide, so the reporter's mark. */
function UsageEstimates({ usage, accounts }: { usage: UsageWeek[]; accounts: AccountsView }) {
  const dollars = (value: number | null | undefined) => <Num value={value} format={formatDollars} />;
  const points = (value: number | null | undefined) => <Num value={value} format={formatUsage} />;
  const cell = cn('px-2 py-1.5', NUM);
  const named = isNamed(accounts);
  // The accounts usageEntries lists with no Fable entry.
  const entries = usageEntries(accounts);
  const fable = new Set(entries.filter((e) => e.limit === 'fable').map((e) => e.account.key));
  const noFableKeys = new Set(entries.filter((e) => !fable.has(e.account.key)).map((e) => e.account.key));
  const noFable = (u: UsageWeek) => noFableKeys.has(u.account ?? null);
  // A row's cells, its week a row header first.
  const cells = (u: UsageWeek) => (
    <>
      <th scope="row" className="px-2 py-1.5 text-left font-medium">
        {u.week ? weekLabel(u.week) : <Unknown />}
      </th>
      <td className={cell}>
        <Num value={u.readings} />
      </td>
      {noFable(u) ? (
        <td colSpan={4} className="px-2 py-1.5 text-muted-foreground">
          No Fable limit
        </td>
      ) : (
        <>
          <td className={cell}>{points(u.fable?.points)}</td>
          <td className={cell}>{dollars(u.fable?.rate)}</td>
          <td className={cell}>{points(u.fable?.error)}</td>
          <td className="px-2 py-1.5">
            <From rates={u.fable} />
          </td>
        </>
      )}
      <td className={cell}>{points(u.all?.points)}</td>
      <td className={cell}>{dollars(u.all?.fable_rate)}</td>
      <td className={cell}>{dollars(u.all?.other_rate)}</td>
      <td className={cell}>{points(u.all?.error)}</td>
      <td className="px-2 py-1.5">
        <From rates={u.all} />
      </td>
    </>
  );
  return (
    <Panel title="Usage estimates" aside={<ReporterMark mark={usageMark} />}>
      {usage.length === 0 ? (
        <Line muted>No usage estimates in this export.</Line>
      ) : (
        // Every head and cell on one line: a narrow page scrolls the table sideways.
        <ScrollTable label="Usage estimates" className="whitespace-nowrap">
          <thead>
            <tr>
              {named && <ColumnHead rowSpan={2}>Account</ColumnHead>}
              <ColumnHead rowSpan={2}>Week</ColumnHead>
              <ColumnHead rowSpan={2} num>
                Readings
              </ColumnHead>
              <ColumnHead colSpan={4}>Fable</ColumnHead>
              <ColumnHead colSpan={5}>All models</ColumnHead>
            </tr>
            <tr>
              {['Points', 'Rate ($/pt)', 'Fit error (± pt)'].map((column) => (
                <ColumnHead key={column} num>
                  {column}
                </ColumnHead>
              ))}
              <ColumnHead>From</ColumnHead>
              {['Points', 'Fable rate ($/pt)', 'Other rate ($/pt)', 'Fit error (± pt)'].map((column) => (
                <ColumnHead key={column} num>
                  {column}
                </ColumnHead>
              ))}
              <ColumnHead>From</ColumnHead>
            </tr>
          </thead>
          {named ? (
            // An account's weeks as one item: a border above it, and hovered together.
            listedAccounts(accounts).map((account) => {
              const rows = usage.filter((u) => (u.account ?? null) === account.key);
              return (
                rows.length > 0 && (
                  <tbody key={account.key} className="border-t hover:bg-muted/50">
                    <PlainLines
                      name={account.label}
                      lines={rows.length}
                      line={(i) => cells(rows[i])}
                      className="px-2 py-1.5 font-medium"
                    />
                  </tbody>
                )
              );
            })
          ) : (
            <tbody>
              {usage.map((u, i) => (
                <tr key={u.week ?? i} className="border-t hover:bg-muted/50">
                  {cells(u)}
                </tr>
              ))}
            </tbody>
          )}
        </ScrollTable>
      )}
    </Panel>
  );
}

function RunTimeTable({ runTime }: { runTime: RunTime }) {
  return (
    <Table containerProps={{ tabIndex: 0, role: 'region', 'aria-label': 'Full runs, with and without waves table' }}>
      <TableHeader>
        <TableRow>
          <TableHead>Kind</TableHead>
          {['Runs', 'With a run time', 'Median time (min)'].map((column) => (
            <TableHead key={column} className={NUM}>
              {column}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {RUN_TIMES.map(({ key, label }) => (
          <TableRow key={key}>
            <TableHead scope="row">{label}</TableHead>
            <TableCell className={NUM}>
              <Num value={runTime[key].runs} />
            </TableCell>
            <TableCell className={NUM}>
              <Num value={runTime[key].timed} />
            </TableCell>
            <TableCell className={NUM}>
              <Num value={runTime[key].medianMinutes} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * The Weeks page: the period's small multiples, its weeks newest first, the reporter's usage estimates of those
 * weeks, and its Full runs' run time, with and without waves.
 */
export function WeeksPage() {
  const [query, setQuery] = useState<FindingsQuery>({ weeks: 12 });
  const weeks = useLiveQuery<WeeksResponse>(listPath('/api/weeks', query));
  const projects = useProjects();
  const data = weeks.data;
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Weeks</PageTitle>
      <ListFilters query={query} projects={projects} onChange={(change) => setQuery({ ...query, ...change })} />
      {weeks.isPending && <State>Loading the weeks…</State>}
      {weeks.isError && <State error>Couldn't load the weeks.</State>}
      {data && (
        <>
          <SmallMultiples weeks={data.weeks} accounts={data} />
          {data.weeks.every((w) => total(w.runs) === 0) && (
            <Line>No runs in this period. A week fills once a run that finished in it is imported.</Line>
          )}
          <CoverageNote coverageFrom={data.coverageFrom} firstWeek={data.weeks[0].week} />
          <Section title="By week">
            <WeeksTable weeks={data.weeks} usage={data.usage} accounts={data} />
          </Section>
          <UsageEstimates usage={data.usage} accounts={data} />
          <Section title="Full runs, with and without waves">
            <RunTimeTable runTime={data.runTime} />
          </Section>
        </>
      )}
    </div>
  );
}
