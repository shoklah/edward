import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { parseTime } from '@cwd/shared';
import { formatDayTime } from '../lib/format.ts';
import { NO_ACCOUNT, fullRun, smallRun } from '../test/runs.ts';
import { otherSession, sessionsFull, sessionsTwoAccounts, twoRunSession } from '../test/sessions.ts';
import { expectNoJoined, visibleFact, visibleTerms, width, openedRow } from '../test/table.ts';
import { SessionsTable } from './SessionsTable.tsx';

const meta = { component: SessionsTable, args: { accounts: NO_ACCOUNT }, decorators: [width(1000)] } satisfies Meta<typeof SessionsTable>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The timeline's name: its session's name and start. */
const TIMELINE = `Timeline of Plan the search index, ${formatDayTime(parseTime(twoRunSession.start))}`;

/** Each body cell's text in a table, one array per row, leaving out any table nested in it. */
function cells(table: Element): string[][] {
  return [...table.querySelectorAll(':scope > tbody > tr')].map((tr) =>
    [...tr.querySelectorAll(':scope > td')].map((td) => td.textContent ?? ''),
  );
}

export const Empty: Story = {
  args: { sessions: [], accounts: { accounts: [], named: false } },
  play: async ({ canvas }) => {
    // The API sends no accounts for an empty list: it keeps its one unnamed usage column.
    await expect(canvas.getByText('All models (%)').closest('th')).toBeInTheDocument();
    await expect(canvas.getByRole('table')).toBeVisible();
    await expect(
      canvas.getByText('No sessions in this period. A session shows here once the reporter reads its transcript.'),
    ).toBeVisible();
  },
};

/** Full: a session's first glance; its title opens its facts, then its timeline, a small table of its own. */
export const Full: Story = {
  args: { sessions: sessionsFull.sessions },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const headers = canvas.getAllByRole('columnheader');
    await expect(headers.map((th) => th.textContent)).toEqual([
      'Session',
      'Project',
      'Started',
      'Length',
      'All models (%)',
      'Warnings',
    ]);
    for (const th of headers) await expect(th).toBeVisible();
    for (const name of ['Length', 'All models (%)', 'Warnings']) {
      await expect(canvas.getByRole('columnheader', { name })).toHaveClass('text-right', 'tabular-nums');
    }

    const rows = canvas.getAllByRole('row').slice(1);
    await expect(rows).toHaveLength(5);
    const [two, other, quiet, long] = rows.map((row) => within(row));

    // Lengths adapt to their size, right-aligned.
    for (const [row, length] of [
      [other, '12 min'],
      [two, '2 h 40'],
      [long, '3 d 11 h'],
    ] as const) {
      await expect(row.getByText(length).closest('td')).toHaveClass('text-right', 'tabular-nums');
    }
    // Usage in percent of the weekly limit, one decimal; a known value under 0.05 reads "<0.1"; no cost.
    await expect(two.getAllByRole('cell')[4]).toHaveTextContent('0.1');
    await expect(other.getAllByRole('cell')[4]).toHaveTextContent('<0.1');
    await expect(canvas.queryByRole('columnheader', { name: /cost/i })).toBeNull();
    await expect(other.getByText('Other project')).toBeVisible();
    // A non-zero Warnings count is orange.
    await expect(two.getAllByRole('cell')[5].firstElementChild).toHaveClass('text-warning-ink');
    await expect(quiet.getAllByRole('cell')[5].firstElementChild).not.toHaveClass('text-warning-ink');
    await expectNoJoined(canvasElement);

    // Closed, a row shows no facts or timeline; its title is the toggle.
    await expect(canvas.queryByRole('table', { name: TIMELINE })).toBeNull();
    const toggle = canvas.getByRole('button', { name: 'Plan the search index' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    // Open: its facts, in words and counts, Startup in words and a non-zero Never loaded orange.
    const opened = openedRow(toggle);
    await expect(visibleTerms(opened)).toEqual([
      'Fable (%)',
      'Change',
      'Goal',
      'ID',
      'Model',
      'Effort',
      'Skills',
      'Commands typed',
      'Never loaded',
      'Runs',
      'Startup',
    ]);
    // Its Fable usage first, a known 0 written "0.0"; its change links to the change's page and its goal is named.
    await expect(visibleFact(opened, 'Fable (%)').textContent).toBe('0.0');
    await expect(within(visibleFact(opened, 'Change')).getByRole('link', { name: twoRunSession.change!.title })).toHaveAttribute(
      'href',
      `/work/changes/${twoRunSession.change!.key}`,
    );
    await expect(visibleFact(opened, 'Goal').textContent).toBe(twoRunSession.goal!.name);
    await expect(within(visibleFact(opened, 'ID')).getByText('7d1e4b2a')).toBeVisible();
    // The ID keeps its copy button in the opened row.
    await expect(within(visibleFact(opened, 'ID')).getByRole('button', { name: 'Copy session ID' })).toBeVisible();
    await expect(visibleFact(opened, 'Model').textContent).toBe('Opus 5.5');
    await expect(visibleFact(opened, 'Effort').textContent).toBe('medium');
    await expect(['Skills', 'Commands typed', 'Never loaded', 'Runs', 'Startup'].map((t) => visibleFact(opened, t).textContent)).toEqual([
      '1',
      '3',
      '1',
      '2',
      'Loaded',
    ]);
    await expect(visibleFact(opened, 'Never loaded').firstElementChild).toHaveClass('text-warning-ink');
    await expect(visibleFact(opened, 'Startup').firstElementChild).not.toHaveClass('text-warning-ink');

    // Then the timeline as a small table in its own scrolling region: one value per cell, times on the 24-hour clock.
    await expect(canvas.getByRole('region', { name: `${TIMELINE} table` })).toBeVisible();
    const timeline = canvas.getByRole('table', { name: TIMELINE });
    const inTimeline = within(timeline);
    await expect(inTimeline.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Time', 'What', 'Name', 'Outcome']);
    // Muted column heads (`ColumnHead`), the body cells padded as they are.
    for (const th of inTimeline.getAllByRole('columnheader')) await expect(th).toHaveClass('px-2', 'py-1.5', 'text-muted-foreground');
    for (const td of inTimeline.getAllByRole('cell')) await expect(td).toHaveClass('px-2', 'py-1.5');
    const lines = cells(timeline);
    await expect(lines).toHaveLength(6);
    await expect(lines[0][0]).toMatch(/^Nov \d{1,2}, \d{2}:\d{2}$/);
    for (const line of lines) for (const cell of line) await expect(cell).not.toMatch(/AM|PM| · /);
    await expect(lines[0].slice(1)).toEqual(['Skill loaded', 'brainstorming', 'wrote a file']);
    await expect(lines[1].slice(1, 3)).toEqual(['Command typed', '/graphify']);
    await expect(lines[2].slice(1)).toEqual(['Command typed', '/grill-me', 'Its skill never loaded']);
    await expect(inTimeline.getByText('Its skill never loaded').closest('td')).toHaveClass('text-warning-ink');
    await expect(lines[3].slice(1, 3)).toEqual(['Run started', 'Search every note by title and body']);
    await expect(inTimeline.getByRole('link', { name: 'Search every note by title and body' })).toHaveAttribute('href', `/runs/${fullRun.key}`);
    await expect(inTimeline.getByRole('link', { name: 'fix/retry' })).toHaveAttribute('href', `/runs/${smallRun.key}`);
    await expectNoJoined(canvasElement);

    await userEvent.click(toggle);
    await expect(canvas.queryByRole('table', { name: TIMELINE })).toBeNull();

    // Missing startup is orange, a zero Never loaded isn't.
    const otherToggle = canvas.getByRole('button', { name: 'no title' });
    // A session's name is medium, an untitled one's "no title" regular and muted.
    await expect(otherToggle.closest('td')).toHaveClass('font-medium');
    await expect(otherToggle.lastElementChild).toHaveClass('font-normal', 'text-muted-foreground');
    await expect(canvas.getByRole('button', { name: 'Sketch the retry backoff' }).lastElementChild).not.toHaveClass('text-muted-foreground');
    await userEvent.click(otherToggle);
    const otherOpened = openedRow(otherToggle);
    // No change or goal: both left out.
    await expect(visibleTerms(otherOpened).slice(0, 2)).toEqual(['Fable (%)', 'ID']);
    await expect(visibleFact(otherOpened, 'Startup').firstElementChild).toHaveClass('text-warning-ink');
    await expect(visibleFact(otherOpened, 'Startup').textContent).toBe('Missing');
    await expect(visibleFact(otherOpened, 'Never loaded').firstElementChild).not.toHaveClass('text-warning-ink');

    // Two models: one per line in Model, their efforts beside them in Effort; an unknown startup is left out.
    const twoModels = canvas.getByRole('button', { name: 'Sketch the retry backoff' });
    await userEvent.click(twoModels);
    const twoOpened = openedRow(twoModels);
    await expect([...visibleFact(twoOpened, 'Model').children].map((line) => line.textContent)).toEqual(['Opus 5.5', 'Sonnet 5.5']);
    await expect([...visibleFact(twoOpened, 'Effort').children].map((line) => line.textContent)).toEqual(['high', '–not known']);
    await expect(visibleTerms(twoOpened)).not.toContain('Startup');
  },
};

/** Two accounts: one usage column per account, named by its label, a session's cell the dash under an account it
 * didn't use; an opened row's Fable fact names its account, and an account with no Fable limit has none. */
export const TwoAccounts: Story = {
  args: { sessions: sessionsTwoAccounts.sessions, accounts: sessionsTwoAccounts },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await expect(canvas.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Session',
      'Project',
      'Started',
      'Length',
      'Kestrel (%)',
      'Juniper (%)',
      'Warnings',
    ]);
    const [kestrel, juniper] = cells(canvas.getByRole('table'));
    await expect(kestrel.slice(4, 6)).toEqual(['0.3', '–not known']);
    await expect(juniper.slice(4, 6)).toEqual(['–not known', '<0.1']);
    await expectNoJoined(canvasElement);

    const toggle = canvas.getByRole('button', { name: 'Plan the search index' });
    await userEvent.click(toggle);
    const terms = visibleTerms(openedRow(toggle));
    await expect(terms[0]).toBe('Fable, Kestrel (%)');
    await expect(visibleFact(openedRow(toggle), 'Fable, Kestrel (%)')).toHaveTextContent('0.2');
    await expect(terms).not.toContain('Fable, Juniper (%)');
    await expect(terms).not.toContain('Fable (%)');
  },
};

/** Two accounts, narrow: under 768 px both account columns fold into the opened row, before its Fable fact. */
export const TwoAccountsNarrow: Story = {
  args: { sessions: sessionsTwoAccounts.sessions, accounts: sessionsTwoAccounts },
  decorators: [width(375)],
  play: async ({ canvas, userEvent }) => {
    for (const name of ['Kestrel (%)', 'Juniper (%)']) await expect(canvas.getByText(name).closest('th')).not.toBeVisible();
    const toggle = canvas.getByRole('button', { name: 'Plan the search index' });
    await userEvent.click(toggle);
    await expect(visibleTerms(openedRow(toggle)).slice(0, 5)).toEqual([
      'Project',
      'Started',
      'Kestrel (%)',
      'Juniper (%)',
      'Fable, Kestrel (%)',
    ]);
  },
};

/** A session with nothing in its timeline says so when opened. */
export const EmptyTimeline: Story = {
  args: { sessions: sessionsFull.sessions },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Release checklist draft' }));
    await expect(canvas.getByText('No skill loads, commands or runs in this session.')).toBeVisible();
  },
};

/** Two sessions of one title, and two untitled, opened at once: each timeline's region has a name of its own. */
export const SameNames: Story = {
  args: {
    sessions: [
      twoRunSession,
      { ...twoRunSession, key: 'e1e2d3c4b5a69788', start: '2026-11-11T14:20:00Z' },
      otherSession,
      { ...otherSession, key: 'b9b8c7d6e5f40312', start: '2026-11-09T07:45:00Z' },
    ],
  },
  play: async ({ canvas, userEvent }) => {
    for (const name of ['Plan the search index', 'no title']) {
      for (const toggle of canvas.getAllByRole('button', { name })) await userEvent.click(toggle);
    }
    const names = canvas
      .getAllByRole('region')
      .map((region) => region.getAttribute('aria-label'))
      .filter((name) => name?.startsWith('Timeline of'));
    await expect(names).toHaveLength(4);
    await expect(new Set(names).size).toBe(4);
  },
};

/** Open: its rows start open, as the Sessions view lists one session from a link. */
export const Open: Story = {
  args: { sessions: [twoRunSession], open: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: twoRunSession.title! })).toHaveAttribute('aria-expanded', 'true');
    await expect(canvas.getByRole('table', { name: TIMELINE })).toBeVisible();
  },
};
