import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { SquareArrowOutUpRight } from 'lucide-react';
import { cn } from 'cn';
import type { SummaryResponse } from '@cwd/shared';
import { ApiError, useLiveQuery } from '../api.ts';
import { ChangeLink } from '../components/ChangeLink.tsx';
import { LINK, PageTitle, Pairs, State } from '../components/Panel.tsx';
import { RunLink, runLabel } from '../components/RunLink.tsx';
import { Time } from '../layout/StatusBanner.tsx';

/**
 * A change's or a run's summary page: a link back to it, the summary's facts, and the page the workflow wrote, drawn only
 * in a sandboxed frame. While there is no page to show, the frame's place says why.
 */
export function SummaryPage({ of, unitKey }: { of: 'change' | 'run'; unitKey: string }) {
  const path = `/api/summaries/${of}/${encodeURIComponent(unitKey)}`;
  const { data, error, isPending, isError } = useLiveQuery<SummaryResponse>(path);
  const summary = data?.summary;
  // "no branch" in words, since the link back sits on the backdrop, where the dash would be muted.
  const name = data && runLabel(data.title, null);
  const facts: [string, ReactNode][] = [['Summary of', of === 'change' ? 'This change, every run' : 'This run']];
  if (summary?.writtenAt) facts.push(['Written', <Time iso={summary.writtenAt} />]);
  if (summary?.link) {
    facts.push([
      'Artifact',
      <a href={summary.link} target="_blank" rel="noopener noreferrer" className={cn('inline-flex items-center gap-1.5', LINK)}>
        Open in Claude
        <SquareArrowOutUpRight aria-hidden className="size-3.5" />
      </a>,
    ]);
  }

  const body = () => {
    if (isPending) return <State>Loading the summary…</State>;
    if (error instanceof ApiError && error.status === 404) {
      return (
        <State error>
          {`This ${of} isn't in the data any more. `}
          <Link to="/work" className={LINK}>
            Work
          </Link>
        </State>
      );
    }
    if (isError) return <State error>Couldn't load the summary.</State>;
    if (!summary) return <State>{`This ${of} has no summary.`}</State>;
    if (!summary.arrived) return <State>The summary hasn't arrived yet. It comes with the next import.</State>;
    return (
      // The panel holds the height, so motion's copy, which leaves the frame out, keeps its size.
      <div className="glass h-[calc(100dvh-15rem)] min-h-112 overflow-hidden">
        {/* Keyed by when it was written, so a rewritten summary landing with an import loads afresh. */}
        <iframe
          key={summary.writtenAt}
          src={`${path}/page`}
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          title={`Summary of ${name}`}
          className="block size-full border-0"
        />
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        {name &&
          (of === 'change' ? (
            <ChangeLink changeKey={unitKey} title={name} className="w-fit text-sm" />
          ) : (
            <RunLink runKey={unitKey} title={name} branch={null} className="w-fit text-sm" />
          ))}
        <PageTitle>Summary</PageTitle>
        <Pairs inline="over" backdrop className="gap-x-10 gap-y-3" pairs={facts} />
      </div>
      {body()}
    </div>
  );
}
