import ReactECharts from 'echarts-for-react';
import { parseTime, weekOf, type AccountsView, type HomeResponse, type SpendGroup, type ScoredKind } from '@cwd/shared';
import { STEP_LABELS, formatCompact, formatCost, formatDay, formatUsage, formatUsagePercent, weekLabel } from '../lib/format.ts';
import { resolveVars, useDark, useFontLoaded, useRootFontSize } from '../lib/theme.ts';
import { NUM, Num } from '../components/Num.tsx';
import { Details, Line, Panel } from '../components/Panel.tsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table.tsx';
import { usageEntries, type UsageEntry } from '../runs/RunsTable.tsx';

type Charts = HomeResponse['charts'];

/** The step kinds, in the order the API lists them (the reporter's). */
const stepKinds = (charts: Charts) => Object.keys(charts.findingsByStep) as ScoredKind[];

// The dataviz skill's reference palette from the theme's tokens, light or dark steps (DESIGN.md's Chart colours):
// categorical slots 1 to 8 in their fixed order (validated on both glass surfaces; four light slots sit under 3:1, so
// the table view below carries every number), and the chart chrome's surface, ink, gridline and baseline. Each is a
// `var()` that `Chart` resolves at render, since ECharts' SVG can't hold one.
export const SERIES = [1, 2, 3, 4, 5, 6, 7, 8].map((slot) => `var(--series-${slot})`);
// A spend group's colour, in the chart and the table's swatches: the palette's first four slots in the groups' order,
// and a neutral grey outside the palette for Unattributed, so it reads as "the rest" (the table view carries its numbers).
export const SPEND_GROUP_COLORS: Record<SpendGroup, string> = {
  plan: SERIES[0],
  implement: SERIES[1],
  review: SERIES[2],
  coordination: SERIES[3],
  unattributed: 'var(--series-rest)',
};
const SURFACE = 'var(--chart-surface)';
const INK = 'var(--chart-ink)';
const GRID = 'var(--chart-grid)';
const BASELINE = 'var(--chart-baseline)';

/** The options every chart shares: weeks along the bottom, one value axis, an axis tooltip, no animation. */
function baseOption(weeks: string[]) {
  return {
    animation: false,
    // The theme's font by name: ECharts measures text on a canvas, which can't read `inherit` and would measure in its
    // default font, narrower than the SVG's, so labels laid out side by side (the legend's) would run into each other.
    textStyle: { fontFamily: 'var(--font-sans)' },
    grid: { left: 8, right: 8, top: 8, bottom: 8, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: 'var(--popover)',
      borderColor: 'var(--panel-edge)',
      textStyle: { color: 'var(--popover-foreground)' },
    },
    xAxis: {
      type: 'category',
      data: weeks.map(weekLabel),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: BASELINE } },
      axisLabel: { color: INK, showMaxLabel: true, hideOverlap: true },
    },
    yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: GRID } }, axisLabel: { color: INK } },
  };
}

/**
 * One series of bars: 24px at most, a 4px rounded end, square at the baseline; `format`
 * writes the tooltip's values and the y axis labels, an empty bar's (which ECharts passes as undefined) as null. A
 * `cap` draws a dashed line at that value, labelled "cap 300K", the y axis reaching at least to it.
 */
export function singleBars(
  weeks: string[],
  name: string,
  data: (number | null)[],
  { cap, format }: { cap?: number; format?: (value: number | null) => string } = {},
) {
  const base = baseOption(weeks);
  return {
    ...base,
    // Room above the plot for the cap's label when the axis ends at the cap.
    grid: cap === undefined ? base.grid : { ...base.grid, top: 20 },
    tooltip: { ...base.tooltip, valueFormatter: format && ((value?: number | null) => format(value ?? null)) },
    yAxis: {
      ...base.yAxis,
      max: cap === undefined ? undefined : ({ max }: { max: number }) => Math.max(max, cap),
      axisLabel: { ...base.yAxis.axisLabel, formatter: format },
    },
    series: [
      {
        name,
        type: 'bar',
        data,
        barMaxWidth: 24,
        itemStyle: { color: SERIES[0], borderRadius: [4, 4, 0, 0] },
        markLine:
          cap === undefined
            ? undefined
            : {
                silent: true,
                symbol: 'none',
                lineStyle: { color: INK, type: 'dashed', width: 1.5 },
                label: {
                  color: INK,
                  position: 'insideStartTop',
                  formatter: `cap ${formatCompact(cap)}`,
                  textBorderColor: SURFACE,
                  textBorderWidth: 3,
                },
                data: [{ yAxis: cap }],
              },
      },
    ],
  };
}

/**
 * Bars of several series by week, each series a palette slot in order unless it names its `color`, a 1px surface border
 * between bars, with a legend; stacked per week when `stack` names the stack, else side by side. `legendRoom` is the
 * room under the plot for the legend, which each caller sizes to its legend's lines (a `media` rule raising it where
 * the legend wraps). A `cost` reads in dollars; `totals` writes each stack's total above its bar,
 * none over a week with no bar, and hides a total that would overlap another.
 */
export function barsOption(
  weeks: string[],
  series: { name: string; data: (number | null)[]; color?: string }[],
  {
    stack,
    legendRoom = 64,
    cost = false,
    totals = false,
  }: { stack?: string; legendRoom?: number; cost?: boolean; totals?: boolean } = {},
) {
  const base = baseOption(weeks);
  const format = (value: number | null) => (cost ? formatCost(value) : String(value ?? 0));
  const total = (i: number) => series.reduce((sum, { data }) => sum + (data[i] ?? 0), 0);
  return {
    ...base,
    // Room above the plot for the totals' labels.
    grid: { ...base.grid, top: totals ? 20 : base.grid.top, bottom: legendRoom },
    tooltip: cost ? { ...base.tooltip, valueFormatter: (value?: number | null) => formatCost(value ?? null) } : base.tooltip,
    yAxis: cost ? { ...base.yAxis, axisLabel: { ...base.yAxis.axisLabel, formatter: '${value}' } } : base.yAxis,
    legend: { bottom: 0, itemWidth: 10, itemHeight: 10, textStyle: { color: INK } },
    series: series.map(({ name, data, color }, i) => {
      // The top series carries each stack's total.
      const totalled = totals && i === series.length - 1;
      return {
        name,
        type: 'bar',
        stack,
        data,
        barMaxWidth: 24,
        itemStyle: { color: color ?? SERIES[i], borderColor: SURFACE, borderWidth: 1 },
        label: totalled
          ? {
              show: true,
              position: 'top',
              color: INK,
              formatter: ({ dataIndex }: { dataIndex: number }) => {
                const sum = total(dataIndex);
                return sum ? format(sum) : '';
              },
            }
          : undefined,
        labelLayout: totalled ? { hideOverlap: true } : undefined,
      };
    }),
  };
}

/** The findings of each step kind, stacked per week. Each `maxWidth` is the widest chart in which ECharts wraps the
 * eight step kinds' legend to one more line (measured in the theme's font), which gets 20px more room; the narrowest
 * chart, at 375px, takes three lines. */
function findingsOption(charts: Charts) {
  const option = barsOption(
    charts.weeks,
    stepKinds(charts).map((kind) => ({ name: STEP_LABELS[kind], data: charts.findingsByStep[kind] })),
    { stack: 'findings', legendRoom: 32 },
  );
  return {
    baseOption: option,
    media: [
      { query: { maxWidth: 671 }, option: { grid: { bottom: 52 } } },
      { query: { maxWidth: 339 }, option: { grid: { bottom: 72 } } },
    ],
  };
}

/** A chart in its panel, drawn once the theme's font has loaded. ECharts measures and draws in px (its text at 12px), so
 * the chart is scaled by the root's font size over 16: it lays out at the width it would have at 16px (the panel's over
 * the scale) and grows as a whole, its text, room for labels, legend breakpoints and `height` together. A transform, not
 * `zoom`, since ECharts reads the pointer from `offsetX`, which a transform maps back to the chart's own px and `zoom`
 * doesn't; the transformed box fills the panel, so nothing overflows. */
export function Chart({ title, option, height }: { title: string; option: object; height: number }) {
  useDark();
  const fontLoaded = useFontLoaded();
  const scale = useRootFontSize() / 16;
  return (
    <Panel title={title} className="min-w-0 flex-1">
      <div style={{ height: height * scale }}>
        {fontLoaded && (
          <ReactECharts
            role="img"
            aria-label={`${title}: bars by week; the numbers are in the table below.`}
            option={resolveVars(option)}
            opts={{ renderer: 'svg' }}
            style={{ height, width: `${100 / scale}%`, transform: `scale(${scale})`, transformOrigin: '0 0' }}
          />
        )}
      </div>
    </Panel>
  );
}

/** A usage column's header in the table view: "All models (%)" and "Fable (%)" while accounts aren't named, else
 * "<label>, all models (%)" and "<label>, Fable (%)". */
const usageHeader = ({ account, limit, named }: UsageEntry) =>
  named ? `${account.label}, ${limit === 'all' ? 'all models' : 'Fable'} (%)` : limit === 'all' ? 'All models (%)' : 'Fable (%)';

/** An account's usage chart's title: "All-models usage by week (%)" while accounts aren't named, else
 * "<label>, all-models usage by week (%)"; Home's and Weeks' alike. */
export const usageChartTitle = ({ account, named }: UsageEntry) =>
  named ? `${account.label}, all-models usage by week (%)` : 'All-models usage by week (%)';

/** Every charted number, a row per week, so no value depends on telling colors apart. */
function ChartsTable({ charts, accounts }: { charts: Charts; accounts: AccountsView }) {
  const usage = usageEntries(accounts);
  return (
    <Details summary="The charts as a table">
      <Table containerProps={{ tabIndex: 0, role: 'region', 'aria-label': 'The charts as a table' }}>
        <TableHeader>
          <TableRow>
            <TableHead>Week</TableHead>
            {stepKinds(charts).map((kind) => (
              <TableHead key={kind} className={NUM}>
                {STEP_LABELS[kind]} findings
              </TableHead>
            ))}
            {usage.map((entry) => (
              <TableHead key={`${entry.index}-${entry.limit}`} className={NUM}>
                {usageHeader(entry)}
              </TableHead>
            ))}
            <TableHead className={NUM}>Not estimated</TableHead>
            <TableHead className={NUM}>Warnings</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {charts.weeks.map((week, i) => (
            <TableRow key={week}>
              <TableHead scope="row">{weekLabel(week)}</TableHead>
              {stepKinds(charts).map((kind) => (
                <TableCell key={kind} className={NUM}>
                  <Num value={charts.findingsByStep[kind][i]} />
                </TableCell>
              ))}
              {usage.map(({ index, limit, of }) => (
                <TableCell key={`${index}-${limit}`} className={NUM}>
                  <Num value={of(charts.estimates[i].byAccount)} format={formatUsage} />
                </TableCell>
              ))}
              <TableCell className={NUM}>
                <Num value={charts.estimates[i].notEstimated} />
              </TableCell>
              <TableCell className={NUM}>
                <Num value={charts.warnings[i]} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Details>
  );
}

/** A note when the reporter's coverage starts after `firstWeek`: the earlier weeks hold only what was stored. */
export function CoverageNote({ coverageFrom, firstWeek }: { coverageFrom: string | null; firstWeek: string }) {
  if (coverageFrom === null || weekOf(parseTime(coverageFrom)) <= firstWeek) return null;
  return (
    <Line>
      Weeks before {formatDay(parseTime(coverageFrom))} show what was stored; the reporter can no longer read them.
    </Line>
  );
}

/**
 * The weekly charts: findings by step, all-models usage and warnings over the charted weeks, with a note when the reporter's
 * coverage starts after the first of them (the earlier weeks hold only what was stored). The usage chart is drawn once
 * per account of `accounts` (`usageEntries`), each on its own axis, named by its label while accounts are named. With
 * an odd number of charts, the last keeps its column's width, so every chart's weeks line up.
 */
export function WeeklyCharts({
  charts,
  coverageFrom,
  accounts,
}: {
  charts: Charts;
  coverageFrom: string | null;
  accounts: AccountsView;
}) {
  return (
    <section aria-label="Weekly charts" className="flex flex-col gap-3">
      <Chart title="Findings by week, by step" option={findingsOption(charts)} height={260} />
      <div className="grid gap-3 lg:grid-cols-2">
        {usageEntries(accounts)
          .filter((entry) => entry.limit === 'all')
          .map((entry) => (
            <Chart
              key={entry.index}
              title={usageChartTitle(entry)}
              option={singleBars(charts.weeks, 'All models', charts.estimates.map((e) => entry.of(e.byAccount)), {
                format: formatUsagePercent,
              })}
              height={260}
            />
          ))}
        <Chart title="Warnings by week" option={singleBars(charts.weeks, 'Warnings', charts.warnings)} height={260} />
      </div>
      <CoverageNote coverageFrom={coverageFrom} firstWeek={charts.weeks[0]} />
      <ChartsTable charts={charts} accounts={accounts} />
    </section>
  );
}
