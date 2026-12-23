import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { parseTime } from '@cwd/shared';
import { formatDayTime } from '../lib/format.ts';
import { HTML_TEXT, NO_ACCOUNT, TWO_ACCOUNTS } from '../test/runs.ts';
import { cells, expectNoJoined, openedRow, visibleTerms, visibleValues, width } from '../test/table.ts';
import { designChange, markupChange, syncChange, twoAccountChanges } from '../test/work.ts';
import { ChangesTable } from './ChangesTable.tsx';

const meta = { component: ChangesTable, args: { label: 'Offline sync table', rows: [], project: true, accounts: NO_ACCOUNT } } satisfies Meta<
  typeof ChangesTable
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  args: { accounts: { accounts: [], named: false } },
  play: async ({ canvas }) => {
    // The API sends no accounts for an empty list: it keeps its one unnamed usage column.
    await expect(canvas.getByText('All models (%)').closest('th')).toBeInTheDocument();
    await expect(canvas.getByRole('region', { name: 'Offline sync table' })).toBeVisible();
    await expect(canvas.getByText('No changes in this period.')).toBeVisible();
  },
};

/** Full: a row per change, its title linking to its page, one value per cell with the unit in the header, its runs and
 * sessions in the row it opens to; a change with other projects shows "+N", whose tooltip names the shown ones and
 * counts the rest; a markup title is text. */
export const Full: Story = {
  args: { rows: [syncChange, markupChange, designChange] },
  decorators: [width(1000)],
  play: async ({ canvas, canvasElement, userEvent }) => {
    const [head, sync, markup, design] = canvas.getAllByRole('row');
    await expect(within(head).getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Change',
      'Project',
      'Path',
      'Stage',
      'Last activity',
      'Findings',
      'All models (%)',
    ]);
    for (const th of within(head).getAllByRole('columnheader')) await expect(th).toBeVisible();
    await expectNoJoined(canvasElement);
    await expect(cells(sync)).toEqual([
      syncChange.title,
      'lantern-notes+2',
      'Full',
      'Implementation',
      formatDayTime(parseTime(syncChange.lastActivity!)),
      '23',
      '4.9',
    ]);
    await expect(within(sync).getByRole('link', { name: syncChange.title })).toHaveAttribute(
      'href',
      `/work/changes/${syncChange.key}`,
    );
    // The markup title is text, not an element.
    await expect(within(markup).getByRole('link', { name: HTML_TEXT })).toBeVisible();
    await expect(canvasElement.querySelector('img')).toBeNull();
    await expect(cells(markup)[1]).toBe('lantern-notes');
    // Not known: the dashes, read out; a project no stored run has.
    await expect(cells(design)).toEqual([designChange.title, 'Other project', 'Full', 'Design', '–not known', '–not known', '–not known']);
    for (const th of within(head).getAllByRole('columnheader').slice(5)) await expect(th).toHaveClass('text-right');
    await userEvent.hover(within(sync).getByText('+2'));
    await expect(await within(document.body).findByRole('tooltip')).toHaveTextContent('tidepool-api, 1 other project');

    // A row opens to its Fable usage (left out when not known), the units not estimated (left out at 0), its summary
    // (left out without one), then its runs and sessions, zero included.
    const toggle = canvas.getByRole('button', { name: `Details of ${designChange.title}` });
    await userEvent.click(toggle);
    const opened = openedRow(toggle);
    await expect(visibleTerms(opened)).toEqual(['Not estimated', 'Runs', 'Sessions']);
    await expect(visibleValues(opened)).toEqual(['1', '0', '1']);
    const markupToggle = canvas.getByRole('button', { name: `Details of ${HTML_TEXT}` });
    await userEvent.click(markupToggle);
    const markupOpened = openedRow(markupToggle);
    await expect(visibleTerms(markupOpened)).toEqual(['Fable (%)', 'Summary', 'Runs', 'Sessions']);
    await expect(visibleValues(markupOpened)).toEqual(['0.0', 'Read the summary', '1', '1']);
    // A change of one run has its run's summary, linked before its page arrives too.
    await expect(within(markupOpened).getByRole('link', { name: 'Read the summary' })).toHaveAttribute(
      'href',
      `/runs/${markupChange.summary!.key}/summary`,
    );
  },
};

/** Two accounts: one usage column per account, named by its label, a change's cell the dash under an account it
 * didn't use; an opened row's Fable fact names its account, and an account with no Fable limit has none. */
export const TwoAccounts: Story = {
  args: { rows: twoAccountChanges, accounts: TWO_ACCOUNTS },
  decorators: [width(1000)],
  play: async ({ canvas, canvasElement, userEvent }) => {
    const [head, sync, markup, design] = canvas.getAllByRole('row');
    await expect(within(head).getAllByRole('columnheader').map((th) => th.textContent).slice(6)).toEqual(['Kestrel (%)', 'Juniper (%)']);
    await expect(cells(sync).slice(6)).toEqual(['3.2', '1.7']);
    await expect(cells(markup).slice(6)).toEqual(['–not known', '0.2']);
    await expect(cells(design).slice(6)).toEqual(['–not known', '–not known']);
    await expectNoJoined(canvasElement);

    const toggle = canvas.getByRole('button', { name: `Details of ${syncChange.title}` });
    await userEvent.click(toggle);
    await expect(visibleTerms(openedRow(toggle))).toEqual(['Fable, Kestrel (%)', 'Not estimated', 'Summary', 'Runs', 'Sessions']);
    await expect(visibleValues(openedRow(toggle))[0]).toBe('2.1');
    await expect(within(openedRow(toggle)).getByRole('link', { name: 'Read the summary' })).toHaveAttribute(
      'href',
      `/work/changes/${syncChange.key}/summary`,
    );
  },
};

/** Two accounts, narrow: under 768 px both account columns fold into the opened row, before its Fable fact. */
export const TwoAccountsNarrow: Story = {
  args: { rows: twoAccountChanges, accounts: TWO_ACCOUNTS },
  decorators: [width(375)],
  play: async ({ canvas, userEvent }) => {
    const head = canvas.getAllByRole('row')[0];
    for (const name of ['Kestrel (%)', 'Juniper (%)']) await expect(within(head).getByText(name).closest('th')).not.toBeVisible();
    const toggle = canvas.getByRole('button', { name: `Details of ${syncChange.title}` });
    await userEvent.click(toggle);
    await expect(visibleTerms(openedRow(toggle)).slice(3, 6)).toEqual(['Kestrel (%)', 'Juniper (%)', 'Fable, Kestrel (%)']);
  },
};

/** Without the Project column. */
export const NoProject: Story = {
  args: { rows: [syncChange], project: false },
  play: async ({ canvas }) => {
    const [head] = canvas.getAllByRole('row');
    await expect(within(head).queryByRole('columnheader', { name: 'Project' })).toBeNull();
    await expect(within(head).getAllByRole('columnheader')).toHaveLength(6);
  },
};

/** Narrow: under 768 px the list keeps Change, Stage and Findings; Project, Path, Last activity and All models open first
 * under a row. */
export const Narrow: Story = {
  args: { rows: [syncChange, designChange] },
  decorators: [width(375)],
  play: async ({ canvas, userEvent }) => {
    const head = canvas.getAllByRole('row')[0];
    for (const name of ['Change', 'Stage', 'Findings']) await expect(within(head).getByRole('columnheader', { name })).toBeVisible();
    for (const name of ['Project', 'Path', 'Last activity', 'All models (%)'])
      await expect(within(head).getByText(name).closest('th')).not.toBeVisible();
    const toggle = canvas.getByRole('button', { name: `Details of ${syncChange.title}` });
    await userEvent.click(toggle);
    await expect(visibleTerms(openedRow(toggle))).toEqual([
      'Project',
      'Path',
      'Last activity',
      'All models (%)',
      'Fable (%)',
      'Not estimated',
      'Summary',
      'Runs',
      'Sessions',
    ]);
  },
};
