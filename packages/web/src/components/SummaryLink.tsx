import { Link } from '@tanstack/react-router';
import type { SummaryFacts } from '@cwd/shared';
import { LINK } from './Panel.tsx';

/** A change's or a run's summary's link to its page, whether or not the page has arrived. */
export function SummaryLink({ summary }: { summary: SummaryFacts }) {
  return (
    <Link
      to={summary.of === 'change' ? '/work/changes/$key/summary' : '/runs/$key/summary'}
      params={{ key: summary.key }}
      className={LINK}
    >
      Read the summary
    </Link>
  );
}
