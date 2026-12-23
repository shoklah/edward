import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { changeSummary, runSummary } from '../test/summaries.ts';
import { SummaryLink } from './SummaryLink.tsx';

const meta = { component: SummaryLink, args: { summary: changeSummary.summary } } satisfies Meta<typeof SummaryLink>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A change's summary: the link to its page, underlined. */
export const OfAChange: Story = {
  play: async ({ canvas }) => {
    const link = canvas.getByRole('link', { name: 'Read the summary' });
    await expect(link).toHaveAttribute('href', `/work/changes/${changeSummary.summary.key}/summary`);
    await expect(link).toHaveClass('underline');
  },
};

/** A run's summary: the link to its page. */
export const OfARun: Story = {
  args: { summary: runSummary.summary },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: 'Read the summary' })).toHaveAttribute('href', `/runs/${runSummary.summary.key}/summary`);
  },
};
