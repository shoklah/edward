import {
  OUTCOME_GROUPS,
  addKnown,
  isKitStep,
  type FindingRow,
  type Outcome,
  type RunPageResponse,
  type StrengthRow,
  type TimelineGroup,
  type TimelineStep,
} from '@cwd/shared';
import { KIT_CHECK_CHIPS, STEP_LABELS, formatWhole, outcomeLabel, outcomeWarns, reviewerLabel } from '../lib/format.ts';

/** A kit on a box: its version, its last check result on the box's task, and on a kit's own box its steps' cost. */
export type UnitKit = { name: string | null; version: string | null; result: string | null; cost: number | null };

/** One review with its fix rounds, and their steps' places in the run: a box of the graph. */
export type Unit = {
  id: string;
  name: string;
  /** Its box's two lines: its name over its reviewer, or a plan pair's step's kind over its plan. */
  lines: [string, string];
  task: number | null;
  kit: boolean;
  kits: UnitKit[];
  steps: number[];
  review: TimelineStep | null;
  rounds: TimelineStep[];
  findings: FindingRow[];
};
export type Stage = { kind: TimelineGroup['kind']; at: string | null; parallel: Unit[]; then: Unit[]; conflicts: number };

const isRound = (s: TimelineStep) => s.step === 'fix_check' || s.step === 'final_fix_check';
/** A unit of no task, not a kit's. */
const NOWHERE = { task: null, kit: false, kits: [] };

function unitOf(id: string, name: string, steps: TimelineStep[], where: Pick<Unit, 'task' | 'kit' | 'kits'>): Unit {
  const review = steps.find((s) => !isRound(s)) ?? null;
  return {
    id,
    name,
    lines: [name, reviewerLabel(review)],
    ...where,
    steps: steps.map((s) => s.index),
    review,
    rounds: steps.filter(isRound),
    findings: steps.flatMap((s) => s.findings),
  };
}

type RunKits = Pick<RunPageResponse, 'kits' | 'kitChecks'>;

/** A run's kit on a box of `task`, or of no task. */
function unitKit(run: RunKits, name: string | null, task: number | null, cost: number | null): UnitKit {
  return {
    name,
    version: run.kits.find((k) => k.name === name)?.version ?? null,
    result: run.kitChecks.findLast((c) => c.kit === name && c.task === task)?.result ?? null,
    cost,
  };
}

/** A kit's own box's kits: its steps', each with its steps' cost. */
function ownKits(run: RunKits, steps: TimelineStep[], task: number | null): UnitKit[] {
  const costs = new Map<string | null, number | null>();
  for (const s of steps) costs.set(s.kit, addKnown(costs.get(s.kit) ?? null, s.cost));
  return [...costs].map(([name, cost]) => unitKit(run, name, task, cost));
}

/** A task's units: its review, with the kits it carries, and beside it its kit's review when it has one. */
function taskUnits(run: RunKits, { task, steps }: { task: number; steps: TimelineStep[] }): Unit[] {
  const kit = steps.filter(isKitStep);
  const kits = run.kits.filter((k) => k.tasks.includes(task)).map((k) => unitKit(run, k.name, task, null));
  return [
    unitOf(`t${task}`, `Task ${task}`, steps.filter((s) => !isKitStep(s)), { task, kit: false, kits }),
    ...(kit.length ? [unitOf(`k${task}`, `Task ${task} kit review`, kit, { task, kit: true, kits: ownKits(run, kit, task) })] : []),
  ];
}

/** A plan step's unit, among its run's plan steps: a plan pair's named by its kind and its plan, any other by its kind,
 * numbered when its run repeats the kind with no plan to name. */
function planUnit(step: TimelineStep, steps: TimelineStep[]): Unit {
  const label = STEP_LABELS[step.step];
  const unit = (name: string) => unitOf(`p${step.index}`, name, [step], NOWHERE);
  if (step.planEffort) {
    const plan = `${step.planEffort} plan`;
    return { ...unit(`${label}, ${plan}`), lines: [label, plan] };
  }
  const same = steps.filter((s) => s.step === step.step && !s.planEffort);
  return unit(same.length > 1 ? `${label} ${same.indexOf(step) + 1}` : label);
}

/** The timeline's groups as stages of units: a wave's tasks (a kit-reviewed task's two boxes together) side by side,
 * then its check; a task with a kit review, or the final review with a task-less one, side by side. A box's kits come from the run's. */
export function stagesOf(timeline: TimelineGroup[], run: RunKits = { kits: [], kitChecks: [] }): Stage[] {
  return timeline.map((g) => {
    const stage = (parallel: Unit[], then: Unit[]): Stage => ({ kind: g.kind, at: g.at, parallel, then, conflicts: g.conflicts ?? 0 });
    const side = (units: Unit[]) => (units.length > 1 ? stage(units, []) : stage([], units));
    switch (g.kind) {
      case 'wave': {
        const wave = g.label.replace(/^Wave /, '');
        const check = g.steps.length ? [unitOf(`w${wave}`, `${g.label} check`, g.steps, NOWHERE)] : [];
        return stage(g.tasks.flatMap((t) => taskUnits(run, t)), check);
      }
      case 'task':
        return side(g.tasks.flatMap((t) => taskUnits(run, t)));
      case 'plan':
        return stage([], g.steps.map((s) => planUnit(s, g.steps)));
      case 'simplify':
        return stage([], g.steps.length ? [unitOf('simplify', STEP_LABELS.simplify, g.steps, NOWHERE)] : []);
      case 'final': {
        const main = g.steps.filter((s) => !isKitStep(s));
        const kit = g.steps.filter(isKitStep);
        return side([
          ...(main.length ? [unitOf('final', 'Final review', main, NOWHERE)] : []),
          ...(kit.length ? [unitOf('kit', 'Kit review', kit, { ...NOWHERE, kit: true, kits: ownKits(run, kit, null) })] : []),
        ]);
      }
      default:
        return stage([], []);
    }
  });
}

/** Every unit, in drawing order. */
export function unitsOf(stages: Stage[]): Unit[] {
  return stages.flatMap((s) => [...s.parallel, ...s.then]);
}

const LEFT = (Object.keys(OUTCOME_GROUPS) as (Outcome | 'none')[]).filter((outcome) => OUTCOME_GROUPS[outcome] !== 'acted_on');

/** A unit's findings outside the acted-on group, by outcome (`none`: no outcome), the non-zero counts only. */
export function leftOf(unit: Unit): [Outcome | 'none', number][] {
  return LEFT.flatMap((key) => {
    const n = unit.findings.filter((f) => (f.outcome ?? 'none') === key).length;
    return n ? [[key, n] as [Outcome | 'none', number]] : [];
  });
}

export type Chip = { text: string; warns: boolean };

/** A box's chips: its kit checks' (each wording once), then what it left (`leftOf`). */
export function chipsOf(unit: Unit): Chip[] {
  // A task's check is its own box's, not its kit review's.
  const checks = unit.kit && unit.task !== null ? [] : unit.kits.flatMap((k) => KIT_CHECK_CHIPS[k.result ?? ''] ?? []);
  return [
    ...[...new Set(checks)].map((text) => ({ text, warns: true })),
    ...leftOf(unit).map(([outcome, count]) => ({ text: `${outcomeLabel(outcome)} ${formatWhole(count)}`, warns: outcomeWarns(outcome) })),
  ];
}

/** Its last round left a finding open or "fixed, not proportionate", which the workflow counts as open. */
export function stuck(unit: Unit): boolean {
  const last = unit.rounds.at(-1);
  return !!last && ((last.counts.open ?? 0) > 0 || (last.counts.not_proportionate ?? 0) > 0);
}

/** A unit's strengths: those of its own steps. */
export function strengthsOf<S extends Pick<StrengthRow, 'stepIndex'>>(unit: Unit, strengths: S[]): S[] {
  return strengths.filter((s) => unit.steps.includes(s.stepIndex));
}

export type Shape = 'flat' | 'wrapped' | 'upright';
type Rect = { x: number; y: number; w: number; h: number; row: number };
export type Placed = Rect &
  (
    | { kind: 'unit'; unit: Unit }
    | { kind: 'pill'; end: 'start' | 'end'; at: string | null }
    | { kind: 'conflicts'; count: number }
    | ({ kind: 'chip'; unit: Unit } & Chip)
    // The loop's label, over its box.
    | { kind: 'arc'; unit: Unit }
  );
/** `lead`: a straight run before the curve. */
export type Anchor = { x: number; y: number; lead?: number };
/** `fade`: a straight run to or from the panel's side. */
export type Edge = { from: Anchor; to: Anchor; fade?: 'out' | 'in'; head: boolean };
export type Layout = { shape: Shape; width: number; height: number; rows: number; placed: Placed[]; edges: Edge[] };

/** A box. */
const W = 128;
const H = 68;
/** Between ranks lying down, between a rank's stacked boxes, between ranks standing up, between boxes side by side. */
const GX = 22;
const GY = 12;
const GV = 26;
const GH = 8;
/** The band over a box for its loop, and each exit chip's line under it. */
const LOOP = 42;
const EXIT = 24;
const PILL = 118;
const PILL_H = 44;
/** The narrowest a pill gets: "Record written" at the small size, and its padding. */
const PILL_NARROW = 110;
/** The conflicts' rank, and its label's height. */
const MERGE = 84;
const MERGE_H = 24;
const LABEL_H = 18;
/** The widest the upright graph grows. */
const TALL = 420;
/** Wrapped: the room at a row's two ends for its fades, and between rows. */
const SIDE = 48;
const GR = 30;
/** Standing up: the margin a rank of several lines keeps on each side for the edges that pass its lines. */
const MARGIN = 16;
/** Where an arc's label and a chip start from a box's left side, and where an upright edge leaves beside them. */
const ARC_IN = 16;
const CHIP_IN = 22;
const SIDE_IN = 10;
/** Text's estimated width: 6 px a character, a chip's padding, and a box's padding with its border. */
const CHAR = 6;
const CHIP_PAD = 12;
const BOX_PAD = 22;
/** Most boxes on one upright line. */
const LINE = 3;

/** The narrowest panel that wraps: four boxes with their gaps, and the fades' room at both ends. */
export const WRAP_MIN = 2 * SIDE + 4 * W + 3 * GX;

/** A rank: a pill, a merge carrying a wave's conflicts, or units side by side. */
type Rank = { units: Unit[]; pill?: Stage; merge?: number };
type In = { at: Anchor; head: boolean };
type Layer = { ins: In[]; outs: Anchor[] };

/** The run's ranks, in order: a wave's tasks share one rank, since they ran side by side. */
function ranksOf(stages: Stage[]): Rank[] {
  return stages.flatMap((s): Rank[] =>
    s.kind === 'start' || s.kind === 'end'
      ? [{ units: [], pill: s }]
      : [
          ...(s.parallel.length ? [{ units: s.parallel }] : []),
          ...(s.conflicts ? [{ units: [], merge: s.conflicts }] : []),
          ...s.then.map((u) => ({ units: [u] })),
        ],
  );
}

const joined = (layers: Layer[]): Edge[] =>
  layers.slice(1).flatMap((layer, i) => layers[i].outs.flatMap((from) => layer.ins.map(({ at, head }) => ({ from, to: at, head }))));

const chipWidth = (chip: Chip) => chip.text.length * CHAR + CHIP_PAD;

/** The narrowest a box can be with its two lines and its exit chips whole, by the text estimate. */
export function boxNeed(unit: Unit): number {
  const text = unit.lines.map((t) => t.length * CHAR + BOX_PAD);
  const chips = chipsOf(unit).map((chip) => chipWidth(chip) + CHIP_IN + SIDE_IN + 4);
  return Math.max(...text, ...chips);
}

const blockHeight = (u: Unit) => LOOP + H + chipsOf(u).length * EXIT;
const rankHeight = (r: Rank) =>
  r.merge ? MERGE_H : r.pill ? PILL_H : r.units.reduce((sum, u) => sum + blockHeight(u), 0) + (r.units.length - 1) * GY;
const rankWidth = (r: Rank, w = W, p = PILL) => (r.merge ? MERGE : r.pill ? p : w);
const pillOf = (s: Stage, x: number, y: number, row: number, p = PILL): Placed => ({
  kind: 'pill',
  end: s.kind === 'start' ? 'start' : 'end',
  at: s.at,
  x,
  y,
  w: p,
  h: PILL_H,
  row,
});
const conflictsOf = (count: number, x: number, y: number, row: number): Placed => ({
  kind: 'conflicts',
  count,
  x,
  y,
  w: MERGE,
  h: LABEL_H,
  row,
});

/** A unit's box with its loop's label over it and its exit chips under it, each chip no wider than the box allows, in
 * reading order: the box, its loop's label, its chips. */
function block(unit: Unit, x: number, top: number, w: number, row: number): Placed[] {
  return [
    { kind: 'unit', unit, x, y: top, w, h: H, row },
    ...(unit.rounds.length ? [{ kind: 'arc', unit, x: x + ARC_IN, y: top - LOOP, w: w - ARC_IN, h: LOOP, row } as const] : []),
    ...chipsOf(unit).map((chip, i): Placed => ({
      kind: 'chip',
      unit,
      ...chip,
      x: x + CHIP_IN,
      y: top + H + i * EXIT + 4,
      w: Math.min(chipWidth(chip), w - CHIP_IN - SIDE_IN - 4),
      h: EXIT - 4,
      row,
    })),
  ];
}

/** One row of ranks from (x0, y0), left to right, a rank's units stacked, every rank centred on the row's height; its
 * boxes `w` wide and its pills `p`. */
function row(ranks: Rank[], x0: number, y0: number, index: number, w = W, p = PILL) {
  const height = Math.max(...ranks.map(rankHeight), PILL_H);
  const width = ranks.reduce((sum, r) => sum + rankWidth(r, w, p), 0) + (ranks.length - 1) * GX;
  const mid = y0 + height / 2;
  const placed: Placed[] = [];
  const layers: Layer[] = [];
  const edges: Edge[] = [];
  let x = x0;
  for (const r of ranks) {
    let y = y0 + (height - rankHeight(r)) / 2;
    if (r.merge) {
      const from = { x, y: mid };
      const to = { x: x + MERGE, y: mid };
      placed.push(conflictsOf(r.merge, x, mid - LABEL_H - 4, index));
      layers.push({ ins: [{ at: from, head: false }], outs: [to] });
      edges.push({ from, to, head: false });
    } else if (r.pill) {
      placed.push(pillOf(r.pill, x, y, index, p));
      layers.push({ ins: [{ at: { x, y: y + PILL_H / 2 }, head: true }], outs: [{ x: x + p, y: y + PILL_H / 2 }] });
    } else {
      const layer: Layer = { ins: [], outs: [] };
      for (const u of r.units) {
        const top = y + LOOP;
        placed.push(...block(u, x, top, w, index));
        layer.ins.push({ at: { x, y: top + H / 2 }, head: true });
        layer.outs.push({ x: x + w, y: top + H / 2 });
        y += blockHeight(u) + GY;
      }
      layers.push(layer);
    }
    x += rankWidth(r, w, p) + GX;
  }
  return { placed, layers, edges, width, height, mid };
}

/** Lying flat: one row, its boxes `w` wide and its pills `p`. */
function flat(ranks: Rank[], w = W, p = PILL): Layout {
  const { placed, layers, edges, width, height } = row(ranks, 0, 0, 0, w, p);
  return { shape: 'flat', width, height, rows: 1, placed, edges: [...joined(layers), ...edges] };
}

/** Ranks' width at the default box and pill sizes, each with the gap after it. */
const widthOf = (ranks: Rank[]) => ranks.reduce((sum, r) => sum + rankWidth(r) + GX, 0);

/** Ranks in rows of at most `limit` wide, a merge never starting a row, so a wave's conflicts stay on its row. */
function fill(ranks: Rank[], limit: number): Rank[][] {
  const groups: Rank[][] = [];
  for (const r of ranks) {
    if (r.merge && groups.length) groups.at(-1)!.push(r);
    else groups.push([r]);
  }
  const rows: Rank[][] = [[]];
  let used = -GX;
  for (const g of groups) {
    if (used + widthOf(g) > limit && rows.at(-1)!.length) {
      rows.push([]);
      used = -GX;
    }
    rows.at(-1)!.push(...g);
    used += widthOf(g);
  }
  return rows;
}

/** Wrapped: the fewest rows that fit `avail`, then the narrowest rows that keep that count, so the last isn't a
 * stub. A row's last edge runs to the panel's side and fades out, and fades back in at the left of the next row. */
function wrapped(ranks: Rank[], avail: number): Layout {
  let rows = fill(ranks, avail - 2 * SIDE);
  // Any limit down to the widest row's width gives the same rows, so the next to try is just under it.
  for (let limit = avail - 2 * SIDE; ; ) {
    limit = Math.min(limit, Math.max(...rows.map(widthOf)) - GX) - 1;
    if (limit <= 0) break;
    const tighter = fill(ranks, limit);
    if (tighter.length > rows.length) break;
    rows = tighter;
  }
  const placed: Placed[] = [];
  const edges: Edge[] = [];
  let y = 0;
  let last: { outs: Anchor[]; mid: number; end: number } | null = null;
  rows.forEach((ranksOfRow, i) => {
    const laid = row(ranksOfRow, SIDE, y, i);
    placed.push(...laid.placed);
    edges.push(...joined(laid.layers), ...laid.edges);
    if (last) {
      const out = { x: last.end + SIDE / 2, y: last.mid };
      const back = { x: SIDE / 2, y: laid.mid };
      edges.push(...last.outs.map((from) => ({ from, to: out, head: false })));
      edges.push({ from: out, to: { x: avail, y: last.mid }, fade: 'out', head: false });
      edges.push({ from: { x: 0, y: laid.mid }, to: back, fade: 'in', head: false });
      edges.push(...laid.layers[0].ins.map(({ at, head }) => ({ from: back, to: at, head })));
    }
    last = { outs: laid.layers.at(-1)!.outs, mid: laid.mid, end: SIDE + laid.width };
    y += laid.height + GR;
  });
  return { shape: 'wrapped', width: avail, height: y - GR, rows: rows.length, placed, edges };
}

/** A rank's units in lines of at most three, a task never apart from its kit review. */
function linesOf(units: Unit[]): Unit[][] {
  const groups: Unit[][] = [];
  for (const u of units) {
    const prev = groups.at(-1);
    if (u.kit && prev && prev[0].task === u.task) prev.push(u);
    else groups.push([u]);
  }
  const lines: Unit[][] = [];
  for (const g of groups) {
    const line = lines.at(-1);
    if (line && line.length + g.length <= LINE) line.push(...g);
    else lines.push([...g]);
  }
  return lines;
}

/** Standing up: ranks top to bottom, a rank's units side by side, narrowed to fit `avail`. An edge comes in straight
 * beside a loop's label and leaves straight beside the exit chips, down to its line's bottom, so it curves only in the
 * gaps between lines. A rank of several lines keeps a margin on each side: the edges to its later lines run down the
 * left one, those from its earlier lines down the right one. */
function upright(ranks: Rank[], avail: number): Layout {
  const width = Math.min(avail, TALL);
  const placed: Placed[] = [];
  const layers: Layer[] = [];
  const edges: Edge[] = [];
  let y = 0;
  for (const r of ranks) {
    if (r.merge) {
      const from = { x: width / 2, y };
      const to = { x: width / 2, y: y + MERGE_H };
      placed.push(conflictsOf(r.merge, width / 2 + SIDE_IN, y + (MERGE_H - LABEL_H) / 2, 0));
      layers.push({ ins: [{ at: from, head: false }], outs: [to] });
      edges.push({ from, to, head: false });
      y += MERGE_H + GV;
      continue;
    }
    if (r.pill) {
      placed.push(pillOf(r.pill, (width - PILL) / 2, y, 0));
      layers.push({ ins: [{ at: { x: width / 2, y }, head: true }], outs: [{ x: width / 2, y: y + PILL_H }] });
      y += PILL_H + GV;
      continue;
    }
    const lines = linesOf(r.units);
    const margin = lines.length > 1 ? MARGIN : 0;
    const n = Math.max(...lines.map((l) => l.length));
    const w = Math.min(W, Math.floor((width - 2 * margin - (n - 1) * GH) / n));
    const [left, right] = [margin / 2, width - margin / 2];
    const layer: Layer = { ins: [], outs: [] };
    let passing: Anchor | null = null;
    lines.forEach((line, i) => {
      const bottom = y + Math.max(...line.map(blockHeight));
      const ins: In[] = [];
      const outs: Anchor[] = [];
      let x = (width - (line.length * w + (line.length - 1) * GH)) / 2;
      for (const u of line) {
        const top = y + LOOP;
        placed.push(...block(u, x, top, w, 0));
        const exits = chipsOf(u).length > 0;
        ins.push({ at: { x: u.rounds.length ? x + SIDE_IN : x + w / 2, y: top, lead: LOOP }, head: true });
        outs.push({ x: exits ? x + w - SIDE_IN : x + w / 2, y: top + H, lead: bottom - top - H });
        x += w + GH;
      }
      if (i === 0) layer.ins.push(...ins);
      else {
        // From the left margin's run past the lines above, into this line, and on down to the next line.
        const from = { x: left, y: y - GV };
        edges.push(...ins.map(({ at, head }) => ({ from, to: at, head })));
      }
      if (i < lines.length - 1) {
        // The left margin's run past this line, and this line's outs to the right margin's run past the next one.
        const down = { x: left, y: bottom, lead: bottom - y };
        if (i === 0) layer.ins.push({ at: down, head: false });
        else edges.push({ from: { x: left, y: y - GV }, to: down, head: false });
        const next = bottom + GV;
        const nextBottom = next + Math.max(...lines[i + 1].map(blockHeight));
        const past = { x: right, y: nextBottom, lead: nextBottom - next };
        edges.push(...outs.map((from) => ({ from, to: past, head: false })));
        if (passing) edges.push({ from: passing, to: past, head: false });
        passing = { x: right, y: nextBottom };
      } else {
        layer.outs.push(...outs, ...(passing ? [passing] : []));
      }
      y = bottom + GV;
    });
    layers.push(layer);
  }
  return { shape: 'upright', width, height: y - GV, rows: 1, placed, edges: [...joined(layers), ...edges] };
}

/** The run's graph by the panel's width: flat when it fits (or before the panel is measured), wrapped when four boxes
 * fit a row, below that flat with narrower pills, then narrower boxes, while every box keeps its `boxNeed`, else
 * upright, so it never scrolls sideways. Laid out for a 16px root font size, then grown to `rem`: the panel's width is
 * read at 16px first, so the boxes grow with their text and the shapes' breakpoints move with them. */
export function layout(stages: Stage[], avail: number | null, rem = 16): Layout {
  const scale = rem / 16;
  const base = laidOut(stages, avail === null ? null : avail / scale);
  if (scale === 1) return base;
  const grow = <T extends Anchor>(a: T): T => ({ ...a, x: a.x * scale, y: a.y * scale, ...(a.lead && { lead: a.lead * scale }) });
  return {
    ...base,
    width: base.width * scale,
    height: base.height * scale,
    placed: base.placed.map((p) => ({ ...grow(p), w: p.w * scale, h: p.h * scale })),
    edges: base.edges.map((e) => ({ ...e, from: grow(e.from), to: grow(e.to) })),
  };
}

function laidOut(stages: Stage[], avail: number | null): Layout {
  const ranks = ranksOf(stages);
  const lying = flat(ranks);
  if (avail === null || lying.width <= avail) return lying;
  if (avail >= WRAP_MIN) return wrapped(ranks, avail);
  // Too narrow to wrap: a short graph still lies flat, its pills giving up width first, down to their text's.
  const pills = ranks.filter((r) => r.pill).length;
  const p = pills ? Math.max(PILL_NARROW, PILL - Math.ceil((lying.width - avail) / pills)) : PILL;
  const thinner = flat(ranks, W, p);
  if (thinner.width <= avail) return thinner;
  // Then its boxes, down to the widest box's need.
  const units = ranks.flatMap((r) => r.units);
  const boxes = ranks.filter((r) => r.units.length).length;
  const w = Math.floor((avail - (thinner.width - boxes * W)) / boxes);
  return units.every((u) => boxNeed(u) <= w) ? flat(ranks, w, p) : upright(ranks, avail);
}
