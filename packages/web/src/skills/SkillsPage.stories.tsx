import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { parseTime, type StatusResponse } from '@cwd/shared';
import { formatDayTime, NONE } from '../lib/format.ts';
import { mockApi } from '../test/mock-api.ts';
import { skill, skillsEmpty, skillsFull, skillsNoCheck, skillsNoFacts, skillsUnreadable } from '../test/skills.ts';
import { cells, expectNoJoined, openedRow, visibleFact, visibleTerms, width } from '../test/table.ts';
import { SkillsPage } from './SkillsPage.tsx';

const meta = { component: SkillsPage } satisfies Meta<typeof SkillsPage>;
export default meta;
type Story = StoryObj<typeof meta>;

const AT = '2026-11-12T10:00:00.000Z';
const status: StatusResponse = { lastImportAt: AT, lastGoodImportAt: AT, error: null, importing: false };

/** The value of the Last check's fact `term`. */
const checkFact = (el: HTMLElement, term: string) => visibleFact(el, term).textContent;

export const Loading: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, '/api/skills?weeks=4': 'pending' });
  },
  play: async ({ canvas }) => {
    const state = await canvas.findByText('Loading the skills…');
    await expect(state).toBeVisible();
    await expect(state.closest('.glass')).not.toBeNull();
  },
};

export const Failed: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, '/api/skills?weeks=4': 500 });
  },
  play: async ({ canvas }) => {
    const state = await canvas.findByText(
      "Couldn't load the skills. Check that the dashboard server is running, then refresh.",
    );
    await expect(state).toBeVisible();
    await expect(state.closest('.glass')).not.toBeNull();
  },
};

/** An export from before the skills check: one line in the Last check section, no Period select and no list. */
export const NoFacts: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, '/api/skills?weeks=4': skillsNoFacts });
  },
  play: async ({ canvas }) => {
    const line = await canvas.findByText(
      'No skills check facts: the export is from before the reporter exported the skills check.',
    );
    await expect(line).toBeVisible();
    await expect(within(canvas.getByRole('region', { name: 'Last check' })).getByText(line.textContent!)).toBe(line);
    await expect(canvas.queryByRole('combobox', { name: 'Period' })).toBeNull();
    await expect(canvas.queryByRole('table')).toBeNull();
    // No list, so nothing for the usage notes to explain.
    await expect(canvas.queryByText('How usage is counted')).toBeNull();
  },
};

/** No check has run yet: Ran says so and the list says when it fills. */
export const NoCheckYet: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, '/api/skills?weeks=4': skillsNoCheck });
  },
  play: async ({ canvas, canvasElement }) => {
    const empty = await canvas.findByText('The skills show here after the first skills check.');
    await expect(empty).toBeVisible();
    await expect(checkFact(canvasElement, 'Ran')).toBe('No check yet');
    await expect(checkFact(canvasElement, 'Due')).toBe('Yes');
    await expect(checkFact(canvasElement, 'Skills')).toBe('0');
  },
};

/** A check that listed no skills. */
export const Empty: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, '/api/skills?weeks=4': skillsEmpty });
  },
  play: async ({ canvas }) => {
    const empty = await canvas.findByText('The last check listed no skills.');
    await expect(empty).toBeVisible();
    await expect(empty).toHaveAttribute('colspan', '7');
  },
};

/** A check whose skills couldn't be read: one line in place of the list, the Skills fact not known. */
export const Unreadable: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, '/api/skills?weeks=4': skillsUnreadable });
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByText("The last check's skills couldn't be read.")).toBeVisible();
    await expect(canvas.queryByRole('table')).toBeNull();
    await expect(within(visibleFact(canvasElement, 'Skills')).getByText('not known')).toBeInTheDocument();
  },
};

/** The toggle buttons' names, the rows' skills, in the list's order. */
const skillNames = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('tbody button[aria-expanded]')].map((b) => b.textContent);

/**
 * Full: the last check's facts, then its skills by name, each with its role, upstream, decision, overlaps, conflicts
 * and the period's runs and sessions; a column sorts on a header click; how usage is counted folds under the list.
 */
export const Full: Story = {
  decorators: [width(1440)],
  beforeEach: () => {
    mockApi({ '/api/status': status, '/api/skills?weeks=4': skillsFull });
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const list = within(await canvas.findByRole('region', { name: 'Last check table' }));
    await expect(canvas.getByRole('heading', { name: 'Skills', level: 1 })).toBeVisible();
    const section = within(canvas.getByRole('region', { name: 'Last check' }));
    await expect(section.getByRole('combobox', { name: 'Period' })).toHaveValue('4');
    await expect(canvas.queryByRole('combobox', { name: 'Path' })).toBeNull();
    await expect(canvas.queryByRole('combobox', { name: 'Project' })).toBeNull();
    await expect(fetch).not.toHaveBeenCalledWith('/api/runs?weeks=52');
    await expect(checkFact(canvasElement, 'Ran')).toBe(formatDayTime(parseTime('2026-11-10T09:20:00Z')));
    await expect(checkFact(canvasElement, 'Due')).toBe('No');
    await expect(checkFact(canvasElement, 'Skills')).toBe('10');
    await expect(list.getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
      'Skill',
      'Role',
      'Upstream',
      'Decision',
      'Overlaps',
      'Conflicts',
      'Runs and sessions',
    ]);
    await expect(skillNames(canvasElement)).toEqual([
      'brainstorming',
      'executing-plans',
      'find-skills',
      'grill-me',
      'karpathy-guidelines',
      'session-summary',
      'simplify',
      'simplify',
      'skills-check',
      'subagent-driven-development',
    ]);
    const row = (name: string, n = 0) => list.getAllByRole('button', { name })[n].closest('tr')!;
    await expect(cells(row('brainstorming'))).toEqual([
      'brainstorming',
      'Opens every Full and Small design; the plan rules redirect its plan step.',
      'Changed',
      'Updated',
      '1',
      '0',
      '14',
    ]);
    // Unknowns read out what isn't known.
    await expect(cells(row('find-skills')).slice(1, 4)).toEqual([
      `${NONE}not known`,
      `${NONE}not known`,
      `${NONE}no decision`,
    ]);
    // A skill outside the lock file has no upstream check: its kind instead.
    await expect(cells(row('simplify'))[2]).toBe('Built in');
    await expect(cells(row('simplify', 1))[2]).toBe('Local');
    await expectNoJoined(canvasElement);
    // Conflicts, twice: ascending, then descending, the two conflicting skills first.
    const conflicts = list.getByRole('columnheader', { name: 'Conflicts' });
    await userEvent.click(within(conflicts).getByRole('button'));
    await expect(conflicts).toHaveAttribute('aria-sort', 'ascending');
    await userEvent.click(within(conflicts).getByRole('button'));
    await expect(conflicts).toHaveAttribute('aria-sort', 'descending');
    await expect(skillNames(canvasElement).slice(0, 2).sort()).toEqual(['executing-plans', 'subagent-driven-development']);
    // A repeated name: opening one simplify opens only that row.
    const [first, second] = list.getAllByRole('button', { name: 'simplify' });
    await userEvent.click(first);
    await expect(first).toHaveAttribute('aria-expanded', 'true');
    await expect(second).toHaveAttribute('aria-expanded', 'false');
    const notes = canvas.getByText('How usage is counted').closest('details')!;
    await expect(notes).not.toHaveAttribute('open');
    await expect(
      within(notes).getByText(
        'The period chooses the runs and sessions counted in Runs and sessions, Required but missing and Last loaded. Every other fact is the last check\'s.',
      ),
    ).toBeInTheDocument();
    await expect(canvas.getByRole('region', { name: 'Last check table' }).compareDocumentPosition(notes)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  },
};

/** An opened row: the check's facts in order, a version shortened, a conflict on its own line; a version is left out
 * outside the lock file. */
export const Opened: Story = {
  decorators: [width(1440)],
  beforeEach: () => {
    mockApi({ '/api/status': status, '/api/skills?weeks=4': skillsFull });
  },
  play: async ({ canvas, userEvent }) => {
    const sdd = await canvas.findByRole('button', { name: 'subagent-driven-development' });
    await userEvent.click(sdd);
    const opened = openedRow(sdd);
    await expect(visibleTerms(opened)).toEqual([
      'Summary',
      'Kind',
      'Source',
      'Redirect',
      'Version before',
      'Version after',
      'Lock updated',
      'Conflicts',
      'Required but missing',
      'Last loaded',
    ]);
    await expect(visibleFact(opened, 'Kind').textContent).toBe('Lock file');
    await expect(visibleFact(opened, 'Redirect').textContent).toBe('Waits for the Agents rule to name its new review step.');
    await expect(visibleFact(opened, 'Conflicts').textContent).toBe(
      'executing-plans: both run a plan, one inline and one through agents',
    );
    await expect(visibleFact(opened, 'Version before').textContent).toBe('c71d0a9');
    await expect(visibleFact(opened, 'Last loaded').textContent).toBe(formatDayTime(parseTime('2026-11-08T12:05:00Z')));
    const simplify = canvas.getAllByRole('button', { name: 'simplify' })[0];
    await userEvent.click(simplify);
    await expect(visibleTerms(openedRow(simplify))).not.toContain('Version before');
    await expect(visibleFact(openedRow(simplify), 'Kind').textContent).toBe('Built in');
    // A skill never loaded in the period.
    const find = canvas.getByRole('button', { name: 'find-skills' });
    await userEvent.click(find);
    await expect(within(visibleFact(openedRow(find), 'Last loaded')).getByText('not loaded')).toBeInTheDocument();
  },
};

/** Narrow: under 768 px only Skill and Runs and sessions stay at first glance; the rest fold into the opened row. */
export const Narrow: Story = {
  decorators: [width(375)],
  beforeEach: () => {
    mockApi({ '/api/status': status, '/api/skills?weeks=4': skillsFull });
  },
  play: async ({ canvas, userEvent }) => {
    const list = within(await canvas.findByRole('region', { name: 'Last check table' }));
    await expect(list.getAllByRole('columnheader').filter((c) => c.checkVisibility()).map((c) => c.textContent)).toEqual([
      'Skill',
      'Runs and sessions',
    ]);
    const brainstorming = list.getByRole('button', { name: 'brainstorming' });
    await userEvent.click(brainstorming);
    const opened = openedRow(brainstorming);
    await expect(visibleTerms(opened).slice(0, 6)).toEqual(['Role', 'Upstream', 'Decision', 'Overlaps', 'Conflicts', 'Summary']);
  },
};

/** A period whose fetch fails keeps the Period select under the error, so it can be undone. */
export const PeriodFailed: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, '/api/skills?weeks=4': skillsFull, '/api/skills?weeks=12': 500 });
  },
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole('region', { name: 'Last check table' });
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Period' }), '12');
    await expect(
      await canvas.findByText("Couldn't load the skills. Check that the dashboard server is running, then refresh."),
    ).toBeVisible();
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Period' }), '4');
    await expect(await canvas.findByRole('region', { name: 'Last check table' })).toBeVisible();
  },
};

/** A skill new to the list ahead of an opened row, in name order, leaves that row open. */
export const RowStaysOpen: Story = {
  decorators: [width(1440)],
  beforeEach: () => {
    const added = skill({ name: 'agent-browser', kind: 'local' });
    const more = { check: { ...skillsFull.check!, skills: [added, ...skillsFull.check!.skills!] } };
    mockApi({ '/api/status': status, '/api/skills?weeks=4': skillsFull, '/api/skills?weeks=12': more });
  },
  play: async ({ canvas, userEvent }) => {
    const karpathy = await canvas.findByRole('button', { name: 'karpathy-guidelines' });
    await userEvent.click(karpathy);
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Period' }), '12');
    await canvas.findByRole('button', { name: 'agent-browser' });
    await expect(canvas.getByRole('button', { name: 'karpathy-guidelines' })).toHaveAttribute('aria-expanded', 'true');
  },
};

/** The Period select alone goes to the API. */
export const Period: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, '/api/skills?weeks=4': skillsFull, '/api/skills?weeks=12': skillsFull });
  },
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole('region', { name: 'Last check table' });
    await expect(canvas.queryByRole('combobox', { name: 'Path' })).toBeNull();
    await expect(canvas.queryByRole('combobox', { name: 'Project' })).toBeNull();
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Period' }), '12');
    await expect(fetch).toHaveBeenCalledWith('/api/skills?weeks=12');
  },
};
