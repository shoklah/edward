import { useMemo, type ReactNode } from 'react';
import {
  closedFindings,
  foundFindings,
  parseTime,
  type AccountName,
  type AccountPct,
  type AccountsView,
  type RunFacts,
  type RunRow,
} from '@cwd/shared';
import { ChangeLink } from '../components/ChangeLink.tsx';
import { DataList, type ListColumn, type ListFact } from '../components/DataList.tsx';
import { Num, Text } from '../components/Num.tsx';
import { RunLink, runLabel, runName } from '../components/RunLink.tsx';
import { SummaryLink } from '../components/SummaryLink.tsx';
import { Time } from '../layout/StatusBanner.tsx';
import { formatUsage, pathLabel } from '../lib/format.ts';

/** A run as the Runs list takes it: a change's page gives its runs without their change, goal and summary. */
type ListedRun = RunFacts & Partial<Pick<RunRow, 'change' | 'goal' | 'summary'>>;

/** A unit's change, linking to the change's page, left out without one: the Runs and Sessions lists' and a goal's
 * sessions' alike. */
export const CHANGE_FACT: ListFact<Partial<Pick<RunRow, 'change'>>> = [
  'Change',
  (u) => (u.change ? <ChangeLink changeKey={u.change.key} title={u.change.title} /> : null),
];
/** A unit's Change and Goal facts, the Runs and Sessions lists' alike, its goal's name left out without one. */
export const CHANGE_FACTS: ListFact<Partial<Pick<RunRow, 'change' | 'goal'>>>[] = [CHANGE_FACT, ['Goal', (u) => u.goal?.name ?? null]];
/** A run's or a change's summary, linking to its page, left out without one. */
export const SUMMARY_FACT: ListFact<Partial<Pick<RunRow, 'summary'>>> = [
  'Summary',
  (u) => (u.summary ? <SummaryLink summary={u.summary} /> : null),
];

/** The Runs list's columns, one usage column per account of `accounts`. */
const columnsOf = (accounts: AccountsView): ListColumn<ListedRun>[] => [
  {
    id: 'run',
    header: 'Run',
    wide: true,
    names: true,
    value: (r) => runName(r.headline, r.branch),
    cell: (r) => (
      <>
        <RunLink runKey={r.key} branch={r.branch} title={r.headline} />
        {r.beforeSteps && <span className="ml-2 text-xs font-normal text-muted-foreground">before steps</span>}
      </>
    ),
  },
  { id: 'project', header: 'Project', fold: true, value: (r) => r.project, cell: (r) => <Text value={r.project} /> },
  { id: 'path', header: 'Path', fold: true, value: (r) => pathLabel(r.path), cell: (r) => <Text value={pathLabel(r.path)} /> },
  {
    id: 'finished',
    header: 'Finished',
    fold: true,
    value: (r) => (r.finishedAt === null ? null : parseTime(r.finishedAt).getTime()),
    cell: (r) => (r.finishedAt === null ? <Text value={null} /> : <Time iso={r.finishedAt} />),
  },
  { id: 'found', header: 'Found', num: true, value: foundFindings, cell: (r) => <Num value={foundFindings(r)} /> },
  ...usageColumns(accounts, (r: ListedRun) => r.pcts),
  { id: 'warnings', header: 'Warnings', num: true, value: (r) => r.warnings, cell: (r) => <Num value={r.warnings} /> },
];

/** A value of the opened row (a count unless `format` says otherwise), left out when not known. */
const known = (value: number | null, format?: (n: number) => string) =>
  value === null ? null : <Num value={value} format={format} />;

/** A unit's or total's estimates on one account, null when it has no part on it. */
export const pctOn = (parts: AccountPct[], account: string | null) => parts.find((p) => p.account === account) ?? null;

/** The accounts usage is shown for: the response's, else (no account, an empty list or total) one unnamed account,
 * so it reads as before accounts. */
export const listedAccounts = (accounts: AccountsView): AccountName[] =>
  accounts.accounts.length > 0 ? accounts.accounts : [{ key: null, label: '', fableLimit: null }];

/** Whether usage is named by account: named accounts, and at least one to name. */
export const isNamed = (accounts: AccountsView) => accounts.named && accounts.accounts.length > 0;

/** A usage limit: all models, or Fable. */
export type Limit = 'all' | 'fable';

/** A limit's name where an account's usage lines or columns list it: "All models" or "Fable". */
export const limitLabel = (limit: Limit) => (limit === 'all' ? 'All models' : 'Fable');

/** One usage value a view shows: an account (the `index`-th of `listedAccounts`) and a limit, whether accounts are
 * named, and its value `of` a unit's or total's estimates (the dash's null when it has no part on the account). */
export type UsageEntry = {
  account: AccountName;
  index: number;
  limit: Limit;
  named: boolean;
  of: (parts: AccountPct[]) => number | null;
};

/** The usage values shown for `accounts`, one account after the other (`listedAccounts`): its all models, then its
 * Fable unless it has no Fable limit; every usage fact, column, line and chart is made from them, each caller naming
 * them its own way. */
export function usageEntries(accounts: AccountsView): UsageEntry[] {
  const named = isNamed(accounts);
  return listedAccounts(accounts).flatMap((account, index) =>
    (account.fableLimit === false ? (['all'] as const) : (['all', 'fable'] as const)).map((limit) => ({
      account,
      index,
      limit,
      named,
      of: (parts: AccountPct[]) => pctOn(parts, account.key)?.[limit] ?? null,
    })),
  );
}

/** A header's usage facts, of the estimates `parts` (a unit's or a total's), each value through `show`, one account
 * after the other (`usageEntries`): "All-models usage" and "Fable usage" while accounts aren't named, else
 * "<label>, all models" and "<label>, Fable", no Fable fact for an account with no Fable limit; the change, goal and
 * run pages' alike. */
export function usageFacts(
  accounts: AccountsView,
  parts: AccountPct[],
  show: (value: number | null) => ReactNode,
): [string, ReactNode][] {
  return usageEntries(accounts).map(({ account, limit, named, of }) => [
    named ? `${account.label}, ${limit === 'all' ? 'all models' : 'Fable'}` : limit === 'all' ? 'All-models usage' : 'Fable usage',
    show(of(parts)),
  ]);
}

/** A list's usage columns, one per account of `accounts`, folded when narrow, of the estimates `get` reads: "All models
 * (%)" while accounts aren't named, else "<label> (%)", a row's cell the dash under an account it has no part on; with no
 * accounts (an empty list), one unnamed "All models (%)" column, so an empty list reads as before accounts; the Runs,
 * Sessions and Changes lists' and a change's or goal's sessions' alike. */
export function usageColumns<T>(accounts: AccountsView, get: (row: T) => AccountPct[]): ListColumn<T>[] {
  return usageEntries(accounts)
    .filter((entry) => entry.limit === 'all')
    .map(({ account, index, named, of }) => {
      const value = (row: T) => of(get(row));
      return {
        id: `usage-${index}`,
        header: named ? `${account.label} (%)` : 'All models (%)',
        num: true,
        fold: true,
        value,
        cell: (row) => <Num value={value(row)} format={formatUsage} />,
      };
    });
}

/** A unit's Fable usage facts, an opened row's first, one per account of `accounts` with a Fable limit, of the
 * estimates `get` reads: "Fable (%)" while accounts aren't named, else "Fable, <label> (%)", each left out when not
 * known. */
export function fableFacts<T>(accounts: AccountsView, get: (row: T) => AccountPct[]): ListFact<T>[] {
  return usageEntries(accounts)
    .filter((entry) => entry.limit === 'fable')
    .map(({ account, named, of }) => [
      named ? `Fable, ${account.label} (%)` : 'Fable (%)',
      (row) => known(of(get(row)), formatUsage),
    ]);
}

/** The branch, only when the title names the run: an untitled run's Run cell is already its branch. */
const BRANCH: ListFact<ListedRun> = ['Branch', (r) => (r.headline ? r.branch : null)];
const COUNTS: ListFact<ListedRun>[] = [
  ['Time (min)', (r) => known(r.minutes)],
  ['Tasks', (r) => known(r.tasks)],
];
const CLOSED: ListFact<ListedRun> = ['Closed findings', (r) => known(closedFindings(r))];

const factsOf = (accounts: AccountsView): ListFact<ListedRun>[] => [
  ...fableFacts(accounts, (r: ListedRun) => r.pcts),
  ...CHANGE_FACTS,
  SUMMARY_FACT,
  BRANCH,
  ...COUNTS,
  ['Waves', (r) => known(r.tasks === null ? null : r.waves)],
  CLOSED,
  ['Stops', (r) => known(r.stops)],
];
/** A change's runs: no change, goal, summary, waves or stops. */
const changeRunFactsOf = (accounts: AccountsView): ListFact<ListedRun>[] => [
  ...fableFacts(accounts, (r: ListedRun) => r.pcts),
  BRANCH,
  ...COUNTS,
  CLOSED,
];

/** The Runs list: newest first as the API gives them, its title (else its branch) linking to its page, a row opening
 * to its Fable usage, change, goal, summary's link, branch and other counts; one value per cell, the unit in the header. With `of`, the
 * runs of one change (a change's page): no Warnings column, no change, goal, summary, waves or stops, and Project and Path only as `of` asks
 * (several projects, a plan record). Its usage columns and Fable facts follow `accounts`, the response's. */
export function RunsTable({
  runs,
  accounts,
  of,
}: {
  runs: ListedRun[];
  accounts: AccountsView;
  of?: { project: boolean; path: boolean };
}) {
  const all = !of;
  const project = of?.project ?? true;
  const path = of?.path ?? true;
  const columns = useMemo(
    () =>
      columnsOf(accounts).filter(
        (c) => (c.id !== 'project' || project) && (c.id !== 'path' || path) && (c.id !== 'warnings' || all),
      ),
    [accounts, project, path, all],
  );
  const facts = useMemo(() => (all ? factsOf(accounts) : changeRunFactsOf(accounts)), [accounts, all]);
  return (
    <DataList
      rows={runs}
      rowKey={(r) => r.key}
      name={(r) => runLabel(r.headline, r.branch)}
      columns={columns}
      facts={facts}
      label="Runs table"
      empty={
        all
          ? 'No runs in this period. A run shows here once its record is written and imported.'
          : 'No runs yet. A run shows here once its record is written and imported.'
      }
    />
  );
}
