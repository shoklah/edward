import type { SummaryResponse } from '@cwd/shared';

// Invented answers of GET /api/summaries/:of/:key for the summary page's stories.

/** A change's summary, arrived, with its artifact's link. */
export const changeSummary = {
  of: 'change',
  title: 'Offline sync: queue and replay',
  summary: {
    of: 'change',
    key: 'c1a2b3c4d5e6f708',
    arrived: true,
    writtenAt: '2026-11-11T18:20:00Z',
    link: 'https://claude.ai/code/artifact/invented-offline-sync',
  },
} satisfies SummaryResponse;

/** A run's summary, arrived, with its artifact's link. */
export const runSummary = {
  of: 'run',
  title: 'Replay the queue on reconnect',
  summary: {
    of: 'run',
    key: 'a1b2c3d4e5f60718',
    arrived: true,
    writtenAt: '2026-11-11T17:45:00Z',
    link: 'https://claude.ai/code/artifact/invented-queue-replay',
  },
} satisfies SummaryResponse;
