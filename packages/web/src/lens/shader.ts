// The lens's two GLSL sources, ported from the approved mockup (`docs/design/2026-11-30-lens/lens.js`, its `night`
// backdrop), to the constant. Three phases: 0 paints the backdrop into a texture, 2 shows the painted backdrop, 1 draws
// one lens, scissored to its element.

export const VERTEX = `#version 300 es
void main() { vec2 v = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); gl_Position = vec4(v, 0., 1.); }`;

export const FRAGMENT = `#version 300 es
precision highp float;
out vec4 o;
// view: the window's size; canvas: the canvas's height, and how far it reaches above the window
uniform vec2 view, canvas;
uniform sampler2D painted;
uniform int phase;
uniform vec3 line[3];
uniform vec4 orb[4];      // centre x, y and radii x, y (already cut at the orb's end), in px
uniform vec4 orbColour[4]; // colour and alpha at the centre
uniform vec3 aurora[4];   // the aurora's curtains' colours
uniform vec4 lens;          // the one lens this draw is for: x, y, width, height in the window
uniform float radius, dark, holdOpen, holdLens;
const float BEND = 1., RIM = .25, SPLIT = .12;
const vec3 W = vec3(.2126, .7152, .0722);
// sRGB's transfer function, both ways (WCAG's luminance is measured in its linear light).
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
// Holds a colour's light inside what ink can be read on: in dark under a ceiling, in light over a floor, with a soft
// knee, so the dark of a night sky (the pale of a day one) is left as it is and only what goes past is pressed back.
vec3 hold(vec3 c, float lim) {
  if (dark > .5) { vec3 l = toLinear(max(c, 0.)); float L = dot(l, W); float Ln = lim * (1. - exp(-L / lim)); return toSrgb(l * (Ln / max(L, 1e-5))); }
  vec3 l = toLinear(clamp(c, 0., 1.)); float D = 1. - dot(l, W), room = 1. - lim; float Dn = room * (1. - exp(-D / room));
  return toSrgb(mix(vec3(1.), l, Dn / max(D, 1e-5)));
}
vec3 lay(vec3 col, vec3 c, float a) { return dark > .5 ? mix(col, c, a) : col * mix(vec3(1.), c, min(a * 1.6, 1.)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float box(vec2 p, vec4 b, float r) { vec2 q = abs(p - b.xy - b.zw * .5) - (b.zw * .5 - r); return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
// The backdrop at a point of the window: the 135deg line, the orbs (the first one on top, as CSS layers them), the
// aurora's five curtains, its light held, then the stars.
vec3 backdrop(vec2 p) {
  float t = dot(p - view * .5, vec2(.70710678)) / ((view.x + view.y) * .70710678) + .5;
  vec3 col = t < .5 ? mix(line[0], line[1], clamp(t * 2., 0., 1.)) : mix(line[1], line[2], clamp(t * 2. - 1., 0., 1.));
  for (int i = 3; i >= 0; i--) {
    float a = orbColour[i].a * (1. - clamp(length((p - orb[i].xy) / orb[i].zw), 0., 1.));
    col = mix(col, orbColour[i].rgb, a);
  }
  // several curtains of light down the page, each with a wavy crest and fine vertical threads
  for (int k = 0; k < 5; k++) {
    float fk = float(k);
    float s = noise(vec2(p.x * .005 + fk * 3.1, p.y * .0012));
    float threads = noise(vec2(p.x * .09 + s * 9. + fk * 17., p.y * .004));
    float along = smoothstep(.25, .7, noise(vec2(p.x * .0022 + fk * 5.7, fk)));  // a curtain comes and goes across the page
    float top = view.y * (.04 + .21 * fk) + (noise(vec2(p.x * .004 + fk * 2.3, 2.)) - .5) * view.y * .3 + sin(p.x * .013 + fk * 2.) * 10.;
    float e = p.y - top;
    float fall = smoothstep(-4., 6., e) * exp(-max(e, 0.) / (view.y * (.2 + .04 * fk)));
    vec3 c0 = k == 0 ? aurora[3] : k == 1 ? aurora[1] : k == 2 ? aurora[0] : k == 3 ? aurora[3] : aurora[2];
    vec3 c1 = k == 0 ? aurora[0] : k == 1 ? aurora[2] : k == 2 ? aurora[1] : k == 3 ? aurora[1] : aurora[0];
    vec3 oc = mix(c0, c1, clamp(e / (view.y * .3), 0., 1.));
    col = lay(col, oc, fall * (.2 + .8 * along) * (.45 + .55 * threads) * .7);
  }
  col = hold(col, holdOpen);
  // stars: a night sky of fine points
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 cell = floor(p / 46.) + vec2(float(i), float(j));
    float h1 = hash(cell), h2 = hash(cell + 13.3), h3 = hash(cell + 51.9);
    float rad = .5 + 1.5 * h3 * h3 * h3;
    float a = (1. - smoothstep(rad - .6, rad + .6, length(p - (cell + vec2(h1, h2)) * 46.))) * (.25 + .75 * h3);
    col = lay(col, dark > .5 ? vec3(1.) : vec3(.35, .4, .75), a * .8);
  }
  return col;
}
// The painted backdrop, read back: it is painted once into a texture, and every redraw only bends and holds it.
vec3 paintedAt(vec2 p) { return texture(painted, vec2(p.x / view.x, (canvas.x - canvas.y - p.y) / canvas.x)).rgb; }
void main() {
  vec2 p = vec2(gl_FragCoord.x, canvas.x - canvas.y - gl_FragCoord.y);
  if (phase == 0) { o = vec4(backdrop(p), 1.); return; }
  float grain = (hash(p) - .5) / 255.;  // no banding in the soft light
  if (phase == 2) { o = vec4(paintedAt(p) + grain, 1.); return; }
  // one lens: only its own rectangle is drawn (the scissor), so a redraw costs the panels' area and nothing else
  vec4 b = lens; float r = radius;
  float d = box(p, b, r);
  if (d >= .5) discard;
  vec2 e = vec2(1., 0.);
  vec2 n = normalize(vec2(box(p + e.xy, b, r) - box(p - e.xy, b, r), box(p + e.yx, b, r) - box(p - e.yx, b, r)) + 1e-5);
  float bevel = min(min(b.z, b.w) * .5, 40.);
  float zoom = mix(.82, 1., smoothstep(60., 240., min(b.z, b.w)));
  float t = clamp(-d / bevel, 0., 1.);
  float slope = pow(1. - t, 2.2);
  vec2 c = b.xy + b.zw * .5;
  vec2 base = c + (p - c) * mix(1., zoom, min(BEND, 1.));
  vec2 off = n * slope * bevel * 1.5 * BEND;
  vec3 bent = vec3(paintedAt(base - off).r, paintedAt(base - off * (1. + SPLIT * .5)).g, paintedAt(base - off * (1. + SPLIT)).b);
  bent *= 1. + slope * RIM;
  bent = hold(bent, holdLens) + grain;
  float a = 1. - clamp(d + .5, 0., 1.);
  o = vec4(bent * a, a);
}`;
