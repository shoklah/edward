import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { emptyHome, fullHome, homeTwoAccounts } from '../test/home.ts';
import { WeeklyCharts } from './WeeklyCharts.tsx';

const meta = { component: WeeklyCharts } satisfies Meta<typeof WeeklyCharts>;
export default meta;
type Story = StoryObj<typeof meta>;

const NOTE = /show what was stored; the reporter can no longer read them/;

/** Empty: twelve weeks of nothing, no coverage known, so no note. */
export const Empty: Story = {
  args: { charts: emptyHome.charts, coverageFrom: null, accounts: emptyHome },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('heading', { name: 'Findings by week, by step' })).toBeVisible();
    await expect(canvas.getByRole('heading', { name: 'All-models usage by week (%)' })).toBeVisible();
    await expect(canvas.getByRole('heading', { name: 'Warnings by week' })).toBeVisible();
    await expect(canvas.queryByText(NOTE)).toBeNull();
    // The findings chart has its own row; the usage and warnings charts share the grid under it.
    const findings = canvas.getByRole('region', { name: 'Findings by week, by step' });
    const usage = canvas.getByRole('region', { name: 'All-models usage by week (%)' });
    const grid = usage.parentElement!;
    await expect(grid).toHaveClass('grid');
    await expect([...grid.children]).toEqual([usage, canvas.getByRole('region', { name: 'Warnings by week' })]);
    await expect(grid.contains(findings)).toBe(false);
    await expect(findings.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  },
};

/** Full: the reporter's coverage starts after the first charted week, so the page says so. */
export const Full: Story = {
  args: { charts: fullHome.charts, coverageFrom: fullHome.coverageFrom, accounts: fullHome },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText(NOTE)).toHaveTextContent(
      'Weeks before Oct 5 show what was stored; the reporter can no longer read them.',
    );
    await expect(canvas.getAllByRole('img')).toHaveLength(3);

    // The table view carries every number, so no value hangs on a color alone.
    // A disclosure, closed until opened.
    const summary = canvas.getByText('The charts as a table');
    await expect(summary.tagName).toBe('SUMMARY');
    await expect(summary.closest('details')).not.toHaveAttribute('open');
    await userEvent.click(summary);
    await expect(summary.closest('details')).toHaveAttribute('open');
    const table = within(canvas.getByRole('table'));
    // The usage columns: all models, Fable and the units left out, each a number under a header naming its unit.
    for (const name of ['All models (%)', 'Fable (%)', 'Not estimated']) {
      await expect(table.getByRole('columnheader', { name })).toHaveClass('text-right', 'tabular-nums');
    }
    await expect(table.queryByRole('columnheader', { name: 'Cost ($)' })).toBeNull();
    await expect(table.getAllByRole('row')).toHaveLength(13);
    const lastWeek = table.getAllByRole('row').at(-1)!;
    await expect(within(lastWeek).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
      '5', '3', '9', '0', '6', '5', '1', '0', '3.4', '2.0', '1', '12',
    ]);
    const firstWeek = table.getAllByRole('row')[1];
    await expect(within(firstWeek).getAllByRole('cell').slice(-4).map((cell) => cell.textContent)).toEqual([
      '–not known', '–not known', '0', '0',
    ]);
  },
};

/** Coverage from inside the first charted week: every charted week is the reporter's, so no note. */
export const CoveredFromTheFirstWeek: Story = {
  args: { charts: fullHome.charts, coverageFrom: '2026-08-25T10:00:00Z', accounts: fullHome },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('heading', { name: 'All-models usage by week (%)' })).toBeVisible();
    await expect(canvas.queryByText(NOTE)).toBeNull();
  },
};

/** Two accounts: one all-models usage chart per account, each on its own axis and named by its label, then the
 * warnings chart; the table view has an all-models column per account and Fable for Kestrel only. */
export const TwoAccounts: Story = {
  args: { charts: homeTwoAccounts.charts, coverageFrom: null, accounts: homeTwoAccounts },
  play: async ({ canvas, userEvent }) => {
    const names = canvas.getAllByRole('img').map((img) => img.getAttribute('aria-label')!.split(':')[0]);
    await expect(names).toEqual([
      'Findings by week, by step',
      'Kestrel, all-models usage by week (%)',
      'Juniper, all-models usage by week (%)',
      'Warnings by week',
    ]);
    await expect(canvas.queryByRole('heading', { name: 'All-models usage by week (%)' })).toBeNull();
    // The charts under the findings chart share one grid, the odd one out keeping its column's width.
    const kestrel = canvas.getByRole('region', { name: 'Kestrel, all-models usage by week (%)' });
    const grid = kestrel.parentElement!;
    await expect(grid).toHaveClass('grid');
    await expect([...grid.children]).toEqual([
      kestrel,
      canvas.getByRole('region', { name: 'Juniper, all-models usage by week (%)' }),
      canvas.getByRole('region', { name: 'Warnings by week' }),
    ]);
    const widthOf = (el: Element) => Math.round(el.getBoundingClientRect().width);
    await expect(widthOf(grid.children[2])).toBe(widthOf(kestrel));

    await userEvent.click(canvas.getByText('The charts as a table'));
    const table = within(canvas.getByRole('table'));
    const heads = table.getAllByRole('columnheader').map((th) => th.textContent);
    await expect(heads.slice(-5)).toEqual([
      'Kestrel, all models (%)',
      'Kestrel, Fable (%)',
      'Juniper, all models (%)',
      'Not estimated',
      'Warnings',
    ]);
    const lastWeek = table.getAllByRole('row').at(-1)!;
    await expect(within(lastWeek).getAllByRole('cell').slice(-5).map((cell) => cell.textContent)).toEqual([
      '3.4', '2.0', '1.3', '1', '12',
    ]);
    const firstWeek = table.getAllByRole('row')[1];
    await expect(within(firstWeek).getAllByRole('cell').slice(-5).map((cell) => cell.textContent)).toEqual([
      '–not known', '–not known', '–not known', '0', '0',
    ]);
  },
};
