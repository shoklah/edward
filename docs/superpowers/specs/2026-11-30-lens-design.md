# Lens: glass that bends an aurora

Status: approved by the owner, 2026-12-01. Goal: dashboard-ui. Path: Full (every page's look changes, a permanent WebGL2 surface is added, and `DESIGN.md`'s backdrop and panels are replaced). Kit: ui [react-tailwind-shadcn]. Mockup: `docs/design/2026-11-30-lens/` (live, on the app's own captured pages with invented data; open `index.html?backdrop=night&glass=pick` through any static server). The approved look is Backdrop **Aurora and stars**, Glass **Chosen: 30% dark, none light**, Canvas **Rides the page**, Bend 1, Rim light 0.25, Colour split 0.12; the other switches are what it was picked from. Captures: `home-dark-1440.png`, `home-dark-375.png`, `home-light-1440.png`, `home-light-375.png` beside it.

## Intent

Edward's panels are called glass, but they only tint what is behind them. The owner wants them to behave as thick glass at rest: each panel bends the backdrop under it, as a lens would. The mockup showed that today's backdrop, four soft orbs, gives a lens nothing to bend, so the backdrop changes with it: a night sky with an aurora and stars.

## Goals

- Every glass panel refracts the backdrop under it, at rest and while it moves, in dark and light.
- The backdrop has detail a lens can show: five aurora curtains over a star field.
- Every ink still reads at 4.5:1 on every panel surface, wherever the panel sits, and a test proves it.
- Scrolling stays as fluid as the mockup the owner accepted ("decent, it can stay that way").
- Where the lens can't run, the page is plain and safe: the gradient with solid panels.

## Non-goals

- A moving aurora, twinkling stars, or anything that follows the pointer. The backdrop never animates.
- Lenses on pills, buttons, the run graph's boxes, dialogs, popovers or tooltips.
- New screens, layouts, texts or components.
- A setting to turn the lens off.
- Sharper than one canvas pixel per CSS pixel.

## Anti-goals

- A lens that sits where its panel isn't.
- Text that reads only because of where its panel happens to sit.
- A backdrop that redraws while the page scrolls.
- A second look to maintain: where the lens can't run, the page takes the solid panels reduced transparency already has, and the orbs are deleted.
- A panel without its lens while its tint is on: every see-through panel has held light under it.

## Constraints

- No dependency is added: WebGL2 and CSS.
- Nothing carries a `backdrop-filter` (as today).
- The canvases are `aria-hidden`, take no pointer events and never make anything scroll.
- The motion rules are untouched: the lens is not a motion, plays no animation and owns no `Element.animate` call.
- Privacy: the canvases draw only the backdrop; no page content is read into them.

## What was measured

On the owner's machine (M4 Pro), in the mockup, with the GPU waited for (`readPixels` after the draw):

| What | Cost |
|---|---|
| Painting the backdrop (once per size or mode) | 1.4 ms at 1440x900, 4.0 ms at 2560x1440 |
| A redraw, every window pixel looping over every lens (first build) | 3.0 to 3.7 ms at 1440x900, the reason scrolling stuttered |
| A redraw, one scissored draw per lens (as specified) | 1.0 to 1.3 ms at 1440x900 |
| Finding the panels' rectangles (9 panels) | 0.4 to 0.8 ms |

An earlier figure of 0.3 ms per redraw timed the CPU only and was wrong. Frame pacing could not be measured in the embedded browser (hidden and throttled); the owner judged it by eye and with the mockup's late-frame readout.

Contrast, computed from `index.css`'s inks and surfaces: under a dark panel the backdrop's luminance may be at most 0.101 with a 62% tint, 0.046 with 30%; under a light panel at least 0.415 with 62%, 0.739 with none. On the open page, primary ink needs at most 0.183 in dark and at least 0.215 in light. The aurora as sketched peaks at 0.25 and a star at 0.68, so the canvas must hold the light: no tint alone is enough.

## Approaches

- **A, chosen: permanent canvases behind the page.** The backdrop is painted once into a texture; a static canvas shows it; a second, transparent canvas draws one bent copy per panel.
- **B: draw in `water.ts`'s canvas.** Not possible: the water draws above the page (z-index 90) and only while a wave runs; the lens draws below it, always.
- **C: a pre-rendered image, as Olympic-Warriors does.** Not resolution-free, needs two images per mode and still needs a shader to hold the light under panels.
- **Dropped: an SVG displacement `backdrop-filter`.** Chromium only, and a filter on a panel is recomputed on every scroll frame, which is why panels lost theirs.

## Owner decisions

- The lens goes ahead only with a new backdrop; today's orbs don't show it.
- Backdrop: aurora and stars (ten candidates were shown).
- Glass: dark panels a 30% tint; light panels no tint; the canvas holds the backdrop's light under panels so every ink keeps 4.5:1.
- Light mode's aurora uses brighter colours of its own.
- Stars on the open page are exempt from primary ink's limit by a written rule.
- Fluidity comes first. The per-lens drawing with the riding canvas is "decent" and stays.
- The build approach (A), where the lenses go and when they redraw, as below.

From the grilling (2026-12-01):

- Where the lens can't run (no WebGL2, a lost context, a software renderer), the page is the gradient with solid panels, the look reduced transparency already gives. Today's orbs and their contrast checks are deleted.
- The screens run the solid look everywhere, plus Home with the lens in dark and light; those two are dropped if the container can't draw them the same twice.
- On touch screens (`pointer: coarse`) the lens canvas reaches one window height above and below the window, so a fling can't outrun it; 256 px elsewhere.
- A software renderer gets the solid look: the context is asked for with `failIfMajorPerformanceCaveat`. Slow real GPUs are left alone.
- `?lens=software`, read once at start, draws the lens even in software, so the kit's screens check, the two Home screens and captures can show it. It never turns the lens off.

## The look

**Backdrop.** Dark: today's 135° gradient (`#1a1240`, `#2a1060`, `#10204f`) under five aurora curtains in the four orb colours (pink `#ff3cac`, blue `#2b86c5`, violet `#784ba0`, teal `#00d2b8`), each with a wavy crest, a long soft fall and fine vertical threads, coming and going across the page; over them a field of white stars, points of 0.5 to 2 px radius. Light: `#eef1fb` under the same curtains in cyan `#06d6ff`, violet `#9b6bff`, pink `#ff5fa8` and green `#1fe08f`, with indigo points (`rgb(89 102 191)`) for stars. The backdrop is fixed in the window and never moves. The mockup's `backdrop()` for `night` is the reference, to the constant.

**Held light.** The canvas presses the backdrop's luminance back with a soft knee (the mockup's `hold()`): on the open page under primary ink's limit (dark) or over it (light), applied before the stars are drawn; under a lens to the panel's limit, stars included. Colour keeps its hue; only what passes the limit is pressed.

**Stars' rule.** A star on the open page may pass primary ink's limit: it is a point of 5 px at most across with its soft edge (the mockup's stars, 0.5 to 2 px radius), so text over it loses contrast on a few pixels, never on a glyph. Nothing larger is exempt.

**Lens.** Under each lensed element the backdrop is redrawn bent: a bevel as wide as half the element's short side, 40 px at most, pushes what is behind it outward along the edge's normal (falling off with power 2.2), small elements magnify slightly (0.82 under 60 px, none from 240 px), red, green and blue bend by slightly different amounts (colour split 0.12), and the bevel is lit by a quarter (rim light 0.25). The lens follows the element's rounded corners, antialiased over one pixel.

**Panels.** With the lens running, a dark panel's tint is `rgb(28 18 72 / 0.3)` and a light panel's is none; the sheen, edge, top highlight and shadow stay. Notice bars keep their amber.

**Where the lens can't run** (no WebGL2, a lost context, a software renderer): the gradient alone (dark) or `#eef1fb` (light), with solid panels (`--panel-solid`, no sheen), as under reduced transparency. No canvas, no orbs.

## How it works

A new folder, `packages/web/src/lens/`, the one place besides `water.ts` that creates a WebGL context. `main.tsx` starts it once; nothing in React renders it.

- **Switch.** The lens asks for a WebGL2 context with `failIfMajorPerformanceCaveat`, unless the page's address carries `?lens=software` (read once at start, by the lens only, never by the router or a page). With a context, it sets one class on the root. In `index.css` panels are solid by default and `body::before` is the gradient without orbs; the class gives the lens's `--panel` values and sheen and hides `body::before`. The reduced-transparency rule wins over the class. A lost context removes the class and the canvases; a restored one starts again.
- **Backdrop canvas.** Fixed, the window's size, at the back of the page. The shader paints the backdrop into a texture as tall as the window plus the reach above and below (256 px, or one window height on `pointer: coarse`); the window's part is copied to this canvas. Repainted only when the window's size or the mode changes. A scroll never touches it.
- **Lens canvas.** Transparent, laid in the page, taller than the window by the same reach each side, moved by a transform to follow the scroll at each redraw. Between two redraws it scrolls with the page, so a late frame leaves each lens glued to its panel; only the bent light inside it is a frame old. Each redraw clears it and draws one scissored rectangle per lens, reading the texture.
- **Lenses that stay put.** An element with a sticky or fixed ancestor (the rail, Home's feed) can't ride: its lens is drawn once, copied to a small fixed canvas of its own, and redrawn only when its rectangle, the size or the mode changes.
- **Which elements.** The outermost `.glass` and table containers, which is `wash.ts`'s `PANEL` and its outermost rule, reused, not written again; plus the notice bars, each with its own light limit. Only those within the canvas's reach of the window; there is no cap, since every see-through panel needs its held light. The leaving page's copy (`[data-copy]`) keeps its panels' lenses while it lasts, so its text stays on held light; they don't follow the water's bend.
- **When it redraws.** On scroll, on resize, when a lensed element's box changes or one appears or leaves, and on every frame while a motion animation runs: `play.ts`, the one `Element.animate` wrapper, tells the lens about each animation it starts, and the lens redraws each frame until the last one finishes. A redraw is one `requestAnimationFrame` at most per frame. Idle, nothing is drawn.
- **During motion.** A lens takes its element's rectangle as drawn (bob, condense's scale) and its opacity, the product of its own and its ancestors', so a panel that condenses in brings its lens with it and no lens shows before its panel.
- **Light limits.** One file in `lens/` holds, per mode, the three limits (open page, under a panel, under a notice bar). The shader's uniforms and `contrast.test.ts` both read it.
- **Size.** One canvas pixel per CSS pixel at every `devicePixelRatio`, as `water.ts`.
- **Mode.** Follows `.dark` through `theme.ts`; a change repaints the backdrop.
- **Reduced motion.** Unchanged: the lens is not motion and the aurora never moves. **Reduced transparency:** panels are solid, so no lens is drawn; the backdrop canvas stays. **Forced colours:** no canvas; the system's colours take over.
- **Storybook** and the catalog show the plain look: nothing starts the lens there.

## `DESIGN.md`

- **Overview:** the page is a night sky: a violet-to-navy gradient under an aurora and stars; panels are thick glass that bends it. Light mode is its daylight pair.
- **Colors, Backdrop:** the paragraph above; the orbs are gone, and the plain look is stated as where the lens can't run.
- **Colors, Panels:** the 30% and no-tint values; "the tint is what keeps text contrast" becomes: the canvas holds the backdrop's light under every panel, and the limits are computed by `contrast.test.ts`. The measured worst cases are restated from the new test.
- **The stars' rule,** as above, under Ink's "text on the backdrop".
- **Elevation & Depth:** a panel bends what is behind it; still no `backdrop-filter`, and why.
- **Do's and Don'ts:** "the coloured glow of the orbs" becomes the aurora; "Don't animate the backdrop" stays.
- **Front matter:** the panel values, and the light-mode aurora colours beside the orb colours.
- The mark's line keeps its two colours, now named as the aurora's pink and teal.

## `CLAUDE.md`

- Stack, Motion line: two WebGL2 surfaces, the water and the lens.
- New conventions: `lens/` is the one place besides `water.ts` with a WebGL context, started only by `main.tsx`; the lens's look is on only under its root class, and without it panels are solid; `?lens=software` is the one way to draw the lens in software, read only by the lens's start; the light limits live only in `lens/`'s one file, read by the shader and `contrast.test.ts`; which elements are lensed comes from `wash.ts`'s `PANEL`; a lens redraws only on scroll, resize, a box change or while `play` has an animation running; a test finds the water's canvas by its own attribute, never by `canvas`.

## Tests

- **`contrast.test.ts`:** the orbs' checks go; the plain look is checked as solid panels (every ink on `--panel-solid` and its band, hover, notice and shade surfaces). For the lens: per mode, every ink on every panel surface (panel, band, hover, notice on panel, shade steps) built over backdrop colours at the panel's limit (the grey and the six hue extremes at that luminance), primary ink on the open limit, alone and on the controls that sit on the backdrop (a select, an unpressed option), notice ink on the notice bar at its limit. A limit that fails moves toward safety (down in dark, up in light), never the ink.
- **A browser test** (vitest, chromium) starts the lens over a fixture page and reads the canvases' pixels: under a panel no pixel passes the panel's limit; on the open page none passes the open limit except within 5 px runs (stars). The shader holds light in WCAG's own luminance, and the one 8-bit step a drawn pixel may pass a limit by is part of what `contrast.test.ts` proves.
- **Lens placement:** a lens's rectangle equals its panel's after a layout change, a nested panel has no lens, a sticky element's lens stays put through a scroll.
- **Plain look:** with `webgl2` stubbed to null (as `motion.spec.ts` already does) the root has no lens class, no canvas exists, panels are solid and `body::before` shows; the context is asked for with `failIfMajorPerformanceCaveat` unless the address says `?lens=software`.
- **Motion's tests:** `motion.spec.ts`'s `[data-copy], canvas` count and `motion-perf.ts`'s wait for no canvas select the water's canvas by its own attribute.
- **Screens.** `screens` and `screens-dark` run the solid look (the container draws in software, so they get it unasked); their 58 baselines are regenerated once, since the orbs and the see-through panels leave them. Home is added with `?lens=software` in dark and light. The first task checks, in the container, that it draws those two the same twice; if not, they are dropped, the owner is told, and the browser test above is the lens's only check.
- **Charts.** The series palette is re-run through the `dataviz` validator on the darkest and brightest panel surface per mode and on the solid panel (`--chart-surface` gets those values); a series that fails goes to the owner, not to a silent palette change.
- **`perf:motion`** gains a scroll case: Home scrolled top to bottom with the lens and with the solid look, at 1x and 4x CPU, reporting late frames for both. Run by hand, as today; not a gate.

## The kit's points

- **Question:** unchanged on every screen; the lens answers none.
- **Empty, loading, error:** unchanged; their panels are lensed as any panel.
- **Widths:** the same at 375, 768 and 1440 px. Under 768 px there is no rail, so no lens stays put except what a page makes sticky.
- **Screens:** `/`, `/weeks`, `/work`, `/work?view=runs`, `/work?view=sessions`, `/work/goals/<key>`, `/work/changes/<key>`, `/runs/<key>`, `/findings`, `/context`, `/spend`, `/compliance`, `/steps`, `/skills`, `/kits`, `/models`, `/signin`, `/account`, `/admin`. No layout changes.
- **Components:** none new in the catalog and none adapted in markup; `Panel`, the table container and the rail change through tokens only. New outside the catalog: the two canvases, since nothing draws a backdrop in WebGL today.

## Left to the builder

File names inside `lens/`, the shader's code (the mockup's `lens.js` is the reference), how box changes are observed, how the staying-put lenses are copied, how `theme.ts` tells the lens about a mode change, and the root class's name.

## Calls I made

Each is mine, to be corrected:

1. Light panels with no tint keep their sheen, edge and shadow; only `--panel` goes to zero.
2. Notice bars are lensed with a limit of their own, so their ink is held as panels' is.
3. The leaving page's copy keeps lenses for its 900 ms, unbent by the water.
4. With reduced transparency no lens is drawn but the aurora stays; with forced colours there is no canvas.
5. Storybook shows the plain look.
6. The kit's screens check is given each task's screens with `?lens=software`, so the reviewer judges the lens.
7. A chart series that fails on the new surfaces is your call, not fixed in passing.
8. The scroll measurement reports and does not gate: you accepted "decent", and CI has no display.
9. The cap of 32 lenses is dropped: it came from the first shader, and a see-through panel without a lens would not be contrast-safe.
10. Unit and story tests in headless Chromium start the lens through the same switch as `?lens=software` when they need it.

From the plan review:

11. The stars' rule is 5 px, not 3: the stars you approved reach 4 to 5 px with their soft edge.
12. Controls on the backdrop (selects, unpressed options) are in the contrast proof, which lowers the open page's light limit in dark from 0.18 to about 0.134: the aurora between panels is a little dimmer than in the mockup you saw.
