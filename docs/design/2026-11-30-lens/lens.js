// The lens mockup: edward's own rendered pages (the motion mockup's capture, invented data) with one fixed WebGL canvas
// behind the page that paints the backdrop, its orbs worked out in the shader, bent under each glass box as a thick
// lens would bend it. Ported from Olympic-Warriors' direction prototype (lens.js). Throwaway: the look is what is judged.
const $ = (s, el = document) => el.querySelector(s);
const q = new URLSearchParams(location.search);
const state = {
  look: q.get('look') ?? 'lens', // today | lens
  theme: q.get('theme') ?? 'dark',
  on: q.get('on') ?? 'panels', // panels | pills
  backdrop: q.get('backdrop') ?? 'orbs', // orbs | veins | bokeh | ribbons
  glass: q.get('glass') ?? 'pick', // tint | mid | smoked | clear: each a tint with the light it lets the backdrop keep
  bend: +(q.get('bend') ?? 1),
  rim: +(q.get('rim') ?? 0.25),
  split: +(q.get('split') ?? 0.12),
  page: q.get('page') ?? 'home',
  canvas: q.get('canvas') ?? 'rides', // fixed | rides
};

// --- pages: the rail's links swap the captured templates in
const main = $('#main');
const PAGES = { '/': 'home', '/weeks': 'weeks', '/work': 'work', '/steps': 'steps' };
function show(p) {
  const t = document.getElementById('t-' + p);
  if (!t) return;
  state.page = p;
  main.replaceChildren(t.content.cloneNode(true));
  for (const a of document.querySelectorAll('aside nav a')) {
    const is = PAGES[a.getAttribute('href')] === p;
    a.classList.toggle('font-semibold', is);
    a.classList.toggle('bg-accent', is);
  }
  scrollTo(0, 0);
  later();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || a.closest('#ctl')) return;
  e.preventDefault();
  const p = PAGES[a.getAttribute('href')] ?? (a.getAttribute('href').startsWith('/runs/') ? 'run' : null);
  if (p) show(p);
});

// --- the backdrop, as index.css states it: centre in % of the window, radii in px, colour, alpha, where it ends
const BACKDROPS = {
  dark: {
    line: ['#1a1240', '#2a1060', '#10204f'],
    orbs: [
      [0.12, 0.18, 520, 520, '#ff3cac', 0.55, 0.62],
      [0.88, 0.12, 620, 620, '#2b86c5', 0.55, 0.62],
      [0.75, 0.92, 560, 560, '#784ba0', 0.55, 0.62],
      [0.3, 0.85, 420, 420, '#00d2b8', 0.3, 0.62],
    ],
  },
  light: {
    line: ['#eef1fb', '#eef1fb', '#eef1fb'],
    aurora: ['#06d6ff', '#9b6bff', '#ff5fa8', '#1fe08f'],  // deeper than the blobs: daylight washes a pale curtain out
    orbs: [
      [0.1, 0.1, 600, 500, '#a5f3fc', 1, 0.6],
      [0.9, 0.2, 700, 600, '#c4b5fd', 1, 0.6],
      [0.7, 0.95, 700, 600, '#fecdd3', 1, 0.6],
      [0.2, 0.9, 500, 500, '#bbf7d0', 1, 0.6],
    ],
  },
};
// Each glass: its CSS tint, and the most light (dark) or least (light) the backdrop may keep on the open page and under
// a panel, so that every ink still reads at 4.5:1 on every panel surface. Worked out from index.css's inks and surfaces.
const GLASS = {
  tint: { dark: [0.1, 0.1], light: [0.42, 0.42] },
  mid: { dark: [0.18, 0.061], light: [0.22, 0.56] },
  smoked: { dark: [0.18, 0.046], light: [0.22, 0.64] },
  clear: { dark: [0.18, 0.033], light: [0.22, 0.74] },
  pick: { dark: [0.134, 0.044], light: [0.22, 0.74] },  // the owner's: 30% in dark, no tint in light
};
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

const MAX = 96;
const VERT = `attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }`;
const FRAG = `precision highp float;
// uCanvas: the canvas's height, and how far it reaches above the window
uniform vec2 uView, uCanvas; uniform sampler2D uTex; uniform int uPass;
uniform vec3 uLine[3];
uniform vec4 uOrb[4];      // centre x, y and radii x, y (already cut at the orb's end), in px
uniform vec4 uOrbCol[4];   // colour and alpha at the centre
uniform vec3 uAur[4];      // the aurora's curtains' colours
uniform vec4 uB; uniform float uR;  // the one lens this draw is for
uniform float uBend, uRim, uSplit, uDark, uHoldOpen, uHoldGlass; uniform int uKind;
// Holds a colour's light inside what ink can be read on: in dark under a ceiling, in light over a floor, with a soft
// knee, so the dark of a night sky (the pale of a day one) is left as it is and only what goes past is pressed back.
vec3 hold(vec3 c, float lim) {
  if (lim <= 0.0) return c;
  vec3 w = vec3(0.2126, 0.7152, 0.0722);
  if (uDark > 0.5) { float L = dot(pow(max(c, 0.0), vec3(2.2)), w); float Ln = lim * (1.0 - exp(-L / lim)); return c * pow(Ln / max(L, 1e-5), 1.0 / 2.2); }
  vec3 lc = pow(clamp(c, 0.0, 1.0), vec3(2.2)); float D = 1.0 - dot(lc, w), room = 1.0 - lim; float Dn = room * (1.0 - exp(-D / room));
  return pow(mix(vec3(1.0), lc, Dn / max(D, 1e-5)), vec3(1.0 / 2.2));
}
vec3 lay(vec3 col, vec3 c, float a) { return uDark > 0.5 ? mix(col, c, a) : col * mix(vec3(1.0), c, min(a * 1.6, 1.0)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float box(vec2 p, vec4 b, float r) { vec2 q = abs(p - b.xy - b.zw * 0.5) - (b.zw * 0.5 - r); return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float field(vec2 p) { return noise(p * 0.004) + 0.5 * noise(p * 0.009 + 3.0); }
void ball(vec2 p, vec2 c, float r, vec3 oc, inout float f, inout vec3 acc) { vec2 v = p - c * uView; float w = r * r / (dot(v, v) + 1.0); f += w; acc += oc * w; }
// The backdrop at a point of the window: the 135deg line, then the orbs, the first one on top, as CSS layers them.
vec3 backdrop(vec2 p) {
  float t = dot(p - uView * 0.5, vec2(0.70710678)) / ((uView.x + uView.y) * 0.70710678) + 0.5;
  vec3 col = t < 0.5 ? mix(uLine[0], uLine[1], clamp(t * 2.0, 0.0, 1.0)) : mix(uLine[1], uLine[2], clamp(t * 2.0 - 1.0, 0.0, 1.0));
  for (int i = 3; i >= 0; i--) {
    float a = uOrbCol[i].a * (1.0 - clamp(length((p - uOrb[i].xy) / uOrb[i].zw), 0.0, 1.0));
    col = mix(col, uOrbCol[i].rgb, a);
  }
  // an option only: fine caustic veins on the backdrop, so there is detail for a lens to bend
  // options only: detail on the backdrop, so there is something for a lens to bend
  if (uKind == 1) { float v = noise(p * 0.012) + 0.5 * noise(p * 0.031 + 7.0); v = pow(max(1.0 - abs(v - 0.75) * 2.2, 0.0), 6.0); col = lay(col, uDark > 0.5 ? vec3(1.0) : vec3(0.75, 0.8, 1.0), v * 0.16); }
  if (uKind == 2) {  // bokeh: small discs of the orbs' colours, soft-edged
    vec2 g = floor(p / 170.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 cell = g + vec2(float(i), float(j));
      float h1 = hash(cell), h2 = hash(cell + 31.7), h3 = hash(cell + 77.1);
      if (h3 < 0.35) continue;
      vec2 c = (cell + vec2(h1, h2)) * 170.0; float rad = 22.0 + 70.0 * h3 * h1;
      float a = (1.0 - smoothstep(rad - 5.0, rad, length(p - c))) * (0.1 + 0.22 * h2);
      int k = int(floor(h1 * 3.999)); vec3 oc = k == 0 ? uOrbCol[0].rgb : k == 1 ? uOrbCol[1].rgb : k == 2 ? uOrbCol[2].rgb : uOrbCol[3].rgb;
      col = lay(col, oc, a);
    }
  }
  if (uKind == 3) {  // ribbons: bands of the orbs' colours flowing across, a sharp crest and a long soft fall
    for (int k = 0; k < 5; k++) {
      float fk = float(k);
      float y0 = uView.y * (0.12 + 0.19 * fk) + sin(p.x * 0.0035 + fk * 1.7) * 90.0 + sin(p.x * 0.011 + fk * 4.1) * 22.0 + (p.x - uView.x * 0.5) * (0.12 - 0.06 * fk);
      float e = p.y - y0;
      float a = e < 0.0 ? smoothstep(-3.0, 0.0, e) : exp(-e / (70.0 + 30.0 * fk));
      vec3 oc = k == 0 ? uOrbCol[0].rgb : k == 1 ? uOrbCol[1].rgb : k == 2 ? uOrbCol[3].rgb : k == 3 ? uOrbCol[2].rgb : uOrbCol[1].rgb;
      col = lay(col, oc, a * 0.38);
    }
  }
  if (uKind == 5) {  // contours: thin level lines of a slow field, like a chart of the sea floor
    float f = field(p) * 9.0;
    float g = length(vec2(field(p + vec2(1.0, 0.0)), field(p + vec2(0.0, 1.0))) * 9.0 - f) + 1e-4;
    float a = 1.0 - smoothstep(0.5, 1.4, abs(fract(f) - 0.5) / g);
    col = lay(col, uDark > 0.5 ? vec3(1.0) : vec3(0.45, 0.5, 0.85), a * 0.2);
  }
  if (uKind == 6 || uKind == 9) {  // aurora: several curtains of light down the page, each with a wavy crest and fine vertical threads
    for (int k = 0; k < 5; k++) {
      float fk = float(k);
      float s = noise(vec2(p.x * 0.005 + fk * 3.1, p.y * 0.0012));
      float threads = noise(vec2(p.x * 0.09 + s * 9.0 + fk * 17.0, p.y * 0.004));
      float along = smoothstep(0.25, 0.7, noise(vec2(p.x * 0.0022 + fk * 5.7, fk)));  // a curtain comes and goes across the page
      float top = uView.y * (0.04 + 0.21 * fk) + (noise(vec2(p.x * 0.004 + fk * 2.3, 2.0)) - 0.5) * uView.y * 0.3 + sin(p.x * 0.013 + fk * 2.0) * 10.0;
      float e = p.y - top;
      float fall = smoothstep(-4.0, 6.0, e) * exp(-max(e, 0.0) / (uView.y * (0.2 + 0.04 * fk)));
      vec3 c0 = k == 0 ? uAur[3] : k == 1 ? uAur[1] : k == 2 ? uAur[0] : k == 3 ? uAur[3] : uAur[2];
      vec3 c1 = k == 0 ? uAur[0] : k == 1 ? uAur[2] : k == 2 ? uAur[1] : k == 3 ? uAur[1] : uAur[0];
      vec3 oc = mix(c0, c1, clamp(e / (uView.y * 0.3), 0.0, 1.0));
      col = lay(col, oc, fall * (0.2 + 0.8 * along) * (0.45 + 0.55 * threads) * 0.7);
    }
  }
  if (uKind == 7) {  // drops: a few large liquid shapes with a defined edge, merging like drops on one surface
    float f = 0.0; vec3 acc = vec3(0.0);
    ball(p, vec2(0.14, 0.2), 230.0, uOrbCol[0].rgb, f, acc); ball(p, vec2(0.36, 0.08), 120.0, uOrbCol[2].rgb, f, acc);
    ball(p, vec2(0.86, 0.14), 260.0, uOrbCol[1].rgb, f, acc); ball(p, vec2(0.62, 0.5), 110.0, uOrbCol[1].rgb, f, acc);
    ball(p, vec2(0.76, 0.9), 240.0, uOrbCol[2].rgb, f, acc); ball(p, vec2(0.3, 0.84), 190.0, uOrbCol[3].rgb, f, acc);
    ball(p, vec2(0.48, 0.66), 90.0, uOrbCol[0].rgb, f, acc);
    float a = smoothstep(1.0, 1.06, f);
    col = lay(col, acc / f, a * 0.42 + a * (1.0 - smoothstep(1.06, 1.5, f)) * 0.2);
  }
  if (uKind == 8) {  // dots: a fine regular grid of points, the plainest thing a lens can bend
    vec2 c = (fract(p / 22.0) - 0.5) * 22.0;
    col = lay(col, uDark > 0.5 ? vec3(1.0) : vec3(0.4, 0.45, 0.8), (1.0 - smoothstep(0.7, 1.7, length(c))) * 0.22);
  }
  col = hold(col, uHoldOpen);
  if (uKind == 4 || uKind == 9) {  // stars: a night sky of fine points over the orbs
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 cell = floor(p / 46.0) + vec2(float(i), float(j));
      float h1 = hash(cell), h2 = hash(cell + 13.3), h3 = hash(cell + 51.9);
      float rad = 0.5 + 1.5 * h3 * h3 * h3;
      float a = (1.0 - smoothstep(rad - 0.6, rad + 0.6, length(p - (cell + vec2(h1, h2)) * 46.0))) * (0.25 + 0.75 * h3);
      col = lay(col, uDark > 0.5 ? vec3(1.0) : vec3(0.35, 0.4, 0.75), a * 0.8);
    }
  }
  return col;
}
// The painted backdrop, read back: it is painted once into a texture, and every redraw only bends and holds it.
vec3 painted(vec2 p) { return texture2D(uTex, vec2(p.x / uView.x, (uCanvas.x - uCanvas.y - p.y) / uCanvas.x)).rgb; }
void main() {
  vec2 p = vec2(gl_FragCoord.x, uCanvas.x - uCanvas.y - gl_FragCoord.y);
  if (uPass == 0) { gl_FragColor = vec4(backdrop(p), 1.0); return; }
  float grain = (hash(p) - 0.5) / 255.0;  // no banding in the soft light
  if (uPass == 2) { gl_FragColor = vec4(painted(p) + grain, 1.0); return; }
  // one lens: only its own rectangle is drawn (the scissor), so a redraw costs the panels' area and nothing else
  vec4 b = uB; float r = uR;
  float d = box(p, b, r);
  if (d >= 0.5) discard;
  vec2 e = vec2(1.0, 0.0);
  vec2 n = normalize(vec2(box(p + e.xy, b, r) - box(p - e.xy, b, r), box(p + e.yx, b, r) - box(p - e.yx, b, r)) + 1e-5);
  float bevel = min(min(b.z, b.w) * 0.5, 40.0);
  float zoom = mix(0.82, 1.0, smoothstep(60.0, 240.0, min(b.z, b.w)));
  float t = clamp(-d / bevel, 0.0, 1.0);
  float slope = pow(1.0 - t, 2.2);
  vec2 c = b.xy + b.zw * 0.5;
  vec2 base = c + (p - c) * mix(1.0, zoom, min(uBend, 1.0));
  vec2 off = n * slope * bevel * 1.5 * uBend;
  vec3 bent = vec3(painted(base - off).r, painted(base - off * (1.0 + uSplit * 0.5)).g, painted(base - off * (1.0 + uSplit)).b);
  bent *= 1.0 + slope * uRim;
  bent = hold(bent, uHoldGlass) + grain;
  float a = 1.0 - clamp(d + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(bent * a, a);
}`;

const canvas = document.createElement('canvas');
canvas.setAttribute('aria-hidden', 'true');
canvas.className = 'lens-canvas';
const gl = canvas.getContext('webgl', { antialias: false, alpha: true });
// the open backdrop: painted once and copied here, fixed in the window, never redrawn by a scroll
const bg = Object.assign(document.createElement('canvas'), { className: 'lens-bg' });
bg.setAttribute('aria-hidden', 'true');
const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
const prog = gl.createProgram();
gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
gl.linkProgram(prog); gl.useProgram(prog);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'a'); gl.vertexAttribPointer(gl.getAttribLocation(prog, 'a'), 2, gl.FLOAT, false, 0, 0);
const locs = {};
const u = (n) => (locs[n] ??= gl.getUniformLocation(prog, n));
// the painted backdrop's texture, and what it was painted for
const tex = gl.createTexture(), fbo = gl.createFramebuffer();
gl.bindTexture(gl.TEXTURE_2D, tex);
for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
let paintedFor = '', paints = 0;

const PANELS = ".glass, [data-slot='table-container']";
const PILLS = "[data-variant][data-size]:not(.sr-only), select, aside nav a[aria-current], aside nav a.bg-accent";
const boxes = new Float32Array(MAX * 4), radii = new Float32Array(MAX);
// "Rides the page": the canvas is laid in the page, a little taller than the window, and scrolls with it, so between
// two redraws a panel's lens stays glued to its panel and what is late is only the soft backdrop, by a frame. What stays
// put in the window (the rail) can't ride: its lens is copied once onto a small fixed canvas of its own.
const OVER = 256;
const wrap = Object.assign(document.createElement('div'), { className: 'lens-wrap' });
wrap.append(canvas); document.body.prepend(bg, wrap);
const stills = [];  // one small fixed canvas per lens that stays put
function stillAt(i) { if (!stills[i]) { stills[i] = Object.assign(document.createElement('canvas'), { className: 'lens-still' }); stills[i].setAttribute('aria-hidden', 'true'); wrap.after(stills[i]); } return stills[i]; }
function staysPut(el) { for (let e = el; e && e !== document.body; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === 'sticky' || p === 'fixed') return true; } return false; }
let drawn = 0, cost = 0, stillFor = '';
function measure(h, which) {
  let n = 0; const fixed = [];
  if (state.look !== 'lens') return { n, fixed };
  for (const el of document.querySelectorAll(state.on === 'pills' ? `${PANELS}, ${PILLS}` : PANELS)) {
    if (n >= MAX || el.closest('#ctl')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.bottom < -OVER || r.top > h + OVER) continue;
    const style = getComputedStyle(el), stays = staysPut(el);
    if (stays) fixed.push(r);
    if (stays && which === 'moving') continue;
    boxes.set([r.left, r.top, r.width, r.height], n * 4); radii[n++] = Math.min(parseFloat(style.borderTopLeftRadius) || 0, Math.min(r.width, r.height) / 2);
  }
  return { n, fixed };
}
function draw() {
  const rides = state.canvas === 'rides', over = rides ? OVER : 0;
  const w = innerWidth, h = innerHeight, H = h + 2 * over;
  document.documentElement.dataset.canvas = state.canvas;
  if (canvas.width !== w || canvas.height !== H) { canvas.width = w; canvas.height = H; }
  canvas.style.transform = rides ? `translateY(${scrollY - over}px)` : '';  // a transform, so moving it lays nothing out
  gl.viewport(0, 0, w, H);
  const t0 = performance.now();
  const b = BACKDROPS[state.theme];
  gl.uniform2f(u('uView'), w, h); gl.uniform2f(u('uCanvas'), H, over);
  gl.uniform3fv(u('uLine'), b.line.flatMap(rgb));
  gl.uniform4fv(u('uOrb'), b.orbs.flatMap(([x, y, rx, ry, , , end]) => [x * w, y * h, rx * end, ry * end]));
  gl.uniform4fv(u('uOrbCol'), b.orbs.flatMap(([, , , , c, a]) => [...rgb(c), a]));
  gl.uniform3fv(u('uAur'), (b.aurora ?? b.orbs.map((o) => o[4])).flatMap(rgb));
  gl.uniform1f(u('uBend'), state.bend); gl.uniform1f(u('uRim'), state.rim); gl.uniform1f(u('uSplit'), state.split);
  const [open, under] = state.look === 'lens' ? GLASS[state.glass][state.theme] : [0, 0];
  gl.uniform1f(u('uHoldOpen'), open); gl.uniform1f(u('uHoldGlass'), under);
  gl.uniform1i(u('uKind'), ['orbs', 'veins', 'bokeh', 'ribbons', 'stars', 'contours', 'aurora', 'drops', 'dots', 'night'].indexOf(state.backdrop)); gl.uniform1f(u('uDark'), state.theme === 'dark' ? 1 : 0);
  const key = [w, H, state.theme, state.backdrop, state.look, state.glass].join();
  if (key !== paintedFor) {  // paint the backdrop once; scrolling never repaints it
    paintedFor = key; paints++;
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.uniform1i(u('uPass'), 0);
    gl.bindTexture(gl.TEXTURE_2D, null);  // a texture can't be read while it is painted into
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(u('uPass'), 2); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    bg.width = w; bg.height = h;
    bg.getContext('2d').drawImage(canvas, 0, over, w, h, 0, 0, w, h);
  }
  gl.uniform1i(u('uPass'), 1);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const lenses = (which) => {
    const m = measure(h, which);
    gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST);
    for (let i = 0; i < m.n; i++) {
      const [x, y, bw, bh] = boxes.subarray(i * 4, i * 4 + 4);
      gl.scissor(Math.floor(x) - 1, H - Math.ceil(y + over + bh) - 1, Math.ceil(bw) + 3, Math.ceil(bh) + 3);
      gl.uniform4f(u('uB'), x, y, bw, bh); gl.uniform1f(u('uR'), radii[i]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    return m;
  };
  let m;
  if (rides) {
    const all = measure(h, 'all');
    const sKey = [key, state.bend, state.rim, state.split, state.on, ...all.fixed.flatMap((f) => [f.left, f.top, f.width, f.height])].join();
    if (sKey !== stillFor) {  // what stays put: drawn once with everything, each copied aside
      stillFor = sKey;
      if (all.fixed.length) lenses('all');
      stills.forEach((c, i) => (c.hidden = i >= all.fixed.length));
      all.fixed.forEach((f, i) => {
        const c = stillAt(i), x = Math.round(f.left), y = Math.round(f.top), cw = Math.round(f.right) - x, ch = Math.round(f.bottom) - y;
        c.hidden = false; c.width = cw; c.height = ch;
        Object.assign(c.style, { left: `${x}px`, top: `${y}px`, width: `${cw}px`, height: `${ch}px` });
        c.getContext('2d').drawImage(canvas, x, y + over, cw, ch, 0, 0, cw, ch);
      });
    }
    m = lenses('moving');
  } else { stillFor = ''; stills.forEach((c) => (c.hidden = true)); m = lenses('all'); }
  const n = m.n + (rides ? m.fixed.length : 0);
  drawn = n; cost = performance.now() - t0;
  const info = $('#lens-info');
  if (info) info.textContent = state.look === 'lens' ? `${n} lenses, backdrop painted ${paints}×` : 'CSS backdrop, no canvas';
}
let queued = false;
function later() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } }
addEventListener('scroll', later, { passive: true, capture: true });
addEventListener('resize', later);
new ResizeObserver(later).observe(document.body);

// --- the controls
function apply() {
  document.documentElement.classList.toggle('dark', state.theme === 'dark');
  document.documentElement.classList.toggle('lens-on', state.look === 'lens' || state.backdrop !== 'orbs');
  document.documentElement.dataset.glass = state.glass;
  later();
}
const ctl = $('#ctl');
if (q.get('bar') === '0') ctl.hidden = true;
const group = (key, label, options) => `<span class="g"><b>${label}</b>${Object.entries(options).map(([v, t]) => `<button data-k="${key}" data-v="${v}">${t}</button>`).join('')}</span>`;
const slider = (key, label, max, step) => `<label class="g"><b>${label}</b><input type="range" data-k="${key}" min="0" max="${max}" step="${step}"><output data-o="${key}"></output></label>`;
ctl.innerHTML =
  group('look', 'Look', { today: 'Today', lens: 'Lens' }) +
  group('theme', 'Mode', { dark: 'Dark', light: 'Light' }) +
  group('on', 'Lens on', { panels: 'Panels', pills: 'Panels and pills' }) +
  group('backdrop', 'Backdrop', { orbs: 'Orbs, as today', veins: 'Veins', bokeh: 'Bokeh', ribbons: 'Ribbons', stars: 'Stars', contours: 'Contours', aurora: 'Aurora', night: 'Aurora and stars', drops: 'Drops', dots: 'Dots' }) +
  group('canvas', 'Canvas', { fixed: 'Fixed', rides: 'Rides the page' }) +
  group('glass', 'Glass', { tint: '62% tint, as today', mid: '45%', smoked: '30%', clear: 'No tint', pick: 'Chosen: 30% dark, none light' }) +
  slider('bend', 'Bend', 3, 0.05) + slider('rim', 'Rim light', 0.6, 0.01) + slider('split', 'Colour split', 0.6, 0.01) +
  `<span class="g" id="lens-info"></span><span class="g" id="scroll-info"></span>`;
function sync() {
  for (const b of ctl.querySelectorAll('button')) b.setAttribute('aria-pressed', String(state[b.dataset.k] === b.dataset.v));
  for (const i of ctl.querySelectorAll('input')) { i.value = state[i.dataset.k]; ctl.querySelector(`[data-o="${i.dataset.k}"]`).textContent = (+state[i.dataset.k]).toFixed(2); }
  apply();
}
ctl.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state[b.dataset.k] = b.dataset.v; sync(); } });
ctl.addEventListener('input', (e) => { state[e.target.dataset.k] = +e.target.value; sync(); });

show(state.page);
sync();
document.fonts.ready.then(later);

// --- a readout, so "fluid" is a number in the owner's own window: frames of the last scroll, and how many came late
let scrolledAt = -1e9, prev = 0, base = 1e9, frames = 0, late = 0, slowest = 0;
addEventListener('scroll', () => { const t = performance.now(); if (t - scrolledAt > 1000) frames = late = slowest = 0; scrolledAt = t; }, { passive: true, capture: true });
requestAnimationFrame(function tick(t) {
  const dt = t - prev; prev = t;
  if (dt > 2 && dt < base) base = dt;  // the screen's own frame
  if (t - scrolledAt < 120 && dt < 500) { frames++; if (dt > base * 1.5) late++; slowest = Math.max(slowest, dt); }
  else if (frames && t - scrolledAt < 400) $('#scroll-info').textContent = `last scroll: ${frames} frames, ${late} late, slowest ${slowest.toFixed(0)} ms (screen: ${base.toFixed(1)} ms)`;
  requestAnimationFrame(tick);
});
