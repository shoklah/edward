# Summaries: the workflow's run and change summaries, shared from Work

Status: design approved in conversation with the owner on 2026-12-23 and grilled the same day (see the last section); spec awaiting the owner's approval. Path: Full (a new fact in the import's schema, a new stored table, a new reporter call in the import and the collector, new routes, showing mode, `check:real`, fixtures, a new page). Goal: summaries. Mockups: `docs/design/2026-12-23-summaries/`, rendered on the real components with invented data on the throwaway branch `claude/summaries-mock` (cut from `main` at `cbab5c0`), approved as drawn.

## Intent

The workflow (`shoklah/gilead`) gained `/run-summary` and `/change-summary` on 2026-12-22: short, visual summaries of a run or of a whole change, written for a client and published as private claude.ai artifacts. On 2026-12-23 the owner decided the workflow will write and record one for every run and every change. Edward's part is to collect them from the reporter's export and share them from the Work page, so a person following a project (a client watching in showing mode, or a hosted viewer) reads what each change and run achieved, in the client's words, beside the rest of the work.

The artifact link opens for the owner only ("link fails for everyone but the user"), so sharing means edward shows the page itself.

## Goals

- A change's summary and a run's summary each open as a page inside edward, from the change's page, the run's page, Work's goal sections and the Runs view.
- The owner, and anyone who can see the unit, reads the page as the workflow wrote it, images and diagrams included.
- A viewer under a scope (showing mode, a hosted grant) reads a summary only when nothing in it belongs to a project they aren't shown.
- The owner also gets the private artifact link.

## Non-goals

- Writing a summary, calling a model for one, or asking the workflow to make one (the owner's rule 1). The labeller is not a pattern here.
- Reading the ledger archive, the artifact, or any file of the workflow's (rule 2): a summary reaches edward only through `workflow-report.py`.
- A summary for a goal: the workflow writes none.
- Masking inside a summary's page. A page is shown whole or not at all.
- Search, comments, history of earlier versions of a summary, or a summary on Home.

## Anti-goals

- A hidden project's name, path or branch reaching a viewer through a summary.
- A summary's HTML able to run script, load anything from the network, or read edward's cookies, storage or DOM.
- A summary page copied into every stored version of its unit.
- An export that grows by megabytes each time a summary is written.

## Constraints

- The data rules hold: the reporter is the only parser; this repo never edits the workflow repo. Every new fact is nullable: an export from before the workflow's change still imports, and every unit reads as having no summary.
- The stack is fixed; no dependency is added. No HTML sanitiser library: the page is isolated by the browser (sandbox and CSP), not cleaned.
- `DESIGN.md` holds around the page; inside the frame the page keeps its own look.
- Fixtures hold invented summaries only.

## Approaches

**What travels as content** (the owner picked B):

- A. Plain text per client section, drawn by edward's components and masked like any text. Small and maskable, but loses the page's look.
- **B, chosen: the client page as HTML**, images allowed, shown whole in a sandboxed frame. Looks as the client should see it; it can't be masked, so a viewer sees it only when it touches nothing hidden.
- C. A's text plus the page's diagrams as cleaned SVG. SVG text can't be masked reliably, and cleaning SVG needs a dependency.

**How the HTML travels** (the owner picked "apart"): measured on the owner's machine on 2026-12-23 (counts only), a full export is 26.7 MB for 434 runs and 676 sessions; a published summary page with inline SVG is about 11 KB; an embedded screenshot is 200 to 500 KB. Inline in `--json`, about 600 summaries with screenshots could add hundreds of MB to a full export. So `--json` carries a small reference per summary and the pages come from a separate reporter call, fetched once per page by content hash. (Rejected: inline with no screenshots allowed; simpler, but the workflow's summaries embed screenshots by rule.)

**How a page opens** (the owner picked the first): its own page inside edward, the frame filling the window below a short header. Rejected: a new tab with the page alone (a viewer leaves edward), and an inline frame of fixed height on the change and run pages (a scroll region inside the page's scroll; a scriptless frame can't be measured to fit its content).

## What the workflow must supply

Written to stand alone, for the workflow's design session (branch slug `summaries-always-recorded`). Field and option names are the workflow's to choose; edward's schema follows what the reporter ships. Everything here is nullable or absent on older data.

1. **A run's summary reference, on the run's entry in `--json`.** A field (asked as `summary`) on each Small and Full run entry, `null` when the run has no summary yet:
   - `link`: the private artifact's URL (string).
   - `hash`: the SHA-256 of the client page's UTF-8 bytes, 64 lower-case hex characters (string). Edward reads anything else as no reference. It is the page's identity: a rewritten summary has a new hash.
   - `bytes`: the client page's size in bytes (integer).
   - `written_at`: when the summary was written, ISO 8601, with a zone (string).
   A run's entry is the one keyed `date|project|branch`, as today. Plan records carry none.
2. **The change summaries, as a top-level list in `--json`.** A key (asked as `change_summaries`) holding one entry per change that has a summary: `spec` (`{project, path}`, as on records: the spec's own project, the main checkout, and its path under that project's root), plus `link`, `hash`, `bytes` and `written_at` as above. A change is one spec. The list is whole on every export, incremental ones included (it is small: about 200 bytes an entry), so edward reads the latest export's list and needs no removal rule. With no change summary, the list is empty; an older reporter omits the key.
3. **Incremental exports see a new summary.** When a run's summary is written or rewritten, that run counts as changed for `--changed-since`, so its entry, with its new `summary`, is in the next incremental export.
4. **The pages, from a separate reporter call.** A mode (asked as `--summary-pages <hash> [<hash> …]`) that prints one JSON object, `{"pages": {"<hash>": "<html>", …}}`, holding each asked hash the workflow knows, and leaving out the ones it doesn't. It writes nothing and touches no cursor. Edward calls it only with hashes it doesn't hold, a few at a time.
5. **What a page is: the client copy.** The HTML a viewer may read:
   - The artifact's client sections only, **without "Resume here"** (it holds absolute paths, branch and session names for the owner's next session). The private artifact keeps it.
   - Self-contained: every image, font and style inline (`data:` URIs, `<style>`), no external URL loaded, no script needed to read it (scripts never run in edward).
   - No absolute path anywhere in it: under a scope edward holds back a page that names the owner's home folder.
   - Every link opens in a new tab (`target="_blank"`, `rel="noopener"`): edward draws the page in a frame and doesn't rewrite it, so a link without it loads inside the frame, where most sites refuse to draw.
   - UTF-8, one complete document. At most 4 MB; edward fetches nothing larger (the reference's `bytes` says so up front).
6. **Where the pages are kept is the workflow's call**, as long as mode 4 can print them by hash after the artifact's own text has changed or gone.

Requests 1 to 5 are one change in the workflow. Edward's plan builds on invented fixtures and needs the merged reporter only for `check:real`'s line and the first real import.

## The design

### Import (local mode)

- `report.ts`: the run schema gains `summary` (`SummaryRefSchema.nullish()`: `link`, `hash`, `bytes`, `written_at`, each `.nullish()` except `hash`, which a reference can't work without), and the export gains `change_summaries` (`.nullish()`, entries with `spec` and the reference). A malformed entry of `change_summaries` is dropped, as `StepSchema` reads an unknown step, never failing the import.
- `change_summaries` is stored with the import (a new `imports` column, as `categories` is), and read from the last good import.
- After `importOnce` stores an export, it lists the hashes that the stored units' latest versions and the last good import's `change_summaries` name, whose `bytes` is at most 4 MB and which `summary_pages` doesn't hold, and runs the page command with them, at most 20 hashes a call. Each returned page is stored only when its SHA-256 matches its hash; a page that doesn't match, or a hash left out, is stored nowhere and is asked again at the next import. A failing call is logged as `summary pages: <error>`, its error text by the existing rule (the command, the exit, stderr's last line, never stdout), never fails the import already stored, and doesn't stop the calls after it.
- The page command is the reporter command with the mode's arguments appended. A config may name its own page command (dev:fixtures names `['sh', '-c', 'cat "$0"', <pages fixture>]`, which prints every fixture page and ignores the hashes; the hash check keeps only those asked).

### Import (hosted mode)

- `POST /api/collect` is unchanged (it still answers 204), so a collector that hasn't been updated keeps working against a newer server (Claude's call on the builder check). After a 204, the collector asks `GET /api/collect/pages/missing` (bearer token) for the hashes the account lacks (`{ "pages": [<hash>…] }`, computed as above, with no cap: a hash is 64 characters); an older server answers it 404, which the collector reads as none.
- The collector, when that list isn't empty, runs the page command with them, 20 at a time (only strings that are hashes ever reach its command line), and posts each page in a request of its own, gzipped, to `POST /api/collect/pages`, going on after a failed one (bearer token, as every `/api/collect*`). The route stores each page whose hash matches and which a stored unit or the last good import names, and answers 204. Body limits are the collect endpoint's.
- The collector logs only a step and a status, as today; it never logs a page or a hash.

### Storage

- A new table, `summary_pages`: `hash` (text, primary key), `html` (text), `text` (the page's test text, below, kept so a scoped list never reads and strips megabytes of HTML per request; the plan review's amendment), `bytes` (integer), `stored_at` (`timestamp_ms`). It is a **stored fact**: nothing in `unit_versions` can rebuild it, so a migration that drops or recreates it carries its rows over, and it joins the stored-facts convention line.
- A unit's reference is part of its raw version (`unit_versions.raw`, `units.merged`), so it is derived and survives `rebuildDerived`. `mergeKnown` replaces the stored `summary` whole when a version's isn't null (as its `COUNT_MAPS` are replaced, so a rewritten summary's fields never mix with the old one's), and a later version whose `summary` is null keeps the stored reference.
- A page that no stored unit's reference and no entry of the last good import's `change_summaries` names is deleted at import, in `importReport`'s transaction, so storage holds one page per summary and a change summary the workflow withdraws stops being stored. A run's reference outlives an export that sends none (`mergeKnown`), so a run's page goes only when its summary is rewritten. A hash named again later is fetched again.

### Who sees what

- **The artifact link** shows only with no scope: never in showing mode and never while viewing another account (a viewer always has a scope). A response under a scope carries no `link`.
- **The page** shows with no scope whenever it's stored. Under a scope a summary whose page isn't stored reads as none (so its arrival and a later hold-back change nothing a viewer sees), and a stored one shows only when all of these hold, through one function in `views/scope.ts` (`summaryShown`):
  - every project root the unit touches is shown: a run's root; a change's every unit's root, hidden ones included;
  - the page's text holds none of the scope's hidden names (the owner's ruling on the builder check, 2026-12-23): the page's HTML with every real `data:` URI removed (amended from the Task 2 review: `data:`, a mime type and `;` or `,`, only where markup loads it, as the value of a tag's `src` or `href`, `xlink:href` included, or inside `url(` in a `style` attribute or a `<style>` block; the images are opaque to the test, and `data:` anywhere else, in prose, another attribute or a CSS string, is not), tested both as written and as a reader sees it (tags removed, entities decoded, whitespace collapsed: the plan review showed `Offline&nbsp;sync`, `R&amp;D` and `<b>lantern</b>-notes` passing the raw test; amended from the implementation: read three times, with the tags kept, so a name in an attribute, `alt="R&amp;D"`, is held back (and again with percent escapes decoded and `+` read as a space, for a link's `%2FUsers%2F…` or `Offline+sync`), with each tag removed to nothing and with each tag read as a space, so `Offline<br>sync` is held back too; the text as written is tested as well, for a name that itself holds two spaces; a tag being `<` followed by a letter, `/`, `!` or `?`, up to the next `>` or the end, so the text after a bare `<` is read), with no path trimming (`maskText` is not used: its `trimPaths` cuts every `</a></p>`, so nothing would ever pass), matched against the scope's `hidden` (projects' folder names), `goals`, `accounts` and session IDs (`SESSION_IDS`), by whole word and in any case, as `asWords` matches, a whole-word shown folder name (`kept`) excepted as `maskText` excepts it. The scope's `branches` are **not** tested: a page saying "merged into main" shows even when a hidden project has a `main`. A match inside markup or an attribute counts; a page held back wrongly is the safe side.
  - the page's text (as above) doesn't hold the owner's home folder, in any case: from each stored root, the prefix ending in its first `/Users/<name>` or `/home/<name>`, wherever that sits (`/var/home/<name>`, `/mnt/c/Users/<name>`), else the root's first two segments (Claude's call, since a hosted server has no home of the owner's; amended from the final review, which found only roots starting with `/Users` or `/home` covered), so a leftover "Resume here" or a quoted path holds the page back.
  Otherwise the summary is **held back**: under that scope the unit reads exactly as one with no summary (`summary` null, the page route a 404), so a viewer can't tell a held-back summary from none (the owner's ruling in the grilling). The owner sees which are held back by turning showing mode off, and `check:real` counts them.
- A screenshot can show a hidden name as pixels; no test can see that. The design relies on the workflow's rule that a summary shows only its own project's screens, and the owner accepted it (2026-12-23).
- The `leaks` check covers the summary routes like every view: each view test runs `leaks` over the summary facts as usual, and over the page route's HTML with the page test's own rule (`data:` URIs removed, whole words, `leaks`' existing `words` option, the scope's forbidden strings without its branches, plus the home folder), so a shown page passes by construction. `check:real`'s showing check fetches each listed change's and run's summary facts, and their pages under that same rule.

### Routes

- `GET /api/summaries/change/:key` and `GET /api/summaries/run/:key`: the summary's facts, `{ of: 'change' | 'run', title, summary }`, `title` the change's title (`changeTitle`) or the run's name, `summary` null when the unit has none or its summary is held back, else `{ arrived, writtenAt, link }` (`arrived` false while its page isn't stored, only with no scope; `link` null under a scope). A change key Work doesn't list under the scope, or a run the scope hides, is a 404, as their pages are.
- `GET /api/summaries/change/:key/page` and `…/run/:key/page`: the page's HTML, only when the facts route gives a `summary` that has `arrived`, else a 404 with no body. Headers: `Content-Type: text/html; charset=utf-8`, `Content-Security-Policy: sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; frame-ancestors 'self'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: private, no-cache`. The CSP's `sandbox` puts the page in an opaque origin with no script, so even opened by itself it reads no cookie and runs nothing; its two flags let a link the reader clicks open a normal new tab (the owner's ruling in the grilling), and with scripts off a page opens nothing by itself.
- A change's summary is its spec's entry in `change_summaries`, matched by `changeKey` over the entry's `spec`; a change with no spec and exactly one run uses that run's summary (kept in the grilling: for a Small run the run is the change), its link opening the run's summary page, under the same every-root rule as any change's summary; a change with no spec and several runs has none.
- Both are added in `registerRoutes`, one block, behind the existing middleware (so hosted mode's session and Host rules apply to the frame's request too).
- The change, run, Work and Runs responses gain each listed unit's summary facts as above (`summary`, null without one), for the links.

### Screens

#### The summary page, `/work/changes/$key/summary` and `/runs/$key/summary` (new)

The question: what did this change (this run) achieve, as the client reads it?

- A back link to the change's page (its title) or the run's page (`runName`), the page title "Summary", and facts as `Pairs inline="over" backdrop`: **Summary of** ("This change, every run" or "This run"), **Written** (`Time`; no mark says a summary is older than its unit's last activity, the owner's ruling: the workflow rewrites it), and **Artifact** ("Open in Claude" with lucide `SquareArrowOutUpRight`, only when the response carries `link`).
- Below them a `glass` box with no padding holding an `iframe` (`sandbox="allow-popups allow-popups-to-escape-sandbox"`, `src` the page route, `title` "Summary of <title>"), as wide as the column and as tall as the window below the header (`calc(100dvh - 15rem)`, at least `28rem`), scrolling inside, and reloaded when an import lands a rewritten summary. Motion's page copies leave the frame out. Captured: `change-summary-1440-dark.jpg`, `change-summary-375-dark.jpg`, `change-summary-1440-light.jpg`, `run-summary-*`, and `change-summary-viewer-1440-dark.jpg` (no Artifact fact).
- Tab title through `PageTitle`: "Summary - edward".
- States, each through `State` in place of the frame: loading "Loading the summary…"; not arrived "The summary hasn't arrived yet. It comes with the next import."; none "This change has no summary." (or run); unknown key, as the change and run pages' not-found; error "Couldn't load the summary.".
- Widths: at 1440 as captured; at 768 and 375 the facts wrap and the frame keeps the column's width (captured at 375).

#### The change's page (adapted)

- A **Summary** fact after Other projects (or Project): "Read the summary", a link to its summary page; left out when the response's `summary` is null. Captured: `change-1440-dark.jpg`, `change-375-dark.jpg`.

#### The run's page (adapted)

- The same **Summary** fact after Session, linking to `/runs/$key/summary`. Captured: `run-1440-dark.jpg`, `run-375-dark.jpg`.

#### Work: goal sections and the Runs view (adapted)

- `ChangesTable`'s opened row gains a **Summary** fact after Not estimated: the same link, or left out. Captured: `work-opened-1440-dark.jpg`, `work-opened-375-dark.jpg`.
- The Runs view's opened row gains the same fact for a run, beside `CHANGE_FACTS` (no capture: a fact in an opened row, no layout change).
- No summary at the goal level: the workflow writes none.

The explanatory text kept, by `DESIGN.md`'s test: the not-arrived line (necessary: the page exists but edward lacks it, and says when it comes). Nothing explains the frame.

### Screens to check

`/work/changes/<fixture change key>/summary`, `/runs/<fixture run key>/summary`, `/work/changes/<fixture change key>`, `/runs/<fixture run key>`, `/work`.

### Components

| Component | Where | Status |
|---|---|---|
| `SummaryPage` | `work/SummaryPage.tsx` | New: no page frames other content. |
| `SummaryLink` | `components/SummaryLink.tsx` | New: the Summary fact's value (the link, or nothing), shared by the four places, as `ChangeLink` is. |
| `ChangePage`, `RunPage`, `ChangesTable`, `RunsTable` | existing | Adapted: one fact each. |
| `PageTitle`, `Pairs`, `State`, `Time`, `LINK` | existing | Existing. |

### Fixtures

- `report-work.json` gains invented summary references on two runs and one change summary; one run's reference names a hash no fixture page has (the not-arrived state).
- A new `packages/shared/fixtures/summary-pages.json` holds the invented pages (`{"pages": {…}}`), each hash the true SHA-256 of its page: a change summary and a run summary, written in the summary skills' sections, about the fixture's invented projects, with an inline SVG diagram and no external URL.
- A showing-mode fixture case: a change touching a hidden project (held back), a shown run whose page names a hidden project's folder name (held back by the text test), a shown run whose page holds an absolute path under the fixture's invented home folder (held back), and a shown run whose page names a hidden project's branch and holds a `data:` image (shown).

### `check:real`

One line, counts only: `summaries: N references, M pages stored, K missing`, and with any page over 4 MB, `L too large`. Its showing check adds, counts only, how many summaries its scope holds back.

## Left to the builder

- The exact field names in `report.ts`, as the reporter ships them.
- How `importOnce` and the collector batch the page calls, within the limits above.
- The `## Code conventions` lines this design settles: where pages are stored and fetched (`summary_pages` a stored fact; pages only through the page command and `/api/collect/pages`), who sees a page (`summaryShown`, the link only with no scope), the page route's headers, and that a summary page is drawn only inside a sandboxed frame.

## Settled in the owner's grilling (2026-12-23)

- No staleness mark: a summary shows only when it was written.
- Under a scope, a page that holds the owner's home folder is held back.
- A change summary is held back when any unit of the change ran in a hidden project, whatever its text says: the text test catches names, the root rule catches content.
- Links in a page open in a new tab; scripts stay off.
- A page nothing names any more is deleted at import.
- A change with no spec and one run shows that run's summary.
- A held-back summary reads as no summary: no "Not shared" anywhere.

Still Claude's calls: the home folder read from the stored roots; `/api/collect` unchanged with a separate route for the missing hashes; the 4 MB limit and the batch sizes; the Runs view's Summary fact, which has no capture.
