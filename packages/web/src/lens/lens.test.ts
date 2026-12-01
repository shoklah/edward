import { page as browser } from 'vitest/browser';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import '../index.css';
import { play } from '../motion/play.ts';
import { attach } from '../motion/wash.ts';
import { motionOn } from '../test/motion.ts';
import { LIMITS, MARGIN, luminance } from './limits.ts';
import { startLens, type Lens } from './lens.ts';

type Pixel = [number, number, number, number];
const root = document.documentElement;
const matchMedia = window.matchMedia.bind(window);
/** The queries a test makes match. */
const matching = new Set<string>();
/** The system theme's listeners: `theme.ts` keeps the first list it is given, this stub's, for the module's life. */
const themeListeners = new Set<() => void>();
const SCHEME = '(prefers-color-scheme: dark)';
const scheme = {
  matches: false,
  media: SCHEME,
  addEventListener: (_: string, listener: () => void) => themeListeners.add(listener),
  removeEventListener: (_: string, listener: () => void) => themeListeners.delete(listener),
} as unknown as MediaQueryList;
/** Reduced transparency's listeners; the query matches while `matching` holds it. */
const lessListeners = new Set<() => void>();
const LESS = '(prefers-reduced-transparency: reduce)';
const less = {
  get matches() {
    return matching.has(LESS);
  },
  media: LESS,
  addEventListener: (_: string, listener: () => void) => lessListeners.add(listener),
  removeEventListener: (_: string, listener: () => void) => lessListeners.delete(listener),
} as unknown as MediaQueryList;

// A 400x300 panel at (100, 100) holding a nested one, a sticky panel, a notice bar on the backdrop and a table container
// below the fold, in a page 2400 px tall.
const FIXTURE = `
<div style="position: relative; height: 2400px; padding: 100px 0 0 100px">
  <div class="glass" data-test="sticky" style="position: sticky; top: 0; margin: 0 0 -80px 500px; width: 200px; height: 80px"></div>
  <div class="glass" data-test="panel" style="position: relative; width: 400px; height: 300px">
    <div class="glass" style="position: absolute; left: 120px; top: 100px; width: 160px; height: 100px"></div>
  </div>
  <div class="bg-notice" style="margin-top: 60px; width: 400px; height: 40px"></div>
  <div data-slot="table-container" style="margin-top: 1200px; width: 400px; height: 200px"></div>
</div>`;

let lens: Lens | null;
let unmount: () => void;

/** Mounts invented panels in the page; returns their removal. */
function page(html: string): () => void {
  const holder = document.body.appendChild(document.createElement('div'));
  holder.innerHTML = html;
  return () => holder.remove();
}

/** A canvas's pixels in a rectangle, read through a 2D canvas (a lens canvas right after `redraw()`). */
function read(canvas: HTMLCanvasElement, x: number, y: number, width: number, height: number): Uint8ClampedArray {
  const copy = Object.assign(document.createElement('canvas'), { width, height });
  const context = copy.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(canvas, x, y, width, height, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}
const pixel = (canvas: HTMLCanvasElement, x: number, y: number) => [...read(canvas, x, y, 1, 1)] as Pixel;
const row = (canvas: HTMLCanvasElement, y: number) => read(canvas, 0, y, canvas.width, 1);

const lenses = () => document.querySelector<HTMLCanvasElement>('canvas[data-lens="lenses"]')!;
const backdrop = () => document.querySelector<HTMLCanvasElement>('canvas[data-lens="backdrop"]')!;
const stills = () => [...document.querySelectorAll<HTMLCanvasElement>('canvas[data-lens="still"]')];

/** The pixel of whichever lens canvas covers a window point, a still over the riding one; alpha 0 when none does. */
function lensAt(x: number, y: number): Pixel {
  for (const canvas of [...stills(), lenses()]) {
    const r = canvas.getBoundingClientRect();
    if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return pixel(canvas, Math.floor(x - r.left), Math.floor(y - r.top));
  }
  return [0, 0, 0, 0];
}

/** The lens pixels over a window rectangle, read at once from the riding canvas. */
function under(x: number, y: number, width: number, height: number): Pixel[] {
  const r = lenses().getBoundingClientRect();
  const data = read(lenses(), x - r.left, y - r.top, width, height);
  return Array.from({ length: width * height }, (_, i) => [...data.subarray(4 * i, 4 * i + 4)] as Pixel);
}

const frame = () => new Promise(requestAnimationFrame);
const frames = async (n = 2) => {
  for (let i = 0; i < n; i++) await frame();
};
const restart = (options: { software?: boolean } = { software: true }) => {
  lens?.stop();
  lens = startLens(options);
  return lens;
};
/** Switches the system's mode as `applySystemTheme` would, then tells the listeners. */
const setMode = (mode: 'dark' | 'light') => {
  root.classList.toggle('dark', mode === 'dark');
  for (const listener of themeListeners) listener();
};
/** Turns motion on for this test, in place of this file's own query stub (`motionOn` can't spy on another spy). */
const motion = () => {
  vi.mocked(window.matchMedia).mockRestore();
  const on = motionOn();
  onTestFinished(() => on.mockRestore());
};
const rectOf = (name: string) => document.querySelector(`[data-test="${name}"]`)!.getBoundingClientRect();

beforeEach(async () => {
  await browser.viewport(1000, 700);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
    query === SCHEME ? scheme : query === LESS ? less : matching.has(query) ? ({ matches: true, media: query } as MediaQueryList) : matchMedia(query),
  );
  unmount = page(FIXTURE);
  lens = startLens({ software: true });
  // Its observers' first calls land and the redraw they ask for runs (a test's frame resumes before a redraw queued in
  // the same frame): from here it is idle, so whatever draws next was caused by the test.
  await frames(4);
});
afterEach(() => {
  lens?.stop();
  lens = null;
  unmount();
  scrollTo(0, 0);
  matching.clear();
  root.classList.remove('dark');
  vi.restoreAllMocks();
});

test('sets the class and three kinds of canvas, all aria-hidden', () => {
  expect(lens).not.toBeNull();
  expect(root.classList.contains('lens')).toBe(true);
  const [first, second, third] = document.body.children;
  expect(first.matches('canvas[data-lens="backdrop"]')).toBe(true);
  expect(second.matches('div[data-lens="page"]')).toBe(true);
  expect(second.querySelector('canvas[data-lens="lenses"]')).not.toBeNull();
  expect(third.matches('canvas[data-lens="still"]')).toBe(true);
  for (const el of document.querySelectorAll('[data-lens]')) expect(el.getAttribute('aria-hidden')).toBe('true');
});

test('no WebGL2: null, no class, no canvas', () => {
  lens!.stop();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  expect(restart()).toBeNull();
  expect(root.classList.contains('lens')).toBe(false);
  expect(document.querySelectorAll('[data-lens]')).toHaveLength(0);
});

test('forced colours: null', () => {
  matching.add('(forced-colors: active)');
  expect(restart()).toBeNull();
  expect(root.classList.contains('lens')).toBe(false);
  expect(document.querySelectorAll('[data-lens]')).toHaveLength(0);
});

test('asks for a hardware context unless software is set', () => {
  const asked = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
  const caveat = () => (asked.mock.calls.findLast(([kind]) => kind === 'webgl2')![1] as WebGLContextAttributes).failIfMajorPerformanceCaveat;
  restart({});
  expect(caveat()).toBe(true);
  restart({ software: true });
  expect(caveat()).toBe(false);
  const address = location.href;
  history.replaceState(history.state, '', `${location.pathname}?lens=software`);
  try {
    restart({});
    expect(caveat()).toBe(false);
  } finally {
    history.replaceState(history.state, '', address);
  }
});

test.each(['dark', 'light'] as const)('%s: under a panel no pixel passes the panel limit', (mode) => {
  setMode(mode);
  lens!.redraw();
  const { left, top, width, height } = rectOf('panel');
  const opaque = under(left, top, width, height).filter(([, , , a]) => a === 255);
  expect(opaque.length).toBeGreaterThan(width * height * 0.9);
  const lums = opaque.map(luminance);
  if (mode === 'dark') expect(Math.max(...lums)).toBeLessThanOrEqual(LIMITS.dark.panel + MARGIN);
  else expect(Math.min(...lums)).toBeGreaterThanOrEqual(LIMITS.light.panel - MARGIN);
});

test.each(['dark', 'light'] as const)('%s: on the open page only stars pass the open limit', (mode) => {
  setMode(mode);
  lens!.redraw();
  const canvas = backdrop();
  const past = (lum: number) => (mode === 'dark' ? lum > LIMITS.dark.open + MARGIN : lum < LIMITS.light.open - MARGIN);
  let longest = 0;
  let where = '';
  for (let y = 0; y < canvas.height; y++) {
    const data = row(canvas, y);
    let run = 0;
    for (let x = 0; x < canvas.width; x++) {
      // An array, not the clamped bytes: `luminance` maps its input.
      run = past(luminance([...data.subarray(4 * x, 4 * x + 3)])) ? run + 1 : 0;
      if (run > 5 && run > longest) where = `${x},${y} ${[...data.subarray(4 * x, 4 * x + 4)]}`;
      longest = Math.max(longest, run);
    }
  }
  expect(longest, where).toBeLessThanOrEqual(5);
});

test('dark: under a notice bar no pixel passes the notice limit', () => {
  setMode('dark');
  lens!.redraw();
  const { left, top, width, height } = document.querySelector('.bg-notice')!.getBoundingClientRect();
  const opaque = under(left, top, width, height).filter(([, , , a]) => a === 255);
  expect(opaque.length).toBeGreaterThan(width * height * 0.8);
  expect(Math.max(...opaque.map(luminance))).toBeLessThanOrEqual(LIMITS.dark.notice + MARGIN);
});

test('a lens covers its panel and nothing else', () => {
  lens!.redraw();
  expect(lensAt(300, 250)[3]).toBe(255);
  for (const [x, y] of [[96, 250], [504, 250], [300, 96], [300, 404], [101, 101]]) expect(lensAt(x, y)[3]).toBe(0);
});

test('a nested panel adds no lens of its own', () => {
  lens!.redraw();
  // Across the nested panel's left edge (x 220) and its top edge (y 200), each step is as small as its neighbours'.
  const across = (points: [number, number][]) => {
    const pixels = points.map(([x, y]) => lensAt(x, y));
    for (const p of pixels) expect(p[3]).toBe(255);
    return Math.max(...pixels.slice(1).map((p, i) => Math.max(...[0, 1, 2].map((c) => Math.abs(p[c] - pixels[i][c])))));
  };
  expect(across([216, 217, 218, 219, 220, 221, 222, 223].map((x) => [x, 250]))).toBeLessThanOrEqual(6);
  expect(across([196, 197, 198, 199, 200, 201, 202, 203].map((y) => [300, y]))).toBeLessThanOrEqual(6);
});

test('a lens follows its panel after a layout change', async () => {
  const draws = vi.spyOn(WebGL2RenderingContext.prototype, 'drawArrays');
  const block = document.createElement('div');
  block.style.height = '120px';
  document.querySelector('[data-test="panel"]')!.before(block);
  await frames();
  expect(draws).toHaveBeenCalled();
  lens!.redraw();
  expect(lensAt(300, 370)[3]).toBe(255);
  expect(lensAt(300, 150)[3]).toBe(0);
});

test('a panel that leaves takes its lens with it', async () => {
  const draws = vi.spyOn(WebGL2RenderingContext.prototype, 'drawArrays');
  document.querySelector('[data-test="panel"]')!.remove();
  document.querySelector('[data-test="sticky"]')!.remove();
  await frames();
  expect(draws).toHaveBeenCalled();
  lens!.redraw();
  expect(lensAt(300, 250)[3]).toBe(0);
  expect(stills()).toHaveLength(0);
});

test('a sticky panel keeps its lens through a scroll', async () => {
  scrollTo(0, 300);
  await frames();
  lens!.redraw();
  const sticky = rectOf('sticky');
  expect(sticky.top).toBe(0);
  const covering = stills().filter((c) => {
    const r = c.getBoundingClientRect();
    return r.left <= sticky.left && r.right >= sticky.right && r.top <= sticky.top && r.bottom >= sticky.bottom;
  });
  expect(covering).toHaveLength(1);
  expect(lensAt(700, 40)[3]).toBe(255);
});

test('the window resized while scrolled: lenses still sit on their panels', async () => {
  scrollTo(0, 300);
  await frames();
  await browser.viewport(800, 600);
  await frames();
  lens!.redraw();
  expect(lenses().width).toBe(root.clientWidth);
  // The panel now spans y -200 to 100 in the window.
  expect(lensAt(300, 50)[3]).toBe(255);
  expect(lensAt(300, 104)[3]).toBe(0);
  expect(lensAt(96, 50)[3]).toBe(0);
  expect(lensAt(504, 50)[3]).toBe(0);
});

test('a mode change repaints the backdrop and the staying-put copies', async () => {
  const [still] = stills();
  const before = [pixel(still, 100, 40), pixel(backdrop(), 500, 600)];
  setMode('dark');
  await frames();
  const after = [pixel(stills()[0], 100, 40), pixel(backdrop(), 500, 600)];
  expect(after[0]).not.toEqual(before[0]);
  expect(after[1]).not.toEqual(before[1]);
});

test('a scroll inside a panel moves no lens', async () => {
  const scroller = document.querySelector('[data-test="panel"]')!.appendChild(document.createElement('div'));
  scroller.style.cssText = 'position: absolute; inset: 0; overflow: auto';
  scroller.appendChild(document.createElement('div')).style.height = '1000px';
  await frames();
  lens!.redraw();
  const points = [[300, 250], [102, 102], [498, 398], [96, 250], [300, 404]] as const;
  const before = points.map(([x, y]) => lensAt(x, y));
  const transform = lenses().style.transform;
  scroller.scrollTop = 200;
  await frames();
  lens!.redraw();
  expect(lenses().style.transform).toBe(transform);
  expect(points.map(([x, y]) => lensAt(x, y))).toEqual(before);
});

test('reduced transparency: the backdrop stays, no lens is drawn', () => {
  matching.add(LESS);
  restart()!.redraw();
  expect(pixel(backdrop(), 500, 600)[3]).toBe(255);
  expect(lensAt(300, 250)[3]).toBe(0);
  expect(stills()).toHaveLength(0);
});

test('reduced transparency turned off while idle: the lenses are drawn again, and stop stops listening', async () => {
  matching.add(LESS);
  restart()!.redraw();
  expect(lensAt(300, 250)[3]).toBe(0);
  await frames(4);
  const draws = vi.spyOn(WebGL2RenderingContext.prototype, 'drawArrays');
  matching.delete(LESS);
  for (const listener of lessListeners) listener();
  await frames();
  expect(draws).toHaveBeenCalled();
  lens!.redraw();
  expect(lensAt(300, 250)[3]).toBe(255);
  lens!.stop();
  expect(lessListeners.size).toBe(0);
});

test('a lost context removes the class and the canvases', async () => {
  lenses().getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
  await vi.waitFor(() => expect(root.classList.contains('lens')).toBe(false));
  expect(document.querySelectorAll('[data-lens]')).toHaveLength(0);
});

test('the reach is one window height on a coarse pointer, else 256 px', () => {
  expect(lenses().height).toBe(root.clientHeight + 2 * 256);
  matching.add('(pointer: coarse)');
  restart();
  expect(lenses().height).toBe(3 * root.clientHeight);
});

test("the reach shrinks so the canvas fits the GPU's largest texture", () => {
  const get = WebGL2RenderingContext.prototype.getParameter;
  vi.spyOn(WebGL2RenderingContext.prototype, 'getParameter').mockImplementation(function (this: WebGL2RenderingContext, name: number) {
    return name === this.MAX_TEXTURE_SIZE ? 1000 : get.call(this, name);
  });
  matching.add('(pointer: coarse)');
  restart();
  expect(root.classList.contains('lens')).toBe(true);
  expect(lenses().height).toBe(1000);
});

test("the backdrop's framebuffer incomplete: the lens ends, the plain look takes over", () => {
  vi.spyOn(WebGL2RenderingContext.prototype, 'checkFramebufferStatus').mockReturnValue(0);
  restart();
  expect(root.classList.contains('lens')).toBe(false);
  expect(document.querySelectorAll('[data-lens]')).toHaveLength(0);
});

test('a program that fails to link: null, no class, no canvas', () => {
  lens!.stop();
  vi.spyOn(WebGL2RenderingContext.prototype, 'getProgramParameter').mockReturnValue(false);
  expect(restart()).toBeNull();
  expect(root.classList.contains('lens')).toBe(false);
  expect(document.querySelectorAll('[data-lens]')).toHaveLength(0);
});

test('a scroll never repaints the backdrop', async () => {
  const before = row(backdrop(), 350);
  const paints = vi.spyOn(WebGL2RenderingContext.prototype, 'texImage2D');
  const draws = vi.spyOn(WebGL2RenderingContext.prototype, 'drawArrays');
  for (let i = 1; i <= 3; i++) {
    scrollTo(0, 100 * i);
    await frames();
  }
  expect(draws).toHaveBeenCalled();
  expect(paints).not.toHaveBeenCalled();
  expect(row(backdrop(), 350)).toEqual(before);
});

test("the canvases add nothing to the page's scroll size", async () => {
  const size = async () => {
    scrollTo(0, root.scrollHeight);
    await frames();
    return [root.scrollHeight, root.scrollWidth];
  };
  lens!.stop();
  const plain = await size();
  restart();
  expect(await size()).toEqual(plain);
  matching.add('(pointer: coarse)');
  restart();
  expect(await size()).toEqual(plain);
});

test('a restored context starts the lens again', async () => {
  const lose = lenses().getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
  lose.loseContext();
  await vi.waitFor(() => expect(root.classList.contains('lens')).toBe(false));
  lose.restoreContext();
  await vi.waitFor(() => expect(root.classList.contains('lens')).toBe(true));
  expect(document.querySelectorAll('canvas[data-lens="backdrop"], canvas[data-lens="lenses"], canvas[data-lens="still"]')).toHaveLength(3);
});

test('a hundred panels each get a lens', () => {
  unmount();
  const cells = Array.from({ length: 100 }, (_, i) => [40 + (i % 10) * 90, 40 + Math.floor(i / 10) * 60]);
  unmount = page(cells.map(([x, y]) => `<div class="glass" style="position: absolute; left: ${x}px; top: ${y}px; width: 80px; height: 50px"></div>`).join(''));
  lens!.redraw();
  const all = under(0, 0, root.clientWidth, root.clientHeight);
  expect(cells.filter(([x, y]) => all[(y + 25) * root.clientWidth + x + 40][3] !== 255)).toEqual([]);
});

test('a lens follows its panel while an animation moves it', async () => {
  motion();
  const animation = play('flow', document.querySelector('[data-test="panel"]')!, [{ transform: 'translateX(200px)' }, { transform: 'none' }], 1000)!;
  animation.pause();
  animation.currentTime = 0;
  await frames();
  // No redraw: the frame that resumed this test drew it.
  expect(lensAt(500, 250)[3]).toBe(255);
  expect(lensAt(110, 250)[3]).toBe(0);
  animation.finish();
});

test("a lens takes its panel's opacity, its ancestors' included", async () => {
  motion();
  const animation = play('condense', document.querySelector('[data-test="panel"]')!.parentElement!, [{ opacity: 0 }, {}], 1000)!;
  animation.pause();
  animation.currentTime = 0;
  await frames();
  lens!.redraw();
  expect(lensAt(300, 250)[3]).toBe(0);
  animation.finish();
  await frames();
  lens!.redraw();
  expect(lensAt(300, 250)[3]).toBe(255);
});

test('the lens redraws each frame only while an animation runs', async () => {
  motion();
  const draws = vi.spyOn(WebGL2RenderingContext.prototype, 'drawArrays');
  const animation = play('flow', document.querySelector('[data-test="panel"]')!, [{ transform: 'translateY(40px)' }, {}], 1000)!;
  await frame();
  const playing = draws.mock.calls.length;
  await frames(3);
  expect(draws.mock.calls.length).toBeGreaterThan(playing);
  animation.finish();
  await frames();
  const finished = draws.mock.calls.length;
  await frames(3);
  expect(draws.mock.calls.length).toBe(finished);
});

test('an animation inside a panel redraws nothing', async () => {
  motion();
  const inner = document.createElement('span');
  document.querySelector('[data-test="panel"]')!.append(inner);
  await frames();
  const draws = vi.spyOn(WebGL2RenderingContext.prototype, 'drawArrays');
  const animation = play('flow', inner, [{ transform: 'translateY(40px)' }, {}], 1000)!;
  await frames(3);
  expect(draws).not.toHaveBeenCalled();
  animation.finish();
});

test("the leaving page's copy keeps its panels' lenses", async () => {
  const panel = Object.assign(document.createElement('div'), { className: 'glass' });
  panel.style.cssText = 'position: absolute; left: 600px; top: 300px; width: 200px; height: 200px';
  const layer = attach('page', [panel]);
  onTestFinished(() => layer.remove());
  await frames();
  lens!.redraw();
  expect(lensAt(700, 400)[3]).toBe(255);
});

test("a faint copy's lenses are as faint as it", async () => {
  const panel = Object.assign(document.createElement('div'), { className: 'glass' });
  panel.style.cssText = 'position: absolute; left: 600px; top: 300px; width: 200px; height: 200px';
  const layer = attach('prepare', [panel]);
  layer.style.opacity = '0.01';
  onTestFinished(() => layer.remove());
  await frames();
  lens!.redraw();
  expect(lensAt(700, 400)[3]).toBeLessThanOrEqual(3);
});

test('stop removes everything', async () => {
  lens!.stop();
  expect(root.classList.contains('lens')).toBe(false);
  expect(document.querySelectorAll('[data-lens]')).toHaveLength(0);
  const draws = vi.spyOn(WebGL2RenderingContext.prototype, 'drawArrays');
  scrollTo(0, 200);
  const added = document.body.appendChild(document.createElement('div'));
  setMode('dark');
  await frames();
  added.remove();
  expect(draws).not.toHaveBeenCalled();
});
