import { useEffect, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useQueryClient } from '@tanstack/react-query';
import { expect, waitFor, within } from 'storybook/test';
import { parseTime, type StatusResponse } from '@cwd/shared';
import { formatDayTime } from '../lib/format.ts';
import { attach, pageCopy, wash } from '../motion/wash.ts';
import { mockApi } from '../test/mock-api.ts';
import { Import } from '../test/motion.ts';
import { changeSummary, runSummary } from '../test/summaries.ts';
import { SummaryPage } from './SummaryPage.tsx';

const CHANGE_KEY = changeSummary.summary.key;
const RUN_KEY = runSummary.summary.key;

const meta = { component: SummaryPage, args: { of: 'change', unitKey: CHANGE_KEY } } satisfies Meta<typeof SummaryPage>;
export default meta;
type Story = StoryObj<typeof meta>;

const AT = '2026-11-12T10:00:00.000Z';
const status: StatusResponse = { lastImportAt: AT, lastGoodImportAt: AT, error: null, importing: false };
const CHANGE = `/api/summaries/change/${CHANGE_KEY}`;
const RUN = `/api/summaries/run/${RUN_KEY}`;
const run = { of: 'run', unitKey: RUN_KEY } as const;

/** The header's facts, each term with its value's text. */
const facts = (root: HTMLElement) =>
  [...root.querySelectorAll('dl dt')].map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]);
const written = (iso: string) => formatDayTime(parseTime(iso));

/** In the frame's place, `line` in a panel, under the kept header. */
async function expectState(root: HTMLElement, line: string | RegExp): Promise<HTMLElement> {
  const state = await within(root).findByText(line);
  await expect(state).toHaveClass('glass');
  await expect(within(root).getByRole('heading', { name: 'Summary', level: 1 })).toBeVisible();
  await expect(facts(root)[0][0]).toBe('Summary of');
  await expect(root.querySelector('iframe')).toBeNull();
  return state;
}

/** A change's summary in its sandboxed frame, under a link back to the change and the summary's facts. */
export const Full: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, [CHANGE]: changeSummary });
  },
  play: async ({ canvas, canvasElement }) => {
    const frame = await canvas.findByTitle(`Summary of ${changeSummary.title}`);
    await expect(frame.tagName).toBe('IFRAME');
    await expect(frame).toHaveAttribute('src', `/api/summaries/change/${CHANGE_KEY}/page`);
    await expect(frame).toHaveAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
    await expect(canvas.getByRole('heading', { name: 'Summary', level: 1 })).toBeVisible();
    await expect(canvas.getByRole('link', { name: changeSummary.title })).toHaveAttribute('href', `/work/changes/${CHANGE_KEY}`);
    await expect(facts(canvasElement)).toEqual([
      ['Summary of', 'This change, every run'],
      ['Written', written(changeSummary.summary.writtenAt)],
      ['Artifact', 'Open in Claude'],
    ]);
    const artifact = canvas.getByRole('link', { name: 'Open in Claude' });
    await expect(artifact).toHaveAttribute('href', changeSummary.summary.link);
    await expect(artifact).toHaveAttribute('target', '_blank');
    await expect(artifact).toHaveAttribute('rel', 'noopener noreferrer');
  },
};

/** Leaving the page: its copy, which holds no frame, keeps the panel at its size, so it washes away whole. */
export const Leaving: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, [CHANGE]: changeSummary });
  },
  play: async ({ canvas, canvasElement }) => {
    const panel = (await canvas.findByTitle(`Summary of ${changeSummary.title}`)).closest('.glass')!;
    const layer = attach('page', [pageCopy(canvasElement)]);
    await expect(layer.querySelector('iframe')).toBeNull();
    await expect(layer.querySelector('.glass')!.getBoundingClientRect().height).toBe(panel.getBoundingClientRect().height);
    wash.clear();
  },
};

/** A run's: its link back is the run's, and it says so. */
export const Run: Story = {
  args: run,
  beforeEach: () => {
    mockApi({ '/api/status': status, [RUN]: runSummary });
  },
  play: async ({ canvas, canvasElement }) => {
    const frame = await canvas.findByTitle(`Summary of ${runSummary.title}`);
    await expect(frame).toHaveAttribute('src', `/api/summaries/run/${RUN_KEY}/page`);
    await expect(canvas.getByRole('link', { name: runSummary.title })).toHaveAttribute('href', `/runs/${RUN_KEY}`);
    await expect(facts(canvasElement)[0]).toEqual(['Summary of', 'This run']);
  },
};

/** A run with no headline or branch, written at no known time: named as its link reads anywhere, and no Written. */
export const Unnamed: Story = {
  args: run,
  beforeEach: () => {
    mockApi({ '/api/status': status, [RUN]: { ...runSummary, title: '', summary: { ...runSummary.summary, writtenAt: null } } });
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByTitle('Summary of no branch')).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'no branch' })).toHaveAttribute('href', `/runs/${RUN_KEY}`);
    await expect(facts(canvasElement).map(([term]) => term)).toEqual(['Summary of', 'Artifact']);
  },
};

/** A viewer, or showing mode: no link to the private artifact. */
export const Viewer: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, [CHANGE]: { ...changeSummary, summary: { ...changeSummary.summary, link: null } } });
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByTitle(`Summary of ${changeSummary.title}`)).toBeVisible();
    await expect(facts(canvasElement).map(([term]) => term)).toEqual(['Summary of', 'Written']);
  },
};

export const NotArrived: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, [CHANGE]: { ...changeSummary, summary: { ...changeSummary.summary, arrived: false } } });
  },
  play: async ({ canvas, canvasElement }) => {
    await expectState(canvasElement, "The summary hasn't arrived yet. It comes with the next import.");
    await expect(canvas.getByRole('link', { name: changeSummary.title })).toBeVisible();
    await expect(facts(canvasElement).map(([term]) => term)).toEqual(['Summary of', 'Written', 'Artifact']);
  },
};

export const None: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, [CHANGE]: { ...changeSummary, summary: null } });
  },
  play: async ({ canvas, canvasElement }) => {
    await expectState(canvasElement, 'This change has no summary.');
    await expect(canvas.getByRole('link', { name: changeSummary.title })).toBeVisible();
    await expect(facts(canvasElement)).toHaveLength(1);
  },
};

export const NoneOfRun: Story = {
  args: run,
  beforeEach: () => {
    mockApi({ '/api/status': status, [RUN]: { ...runSummary, summary: null } });
  },
  play: async ({ canvasElement }) => {
    await expectState(canvasElement, 'This run has no summary.');
  },
};

/** A key Work doesn't list: the page says so, with a link to Work. */
export const Missing: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status });
  },
  play: async ({ canvasElement }) => {
    const state = await expectState(canvasElement, /This change isn't in the data any more\./);
    await expect(state).toHaveClass('border-warning-edge');
    await expect(within(state).getByRole('link', { name: 'Work' })).toHaveAttribute('href', '/work');
  },
};

export const MissingRun: Story = {
  args: run,
  beforeEach: () => {
    mockApi({ '/api/status': status });
  },
  play: async ({ canvasElement }) => {
    await expectState(canvasElement, /This run isn't in the data any more\./);
  },
};

export const Failed: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, [CHANGE]: 500 });
  },
  play: async ({ canvasElement }) => {
    await expect(await expectState(canvasElement, "Couldn't load the summary.")).toHaveClass('border-warning-edge');
  },
};

export const Loading: Story = {
  beforeEach: () => {
    mockApi({ '/api/status': status, [CHANGE]: 'pending' });
  },
  play: async ({ canvasElement }) => {
    await expectState(canvasElement, 'Loading the summary…');
  },
};

// The answers Rewritten changes as it runs, as an import does.
const live: Record<string, object> = {};

/** Has the page ask for the status again once the import has landed, as its poll would. */
function Landed({ landed, children }: { landed: boolean; children: ReactNode }) {
  const client = useQueryClient();
  useEffect(() => {
    if (landed) void client.invalidateQueries({ queryKey: ['status'] });
  }, [landed, client]);
  return children;
}

/** An import that lands a rewritten summary loads the frame afresh. */
export const Rewritten: Story = {
  beforeEach: () => {
    Object.assign(live, { '/api/status': status, [CHANGE]: changeSummary });
    mockApi(live);
  },
  render: (args) => (
    <Import
      draw={(landed) => (
        <Landed landed={landed}>
          <SummaryPage {...args} />
        </Landed>
      )}
    />
  ),
  play: async ({ canvas, canvasElement, userEvent }) => {
    const title = `Summary of ${changeSummary.title}`;
    const before = await canvas.findByTitle(title);
    const writtenAt = '2026-11-12T10:40:00Z';
    live['/api/status'] = { ...status, lastGoodImportAt: '2026-11-12T11:00:00.000Z' };
    live[CHANGE] = { ...changeSummary, summary: { ...changeSummary.summary, writtenAt } };
    await userEvent.click(canvas.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(facts(canvasElement)[1]).toEqual(['Written', written(writtenAt)]));
    await expect(before.isConnected).toBe(false);
    await expect(canvas.getByTitle(title)).toHaveAttribute('src', `/api/summaries/change/${CHANGE_KEY}/page`);
  },
};
