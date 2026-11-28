import { cloneElement, isValidElement, type ComponentProps, type ReactNode } from 'react';
import { cn } from 'cn';
import { TableCell, TableHead, TableRow } from './ui/table.tsx';
import { formatWhole, NONE, type Pair } from '../lib/format.ts';
import { useRipple } from '../motion/index.ts';

/** A numeric column's alignment, for its header and its cells. */
export const NUM = 'text-right tabular-nums';

/** A group header over its sub-columns, in a table's two-row header. */
export const GROUP = 'h-8 border-b text-center';

/** A group header over `span` sub-columns, scoped to their column group. */
export function GroupHead({ span, className, children }: { span: number; className?: string; children: ReactNode }) {
  return (
    <TableHead colSpan={span} scope="colgroup" className={cn(GROUP, className)}>
      {children}
    </TableHead>
  );
}

/** A sub-column's header, under its group. */
export const SUB = 'h-8 font-medium text-muted-foreground';

/** A group's numeric sub-column headers. */
export function SubHeads({ columns }: { columns: string[] }) {
  return columns.map((column) => (
    <TableHead key={column} className={cn(SUB, NUM)}>
      {column}
    </TableHead>
  ));
}

/** An unknown value: a muted dash, read out as "not known"; with `backdrop`, in primary ink, since it sits on the
 * backdrop (a goal section's totals). */
export function Unknown({ label = 'not known', backdrop = false }: { label?: string; backdrop?: boolean }) {
  return (
    <span className={cn(!backdrop && 'text-muted-foreground')}>
      <span aria-hidden>{NONE}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** A number, whole and grouped unless `format` says otherwise: zero muted, unknown as the muted dash. */
export function Num({ value, format = formatWhole }: { value: number | null | undefined; format?: (n: number) => string }) {
  const { ref, children } = useRipple<HTMLSpanElement>(value == null ? NONE : format(value), value == null ? <Unknown /> : undefined);
  return (
    <span ref={ref} className={cn(value === 0 && 'text-muted-foreground')}>
      {children}
    </span>
  );
}

/** A number's whole cell. */
export function NumCell(props: ComponentProps<typeof Num>) {
  return (
    <TableCell className={NUM}>
      <Num {...props} />
    </TableCell>
  );
}

/** A text value, unknown as the muted dash. */
export function Text({ value, unknown }: { value: string | null | undefined; unknown?: string }) {
  return value ? <>{value}</> : <Unknown label={unknown} />;
}

/** A table's one row saying it has none, across its `columns`. */
export function EmptyRow({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <TableRow>
      <TableCell colSpan={columns} className="text-muted-foreground">
        {children}
      </TableCell>
    </TableRow>
  );
}

/** A count line: its name and its number. */
export type Count = [string, number | null];

/** A cell spanning an item's lines: a whole `TableCell`, which gets the span, or a value, put in a numeric cell. */
function spanning(cell: ReactNode, i: number, lines: number) {
  if (isValidElement<ComponentProps<typeof TableCell>>(cell) && cell.type === TableCell) {
    return cloneElement(cell, { key: i, rowSpan: lines });
  }
  return (
    <TableCell key={i} rowSpan={lines} className={cn(NUM, 'align-top')}>
      {cell}
    </TableCell>
  );
}

/**
 * An item's rows, one per line (a step's or rule's counts, a skill's outcomes, an agent's models), with no border
 * between them: its name a row header, and the `before` and `after` cells spanning the lines. Each line is a count of
 * `counts`, its name and number, or `line(i)`'s cells for `lines` lines; with none, `none` across a line's two
 * columns, or the dash when the counts aren't known.
 */
export function Lines({
  name,
  before = [],
  after = [],
  none = '',
  ...each
}: {
  name: ReactNode;
  before?: ReactNode[];
  after?: ReactNode[];
  none?: string;
} & ({ counts: Count[] | null } | { lines: number; line: (i: number) => ReactNode })) {
  const counts = 'counts' in each ? each.counts : undefined;
  const count = 'counts' in each ? (counts?.length ?? 0) : each.lines;
  const line =
    'line' in each
      ? each.line
      : (i: number) => (
          <>
            <TableCell className="text-muted-foreground">{counts![i][0]}</TableCell>
            <NumCell value={counts![i][1]} />
          </>
        );
  const lines = Math.max(1, count);
  return Array.from({ length: lines }, (_, i) => (
    <TableRow key={i} className={cn(i < lines - 1 && 'border-b-0')}>
      {i === 0 && (
        <TableHead scope="row" rowSpan={lines} className="h-auto py-2 align-top">
          {name}
        </TableHead>
      )}
      {i === 0 && before.map((cell, j) => spanning(cell, j, lines))}
      {i < count ? (
        line(i)
      ) : (
        <TableCell colSpan={2} className="text-muted-foreground">
          {counts === null ? <Unknown /> : none}
        </TableCell>
      )}
      {i === 0 && after.map((cell, j) => spanning(cell, j, lines))}
    </TableRow>
  ));
}

/**
 * `Lines`' form for a plain in-panel table (Home's "This week", Weeks' Usage estimates): an item's rows, one per line
 * (at least one), its name a row header (`scope="row"`, as `Lines`') spanning them; `line(i)` gives a line's cells.
 * `className` restyles the name's cell, to its table's cell padding.
 */
export function PlainLines({
  name,
  lines,
  line,
  className,
}: {
  name: ReactNode;
  lines: number;
  line: (i: number) => ReactNode;
  className?: string;
}) {
  return Array.from({ length: lines }, (_, i) => (
    <tr key={i}>
      {i === 0 && (
        <th
          scope="row"
          rowSpan={lines}
          className={cn('py-0.5 pr-3 text-left align-top font-normal whitespace-nowrap', className)}
        >
          {name}
        </th>
      )}
      {line(i)}
    </tr>
  ));
}

/** One side of a line: a model, its effort and how many ran so; past the list's end an empty cell, or `none` on the
 * first line of an empty list. */
export function PairCells({ pairs, line, unset, none }: { pairs: Pair[]; line: number; unset: string; none: string }) {
  const pair = pairs[line];
  if (!pair) {
    return (
      <TableCell colSpan={3} className="text-muted-foreground">
        {line === 0 && none}
      </TableCell>
    );
  }
  return (
    <>
      <TableCell>
        <Text value={pair.model} unknown={unset} />
      </TableCell>
      <TableCell>
        <Text value={pair.effort} unknown={unset} />
      </TableCell>
      <NumCell value={pair.count} />
    </>
  );
}
