import { NOTICE_BACKGROUND } from '../lib/format.ts';
import { onSystemTheme } from '../lib/theme.ts';
import { onPlay } from '../motion/play.ts';
import { PANEL, outermost } from '../motion/wash.ts';
import { VERTEX, program } from '../motion/water.ts';
import { LIMITS } from './limits.ts';
import { FRAGMENT } from './shader.ts';

export type Lens = {
  /** Removes the class, the canvases and every listener. */
  stop(): void;
  /** Draws now, in this task, and leaves every lens canvas readable until the task ends (tests read pixels after it). */
  redraw(): void;
};

type Mode = keyof typeof LIMITS;
type Rgb = readonly [number, number, number];
/** An orb: its centre in parts of the window, its radii in px, its colour, its alpha at the centre and where it ends. */
type Orb = readonly [number, number, number, number, Rgb, number, number];

const PINK: Rgb = [255, 60, 172];
const BLUE: Rgb = [43, 134, 197];
const VIOLET: Rgb = [120, 75, 160];
const TEAL: Rgb = [0, 210, 184];
// The approved mockup's `night` backdrop, per mode: the 135deg line, the orbs under the aurora and the aurora's colours.
const BACKDROPS: Record<Mode, { line: Rgb[]; orbs: Orb[]; aurora: Rgb[] }> = {
  dark: {
    line: [[26, 18, 64], [42, 16, 96], [16, 32, 79]],
    orbs: [
      [0.12, 0.18, 520, 520, PINK, 0.55, 0.62],
      [0.88, 0.12, 620, 620, BLUE, 0.55, 0.62],
      [0.75, 0.92, 560, 560, VIOLET, 0.55, 0.62],
      [0.3, 0.85, 420, 420, TEAL, 0.3, 0.62],
    ],
    aurora: [PINK, BLUE, VIOLET, TEAL],
  },
  light: {
    line: [[238, 241, 251], [238, 241, 251], [238, 241, 251]],
    orbs: [
      [0.1, 0.1, 600, 500, [165, 243, 252], 1, 0.6],
      [0.9, 0.2, 700, 600, [196, 181, 253], 1, 0.6],
      [0.7, 0.95, 700, 600, [254, 205, 211], 1, 0.6],
      [0.2, 0.9, 500, 500, [187, 247, 208], 1, 0.6],
    ],
    // Deeper than the dark aurora's: daylight washes a pale curtain out.
    aurora: [[6, 214, 255], [155, 107, 255], [255, 95, 168], [31, 224, 143]],
  },
};
const unit = (colours: readonly Rgb[]) => colours.flatMap((colour) => colour.map((v) => v / 255));

/** The notice bars, by `NOTICE`'s background. */
const NOTICE = `.${NOTICE_BACKGROUND}`;
/** How far the lens canvas reaches above and below the window, but on a touch screen, where it is one window height;
 * less where the GPU can't paint a canvas that tall. */
const REACH = 256;
const UNIFORMS = ['view', 'canvas', 'phase', 'line', 'orb', 'orbColour', 'aurora', 'lens', 'radius', 'dark', 'holdOpen', 'holdLens', 'opacity'];

/** An element under which a lens is drawn: its rectangle in the window, its corner, its light limit, whether it stays
 * put and its opacity (`upward`'s). */
type Lensed = { el: Element; rect: DOMRect; radius: number; limit: number; stays: boolean; opacity: number };

/** Whether `el` stays put (a sticky or fixed ancestor, itself included) and its opacity as drawn: the product of its own
 * and its ancestors', so a panel that fades in brings its lens with it. */
function upward(el: Element): { stays: boolean; opacity: number } {
  let stays = false;
  let opacity = 1;
  for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
    const style = getComputedStyle(e);
    if (style.position === 'sticky' || style.position === 'fixed') stays = true;
    opacity *= parseFloat(style.opacity);
  }
  return { stays, opacity };
}

function made<K extends 'canvas' | 'div'>(tag: K, name: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.dataset.lens = name;
  el.ariaHidden = 'true';
  return el;
}

/** Starts the lens, or returns null and changes nothing where it can't run. `software` draws even on a software renderer. */
export function startLens(options: { software?: boolean } = {}): Lens | null {
  const software = options.software ?? new URLSearchParams(location.search).get('lens') === 'software';
  // A restored context starts a lens anew, which this handle then stops and draws.
  let lens = run(software, restart);
  function restart() {
    lens = run(software, restart);
  }
  return lens && { stop: () => lens?.stop(), redraw: () => lens?.redraw() };
}

function run(software: boolean, restart: () => void): Lens | null {
  if (matchMedia('(forced-colors: active)').matches) return null;
  const canvas = made('canvas', 'lenses');
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, failIfMajorPerformanceCaveat: !software });
  if (!gl) return null;
  const at = program(gl, VERTEX, FRAGMENT, UNIFORMS);
  const linked = gl.getParameter(gl.CURRENT_PROGRAM);
  if (!linked || !gl.getProgramParameter(linked, gl.LINK_STATUS)) return null;
  // The tallest canvas the GPU can paint into and draw.
  const tallest = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_VIEWPORT_DIMS)[1]);
  // The painted backdrop's texture, and what it was painted for.
  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const [key, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ]) gl.texParameteri(gl.TEXTURE_2D, key, value);

  const root = document.documentElement;
  // The open backdrop, painted once per size and mode and copied here, fixed in the window. The lenses ride the page: a
  // canvas taller than the window, in a layer that spans the body and clips it, moved by a transform at each redraw, so
  // between two redraws a lens stays glued to its element. What stays put can't ride: each such lens is copied onto a
  // small fixed canvas of its own, redrawn only when its rectangle, the size or the mode changes.
  const backdrop = made('canvas', 'backdrop');
  const page = made('div', 'page');
  page.append(canvas);
  const stills: HTMLCanvasElement[] = [];
  document.body.prepend(backdrop, page);
  root.classList.add('lens');

  const coarse = matchMedia('(pointer: coarse)');
  const lessTransparency = matchMedia('(prefers-reduced-transparency: reduce)');
  let live = true;
  let paintedFor = '';
  let stillsFor = '';
  const observed = new Set<Element>();

  const measure = (h: number, reach: number, mode: Mode): Lensed[] => {
    const found: Lensed[] = [];
    for (const el of document.querySelectorAll(LENSED)) {
      if (!outermost(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.bottom < -reach || rect.top > h + reach) continue;
      const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, Math.min(rect.width, rect.height) / 2);
      found.push({ el, rect, radius, limit: LIMITS[mode][el.matches(NOTICE) ? 'notice' : 'panel'], ...upward(el) });
    }
    return found;
  };

  const draw = () => {
    if (!live) return;
    // Everything is read before anything is written, so the page is laid out once.
    const w = root.clientWidth;
    const h = root.clientHeight;
    const reach = Math.max(0, Math.min(coarse.matches ? h : REACH, Math.floor((tallest - h) / 2)));
    const H = h + 2 * reach;
    const mode: Mode = root.classList.contains('dark') ? 'dark' : 'light';
    const layer = page.getBoundingClientRect();
    const found = lessTransparency.matches ? [] : measure(h, reach, mode);

    if (canvas.width !== w || canvas.height !== H) Object.assign(canvas, { width: w, height: H });
    // A transform, so moving it lays nothing out.
    canvas.style.transform = `translate(${-layer.left}px, ${-reach - layer.top}px)`;
    gl.viewport(0, 0, w, H);
    gl.uniform2f(at.view, w, h);
    gl.uniform2f(at.canvas, H, reach);
    gl.uniform1f(at.dark, mode === 'dark' ? 1 : 0);

    const key = [w, h, reach, mode].join();
    if (key !== paintedFor) {
      // Painted once; a scroll never repaints it.
      paintedFor = key;
      const { line, orbs, aurora } = BACKDROPS[mode];
      gl.uniform3fv(at.line, unit(line));
      gl.uniform4fv(at.orb, orbs.flatMap(([x, y, rx, ry, , , end]) => [x * w, y * h, rx * end, ry * end]));
      gl.uniform4fv(at.orbColour, orbs.flatMap(([, , , , colour, alpha]) => [...colour.map((v) => v / 255), alpha]));
      gl.uniform3fv(at.aurora, unit(aurora));
      gl.uniform1f(at.holdOpen, LIMITS[mode].open);
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      // A backdrop the GPU can't paint (a window wider than its largest texture) ends the lens: the plain look is drawn.
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        end();
        return;
      }
      // A texture can't be read while it is painted into.
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.uniform1i(at.phase, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(at.phase, 2);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      Object.assign(backdrop, { width: w, height: h });
      backdrop.getContext('2d')!.drawImage(canvas, 0, reach, w, h, 0, 0, w, h);
    }

    // A lensed element's box is watched while it is lensed.
    for (const el of observed) {
      if (found.some((lensed) => lensed.el === el)) continue;
      resized.unobserve(el);
      observed.delete(el);
    }
    for (const { el } of found) {
      if (observed.has(el)) continue;
      resized.observe(el);
      observed.add(el);
    }

    // One scissored draw per lens, so a redraw costs the lenses' area and nothing else.
    const lenses = (list: Lensed[]) => {
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1i(at.phase, 1);
      for (const { rect: r, radius, limit, opacity } of list) {
        gl.scissor(Math.floor(r.left) - 1, H - Math.ceil(r.top + reach + r.height) - 1, Math.ceil(r.width) + 3, Math.ceil(r.height) + 3);
        gl.uniform4f(at.lens, r.left, r.top, r.width, r.height);
        gl.uniform1f(at.radius, radius);
        gl.uniform1f(at.holdLens, limit);
        gl.uniform1f(at.opacity, opacity);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };
    const put = found.filter(({ stays }) => stays);
    const putFor = [key, ...put.flatMap(({ rect: r, opacity }) => [r.left, r.top, r.width, r.height, opacity])].join();
    if (putFor !== stillsFor) {
      stillsFor = putFor;
      lenses(put);
      put.forEach(({ rect: r }, i) => {
        if (!stills[i]) (stills.at(-1) ?? page).after((stills[i] = made('canvas', 'still')));
        const x = Math.round(r.left);
        const y = Math.round(r.top);
        const width = Math.round(r.right) - x;
        const height = Math.round(r.bottom) - y;
        const still = stills[i];
        const context = still.getContext('2d')!;
        // Sizing a canvas reallocates it, so only a new size does; the same size is cleared instead.
        if (still.width !== width || still.height !== height) Object.assign(still, { width, height });
        else context.clearRect(0, 0, width, height);
        Object.assign(still.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
        context.drawImage(canvas, x, y + reach, width, height, 0, 0, width, height);
      });
      for (const still of stills.splice(put.length)) still.remove();
    }
    lenses(found.filter(({ stays }) => !stays));
  };

  // One redraw at most per frame; idle, nothing is drawn. While `play` has an animation running on a lensed element or
  // around one, each frame redraws, so a lens follows its element's rectangle as drawn and its opacity; an animation
  // inside a panel (a ripple on a number, a row's flow) moves no lens and redraws nothing.
  let queued = 0;
  const running = new Set<Animation>();
  const schedule = () => {
    queued ||= requestAnimationFrame(() => {
      queued = 0;
      draw();
      if (running.size) schedule();
    });
  };
  const LENSED = `${PANEL}, ${NOTICE}`;
  const offPlay = onPlay((animation) => {
    const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
    if (target && !target.matches(LENSED) && !target.querySelector(LENSED)) return;
    running.add(animation);
    schedule();
    // Finished or cancelled, it is drawn once more where it ends.
    const done = () => {
      running.delete(animation);
      schedule();
    };
    animation.finished.then(done, done);
  });
  const resized = new ResizeObserver(schedule);
  resized.observe(document.body);
  // The lens's own canvases coming and going change no panel.
  const ours = (node: Node) => node instanceof Element && node.hasAttribute('data-lens');
  const mutated = new MutationObserver((records) => {
    if (records.some(({ addedNodes, removedNodes }) => ![...addedNodes, ...removedNodes].every(ours))) schedule();
  });
  mutated.observe(document.body, { childList: true, subtree: true });
  addEventListener('scroll', schedule, { capture: true, passive: true });
  addEventListener('resize', schedule);
  const offTheme = onSystemTheme(schedule);
  lessTransparency.addEventListener('change', schedule);

  const end = () => {
    live = false;
    offPlay();
    running.clear();
    cancelAnimationFrame(queued);
    resized.disconnect();
    mutated.disconnect();
    removeEventListener('scroll', schedule, { capture: true });
    removeEventListener('resize', schedule);
    offTheme();
    lessTransparency.removeEventListener('change', schedule);
    canvas.removeEventListener('webglcontextlost', lost);
    root.classList.remove('lens');
    for (const el of [backdrop, page, ...stills]) el.remove();
  };
  // A lost context ends the lens at once; its restoring starts it again.
  const lost = (event: Event) => {
    event.preventDefault();
    end();
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restart);

  draw();
  return {
    stop: () => {
      end();
      canvas.removeEventListener('webglcontextrestored', restart);
    },
    redraw: draw,
  };
}
