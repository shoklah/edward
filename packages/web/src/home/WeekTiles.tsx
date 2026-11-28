import type { ReactNode } from 'react';
import { cn } from 'cn';
import type { AccountName, AccountPct, AccountsView, WeekNumbers } from '@cwd/shared';
import { NUM, Num, PlainLines } from '../components/Num.tsx';
import { Panel } from '../components/Panel.tsx';
import { PATH_LABELS, formatUsage } from '../lib/format.ts';
import { isNamed, listedAccounts, pctOn } from '../runs/RunsTable.tsx';

// runs: the week's runs on every path, the sum of WeekNumbers.runs.
const runCount = (week: WeekNumbers) => week.runs.small + week.runs.full + week.runs.plan;

type Row = [string, ReactNode, ReactNode];

/** A row's own cells: its name as a row header (across `span` columns, with `className`), this week (bold when
 * `bold`) and last week. */
function RowCells({
  row: [name, now, before],
  bold = false,
  span = 1,
  className,
}: {
  row: Row;
  bold?: boolean;
  span?: number;
  className?: string;
}) {
  return (
    <>
      <th scope="row" colSpan={span} className={cn('py-0.5 text-left font-normal whitespace-nowrap', className)}>
        {name}
      </th>
      <td className={cn('py-0.5 pl-3', NUM, bold && 'font-semibold')}>{now}</td>
      <td className={cn('py-0.5 pl-3', NUM)}>{before}</td>
    </>
  );
}

const PART = 'pl-3 text-muted-foreground';

/** A measure's parts as rows: the first the whole, the others indented and muted. */
const plainRows = (rows: Row[]) =>
  rows.map((row, i) => (
    <tr key={row[0]}>
      <RowCells row={row} bold={i === 0} className={cn(i > 0 && PART)} />
    </tr>
  ));

/** One measure's small table, named by its title over `span` columns: its rows, this week beside last week. */
function Group({ title, span = 1, children }: { title: string; span?: number; children: ReactNode }) {
  return (
    <table aria-label={title} className="w-full text-sm">
      <thead>
        <tr className="border-b">
          <th scope="col" colSpan={span} className="py-1 text-left font-semibold whitespace-nowrap">
            {title}
          </th>
          <th scope="col" className={cn('py-1 pl-3 font-medium whitespace-nowrap text-muted-foreground', NUM)}>
            This week
          </th>
          <th scope="col" className={cn('py-1 pl-3 font-medium whitespace-nowrap text-muted-foreground', NUM)}>
            Last week
          </th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

/**
 * A usage table, of this week's and last week's estimates per account (`a`, `b`), with `after` (Not estimated) last:
 * while accounts aren't named, the account's All models and Fable as the measure's parts; else, per account, its
 * label as a row group header over its All models and Fable lines (`PlainLines`). No Fable line for an account with no
 * Fable limit.
 */
function UsageGroup({
  title,
  accounts,
  a,
  b,
  after = [],
}: {
  title: string;
  accounts: AccountsView;
  a: AccountPct[];
  b: AccountPct[];
  after?: Row[];
}) {
  const u = (value: number | null) => <Num value={value} format={formatUsage} />;
  const linesOf = (account: AccountName): Row[] => {
    const [now, before] = [pctOn(a, account.key), pctOn(b, account.key)];
    const lines: Row[] = [['All models', u(now?.all ?? null), u(before?.all ?? null)]];
    if (account.fableLimit !== false) lines.push(['Fable', u(now?.fable ?? null), u(before?.fable ?? null)]);
    return lines;
  };
  if (!isNamed(accounts)) {
    return <Group title={title}>{plainRows([...listedAccounts(accounts).flatMap(linesOf), ...after])}</Group>;
  }
  return (
    <Group title={title} span={2}>
      {accounts.accounts.map((account) => {
        const lines = linesOf(account);
        return (
          <PlainLines
            key={account.key ?? ''}
            name={account.label}
            lines={lines.length}
            line={(i) => <RowCells row={lines[i]} bold={i === 0} className={cn(i > 0 && 'text-muted-foreground')} />}
            span={3}
          />
        );
      })}
      {after.map((row) => (
        <tr key={row[0]}>
          <RowCells row={row} span={2} />
        </tr>
      ))}
    </Group>
  );
}

/** This week's numbers against last week's: one panel, a small table per measure, one value per cell; usage per
 * account of `accounts`, the response's. */
export function WeekTiles({
  thisWeek: a,
  lastWeek: b,
  accounts,
}: {
  thisWeek: WeekNumbers;
  lastWeek: WeekNumbers;
  accounts: AccountsView;
}) {
  const n = (value: number | null) => <Num value={value} />;
  return (
    <Panel title="This week">
      {/* As many columns as fit tables at their widest one's least width (the usage tables'), so none runs into the next. */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] items-start gap-x-10 gap-y-5">
        <Group title="Runs">
          {plainRows([
            ['All paths', n(runCount(a)), n(runCount(b))],
            [PATH_LABELS.small, n(a.runs.small), n(b.runs.small)],
            [PATH_LABELS.full, n(a.runs.full), n(b.runs.full)],
            [PATH_LABELS.plan, n(a.runs.plan), n(b.runs.plan)],
          ])}
        </Group>
        <Group title="Findings">
          {plainRows([
            ['Found', n(a.findings.total), n(b.findings.total)],
            ['Acted on', n(a.findings.actedOn), n(b.findings.actedOn)],
            ['Open', n(a.findings.open), n(b.findings.open)],
          ])}
        </Group>
        <UsageGroup
          title="Usage this week (%)"
          accounts={accounts}
          a={a.estimates.byAccount}
          b={b.estimates.byAccount}
          // The units this week's estimates left out, shown only when there are any.
          after={
            a.estimates.notEstimated > 0
              ? [['Not estimated', n(a.estimates.notEstimated), n(b.estimates.notEstimated)]]
              : []
          }
        />
        <UsageGroup title="Usage per run (%)" accounts={accounts} a={a.perRun} b={b.perRun} />
        <Group title="Warnings">
          {plainRows([
            ['Current', n(a.warnings), n(b.warnings)],
            ['New', n(a.newWarnings), n(b.newWarnings)],
          ])}
        </Group>
      </div>
    </Panel>
  );
}
