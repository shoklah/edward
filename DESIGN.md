---
version: alpha
name: edward
description: >-
  A night-glass dashboard for reading a coding workflow's runs, findings and spend. Thick glass panels, with a sheen and a bright edge, bend a
  night sky behind them: a violet-to-navy gradient under an aurora and stars; type is white, numbers line up, and colour carries data or state, never
  decoration. Light mode is the same glass in daylight: a pale sky with a brighter aurora, clear glass panels, dark ink.
colors:
  primary: "#ffffff"
  primary-foreground: "#2a1a6e"
  background: "#1a1240"
  foreground: "#ffffff"
  panel: "rgb(28 18 72 / 0.3)"
  panel-edge: "rgb(255 255 255 / 0.3)"
  muted-foreground: "#d9d3ff"
  border: "rgb(255 255 255 / 0.14)"
  input: "rgb(255 255 255 / 0.35)"
  ring: "#7ef9ff"
  destructive: "#ff6b81"
  warning-edge: "#ec835a"
  warning-ink: "#ffc8ab"
  success-edge: "#34d399"
  notice: "rgb(250 178 25 / 0.14)"
  notice-edge: "#fab219"
  notice-ink: "#ffe2a8"
  aurora-pink: "#ff3cac"
  aurora-blue: "#2b86c5"
  aurora-violet: "#784ba0"
  aurora-teal: "#00d2b8"
  mark-pink: "#ff3cac"
  mark-teal: "#00d2b8"
  light-background: "#eef1fb"
  light-foreground: "#10162f"
  light-panel: "rgb(255 255 255 / 0)"
  light-panel-edge: "rgb(255 255 255 / 0.85)"
  light-muted-foreground: "#3d4664"
  light-border: "rgb(16 22 47 / 0.1)"
  light-primary: "#10162f"
  light-primary-foreground: "#ffffff"
  light-input: "rgb(16 22 47 / 0.2)"
  light-ring: "#3f5cf0"
  light-destructive: "#d03b3b"
  light-warning-ink: "#a8461c"
  light-notice: "#fff4e0"
  light-notice-edge: "#d97706"
  light-notice-ink: "#5a2d00"
  light-success-edge: "#15803d"
  light-aurora-cyan: "#06d6ff"
  light-aurora-violet: "#9b6bff"
  light-aurora-pink: "#ff5fa8"
  light-aurora-green: "#1fe08f"
typography:
  family: "Outfit Variable, ui-sans-serif, system-ui, sans-serif"
  numbers: tabular-nums
  page-title: { size: 28px, weight: 700, tracking: -0.03em, leading: 1.15 }
  section-title: { size: 16px, weight: 600, tracking: -0.01em }
  body: { size: 14px, weight: 400, leading: 1.5 }
  table: { size: 14px, weight: 400, head-weight: 600 }
  small: { size: 12px, weight: 500 }
  wordmark: { size: 20px, weight: 300, ward-weight: 700, tracking: -0.025em }
rounded:
  base: 0.875rem
  panel: 1.25rem
  control: 9999px
  swatch: 3px
  # tokens: --radius (base), --radius-panel, --radius-control, --radius-swatch
spacing:
  scale: tailwind default (4px steps)
  inside-group: 12px
  between-groups: 24px
components:
  panel: glass that bends the backdrop behind it (a lens), tinted in dark, with a white sheen, 1px bright edge, inner top highlight, soft drop shadow, panel radius
  button: pill; the pressed option is solid primary, the others clear glass with an edge
  select: pill, clear glass, a drawn chevron inset like the text
  input: pill, as buttons and selects
  table: rows on the panel, hairline row borders, header row slightly lighter, row hover lightens
  menu: a glass rail, 224px and window-tall; named sections of icon and label entries, the current page a lighter pill with full-weight text; the brand on top, and at its foot hosted mode's account switcher, showing mode (a read-only bar while viewing another account), Refresh (local mode only), hosted mode's account links and the import time
  chart: drawn on the panel, recessive grid, the categorical palette below
  heatmap-cell: one-hue blue ramp, zero a faint glass cell with muted ink
  share-bar: blue fill on the ramp's track
  reporter-mark: muted small text with a dotted underline, no border or fill
  notice: amber glass bar with an amber edge
---

# edward

## Overview

The dashboard answers one person's questions about their own coding workflow: what ran, what the reviews found, what it cost, what broke a rule. It is a playground and a portfolio piece, so it has a look of its own: **night glass**. The page is a night sky: a deep violet-to-navy gradient under an aurora and stars. Everything the reader works with sits on panels of thick glass that bend the sky behind them, as a lens would. The look is bold in one place, the backdrop, and quiet everywhere the data is: on a panel, type is plain white, numbers line up, and colour appears only where it encodes a series or a state. It is liquid glass: the panels are drops on one surface, and what moves behaves so.

Dark is the look. Light mode is its daylight pair: the same panels, radii, type and rules, with a pale sky, a brighter aurora, clear glass and dark ink. The app follows the system's setting.

## Colors

**Backdrop.** A night sky, painted by the lens's shader (`packages/web/src/lens/`) to the approved mockup's constants. Dark: a 135° gradient from `#1a1240` through `#2a1060` to `#10204f`; over it soft glows of the aurora's four colours (pink `#ff3cac` top left, blue `#2b86c5` top right, violet `#784ba0` bottom right, teal `#00d2b8` bottom left; 55% at their centres, the teal 30%, fading to nothing at about 60% of their radius); over them five aurora curtains in the same four colours, each with a wavy crest, a long soft fall and fine vertical threads, coming and going across the page; over all a field of white stars, points of 0.5 to 2 px radius. Light: `#eef1fb` under pale glows (cyan `#a5f3fc`, lavender `#c4b5fd`, rose `#fecdd3`, mint `#bbf7d0`), the same curtains in brighter colours of their own (cyan `#06d6ff`, violet `#9b6bff`, pink `#ff5fa8`, green `#1fe08f`), with indigo points (`rgb(89 102 191)`) for stars. The backdrop is fixed in the window and never moves: it is painted once per window size and mode, and a scroll never repaints it.

**Held light.** The canvas presses the backdrop's luminance back with a soft knee: on the open page under primary ink's limit (dark) or over it (light), before the stars are drawn; under a lens to the panel's limit, or a notice bar's, stars included. Colour keeps its hue; only what passes the limit is pressed. The limits, in WCAG luminance, are `LIMITS` in `lens/limits.ts`, which the shader and `contrast.test.ts` both read: dark at most 0.056 on the open page, 0.040 under a panel and 0.056 under a notice bar; light at least 0.22, 0.75 and 0.22. A drawn pixel may pass a limit by one 8-bit step, which the proof includes. Dark's open limit is set by the controls that sit on the backdrop rather than by bare ink: the Account page's Delete account (white on the destructive colour at 60%) and, next, a hovered outline button. Dark's notice and panel limits are set by showing mode's Stop showing, an outline button in the notice bar's ink on the bar, at rest, on the bar over the backdrop and over a panel. The proof covers every control on the backdrop at rest and hovered: a select, an outline button (an unpressed option, the pager, the top row's buttons) at rest and hovered, and in dark the destructive button; and Stop showing at rest and hovered on the notice bar, over the backdrop and over a panel.

**The plain look.** Where the lens can't run (no WebGL2, a lost context, a software renderer, forced colours), the page is the gradient alone (dark) or `#eef1fb` (light), with solid panels (`#2a1d5e` / `#f7f8fd`, no sheen): no canvas, no glows, no aurora. It is the look reduced transparency already gives panels, and every ink passes on it with room to spare.

**Panels.** With the lens running, dark panels are `rgb(28 18 72 / 0.3)` with a white sheen from 10% to 2% top-left to bottom-right; light panels have no tint, only a white sheen from 35% to 5%. Text contrast doesn't depend on where a panel sits: the canvas holds the backdrop's light under every panel to the panel's limit, and `contrast.test.ts` computes every ink over the seven worst colours at that limit (the grey and six hue extremes). The worst cases with the lens, in dark: warning ink 6.49:1 on a panel, 4.84:1 in a table's header band and 4.57:1 on a hovered item; secondary ink 5.05:1 in the band and 4.77:1 on a hovered item; the notice bar's ink 5.92:1; primary ink 9.72:1 on the open page, the Delete account button 4.51:1 and Stop showing 4.54:1 at rest. In light: warning ink 4.50:1 on a panel and 4.96:1 in the band; primary ink 4.55:1 on the open page. In the plain look the worst is warning ink at 6.88:1 on a hovered item (dark) and 5.57:1 on a panel (light). Notice bars keep their amber. Every ink passes 4.5:1 on every panel surface wherever the panel sits.

**Ink.** Primary text white / `#10162f`; secondary `#d9d3ff` / `#3d4664`. There are only these two text inks plus the status inks; a value, label or legend never takes a series colour. Text directly on the backdrop is primary ink only; secondary and status inks appear only on a panel, a table container, a dialog, a popover or a notice bar. The stars' rule: a star on the open page may pass primary ink's limit, since it is a point of 5 px at most across with its soft edge, so text over it loses contrast on a few pixels, never on a glyph. Nothing larger is exempt.

**Primary and focus.** The primary action is a white pill with violet ink (`#2a1a6e`) in dark mode and an ink pill with white text in light mode. The focus ring is cyan `#7ef9ff` / indigo `#3f5cf0`, 2px, offset 2px.

**Status.** Warning edges use the serious orange `#ec835a` in both modes; warning text is `#ffc8ab` dark / `#a8461c` light. In the feed, each item's status is a swatch beside its word: a new warning's in the warning orange, a finished run's in green, `#34d399` dark / `#15803d` light. The import notice and showing-mode bar are amber glass: `rgb(250 178 25 / 0.14)` with an `#fab219` edge and `#ffe2a8` ink in dark; `#fff4e0`, `#d97706` and `#5a2d00` in light. Destructive is `#ff6b81` / `#d03b3b`.

The mark, and only the mark, uses two of the dark aurora's colours (pink and teal), the same in both modes.

## Typography

One family, **Outfit** (open licence, variable weight), bundled with the app so it works offline. It is geometric and rounded like the glass, and it has tabular figures, which every number column needs (Sora, rendered in the direction step, lacks them). Numbers are always set with `tabular-nums`.

| Role | Size | Weight | Tracking |
|---|---|---|---|
| Page title | 28px | 700 | -0.03em |
| Section title | 16px | 600 | -0.01em |
| Body, table cells | 14px | 400 | 0 |
| Table header | 14px | 600 | 0 |
| Small, captions | 12px | 500 | 0 |
| Wordmark | 20px | 300, "ward" in 700 | tight |

The page and section title sizes are the tokens `text-page-title` and `text-section-title` (size, line height, tracking and weight in one utility).

Three levels of emphasis at most on a screen: the page title, section titles, and body. Weight and size carry them; colour does not.

## Layout

A glass menu rail on the left, as tall as the window and static while the page scrolls: edward's mark and wordmark, the pages in named sections, and at its foot, in hosted mode, the account switcher, then showing mode (a read-only bar naming the viewed account's projects while viewing one), Refresh (local mode only), in hosted mode the account links (the signed-in login, linking to the Account page, and Admin for the admin), and the time of the last good import; in a short window only its menu scrolls. From 768px there is no header row: the import banner shows above the page only when it has something to say. Under 768px the rail is hidden and a top row holds a Menu button, which opens the same sections in a dialog (with the account links at its foot in hosted mode), the account switcher in hosted mode, showing mode and Refresh (local mode only). Content is left-aligned and uses the full width it is given. Groups are separated by 24px, items inside a group by 12px or less. Panels hold related content; the page title, filters and notes sit directly on the backdrop.

## Elevation & Depth

Depth comes from glass, not from stacked shadows. One level: a panel has a 1px edge (white 30% dark / 85% light), an inner 1px top highlight (white 40% / 90%), and one soft drop shadow (`0 20px 50px rgb(10 5 40 / 0.45)` dark, `0 10px 30px rgb(30 40 90 / 0.12)` light), over its tint and sheen. A panel bends what is behind it: under each outermost panel, table container and notice bar the backdrop is redrawn as through thick glass, a bevel as wide as half the panel's short side, 40 px at most, pushing the sky outward along the edge (falling off with power 2.2), a small panel magnifying slightly (0.82 under 60 px, none from 240 px), red, green and blue bending by slightly different amounts (colour split 0.12), the bevel lit by a quarter, along the panel's rounded corners. A lens follows its panel as drawn, while it moves too, and takes its opacity, so no lens shows before its panel. Still no panel carries a `backdrop-filter`: a filter on a panel is recomputed on every scroll frame over the fixed backdrop, while the lens is drawn on a canvas that rides the page and redraws only when something changes; the page goes through a filter only while a wave runs. Popovers and chart tooltips are solid (`--popover`, the panel's solid colour) with the panel's edge, and shadcn's small tooltips invert (ink background, page-colour text), so they read over any panel. Never a panel inside a panel.

With `prefers-reduced-transparency: reduce`, panels become solid (`#2a1d5e` / `#f7f8fd`) and no lens is drawn, while the aurora stays; under `forced-colors`, there is no canvas, the system colours take over and the edge stays.

## Shapes

Panels and notice bars use a 1.25rem radius; buttons, selects, text fields and pressed options are pills; table rows are square inside their panel; legend and table swatches are 3px-rounded squares. Nothing else is rounded.

## Components

- **Panel:** the glass recipe above. Charts, tables and the workflow diagram sit on panels; prose notes do not.
- **Button and option switch:** pills. In a switch, the pressed option is solid primary and the others are clear glass with an edge; a disabled option is 50% opacity with its tooltip still reachable.
- **Select:** a clear glass pill with a drawn chevron in secondary ink, inset from the right as far as the text is from the left; its open list uses the system's popup.
- **Text field:** a pill, as buttons and selects are.
- **Table:** header row a slightly lighter glass band, header text 600; hairline row borders; row hover lightens the row by one glass step. Numeric columns right-aligned with tabular figures; the unit goes in the header; the one cell that carries its own unit is a session's length ("45 min", "7 h 46", "3 d 11 h"). A table that scrolls sideways fades at the edge where columns are hidden, as does any other region that scrolls sideways (a graph, the workflow diagram) where more is hidden.
- **Menu rail:** glass, 224px; section names in the small role in secondary ink, 24px between sections; an entry is a 16px icon and its label, the current page a lighter pill with 600 weight, the rest 400 with hover; an icon never carries state; the brand on top, and at the foot, above a hairline, hosted mode's account switcher, showing mode (read-only while viewing another account), Refresh (local mode only), hosted mode's account links and the import time.
- **Heatmap cell:** the ramp under Chart colours, its number written in it.
- **Share bar:** the ramp's fourth step on its first step, the percent written beside it.
- **Reporter mark:** a figure from the reporter's all-time totals is followed by muted 12px text with a dotted underline that opens its explanation; it has no border or fill, so it never reads as a chip.
- **Notice bars:** amber glass, as under Colors.

## Do's and Don'ts

Do:
- Let the backdrop be the one bold element; keep panels calm.
- Put every data region on a panel, and every number in tabular figures.
- Use see-through panels that bend the aurora and stars behind them: they are this project's look, not a template's.
- Start a motion where the reader acted, or where the news came in.
- Show, don't tell. Text that explains how to read a screen is allowed only after checking that it is necessary, not redundant with what is drawn, and not covering for a design gap.

Don't:
- Glow text, gradient-fill text or add neon edges: the glass is the effect, and more of it fights the data.
- Use a series colour for text, or a status colour for a series.
- Put a panel inside a panel, or a card around a single paragraph.
- Animate the backdrop.
- Move anything outside the four verbs.
- Play a wave with nothing to say.

## Data display

- **Tables:** one value per cell. A breakdown is labelled pairs, a small table or a bar, never a "·"-joined sentence. The unit sits in the header once; cells hold plain numbers with a fixed number of decimals per column (cost 2, shares whole percent, durations whole minutes).
- **Numbers:** through the shared formatters on `Intl.NumberFormat`; compact counts as "281K", "1.3M".
- **Dates:** one format per precision on a page: "Nov 8" for a day, "Nov 8, 14:05" for a time.
- **Zero and unknown:** zero is shown, in secondary ink, never styled as notable; unknown is a muted "–" with an accessible label; a comparison with no earlier data says so.

## States

- **Loading:** the region's panel with one muted line saying what is loading.
- **Empty:** says what the region shows and how it fills; "nothing matches these filters" is a different message and offers to clear them.
- **Error:** says what failed and what to do next, in the panel, in primary ink with a warning edge.

## Motion

Edward is liquid glass. What leaves is **washed** away, what arrives **condenses** from where it was called, what changes forms inside a drop and sends a **ripple**, and what moves **flows**. Every motion is one of the four; a plain fade or slide is a defect. A dialog and a tooltip condense; a switch's thumb flows.

Motion explains a change and nothing else. The reader's own actions finish within 700 ms. A page is usable from its first frame, reads to its far corner within 1 s of the press and rests within 1.5 s. Two things take longer: an import (a 2 s wave; the last drop has evaporated 4.6 s after it lands) and the run graph drawing itself (1.2 s).

Only `transform` and `opacity` animate, plus the graph's lines and, while a wave runs, the two water filters (a `clip-path` outside Chromium). Springs, never a bounce that hides a value. Numbers never count up. Charts, hover, focus, the backdrop, filters, paging, closing a row and showing mode change at once. Under `prefers-reduced-motion` everything does.

## Dark mode

Every colour role has a dark and a light value (front matter, Colors), except the mark's two colours, one value for both modes. Dark is the look; the app sets `.dark` on the root from the system's `prefers-color-scheme` and follows its changes.

## Chart colours

The categorical palette is the dataviz reference palette in its fixed order, validated on each mode's solid panel and on lens panel surfaces: in dark `#2a1d5e` (solid), `#080516` (the tint over black), `#302d3d` (the tint over the panel limit's grey, without sheen) and that grey under the sheen at 2%, 6% and 10% (`#343141`, `#3c3949`, `#454250`, the last the brightest a dark lens panel gets); in light `#f7f8fd` (solid), `#ffffff` (the brightest) and the panel limit's grey under the sheen at 5%, 20% and 35% (`#e2e2e2`, `#e7e7e7`, `#ebebeb`, the first the darkest a light lens panel gets):

| Slot | Light | Dark |
|---|---|---|
| 1 blue | `#2a78d6` | `#3987e5` |
| 2 orange | `#eb6834` | `#d95926` |
| 3 aqua | `#1baf7a` | `#199e70` |
| 4 yellow | `#eda100` | `#c98500` |
| 5 magenta | `#e87ba4` | `#d55181` |
| 6 green | `#008300` | `#0ca30c` |
| 7 violet | `#6250d6` | `#9085e9` |
| 8 red | `#e34948` | `#e66767` |

Both modes pass the lightness, chroma, CVD and normal-vision checks on every surface (dark worst adjacent CVD ΔE 8.4, normal 19.3; light 9.1 and 19.6). Contrast against the surface does not hold everywhere. Dark: every slot is over 3:1 on the solid panel, over black, on the unlit tint and at the 2% sheen; at the 6% sheen orange (2.89) and magenta (2.84) fall under 3:1, and at the 10% sheen corner five slots do (blue 2.69, orange 2.52, aqua 2.87, magenta 2.48, green 2.91), leaving yellow, violet and red over it. Light: aqua, yellow and magenta are under 3:1 on the solid panel and on white, and orange joins them on every sheen-lit grey (worst at 5%: orange 2.47, aqua 2.17, yellow 1.67, magenta 2.08). So every chart keeps its table view. "The rest" (Unattributed) is a neutral grey outside the palette: `#b5b4ad` / `#8b8794`. Chart chrome: ink `#3d4664` / `#d9d3ff`, gridlines `rgb(16 22 47 / 0.08)` / `rgb(255 255 255 / 0.12)`, baseline at 25% / 35%.

The sequential ramp (heatmaps, share bars) is the reference blue. Light, near zero to high: `#cde2fb`, `#9ec5f4`, `#6da7ec`, `#2a78d6` (black ink), `#184f95` (white ink). Dark, near zero to high, brightening: `#184f95`, `#256abf` (white ink), `#5598e7`, `#86b6ef`, `#cde2fb` (ink `#10162f`). Zero is a faint glass cell, white at 6% (dark) or 55% (light), with secondary ink.

References: none of the kit library's entries was kept. The look comes from the owner's own brief (glassmorphism, with liquid glass as its light pair), rendered on the Spend page and picked in the direction step on 2026-11-16. The library entries rendered and set aside along the way were fetched from VoltAgent/awesome-design-md at commit `e06a96660396d741d0c106c8972172254dafbdc2`.
