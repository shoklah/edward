import { useMemo } from 'react';
import { parseTime, type AccountsView, type WorkSessionRow } from '@cwd/shared';
import { DataList, type ListColumn, type ListFact } from '../components/DataList.tsx';
import { Num, Unknown } from '../components/Num.tsx';
import { RunLink } from '../components/RunLink.tsx';
import { SessionLink } from '../components/SessionLink.tsx';
import { Time } from '../layout/StatusBanner.tsx';
import { STAGE_LABELS, formatLength, sessionName } from '../lib/format.ts';
import { CHANGE_FACT, fableFacts, usageColumns } from '../runs/RunsTable.tsx';
import { ALIGNED } from './ChangesTable.tsx';
import { MODEL_FACT } from '../sessions/SessionsTable.tsx';

/** Who started a session: the starter's title, "Another session" when showing mode hides it or it isn't stored, else the dash read
 * "started by you". */
function StartedBy({ by }: { by: WorkSessionRow['startedBy'] }) {
  if (!by) return <Unknown label="started by you" />;
  return <>{by.key === null ? 'Another session' : sessionName(by.title)}</>;
}

/** A change's or goal's sessions' columns, one usage column per account of `accounts`. */
const columnsOf = (accounts: AccountsView): ListColumn<WorkSessionRow>[] => [
  {
    id: 'session',
    header: 'Session',
    wide: true,
    names: true,
    value: (s) => s.title,
    cell: (s) => <SessionLink sessionKey={s.key} title={s.title} />,
  },
  { id: 'step', header: 'Step', width: ALIGNED.stage, value: (s) => STAGE_LABELS[s.step], cell: (s) => STAGE_LABELS[s.step] },
  {
    id: 'started',
    header: 'Started',
    fold: true,
    width: ALIGNED.time,
    value: (s) => parseTime(s.start).getTime(),
    cell: (s) => <Time iso={s.start} />,
  },
  { id: 'length', header: 'Length', num: true, width: ALIGNED.count, value: (s) => s.minutes, cell: (s) => <Num value={s.minutes} format={formatLength} /> },
  ...usageColumns(accounts, (s: WorkSessionRow) => s.pcts),
];

/** Who started it, its models and its held run, after its Fable usage (and, on a goal's page, its change). */
const SESSION_FACTS: ListFact<WorkSessionRow>[] = [
  ['Started by', (s) => <StartedBy by={s.startedBy} />],
  MODEL_FACT,
  ['Run', (s) => (s.run ? <RunLink runKey={s.run.key} branch={s.run.branch} title={s.run.title} /> : null)],
];
/** Its Fable usage first, then (with `change`, on a goal's page) its change, linking to the change's page, as the Runs and
 * Sessions lists show it. */
const factsOf = (accounts: AccountsView, change: boolean): ListFact<WorkSessionRow>[] => [
  ...fableFacts(accounts, (s: WorkSessionRow) => s.pcts),
  ...(change ? [CHANGE_FACT] : []),
  ...SESSION_FACTS,
];

/** A change's or goal's Sessions list, as the API orders them: each title linking to the session in the Sessions
 * view, its step, start, length and all-models usage, a row opening to its Fable usage, (with `change`) its change, its
 * starter, models and held run; its usage columns and Fable facts follow `accounts`, the response's. */
export function SessionsByWork({
  sessions,
  accounts,
  change,
}: {
  sessions: WorkSessionRow[];
  accounts: AccountsView;
  change: boolean;
}) {
  const columns = useMemo(() => columnsOf(accounts), [accounts]);
  const facts = useMemo(() => factsOf(accounts, change), [accounts, change]);
  return (
    <DataList
      rows={sessions}
      rowKey={(s) => s.key}
      name={(s) => sessionName(s.title)}
      columns={columns}
      facts={facts}
      label="Sessions table"
      empty="No sessions here yet. A session shows here once its transcript is imported."
    />
  );
}
