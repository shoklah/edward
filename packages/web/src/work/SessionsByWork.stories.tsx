import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { parseTime } from '@cwd/shared';
import { formatDayTime } from '../lib/format.ts';
import { HTML_TEXT, NO_ACCOUNT } from '../test/runs.ts';
import { cells, expectNoJoined, openedRow, visibleTerms, visibleValues, width } from '../test/table.ts';
import { changeFull, changeTwoAccounts } from '../test/work.ts';
import { SessionsByWork } from './SessionsByWork.tsx';

const meta = { component: SessionsByWork, args: { sessions: changeFull.sessions, change: false, accounts: NO_ACCOUNT } } satisfies Meta<
  typeof SessionsByWork
>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Full, on a change's page: each session's title links to it in the Sessions view; a row opens to who started it
 * ("Another session" when showing mode hides it, the dash read "started by you" when none), its models and its held
 * run, linking to the run's page, the run left out when none; a title with markup shows as text. */
export const Full: Story = {
  decorators: [width(1000)],
  play: async ({ canvas, canvasElement, userEvent }) => {
    const table = canvas.getByRole('region', { name: 'Sessions table' });
    await expect(table).toHaveAttribute('tabindex', '0');
    await expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Session',
      'Step',
      'Started',
      'Length',
      'All models (%)',
    ]);
    for (const th of within(table).getAllByRole('columnheader')) await expect(th).toBeVisible();
    const rows = within(table).getAllByRole('row').slice(1);
    await expect(rows).toHaveLength(changeFull.sessions.length);
    const [first, second, third, fourth, fifth] = changeFull.sessions;
    await expect(within(rows[0]).getByRole('link', { name: first.title! })).toHaveAttribute(
      'href',
      `/work?view=sessions&session=${first.key}`,
    );
    await expect(cells(rows[0])).toEqual(['Design offline sync', 'Design', formatDayTime(parseTime(first.start)), '2 h 44', '0.5']);
    await expect(within(rows[4]).getByRole('link', { name: HTML_TEXT })).toHaveAttribute('href', `/work?view=sessions&session=${fifth.key}`);
    await expect(canvasElement.querySelector('img')).toBeNull();
    await expectNoJoined(table);

    // A row opens to its facts; started by you, no run: the run is left out.
    const open = async (title: string | null) => {
      const toggle = canvas.getByRole('button', { name: `Details of ${title}` });
      await userEvent.click(toggle);
      return openedRow(toggle);
    };
    const firstOpened = await open(first.title);
    await expect(visibleTerms(firstOpened)).toEqual(['Fable (%)', 'Started by', 'Model']);
    await expect(visibleValues(firstOpened)).toEqual(['0.3', '–started by you', 'Fable 5.2']);
    await expect(visibleValues(await open(second.title))[1]).toBe(second.startedBy!.title);
    await expect(third.startedBy).toEqual({ key: null, title: null });
    await expect(visibleValues(await open(third.title))[1]).toBe('Another session');
    const fourthOpened = await open(fourth.title);
    await expect(visibleTerms(fourthOpened)).toEqual(['Fable (%)', 'Started by', 'Model', 'Run']);
    await expect(within(fourthOpened).getByRole('link', { name: fourth.run!.title! })).toHaveAttribute('href', `/runs/${fourth.run!.key}`);
  },
};

/** On a goal's page: a row opens first to its change, linking to the change's page. */
export const WithChange: Story = {
  args: { change: true },
  decorators: [width(1000)],
  play: async ({ canvas, userEvent }) => {
    const table = canvas.getByRole('region', { name: 'Sessions table' });
    await expect(within(table).getAllByRole('columnheader').map((th) => th.textContent).slice(0, 2)).toEqual(['Session', 'Step']);
    const first = changeFull.sessions[0];
    const toggle = canvas.getByRole('button', { name: `Details of ${first.title}` });
    await userEvent.click(toggle);
    const opened = openedRow(toggle);
    await expect(visibleTerms(opened)).toEqual(['Fable (%)', 'Change', 'Started by', 'Model']);
    await expect(within(opened).getByRole('link', { name: changeFull.title })).toHaveAttribute('href', `/work/changes/${changeFull.key}`);
  },
};

/** Narrow: under 768 px the list keeps Session, Step and Length; Started and All models open first under a row. */
export const Narrow: Story = {
  args: { change: true },
  decorators: [width(375)],
  play: async ({ canvas, userEvent }) => {
    const head = canvas.getAllByRole('row')[0];
    for (const name of ['Session', 'Step', 'Length']) await expect(within(head).getByRole('columnheader', { name })).toBeVisible();
    for (const name of ['Started', 'All models (%)']) await expect(within(head).getByText(name).closest('th')).not.toBeVisible();
    const first = changeFull.sessions[0];
    const toggle = canvas.getByRole('button', { name: `Details of ${first.title}` });
    await userEvent.click(toggle);
    await expect(visibleTerms(openedRow(toggle))).toEqual(['Started', 'All models (%)', 'Fable (%)', 'Change', 'Started by', 'Model']);
  },
};

/** Two accounts: one usage column per account, named by its label, a session's cell the dash under an account it
 * didn't use; an opened row's Fable fact names its account, and an account with no Fable limit has none. */
export const TwoAccounts: Story = {
  args: { sessions: changeTwoAccounts.sessions, accounts: changeTwoAccounts },
  decorators: [width(1000)],
  play: async ({ canvas, canvasElement, userEvent }) => {
    const table = canvas.getByRole('region', { name: 'Sessions table' });
    await expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Session',
      'Step',
      'Started',
      'Length',
      'Kestrel (%)',
      'Juniper (%)',
    ]);
    const [kestrel, juniper] = within(table).getAllByRole('row').slice(1);
    await expect(cells(kestrel).slice(4)).toEqual(['0.5', '–not known']);
    await expect(cells(juniper).slice(4)).toEqual(['–not known', '0.3']);
    await expectNoJoined(canvasElement);

    const [first, second] = changeTwoAccounts.sessions;
    const toggle = canvas.getByRole('button', { name: `Details of ${first.title}` });
    await userEvent.click(toggle);
    await expect(visibleTerms(openedRow(toggle))).toEqual(['Fable, Kestrel (%)', 'Started by', 'Model']);
    await expect(visibleValues(openedRow(toggle))[0]).toBe('0.3');
    const juniperToggle = canvas.getByRole('button', { name: `Details of ${second.title}` });
    await userEvent.click(juniperToggle);
    await expect(visibleTerms(openedRow(juniperToggle))).toEqual(['Started by', 'Model']);
  },
};

/** Two accounts, narrow: under 768 px both account columns fold into the opened row, before its Fable fact. */
export const TwoAccountsNarrow: Story = {
  args: { sessions: changeTwoAccounts.sessions, accounts: changeTwoAccounts },
  decorators: [width(375)],
  play: async ({ canvas, userEvent }) => {
    const head = canvas.getAllByRole('row')[0];
    for (const name of ['Kestrel (%)', 'Juniper (%)']) await expect(within(head).getByText(name).closest('th')).not.toBeVisible();
    const toggle = canvas.getByRole('button', { name: `Details of ${changeTwoAccounts.sessions[0].title}` });
    await userEvent.click(toggle);
    await expect(visibleTerms(openedRow(toggle)).slice(0, 4)).toEqual(['Started', 'Kestrel (%)', 'Juniper (%)', 'Fable, Kestrel (%)']);
  },
};

/** A session with no title is unknown to the Session sort, so it sorts last either way. */
export const SortUntitled: Story = {
  args: { sessions: [{ ...changeFull.sessions[0], key: 'untitled', title: null }, changeFull.sessions[1], changeFull.sessions[0]] },
  play: async ({ canvas, userEvent }) => {
    const heads = () => canvas.getAllByRole('row').slice(1).map((row) => cells(row)[0]);
    const sort = canvas.getByRole('button', { name: 'Session' });
    await userEvent.click(sort);
    await expect(heads()).toEqual(['Design offline sync', 'Design offline sync, after handoff', 'no title']);
    await userEvent.click(sort);
    await expect(heads()).toEqual(['Design offline sync, after handoff', 'Design offline sync', 'no title']);
  },
};

/** Empty: one line saying how the table fills. */
export const Empty: Story = {
  args: { sessions: [], accounts: { accounts: [], named: false } },
  play: async ({ canvas }) => {
    // The API sends no accounts for an empty list: it keeps its one unnamed usage column.
    await expect(canvas.getByText('All models (%)').closest('th')).toBeInTheDocument();
    await expect(canvas.getByText('No sessions here yet. A session shows here once its transcript is imported.')).toBeVisible();
  },
};
