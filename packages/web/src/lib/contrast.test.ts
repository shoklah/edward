import { expect, test } from 'vitest';
import css from '../index.css?raw';
import { LIMITS, MARGIN, luminance } from '../lens/limits.ts';

// WCAG contrast of every ink on every surface it is drawn on, computed from the theme's tokens with plain arithmetic.
// The plain look (no `lens` class: no WebGL2, a lost context, a software renderer, reduced transparency) has solid
// panels, so only its open page depends on the backdrop: the gradient's stops in dark, --background in light.
// The lens's look has see-through panels over a backdrop whose light the lens's canvas holds to `LIMITS`: a surface is
// --panel over a backdrop colour at that limit, with each end of --panel-sheen over that; the backdrop colours are
// `worstAt`'s, every colour of that luminance a lens can leave. The header band adds --secondary, and `hover` adds
// --accent (the menu's current page, a hovered button). A table row's own hover is --muted at 50%, lighter than the
// band, so the band covers it.
// Nothing filters what is behind a panel, so these colours are the ones drawn. A panel's backdrop-filter was also
// recomputed on every scroll frame over the fixed backdrop, which made scrolling lag.

type Rgba = [number, number, number, number];

const COLOUR = /#[0-9a-f]{8}|#[0-9a-f]{6}|rgb\([^)]*\)/gi;

/** A block's custom properties (`--name: value;`), the block found by its selector at the start of a line. */
function block(selector: string): Record<string, string> {
  const body = css.match(new RegExp(`^${selector.replaceAll('.', '\\.')} \\{([\\s\\S]*?)^\\}`, 'm'))?.[1] ?? '';
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([\s\S]*?);/g)].map(([, name, value]) => [name, value.trim()]));
}

function parse(colour: string): Rgba {
  if (colour.startsWith('#')) {
    const [r, g, b, a = 255] = [1, 3, 5, 7].map((i) => parseInt(colour.slice(i, i + 2), 16)).filter((v) => !Number.isNaN(v));
    return [r, g, b, a / 255];
  }
  const [r, g, b, a] = colour.match(/[\d.]+/g)!.map(Number);
  return [r, g, b, a ?? 1];
}

/** `top` at its opacity over the opaque `bottom`. */
const over = (top: Rgba, bottom: Rgba): Rgba => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1) as Rgba;

const ratio = (a: Rgba, b: Rgba) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** The lowest contrast of `ink` over the given backgrounds. */
const worst = (ink: Rgba, backgrounds: Rgba[]) => Math.min(...backgrounds.map((b) => ratio(ink, b)));

const HUES: Rgba[] = [
  [255, 0, 0, 1],
  [0, 255, 0, 1],
  [0, 0, 255, 1],
  [0, 255, 255, 1],
  [255, 0, 255, 1],
  [255, 255, 0, 1],
];

/** `hue` brought to luminance `target`: scaled toward black when it is brighter, mixed toward white when darker,
 * the mix found by bisection. */
function toLuminance(hue: Rgba, target: number): Rgba {
  const brighter = luminance(hue) > target;
  const at = (t: number): Rgba => (brighter ? hue.map((v, i) => (i < 3 ? v * t : 1)) : hue.map((v, i) => (i < 3 ? v + (255 - v) * t : 1))) as Rgba;
  // `t` raises the luminance in both cases: toward the hue from black, toward white from the hue.
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (luminance(at(mid)) < target) lo = mid;
    else hi = mid;
  }
  return at((lo + hi) / 2);
}

/** Seven colours of luminance `target`: the grey and each primary and secondary hue. */
function worstAt(target: number): Rgba[] {
  return [toLuminance([255, 255, 255, 1], target), ...HUES.map((hue) => toLuminance(hue, target))];
}

function surfaces(tokens: Record<string, string>, backdrop: Rgba[]) {
  const token = (key: string): string => {
    const value = tokens[key];
    const ref = value?.match(/^var\(--([\w-]+)\)$/);
    return ref ? token(ref[1]) : value;
  };
  const colour = (key: string) => parse(token(key));
  const colours = (text: string) => (text.match(COLOUR) ?? []).map(parse);
  const sheen = colours(token('panel-sheen'));
  const panel = backdrop.flatMap((b) => {
    const tinted = over(colour('panel'), b);
    return sheen.length ? sheen.map((end) => over(end, tinted)) : [tinted];
  });
  return {
    colour,
    colours,
    token,
    panel,
    band: panel.map((p) => over(colour('secondary'), p)),
    hover: panel.map((p) => over(colour('accent'), p)),
    // Showing mode's bar at the rail's foot: the notice over a panel.
    noticeOnPanel: panel.map((p) => over(colour('notice'), p)),
    inks: { foreground: colour('foreground'), mutedForeground: colour('muted-foreground'), warningInk: colour('warning-ink') },
  };
}

const root = block(':root');
const dark = block('.dark');
const lens = block('.lens');
const lensDark = block('.lens.dark');

// `.dark` and `lens` sit on the same element as `:root`, so a token falls back to the root's and `var()` reads the
// mode's values.
const MODES = [
  { name: 'light' as const, plain: root, lens: { ...root, ...lens }, margin: -MARGIN },
  { name: 'dark' as const, plain: { ...root, ...dark }, lens: { ...root, ...dark, ...lens, ...lensDark }, margin: MARGIN },
];

test('an 8-digit hex keeps its alpha', () => {
  expect('#11223380'.match(COLOUR)).toEqual(['#11223380']);
  expect(parse('#11223380')).toEqual([0x11, 0x22, 0x33, 0x80 / 255]);
});
test('worstAt gives seven colours of the luminance asked', () => {
  const colours = worstAt(0.2);
  expect(colours).toHaveLength(7);
  for (const c of colours) expect(luminance(c)).toBeCloseTo(0.2, 6);
});
test('no backdrop-filter', () => expect(css).not.toMatch(/backdrop-filter/));

for (const m of MODES) {
  const name = m.name;
  // What a drawn pixel may reach: the limit, passed by one 8-bit step toward less contrast.
  const at = (limit: number) => worstAt(limit + m.margin);

  // The plain look: no lens class. Panels are solid, so the backdrop doesn't matter.
  // Dark: the gradient's stops; light: --background.
  const plainBackdrop = (({ colours, token }) => colours(token('backdrop')))(surfaces(m.plain, []));
  const plain = surfaces(m.plain, plainBackdrop);

  test(`${name}: plain panels are solid`, () => expect(plain.colour('panel')[3]).toBe(1));
  test.each(['panel', 'band', 'hover'] as const)(`${name}: plain, every ink on the %s`, (surface) => {
    for (const ink of Object.values(plain.inks)) expect(worst(ink, plain[surface])).toBeGreaterThanOrEqual(4.5);
  });
  test(`${name}: plain, primary ink on the backdrop`, () => {
    expect(plainBackdrop).toHaveLength(name === 'dark' ? 3 : 1);
    expect(worst(plain.inks.foreground, plainBackdrop)).toBeGreaterThanOrEqual(4.5);
  });
  test(`${name}: plain, notice ink on the notice bar over the backdrop and over a panel`, () => {
    const bars = plainBackdrop.map((b) => over(plain.colour('notice'), b));
    expect(worst(plain.colour('notice-ink'), bars)).toBeGreaterThanOrEqual(4.5);
    expect(worst(plain.colour('notice-ink'), plain.noticeOnPanel)).toBeGreaterThanOrEqual(4.5);
  });

  // The lens: --panel and --panel-sheen from the lens blocks, over every colour of worstAt(LIMITS[m].panel).
  const lensed = surfaces(m.lens, at(LIMITS[name].panel));
  const open = at(LIMITS[name].open);

  test.each(['panel', 'band', 'hover'] as const)(`${name}: lens, every ink on the %s at the panel limit`, (surface) => {
    for (const ink of Object.values(lensed.inks)) expect(worst(ink, lensed[surface])).toBeGreaterThanOrEqual(4.5);
  });
  test(`${name}: lens, primary ink on the open limit`, () => {
    expect(worst(lensed.inks.foreground, open)).toBeGreaterThanOrEqual(4.5);
  });
  // The controls the pages put on the backdrop, each state as `ui/button.tsx` draws it: the native `select` (no hover
  // look), the outline Button (an unpressed `Option`, the pager, the Menu and Refresh buttons of the top row, Work's
  // and the Account page's buttons) and the Account page's destructive Delete account. A pressed option and light's
  // destructive are opaque, so the backdrop doesn't reach them; the ghost Button sits only on panels.
  const input = lensed.colour('input');
  const destructive = lensed.colour('destructive');
  const white: Rgba = [255, 255, 255, 1];
  const controls: [string, Rgba, Rgba][] =
    name === 'light'
      ? [
          ['a select', lensed.inks.foreground, lensed.colour('secondary')],
          ['an outline button at rest (bg-background)', lensed.inks.foreground, lensed.colour('background')],
          ['an outline button hovered (hover:bg-accent)', lensed.colour('accent-foreground'), lensed.colour('accent')],
        ]
      : [
          ['a select', lensed.inks.foreground, lensed.colour('secondary')],
          ['an outline button at rest (bg-input/30)', lensed.inks.foreground, [input[0], input[1], input[2], input[3] * 0.3]],
          ['an outline button hovered (hover:bg-input/50)', lensed.inks.foreground, [input[0], input[1], input[2], input[3] * 0.5]],
          ['a destructive button, at rest and hovered (bg-destructive/60)', white, [destructive[0], destructive[1], destructive[2], 0.6]],
        ];
  test.each(controls)(`${name}: lens, %s over the open limit`, (_, ink, control) => {
    expect(worst(ink, open.map((b) => over(control, b)))).toBeGreaterThanOrEqual(4.5);
  });
  test(`${name}: lens, notice ink on the notice bar at the notice limit`, () => {
    const bars = at(LIMITS[name].notice).map((b) => over(lensed.colour('notice'), b));
    expect(worst(lensed.colour('notice-ink'), bars)).toBeGreaterThanOrEqual(4.5);
  });
  test(`${name}: lens, notice ink on the notice bar over a panel`, () => {
    expect(worst(lensed.colour('notice-ink'), lensed.noticeOnPanel)).toBeGreaterThanOrEqual(4.5);
  });
  // Showing mode's "Stop showing": an outline Button on the notice bar, in the bar's ink at rest, on the bar over the
  // backdrop (under 768 px) and over a panel (the rail's foot).
  const stopShowing: [string, Rgba, Rgba][] =
    name === 'light'
      ? [
          ['at rest (bg-background)', lensed.colour('notice-ink'), lensed.colour('background')],
          ['hovered (hover:bg-accent)', lensed.colour('accent-foreground'), lensed.colour('accent')],
        ]
      : [
          ['at rest (bg-input/30)', lensed.colour('notice-ink'), [input[0], input[1], input[2], input[3] * 0.3]],
          ['hovered (hover:bg-input/50)', lensed.colour('accent-foreground'), [input[0], input[1], input[2], input[3] * 0.5]],
        ];
  test.each(stopShowing)(`${name}: lens, Stop showing %s on the notice bar over the backdrop and over a panel`, (_, ink, control) => {
    const bars = [...at(LIMITS[name].notice).map((b) => over(lensed.colour('notice'), b)), ...lensed.noticeOnPanel];
    expect(worst(ink, bars.map((b) => over(control, b)))).toBeGreaterThanOrEqual(4.5);
  });
  // The zero step only over the panel: heatmap rows don't hover and its cells are never in the header band.
  test.each(['zero', '1', '2', '3', '4', '5'])(`${name}: shade step %s's ink, plain and lens`, (step) => {
    for (const look of [plain, lensed]) {
      const shade = look.colour(`shade-${step}`);
      expect(worst(look.colour(`on-shade-${step}`), look.panel.map((p) => over(shade, p)))).toBeGreaterThanOrEqual(4.5);
    }
  });
}
