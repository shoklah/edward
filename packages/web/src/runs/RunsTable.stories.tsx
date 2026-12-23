import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { HTML_TEXT, NO_ACCOUNT, fullRun, oldRun, runsTwoAccounts, smallRun } from '../test/runs.ts';
import { cells, expectNoJoined, visibleTerms, visibleValues, width } from '../test/table.ts';
import { RunsTable } from './RunsTable.tsx';

const meta = { component: RunsTable, args: { accounts: NO_ACCOUNT } } satisfies Meta<typeof RunsTable>;
export default meta;
type Story = StoryObj<typeof meta>;

const EMPTY = 'No runs in this period. A run shows here once its record is written and imported.';

export const Empty: Story = {
  args: { runs: [], accounts: { accounts: [], named: false } },
  play: async ({ canvas }) => {
    // The API sends no accounts for an empty list: it keeps its one unnamed usage column.
    await expect(canvas.getByText('All models (%)').closest('th')).toBeInTheDocument();
    await expect(canvas.getByRole('table')).toBeVisible();
    await expect(canvas.getByText(EMPTY)).toBeVisible();
  },
};

/** Full: one row per run, its title (else its branch) linking to its page, one value per cell with the unit in the
 * header; a record from before steps says so in muted text and shows the dash for what it can't give. Its change
 * (linking to the change's page), goal, branch and other counts open under a row, the ones not known left out. */
export const Full: Story = {
  args: { runs: [{ ...smallRun, minutes: 25.4 }, fullRun, oldRun] },
  decorators: [width(1000)],
  play: async ({ canvas, canvasElement, userEvent }) => {
    const [head, ...rows] = canvas.getAllByRole('row');
    await expect(within(head).getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Run',
      'Project',
      'Path',
      'Finished',
      'Found',
      'All models (%)',
      'Warnings',
    ]);
    for (const th of within(head).getAllByRole('columnheader')) await expect(th).toBeVisible();
    await expect(rows).toHaveLength(3);
    await expect(canvas.getByRole('region', { name: 'Runs table' })).toHaveAttribute('tabindex', '0');

    // Run, Project, Path, Finished, Found, All models, Warnings; a run with a title is named by it.
    const full = cells(rows[1]);
    await expect(within(rows[1]).getByRole('link', { name: fullRun.headline! })).toHaveAttribute('href', `/runs/${fullRun.key}`);
    await expect(within(rows[1]).queryByRole('link', { name: 'feat/search' })).toBeNull();
    await expect(full[1]).toBe('atlas');
    await expect(full[2]).toBe('Full');
    await expect(full.slice(4)).toEqual(['6', '0.6', '1']);
    await expect(within(head).queryByText(/cost/i)).toBeNull();

    // Before steps: muted text, not a badge; what it can't give is the dash, read as "not known".
    const old = within(rows[2]);
    const mark = old.getByText('before steps');
    await expect(mark).toHaveClass('text-muted-foreground');
    const usage = rows[2].querySelectorAll('td')[5];
    await expect(usage).toHaveTextContent('–');
    await expect(within(usage).getByText('not known')).toBeInTheDocument();

    // One value per cell.
    await expectNoJoined(canvasElement);

    // The first run, with no title, is named by its branch, so it opens to its Fable usage first (a known 0 shows
    // "0.0"), then its other counts without the branch again, no change or goal left out; the time is whole minutes.
    await userEvent.click(canvas.getByRole('button', { name: `Details of ${HTML_TEXT}` }));
    const opened = canvas.getAllByRole('row')[2];
    await expect(visibleTerms(opened)).toEqual(['Fable (%)', 'Time (min)', 'Tasks', 'Waves', 'Closed findings', 'Stops']);
    await expect(visibleValues(opened)).toEqual(['0.0', '25', '1', '0', '1', '0']);

    // A titled run's chevron reads its title, and its opened row its change, linking to the change's page, goal,
    // summary, linking to its page, and branch.
    await userEvent.click(canvas.getByRole('button', { name: `Details of ${fullRun.headline}` }));
    const fullOpened = canvas.getAllByRole('row')[4];
    await expect(visibleTerms(fullOpened).slice(0, 5)).toEqual(['Fable (%)', 'Change', 'Goal', 'Summary', 'Branch']);
    await expect(visibleValues(fullOpened).slice(0, 5)).toEqual([
      '0.3',
      fullRun.change!.title,
      fullRun.goal!.name,
      'Read the summary',
      'feat/search',
    ]);
    await expect(within(fullOpened).getByRole('link', { name: fullRun.change!.title })).toHaveAttribute(
      'href',
      `/work/changes/${fullRun.change!.key}`,
    );
    await expect(within(fullOpened).getByRole('link', { name: 'Read the summary' })).toHaveAttribute('href', `/runs/${fullRun.key}/summary`);

    // A record from before steps with no title knows nothing more, so wide it has no toggle.
    await expect(canvas.queryByRole('button', { name: 'Details of feat/import' })).toBeNull();

    // Free text with HTML in it shows as text.
    await expect(canvas.getByRole('link', { name: HTML_TEXT })).toBeVisible();
    await expect(canvasElement.querySelector('img')).toBeNull();
  },
};

/** Narrow: under 768 px the list keeps Run, Found and Warnings; Project, Path, Finished and All models open first
 * under a row, so a record from before steps with no title opens to them alone. */
export const Narrow: Story = {
  args: { runs: [fullRun, oldRun] },
  decorators: [width(375)],
  play: async ({ canvas, userEvent }) => {
    const head = canvas.getAllByRole('row')[0];
    for (const name of ['Run', 'Found', 'Warnings'])
      await expect(within(head).getByRole('columnheader', { name })).toBeVisible();
    for (const name of ['Project', 'Path', 'Finished', 'All models (%)'])
      await expect(within(head).getByText(name).closest('th')).not.toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: `Details of ${fullRun.headline}` }));
    await expect(visibleTerms(canvas.getAllByRole('row')[2])).toEqual([
      'Project',
      'Path',
      'Finished',
      'All models (%)',
      'Fable (%)',
      'Change',
      'Goal',
      'Summary',
      'Branch',
      'Time (min)',
      'Tasks',
      'Waves',
      'Closed findings',
      'Stops',
    ]);
    await userEvent.click(canvas.getByRole('button', { name: 'Details of feat/import' }));
    await expect(visibleTerms(canvas.getAllByRole('row').at(-1)!)).toEqual(['Project', 'Path', 'Finished', 'All models (%)']);
  },
};

/** Two accounts: one usage column per account, named by its label, a run's cell the dash under an account it didn't
 * use; an opened row's Fable fact names its account, and an account with no Fable limit has none. */
export const TwoAccounts: Story = {
  args: { runs: runsTwoAccounts.runs, accounts: runsTwoAccounts },
  decorators: [width(1000)],
  play: async ({ canvas, canvasElement, userEvent }) => {
    const [head, juniperOnly, both, old] = canvas.getAllByRole('row');
    await expect(within(head).getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Run',
      'Project',
      'Path',
      'Finished',
      'Found',
      'Kestrel (%)',
      'Juniper (%)',
      'Warnings',
    ]);
    for (const name of ['Kestrel (%)', 'Juniper (%)']) {
      await expect(canvas.getByRole('columnheader', { name })).toHaveClass('text-right', 'tabular-nums');
    }
    await expect(cells(juniperOnly).slice(4)).toEqual(['1', '–not known', '0.1', '0']);
    await expect(cells(both).slice(4)).toEqual(['6', '0.6', '0.2', '1']);
    await expect(cells(old).slice(5, 7)).toEqual(['–not known', '–not known']);
    await expectNoJoined(canvasElement);

    await userEvent.click(canvas.getByRole('button', { name: `Details of ${fullRun.headline}` }));
    const opened = canvas.getAllByRole('row')[3];
    await expect(visibleTerms(opened).slice(0, 2)).toEqual(['Fable, Kestrel (%)', 'Change']);
    await expect(visibleValues(opened)[0]).toBe('0.3');
    await expect(visibleTerms(opened)).not.toContain('Fable, Juniper (%)');
    await expect(visibleTerms(opened)).not.toContain('Fable (%)');
  },
};

/** Two accounts, narrow: under 768 px both account columns fold into the opened row, before its Fable fact. */
export const TwoAccountsNarrow: Story = {
  args: { runs: runsTwoAccounts.runs, accounts: runsTwoAccounts },
  decorators: [width(375)],
  play: async ({ canvas, userEvent }) => {
    const head = canvas.getAllByRole('row')[0];
    for (const name of ['Kestrel (%)', 'Juniper (%)']) await expect(within(head).getByText(name).closest('th')).not.toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: `Details of ${fullRun.headline}` }));
    const opened = canvas.getAllByRole('row')[3];
    await expect(visibleTerms(opened).slice(0, 6)).toEqual(['Project', 'Path', 'Finished', 'Kestrel (%)', 'Juniper (%)', 'Fable, Kestrel (%)']);
    await expect(visibleValues(opened).slice(3, 6)).toEqual(['0.6', '0.2', '0.3']);
  },
};

/** A run with no title and no branch: its link shows the muted dash, read out as "no branch", as its chevron's name. */
export const NoBranch: Story = {
  args: { runs: [{ ...fullRun, headline: null, branch: null }] },
  play: async ({ canvas }) => {
    const link = canvas.getByRole('link', { name: 'no branch' });
    await expect(link).toHaveTextContent('–');
    await expect(link.querySelector('.text-muted-foreground')).not.toBeNull();
    await expect(canvas.getByRole('button', { name: 'Details of no branch' })).toBeVisible();
  },
};

/** The runs of one change (a change's page): no Warnings column and no change, goal, summary, waves or stops in
 * the opened row; Project and Path only when the change asks for them (several projects, a plan record). */
export const OfAChange: Story = {
  args: { runs: [fullRun, { ...smallRun, path: 'plan' }], of: { project: true, path: true } },
  decorators: [width(1000)],
  play: async ({ canvas, userEvent }) => {
    await expect(within(canvas.getAllByRole('row')[0]).getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Run',
      'Project',
      'Path',
      'Finished',
      'Found',
      'All models (%)',
    ]);
    const rows = canvas.getAllByRole('row').slice(1);
    await expect(cells(rows[0]).slice(1, 3)).toEqual(['atlas', 'Full']);
    await expect(cells(rows[1])[2]).toBe('Plan');
    await expect(cells(rows[0]).slice(4)).toEqual(['6', '0.6']);
    await userEvent.click(canvas.getByRole('button', { name: `Details of ${fullRun.headline}` }));
    await expect(visibleTerms(canvas.getAllByRole('row')[2])).toEqual(['Fable (%)', 'Branch', 'Time (min)', 'Tasks', 'Closed findings']);
  },
};

/** One change's runs with neither column asked for, and none to list: its own empty line. */
export const OfAChangeEmpty: Story = {
  args: { runs: [], accounts: { accounts: [], named: false }, of: { project: false, path: false } },
  play: async ({ canvas }) => {
    // The API sends no accounts for an empty list: it keeps its one unnamed usage column.
    await expect(canvas.getByText('All models (%)').closest('th')).toBeInTheDocument();
    const heads = within(canvas.getAllByRole('row')[0]).getAllByRole('columnheader').map((th) => th.textContent);
    await expect(heads).not.toContain('Project');
    await expect(heads).not.toContain('Path');
    const empty = canvas.getByText('No runs yet. A run shows here once its record is written and imported.');
    await expect(empty).toHaveAttribute('colspan', '4');
  },
};
