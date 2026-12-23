/**
 * A change's or a run's summary as a view shows it: whose it is (`of` and `key`: a change of one run with no spec has
 * that run's), whether its page is stored (`arrived`, always true with a scope), when it was written and its private
 * artifact's link (null with a scope).
 */
export type SummaryFacts = {
  of: 'change' | 'run';
  key: string;
  arrived: boolean;
  writtenAt: string | null;
  link: string | null;
};

/** `GET /api/summaries/:of/:key`: the change's title or the run's name ('' with neither a headline nor a branch), and
 * its summary, null when it has none or, with a scope, when it is held back or its page isn't stored. */
export type SummaryResponse = { of: 'change' | 'run'; title: string; summary: SummaryFacts | null };
