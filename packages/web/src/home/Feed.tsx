import { useLayoutEffect, useRef } from 'react';
import { notifyManager, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { BrushCleaning } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AccountsView, FeedItem } from '@cwd/shared';
import { markSeen, useStatus } from '../api.ts';
import { Button } from '../components/ui/button.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/ui/tooltip.tsx';
import { Num } from '../components/Num.tsx';
import { Pairs, Panel } from '../components/Panel.tsx';
import { RunLink } from '../components/RunLink.tsx';
import { WarningText } from '../components/WarningText.tsx';
import { Time } from '../layout/StatusBanner.tsx';
import { formatMinutes, formatUsagePercent, pathLabel } from '../lib/format.ts';
import { pctOn, usageEntries } from '../runs/RunsTable.tsx';
import { condense, useFlow, wash } from '../motion/index.ts';

/** An item (docs/design/2026-11-18-feed-items): a small muted caption, its status a swatch beside the word (the
 * warning orange or the finished green) and its time; then its message in medium weight, a warning's text or a finished
 * run's title opening the run; then its context, small and muted: a warning's run (its link, else its branch) or
 * session, then the project and path; then a run's facts as small labelled pairs on one wrapping row, its usage one
 * pair per account it used, in the response's order ("All models" while accounts aren't named, else the account's
 * label), one unnamed "All models" pair when it used none known. */
function Item({ item, accounts }: { item: FeedItem; accounts: AccountsView }) {
  // The accounts the run used, in the response's order; none known gives one unnamed pair with the dash.
  const used = { ...accounts, accounts: accounts.accounts.filter((account) => pctOn(item.pcts, account.key)) };
  const warning = item.type === 'warning';
  const path = pathLabel(item.path);
  // A finished run's message, a warning's context.
  const run =
    item.runKey !== null ? (
      <RunLink runKey={item.runKey} branch={item.branch} title={item.headline} className="break-words" />
    ) : (
      item.branch !== null && <span className="break-words">{item.branch}</span>
    );
  return (
    <li className="flex flex-col gap-1 border-b pb-3 last:border-0 last:pb-0">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span aria-hidden className={cn('size-2.5 flex-none rounded-swatch', warning ? 'bg-warning-edge' : 'bg-success-edge')} />
        <span>{warning ? 'New warning' : 'Run finished'}</span>
        <span className="ml-auto">
          <Time iso={item.at} />
        </span>
      </div>
      {warning ? (
        <>
          {item.text !== null && (
            <WarningText text={item.text} sessionId={item.sessionId} branch={item.branch} className="font-medium" />
          )}
          {run && <div className="text-xs text-muted-foreground">{run}</div>}
        </>
      ) : (
        <div className="font-medium">{run}</div>
      )}
      {item.project !== null && (
        <span className="text-xs text-muted-foreground">
          {path === null ? item.project : `${item.project}, ${path} path`}
        </span>
      )}
      {!warning && (
        <Pairs
          inline="beside"
          className="gap-x-4 text-xs"
          pairs={[
            ['Findings', <Num value={item.findings?.total} />],
            ['Acted on', <Num value={item.findings?.actedOn} />],
            ['Open', <Num value={item.findings?.open} />],
            ['Time', <Num value={item.minutes} format={formatMinutes} />],
            ...usageEntries(used)
              .filter((entry) => entry.limit === 'all')
              .map(({ account, named, of }): [string, ReactNode] => [
                named ? account.label : 'All models',
                <Num value={of(item.pcts)} format={formatUsagePercent} />,
              ]),
          ]}
        />
      )}
    </li>
  );
}

const itemKey = (item: FeedItem) => `${item.type} ${item.at} ${item.runKey} ${item.sessionId} ${item.text}`;

/** What's new since the last look (finished runs, first-seen warnings), and "Mark all seen", an icon, to start again
 * from now, except while viewing another account, read-only; it shrinks to the column Home gives it, its list scrolling
 * in its own region. */
export function Feed({ items, accounts }: { items: FeedItem[]; accounts: AccountsView }) {
  const queryClient = useQueryClient();
  const viewing = useStatus().data?.account?.viewing;
  const list = useRef<HTMLUListElement>(null);
  const nothing = useRef<HTMLParagraphElement>(null);
  /** "Mark all seen" pressed, until its answer is drawn. */
  const pressed = useRef<ReturnType<typeof wash> | null>(null);
  const keys = items.map(itemKey);
  useFlow(list, keys);
  useLayoutEffect(() => {
    if (!pressed.current) return;
    const delay = pressed.current.left(keys);
    pressed.current = null;
    if (nothing.current) condense(nothing.current, { ms: 160, delay });
  }, [keys.join('\n')]);
  async function onMarkAllSeen() {
    const press = wash(list.current!, keys);
    pressed.current = press;
    try {
      await markSeen();
      await queryClient.invalidateQueries({ queryKey: ['/api/home'] });
    } finally {
      // After what was read again is drawn, which the query client has scheduled already.
      notifyManager.schedule(() => {
        if (pressed.current === press) pressed.current = null;
      });
    }
  }
  return (
    <Panel
      title="Since you last looked"
      aside={
        items.length > 0 &&
        !viewing && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon-sm" className="ml-auto" aria-label="Mark all seen" onClick={onMarkAllSeen}>
                <BrushCleaning aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Mark all seen</TooltipContent>
          </Tooltip>
        )
      }
      className="min-h-0 text-sm"
    >
      {items.length === 0 ? (
        <p ref={nothing} className="text-muted-foreground">Nothing new. Finished runs and new warnings show here until you mark them seen.</p>
      ) : (
        <div
          data-scroll-cue="block"
          tabIndex={0}
          role="region"
          aria-label="Since you last looked list"
          className="max-h-96 overflow-y-auto lg:max-h-none"
        >
          <ul ref={list} className="flex flex-col gap-3">
            {items.map((item) => (
              <Item key={itemKey(item)} item={item} accounts={accounts} />
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
