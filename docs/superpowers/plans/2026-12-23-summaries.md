# Summaries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Edward collects the workflow's run and change summaries from the reporter and shows each as a page of its own, reached from Work, the change's page and the run's page, to the owner and to viewers of shown projects.

**Architecture:** The export carries a small reference per summary (on a run's entry, and a whole `change_summaries` list); the pages themselves come from a separate reporter call, by content hash, into a new stored table. Pure view functions decide who sees a summary (`views/summaries.ts`, `summaryShown` in `views/scope.ts`); a page is served as HTML under a sandboxing CSP and drawn only in a sandboxed `iframe`.

**Tech Stack:** as the repo's: zod, Drizzle over SQLite, Hono, React with TanStack Router and Query, Vitest, Storybook, Playwright. No dependency is added.

**Spec:** `docs/superpowers/specs/2026-12-23-summaries-design.md`. Mockups: `docs/design/2026-12-23-summaries/`.

## Global Constraints

- Every new reporter field is nullable: an export without them imports as before and every unit reads as having no summary.
- A page is at most `4 * 1024 * 1024` bytes (`SUMMARY_MAX_BYTES`); page calls ask at most 20 hashes each; the collector posts one page per request.
- A hash is `/^[0-9a-f]{64}$/` (`SUMMARY_HASH`) everywhere it is read: in the schema, in `summaryRefs` (the stored raw JSON is not the parsed one) and in the collector before it reaches a command line. Anything else is no reference.
- A page is stored only when its SHA-256 (lower-case hex of its UTF-8 bytes) equals the hash it was asked by.
- A failing page fetch never fails or undoes an import, and its error text never quotes stdout or a page.
- Under a scope: no `link`, and a summary that is held back **or whose page isn't stored** is indistinguishable from none (`summary: null`, the page route a 404); `arrived: false` exists only with no scope.
- The page route's headers, exactly: `Content-Type: text/html; charset=utf-8`, `Content-Security-Policy: sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; frame-ancestors 'self'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: private, no-cache`.
- The frame: `sandbox="allow-popups allow-popups-to-escape-sandbox"`. Nothing else in the web app renders reporter HTML.
- Fixtures hold invented summaries only, about the fixtures' invented projects.
- The repo's rules hold: TDD, relative imports with `.ts`, erasable-only TypeScript, migrations only through `pnpm --filter @cwd/server db:generate`, tests read fixtures through `packages/shared/test/fixture.ts`, each database test in a fresh temp folder.
- Run one test file with `pnpm exec vitest run <path>` from the repo root; typecheck with `pnpm typecheck`.

## Review Focus

1. The page command returns something other than `{"pages": {hash: string}}` (not an object, a number for a page, a page whose hash doesn't match, a page over 4 MB): nothing of it is stored, the import stays good. (Task 2, Task 3)
2. A run's `summary` or a `change_summaries` entry that is malformed (no `hash`, a number): the import succeeds and that unit has no summary. (Task 1)
3. A hidden name sits only inside a real `data:` URI: the page shows; the same name in an attribute, in another case, split by a tag (`<b>lantern</b>-notes`), by a line break or `&nbsp;`, written with entities (`R&amp;D`, `&#x2F;Users&#x2F;…`) or after the word `data:` in prose: held back; inside a longer word or as part of a shown folder name: shows. (Tasks 2 and 5)
4. An older server answers 404 to the missing-pages route, a page POST fails, or the server lists something that isn't a hash: `collectOnce` still resolves the export's time, goes on to the next page, and no such string reaches the reporter's command. (Task 4)
5. A summary reference whose page hasn't arrived: with no scope the facts say `arrived: false` and the page route is a 404; under a scope the summary is null, so its later arrival and hold-back change nothing a viewer sees. (Task 5)

## File structure

| File | Responsibility |
|---|---|
| `packages/shared/src/report.ts` | `SummaryRefSchema`, a run's `summary`, the export's `change_summaries` |
| `packages/shared/src/api/summaries.ts` (new) | `SummaryFacts`, `SummaryResponse` |
| `packages/server/src/db/schema.ts` | `summary_pages` table, `imports.change_summaries` |
| `packages/server/src/db/summaries.ts` (new) | the only reader and writer of `summary_pages`: save, missing, prune, store |
| `packages/server/src/reporter.ts`, `config.ts` | `fetchPages`, the page command |
| `packages/server/src/collector.ts`, `routes.ts` | hosted page transfer; the summary routes |
| `packages/server/src/views/scope.ts` | `Scope.homes`, `summaryShown` |
| `packages/server/src/views/summaries.ts` (new) | a unit's summary as a view shows it; `summaryView` |
| `packages/web/src/work/SummaryPage.tsx`, `components/SummaryLink.tsx` (new) | the page and the link |

---

### Task 1: The references in the schema, the merge and the import

**Files:**
- Modify: `packages/shared/src/report.ts`, `packages/server/src/db/schema.ts`, `packages/server/src/db/merge.ts`, `packages/server/src/db/import.ts`, `packages/server/src/db/read.ts`
- Create: a migration under `packages/server/drizzle/` (generated)
- Test: `packages/shared/test/load.test.ts`, `packages/server/test/merge.test.ts`, `packages/server/test/import.test.ts`

**Interfaces:**
- Produces: `export const SUMMARY_HASH = /^[0-9a-f]{64}$/` in `report.ts`; `SummaryRefSchema` and `type SummaryRef = { link?: string | null; hash: string; bytes?: number | null; written_at?: string | null }`; `RunEntry['summary']: SummaryRef | null | undefined`; `Report['change_summaries']: ({ spec: SpecRef } & SummaryRef)[] | null | undefined`, exported type `ChangeSummary`; table `summaryPages` (`hash` text primary key, `html` text not null, `text` text not null, `bytes` integer not null, `storedAt` `timestamp_ms` as `stored_at`); `imports.changeSummaries` (JSON text, `change_summaries`); `lastGoodImport(db).changeSummaries: ChangeSummary[] | null`.

- [ ] **Step 1: Failing tests.** In `load.test.ts` (hashes there are 64 hex characters, written `A`, `B` below): a run with `summary: { link, hash, bytes, written_at }` loads with it; a run with `summary: { link: 'x' }` (no hash), `summary: { hash: 5 }`, `summary: { hash: '--cache' }` or `summary: 3` loads with `summary` null and the report still `ok`; `change_summaries: [{ spec, hash: A }, { hash: B }, { spec, hash: 'short' }, 7]` loads as the first entry only; a report without either key loads. In `merge.test.ts`: `mergeKnown({ summary: { hash: 'a', link: 'old', bytes: 1 } }, { summary: { hash: 'b' } })` gives `summary` exactly `{ hash: 'b' }`; with `{ summary: null }` next, the stored one stays. In `import.test.ts`: after `importReport` of a report with `change_summaries`, `lastGoodImport(db).changeSummaries` equals it; with none, null.
- [ ] **Step 2: Run them; they fail** (unknown key stripped, no column).
- [ ] **Step 3: Implement.** `SummaryRefSchema` beside `SpecRefSchema`: `hash: z.string().regex(SUMMARY_HASH)`, the rest `.nullish()`. On `RunEntrySchema`: `summary: SummaryRefSchema.nullish().catch(null)`. On `ReportSchema`: `change_summaries` an array whose entries that fail to parse are dropped (preprocess the array, as `StepSchema` reads an unknown step in place), `.nullish()`. `merge.ts`: add `summary: true` to `COUNT_MAPS` (and say so in its comment). `schema.ts`: the table and the column. `import.ts`: store `report.change_summaries ?? null`. `read.ts`: `lastGoodImport` returns it. Then `pnpm --filter @cwd/server db:generate`; commit the generated migration unedited.
- [ ] **Step 4: Run the three test files and `pnpm typecheck`; all pass.**
- [ ] **Step 5: Commit** `feat: the export's summary references are read, merged and stored`.

### Task 2: The page store

**Files:**
- Create: `packages/server/src/db/summaries.ts`
- Modify: `packages/server/src/db/import.ts`, `packages/server/src/db/read.ts` (`lastGoodImport` accepts `Db | Tx`)
- Test: `packages/server/test/summaries.test.ts` (new)

**Interfaces:**
- Consumes: Task 1's table, `SummaryRef`, `ChangeSummary`, `lastGoodImport`.
- Produces, all in `db/summaries.ts`:
  - `export const SUMMARY_MAX_BYTES = 4 * 1024 * 1024`
  - `export function pageText(html: string): string` — the HTML with every real `data:` URI removed: `data:`, a mime type and `;` or `,`, right after a quote, `=` or `(` (`/(?<=["'=(]\s*)data:[\w.+-]+\/[\w.+-]+[;,][^"'\s)>]*/gi`), so `data:` in prose stays.
  - `export function summaryRefs(db: Db | Tx): SummaryRef[]` — every reference a stored run's merged `summary` holds whose `hash` is a string matching `SUMMARY_HASH` (the merged JSON is raw, so a malformed one is still there), then the last good import's `change_summaries`.
  - `export function missingHashes(db: Db): string[]` — the distinct hashes of `summaryRefs` not in `summary_pages` whose `bytes` is null or at most `SUMMARY_MAX_BYTES`.
  - `export function savePages(db: Db, pages: unknown, at: Date): number` — `pages` is the page command's parsed output; stores each entry of its `pages` object that is a string, is in `missingHashes`, is at most `SUMMARY_MAX_BYTES` UTF-8 bytes and whose SHA-256 is its key, with its `pageText`; returns how many it stored; never throws on a malformed value.
  - `export function prunePages(tx: Db | Tx): void` — deletes every page whose hash isn't in `summaryRefs(tx)`; `summaryRefs` and `lastGoodImport` accept the transaction, as `setCursor` does.
  - `export type SummaryStore = { changes: ChangeSummary[]; stored: Set<string>; text: (hash: string) => string }` and `export function summaryStore(db: Db): SummaryStore` — the last good import's change summaries (`[]` for none), the stored pages' hashes, and `text`, which reads one page's `text` column when called (`''` for an unknown hash), so no page text is loaded with no scope. The `text` column stays, though the spec's table lists four columns (the planner's call, declining the simplifier's cut): without it a scoped Work list would read and strip every shown summary's HTML, up to megabytes, on each request. If `pageText`'s rule ever changes, a migration recomputes the column.
  - `export function summaryPage(db: Db, hash: string): string | null` — a stored page's `html`.

- [ ] **Step 1: Failing tests,** on a fresh database with one imported report whose run has `summary: { hash: H1, bytes: 10 }`, whose `change_summaries` names `H2`, and a second run with `{ hash: H3, bytes: SUMMARY_MAX_BYTES + 1 }`, where `H1` and `H2` are the true SHA-256 of two short HTML strings: `missingHashes` is `[H1, H2]`; `savePages(db, { pages: { [H1]: html1, [H2]: 'tampered', other: html1, [H3]: 5 } }, at)` returns 1 and then `missingHashes` is `[H2]`; `savePages(db, 'nonsense', at)`, `savePages(db, { pages: [] }, at)`, `savePages(db, { pages: 5 }, at)` and `savePages(db, null, at)` return 0; `summaryPage(db, H1)` is `html1`; `summaryStore(db).stored` is `{H1}` and its `text(H1)` is `pageText(html1)`; `pageText('<img src="data:image/png;base64,AAA/lantern/BBB"> lantern')` is `'<img src=""> lantern'` and `pageText('<td>data:lantern-notes</td> metadata:x')` is unchanged; a third run whose raw `summary` is `{ hash: 5 }` adds nothing to `summaryRefs` or `missingHashes`; after a second `importReport` whose run's `summary` is `{ hash: H4 }` and with no `change_summaries`, pages `H1` and `H2` (saved first) are gone.
- [ ] **Step 2: Run; fails (no module).**
- [ ] **Step 3: Implement `db/summaries.ts`,** and call `prunePages(tx)` at the end of `importReport`'s transaction, after the `imports` row is inserted, so it sees the new list. Read a run's reference with SQLite's `json_extract(merged, '$.summary.hash')` rather than parsing every unit.
- [ ] **Step 4: Run `summaries.test.ts` and `import.test.ts`; pass.**
- [ ] **Step 5: Commit** `feat: summary pages are stored by hash and pruned at import`.

### Task 3: Local page fetch and the fixtures

**Files:**
- Modify: `packages/server/src/config.ts`, `packages/server/src/reporter.ts`, `packages/server/src/dev-fixtures.ts`, `packages/shared/fixtures/report-work.json`
- Create: `packages/shared/fixtures/summary-pages.json`
- Test: `packages/server/test/reporter.test.ts`, `packages/server/test/config.test.ts`

**Interfaces:**
- Consumes: `missingHashes`, `savePages`, `runReporter`.
- Produces: `Config['pagesCommand']: string[] | null` (default null, read from the config file like `reporterCommand`; the `Config` literals in `collector.test.ts` and `triggers.test.ts` gain it); `export function pagesCommand(config: Config, hashes: string[]): string[]` — `config.pagesCommand ?? [...config.reporterCommand, '--summary-pages']` followed by the hashes; `export async function fetchPages(db: Db, config: Config, now: () => Date): Promise<{ stored: number; failed: string | null }>` — reads `missingHashes` once and asks for them 20 at a time through `runReporter` and `savePages`, going on after a failed call; `failed` is the last failed call's error text (the reporter's, never stdout), null when none; it never throws for a failed call. `importOnce` calls it after `importJson` returns true and, with a `failed`, logs `summary pages: <failed>` with `console.error` and nothing else (the import stays good, no `recordImportFailure`).
- Fixture facts later tasks rely on: in `report-work.json`, the run `feature/webhooks` (2026-11-12) has a `summary` whose page is in `summary-pages.json`; one Small run with no spec (a change of its own) has a `summary` naming a hash **no** page has (64 hex zeros, `bytes` 2000), so it covers both the not-arrived state and the one-run fallback; `change_summaries` has one entry, for the spec `docs/superpowers/specs/2026-11-11-webhooks-design.md` of `/Users/example/Work/tidepool-api`. Every `link` is `https://claude.ai/artifact/` plus an invented id; every `written_at` is before the fixture's `now`.

- [ ] **Step 1: Write the pages fixture.** Two invented pages (the webhooks change's and its run's) in the summary skills' sections (Where it stands, What was done, Open issues, Next steps; the change's adds a line on what the design decided), each a complete self-contained HTML document with one inline SVG diagram, one link with `target="_blank" rel="noopener"`, no script, no external URL, no absolute path, and naming only its own project (`tidepool-api`'s must not hold the words `lantern`, `lantern-notes` or any other fixture folder, branch or goal name). `docs/design/2026-12-23-summaries/`'s captures show the change's page; reuse its text. Each page stays under 30 000 bytes. Compute each key with `shasum -a 256`.
- [ ] **Step 2: Failing tests.** In `reporter.test.ts`: `pagesCommand` with and without `config.pagesCommand`; `importOnce` over `report-work.json` with `pagesCommand: ['sh', '-c', 'cat "$0"', fixturePath('summary-pages')]` leaves `missingHashes(db)` equal to the one all-zero hash; with `pagesCommand: ['sh', '-c', 'echo nope; exit 3']` the last import is still `ok` and no page is stored In `config.test.ts`: the defaults' expected object gains `pagesCommand: null`.
- [ ] **Step 3: Run; fail.**
- [ ] **Step 4: Implement,** add the references to `report-work.json`, and give dev:fixtures' config the `cat` page command above.
- [ ] **Step 5: Run the two files, `pnpm typecheck`, and the whole server suite (`pnpm exec vitest run packages/server packages/shared`), since `report-work.json` feeds many tests; pass.**
- [ ] **Step 6: Commit** `feat: the local import fetches the summary pages it lacks`.

### Task 4: Hosted page transfer

**Files:**
- Modify: `packages/server/src/routes.ts` (the `if (hosted)` collect block), `packages/server/src/collector.ts`
- Test: `packages/server/test/hosted-collect.test.ts`, `packages/server/test/collector.test.ts`

**Interfaces:**
- Consumes: `missingHashes`, `savePages`, `pagesCommand`, `runReporter`.
- Produces: `GET /api/collect/pages/missing` → `{ pages: string[] }` (all of `missingHashes`, no cap); `POST /api/collect/pages`, a gzipped JSON body read exactly as `/api/collect` reads its own (same limits, 413 and 400 the same, but no `recordImportFailure`), → `savePages`, then 204; any other method on it → `postOnly`. `POST /api/collect` is unchanged. In `collectOnce`, after the export's 204: GET the missing list (anything but a 200 with a `pages` array reads as none; entries that aren't strings matching `SUMMARY_HASH` are dropped before anything else), then for each 20 hashes run `pagesCommand` through `runReporter` and POST **each returned page in a request of its own** (`{ pages: { [hash]: html } }`, gzipped; a page over `SUMMARY_MAX_BYTES` is not posted), so no request can pass the endpoint's limits; a failed reporter call or POST is logged and the loop goes on. `collectOnce` resolves `at` whatever happens after the 204. `send`'s log steps are named `missing` and `pages`.

- [ ] **Step 1: Failing tests.** `hosted-collect.test.ts`: after collecting `report-work.json`, the missing route lists the fixture's hashes (the all-zero one included); posting the gzipped `summary-pages.json` answers 204 and the list is then the all-zero hash alone; a body that isn't gzip answers 400; a GET on `/api/collect/pages` answers 405; both routes answer 401 without a token. `collector.test.ts` (its stubbed `fetch`): the stub answering 404 to the missing route, `collectOnce` resolves `at` and posts no pages; answering 25 hashes (its page command a `cat` of a file holding three of them), it runs the page command twice and posts each returned page alone; answering `{ pages: ['--cache', 5, h1] }`, the command line it runs holds `h1` and neither other value; the first page POST answering 413, it still posts the next and resolves `at`; no logged line holds a hash. Its first test's exact request count is updated for the missing-list GET.
- [ ] **Step 2: Run; fail.**
- [ ] **Step 3: Implement.** Share the gzipped-body read between the two POST routes as one local function in the block rather than copying it.
- [ ] **Step 4: Run both files; pass.**
- [ ] **Step 5: Commit** `feat: the collector sends the summary pages the server lacks`.

### Task 5: Who sees a summary, and the summary routes

**Files:**
- Modify: `packages/server/src/views/scope.ts`, `packages/server/src/views/work.ts` (export `changeTitle`), `packages/server/src/routes.ts`, `packages/shared/src/index.ts` (or wherever `api/*` types are re-exported)
- Modify (test): `packages/server/test/hosted-viewers.test.ts` (its `PAGES` gain the summary facts and page routes)
- Create: `packages/shared/src/api/summaries.ts`, `packages/server/src/views/summaries.ts`
- Test: `packages/server/test/showing.test.ts`, `packages/server/test/summaries-view.test.ts` (new)

**Interfaces:**
- Consumes: `SummaryStore`, `summaryPage`, `levels` and `Change` from `views/work.ts` (export `changeTitle` there), `changeKey`, `rootOf`, `showSession`, `runName`'s server twin for a run's name (its `headline`, else its branch; use what `runPageView` already puts in its response).
- Produces:
  - `packages/shared/src/api/summaries.ts`: `export type SummaryFacts = { of: 'change' | 'run'; key: string; arrived: boolean; writtenAt: string | null; link: string | null }` and `export type SummaryResponse = { of: 'change' | 'run'; title: string; summary: SummaryFacts | null }`.
  - `Scope` gains `homes: string[]`, filled by `scopeOf`: the distinct `/Users/<name>` or `/home/<name>` prefixes (`/^\/(?:Users|home)\/[^/]+/`) of every stored root, runs' and sessions'.
  - `export function summaryShown(scope: Scope | null, text: string): boolean` in `scope.ts`: true with no scope; else true only when all three hold, through the existing `leaks`, with no new matcher: `leaks(text, [...scope.hidden, ...scope.goals, ...scope.accounts], scope.kept, true)` is empty (whole words, any case, a hit inside a kept string skipped); `leaks(text, scope.homes, [])` is empty (anywhere, any case); `SESSION_ID` (not the global `SESSION_IDS`, which keeps `lastIndex`) doesn't match. The three are run over `text` **and** over `readable(text)`, and either's hit holds the page back. `scope.branches` are not tested and `trimPaths` is not applied.
  - `export function readable(text: string): string` in `scope.ts`, the text as a reader sees it, near enough for the test: tags removed (`/<[^>]*>/g` to nothing, so `<b>lantern</b>-notes` joins), then numeric entities (`&#39;`, `&#x2F;`) and `&amp; &lt; &gt; &quot; &apos; &nbsp;` decoded, then every run of whitespace (the no-break space included) made one space. Other named entities stay as written: the workflow's pages are UTF-8.
  - `views/summaries.ts`:
    - `export function runSummary(run: StoredUnit<RunEntry>, store: SummaryStore, scope: Scope | null): (SummaryFacts & { hash: string }) | null` — null with no `summary`; with a scope, null unless `showSession(scope, rootOf(run))`, the page is stored, and `summaryShown(scope, its text)`; `of: 'run'`, `key` the run's key, `arrived` whether `store.stored` has the hash, `link` null under a scope.
    - `export function changeSummary(change: Change, store: SummaryStore, scope: Scope | null): (SummaryFacts & { hash: string }) | null` — the entry of `store.changes` whose `changeKey` over its `spec` is the change's key, with a scope only when every one of `change.roots` passes `showSession`, then stored and the text test as above (`of: 'change'`); for a change with no spec and `runs.length === 1` (the test `runChange` uses), under the same every-root rule, that run's `runSummary`; else null.
    - `export function summaryView(input: { of: 'change' | 'run'; key: string; runs; sessions; store: SummaryStore; scope: Scope | null }): { response: SummaryResponse; hash: string | null } | null` — null (a 404) for an unknown key, a change Work doesn't list under the scope, or a run the scope hides; `title` the change's `changeTitle` or the run's name, masked as those views mask it; `hash` the shown summary's when it has `arrived`, else null; the response's `summary` without `hash`.
  - Routes, one block: `GET /api/summaries/:of/:key` (`of` other than `change` or `run` → 404) → the response; `GET /api/summaries/:of/:key/page` → the stored HTML with the Global Constraints' headers when `hash` isn't null, else `c.body(null, 404)`.

- [ ] **Step 1: Failing tests.** `showing.test.ts`, `summaryShown` with a scope whose `hidden` is `['lantern-notes']`, `kept` `['tidepool-api']`, `goals` `['Offline sync']`, `branches` `['main']`, `homes` `['/Users/example']`: `'merged into main'` true; `'for Lantern-Notes users'` false; `'<p class="lantern-notes">'` false; `'lantern-notesy'` true; `'Offline sync is next'` false; `'see /users/example/Work/x'` false; a text holding a session UUID false; `summaryShown(null, anything)` true; `summaryShown(scope, pageText('<img src="data:image/png;base64,lantern-notes">ok'))` true; and false for each of `'Offline\n   sync'`, `'Offline&nbsp;sync'`, `'<b>lantern</b>-notes'`, `'&#x2F;Users&#x2F;example&#x2F;x'`, `'<td>data:lantern-notes</td>'` (through `pageText`), and, with `accounts: ["Rowan's team"]` and `hidden: ['R&D']` added, `'Rowan&#39;s team'` and `'R&amp;D'`. `scopeOf` over the fixture's units has `homes` `['/Users/example']`. `summaries-view.test.ts`, on `report-work.json` imported with its pages: with no scope, `GET /api/summaries/change/<webhooks key>` gives `of: 'change'`, `arrived: true`, a `link`, and its `/page` answers 200 with each header exactly and the fixture's HTML; the Small run's change gives `of: 'run'`, that run's key and `arrived: false`, and its `/page`, the run's too, is a 404 with an empty body; an unknown key and `/api/summaries/goal/x` are 404s. With showing on and only tidepool-api shown: the webhooks change's summary is null (a unit ran in lantern-notes) and its `/page` a 404, the `feature/webhooks` run's summary has `link: null` and its page a 200. With tidepool-api and lantern-notes both shown (the fixture's third root hidden): the webhooks change's summary is present with `of: 'change'`, `link: null`, `arrived: true`, and its page a 200. Then, through test reports that give units pages under their own true hashes: a shown run whose page names the hidden folder reads null; a change whose every root is shown but whose page names it reads null; a shown run whose page holds `/Users/example/Work/x` reads null; a shown run whose page names a hidden project's branch and holds a `data:` image shows; and a shown run whose page isn't stored reads null under the scope (`arrived: false` only with none). In `hosted-viewers.test.ts`, a viewer gets the summary routes of the viewed account under its scope. `leaks` over every facts response under the scope finds nothing, and over each 200 page, as `leaks({ page: pageText(html) }, forbidden, shown, true)` with `forbidden` the scope's forbidden strings whose kinds aren't only `branch`, plus `scope.homes`, nothing.
- [ ] **Step 2: Run; fail.**
- [ ] **Step 3: Implement.** A `Scope` literal in an existing test gains `homes: []`.
- [ ] **Step 4: Run both files, `showing.test.ts`'s neighbours that build a scope (`pnpm exec vitest run packages/server`), `pnpm typecheck`; pass.**
- [ ] **Step 5: Commit** `feat: a summary's facts and page are served to those who may read it`.

### Task 6: The summary on Work's, the Runs view's, the change's and the run's responses

**Files:**
- Modify: `packages/shared/src/api/work.ts`, `packages/shared/src/api/runs.ts`, `packages/server/src/views/work.ts`, `packages/server/src/views/runs.ts`, `packages/server/src/views/run.ts`, `packages/server/src/routes.ts`
- Test: `packages/server/test/work.test.ts`, `packages/server/test/runs.test.ts`

**Interfaces:**
- Consumes: `runSummary`, `changeSummary`, `SummaryStore`, `summaryStore`, `SummaryFacts`.
- Produces: `ChangeRow['summary']: SummaryFacts | null` (so `ChangeResponse` has it too, and a goal's page's changes); `RunRow['summary']` and `RunPageResponse['summary']: SummaryFacts | null`. `workView`, `changeView`, `goalView` and `runPageView` each take `store: SummaryStore` in their input, and `runsList`, whose arguments are positional, as one more argument; each route passes `summaryStore(c.var.db)`. No response carries a `hash`.

- [ ] **Step 1: Failing tests.** `work.test.ts`: the webhooks change's row in `/api/work` and `/api/work/changes/<key>` has `summary` `{ of: 'change', key, arrived: true, writtenAt, link }`; a change with no summary has null; under the tidepool-only scope it is null, and `leaks` still finds nothing. `runs.test.ts`: `/api/runs/<feature/webhooks key>` and its row in the Runs view (`/api/runs`) have `summary` with `of: 'run'`; a plan record's is null.
- [ ] **Step 2: Run; fail.**
- [ ] **Step 3: Implement,** updating each existing call of those views in tests to pass a store (an empty one, `{ changes: [], stored: new Set(), text: () => '' }`, where the test isn't about summaries).
- [ ] **Step 4: Run `pnpm exec vitest run packages/server` and `pnpm typecheck` (the web package's fixtures in `packages/web/src/test/` need `summary: null` on their change and run rows to typecheck); pass.**
- [ ] **Step 5: Commit** `feat: changes and runs carry their summary's facts`.

### Task 7: The summary page

**Kit:** ui [react-tailwind-shadcn]
**Screens:** /work/changes/93550f5e88ff2028/summary, /runs/2e10cc2ee4d14576/summary

**Files:**
- Create: `packages/web/src/work/SummaryPage.tsx`, `packages/web/src/work/SummaryPage.stories.tsx`, `packages/web/src/test/summaries.ts`
- Modify: `packages/web/src/router.tsx`, `packages/web/src/motion/wash.ts` and its test, `packages/web/e2e/shell.spec.ts` (`PAGES`), `packages/web/e2e/work.screens.ts`

**Interfaces:**
- Consumes: `SummaryResponse` from `@cwd/shared`; `GET /api/summaries/:of/:key` and its `/page`.
- Produces: `export function SummaryPage({ of, unitKey }: { of: 'change' | 'run'; unitKey: string })`; routes `/work/changes/$key/summary` and `/runs/$key/summary`, each keyed by its key as `changeRoute` is.

The page, as `docs/design/2026-12-23-summaries/change-summary-*.jpg` and `run-summary-*.jpg` draw it and the spec's "The summary page" says: a back link (`/work/changes/$key` or `/runs/$key`, its text the response's `title`), `PageTitle` "Summary", `Pairs inline="over" backdrop className="gap-x-10 gap-y-3"` with **Summary of** ("This change, every run" for the prop `of` `'change'`, else "This run"), **Written** (`Time`, left out when `writtenAt` is null) and **Artifact** (only with a `link`: an `a` with `LINK`, `target="_blank"`, `rel="noopener noreferrer"`, text "Open in Claude", lucide `SquareArrowOutUpRight` `aria-hidden`); then a `div` with `glass overflow-hidden p-0` holding the `iframe`: `src` `/api/summaries/${of}/${unitKey}/page` (from the props: the route resolves a one-run change's fallback itself), the Global Constraints' `sandbox`, `title` `Summary of ${title}`, classes `block w-full border-0`, height `calc(100dvh - 15rem)` with a minimum of `28rem` (a layout-only arbitrary value), and React `key` its `writtenAt`, so a rewritten summary landing with an import reloads the frame. States through `State` in the frame's place, the header kept: pending "Loading the summary…"; a 404 "This change isn't in the data any more." (or "run"), with the link to Work the change's page uses; `summary` null "This change has no summary." (or "This run has no summary."); `arrived` false "The summary hasn't arrived yet. It comes with the next import."; any other error `State error` "Couldn't load the summary.".

- [ ] **Step 1: Failing stories with interaction tests** (`mockApi`, fixtures in `src/test/summaries.ts`): Full (the frame has the exact `src`, `sandbox` and `title`; the Artifact link is there), Viewer (`link: null`: no Artifact term), NotArrived, None, Missing (404), Error, Loading: each shows its line and no `iframe`; Rewritten (an `Import` from `src/test/motion.ts` landing a later `writtenAt`): the frame element is a new one. In `motion/`'s test: `wash.ts`'s `copyOf` leaves every `iframe` out of its copy (a cloned frame would load the page again and wash away blank).
- [ ] **Step 2: Run `pnpm exec vitest run packages/web/src/work/SummaryPage.stories.tsx`; fails.**
- [ ] **Step 3: Implement the page and the two routes.**
- [ ] **Step 4: e2e.** Add both addresses to `shell.spec.ts`'s `PAGES`, and make its axe call exclude frames (`.exclude('iframe')`): axe never returns on a page holding a frame sandboxed without scripts (the plan review measured it: hung past 25 s, 0.3 s with the exclusion). Both addresses go in `work.screens.ts`, beside the change's and goal's pages.

  **The kit's own screens check has the same hang** (`check-screens.mjs` runs axe with no exclusion, and this repo can't change the kit). On this task's two screens the session runs it under a shell `timeout 120`, and a hang is that kit's `couldnt_run`, handled as the kit rules' **Not verified** say; `shell.spec.ts` is then the accessibility check for these screens, and the finish says so.
- [ ] **Step 5: Run the stories, `pnpm --filter @cwd/web exec playwright test e2e/shell.spec.ts`, `pnpm test:screens --workers=1 e2e/work.screens.ts` (needs Docker running; it writes the new baselines), `pnpm typecheck`; pass.**
- [ ] **Step 6: Commit** `feat: a summary opens as a page of its own`, baselines included.

### Task 8: The Summary fact on the change, the run and the lists

**Kit:** ui [react-tailwind-shadcn]
**Screens:** /work, /work/changes/93550f5e88ff2028, /runs/2e10cc2ee4d14576, /work?view=runs

**Files:**
- Create: `packages/web/src/components/SummaryLink.tsx`, `packages/web/src/components/SummaryLink.stories.tsx` (a change's and a run's, as `ChangeLink`'s stories)
- Modify: `packages/web/src/work/ChangePage.tsx`, `packages/web/src/work/ChangesTable.tsx`, `packages/web/src/runs/RunPage.tsx`, `packages/web/src/runs/RunsTable.tsx`, their stories, `packages/web/src/test/work.ts` and the run fixtures
- Test: the four components' stories; `packages/web/e2e/work.spec.ts`

**Interfaces:**
- Consumes: `SummaryFacts`; Task 7's routes.
- Produces: `export function SummaryLink({ summary }: { summary: SummaryFacts }): ReactNode` — a router `Link` with `LINK`, text "Read the summary", to `/work/changes/$key/summary` or `/runs/$key/summary` by `summary.of`, `params` its `key`.

Where the fact goes, each left out when `summary` is null (captures `change-*.jpg`, `run-*.jpg`, `work-opened-*.jpg`): `ChangePage`'s `Facts`, term "Summary", after Other projects (after Project without them); `RunPage`'s `Header`, after Session (after Goal, Change or Branch when the later ones are absent: keep the order Project, Branch, Change, Goal, Session, Summary, Path); `ChangesTable`'s `FACTS`, after "Not estimated"; `RunsTable`'s `factsOf` (the Runs view's, not `changeRunFactsOf`), right after `...CHANGE_FACTS`.

- [ ] **Step 1: Failing story tests:** in each of the four components' stories, a case with a summary finds the link "Read the summary" with the right `href` (a change's, and on a change row with `of: 'run'` the run's `/runs/<key>/summary`); a case with `summary: null` finds no "Summary" term (`visibleTerms` for the lists).
- [ ] **Step 2: Run them; fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: e2e:** in `work.spec.ts`, opening the webhooks change's row and pressing "Read the summary" lands on its summary page (heading "Summary") and the frame shows the fixture page's `h1` (through `frameLocator`).
- [ ] **Step 5: Run the web tests (`pnpm exec vitest run packages/web`), `pnpm --filter @cwd/web exec playwright test e2e/work.spec.ts e2e/runs.spec.ts`, then `pnpm test:screens --workers=1 e2e/work.screens.ts e2e/runs.screens.ts` and look at each changed baseline before committing it (only the Summary fact may differ); `pnpm typecheck`.**
- [ ] **Step 6: Commit** `feat: changes and runs link to their summary`.

### Task 9: `check:real`, the conventions and the README

**Files:**
- Modify: `packages/server/src/check-real.ts`, `packages/server/test/check-real.test.ts`, `CLAUDE.md`, `README.md`

**Interfaces:**
- Consumes: `summaryRefs`, `missingHashes`, `fetchPages`, `summaryStore`, `SUMMARY_MAX_BYTES`, `runSummary`, `changeSummary`, the summary routes.

- [ ] **Step 1: Failing tests** in `check-real.test.ts`. `checkReal` gains an optional page command (its tests' reporter is `['cat', <file>]`, whose default page command would be a failing `cat <file> --summary-pages …`). With `report-work` and the fixture pages: the line `summaries: 3 references, 2 pages stored, 1 missing` (add `, N too large` only when N isn't 0). With no page command given (the failing default): `summaries: 3 references, 0 pages stored, 3 missing`, then `summary pages: not fetched`, and the showing check still runs and passes. check:real shows only the first root, `lantern-notes`, where the fixture has no arrived summary, so a third test uses the file's `changed('report-work', …)` helper to give two `lantern-notes` runs summaries with a pages file of its own, one page clean and one naming `tidepool-api`: the output has `summaries held back: 1` and `showing: pass`, and the clean page's route is among those fetched. The existing exact expectations that end at `showing: pass` are updated for the new lines.
- [ ] **Step 2: Run; fails.**
- [ ] **Step 3: Implement.** After its import into the temp database, check:real calls `fetchPages` (which never throws for a failed call), prints the line and, with a `failed`, the fixed `summary pages: not fetched` (counts only, never a hash, a link or the error's text), and its showing check fetches, for each listed change and run, `/api/summaries/...` (printed as `/api/summaries/change/:key`) through `leaks` as every route, and each `/page` that answers 200 through `leaks` with `words` true over `pageText` of its body, against the forbidden strings without those whose only kind is `branch`, plus the home folder. Held back is the count of references whose unit is listed and whose page is stored but whose summary reads null under the scope.
- [ ] **Step 4: Run `check-real.test.ts`; pass.**
- [ ] **Step 5: Conventions and README.** Under `## Code conventions` in `CLAUDE.md`, one line each, stating the rule: (a) `summary_pages` is a stored fact (its `text` is `pageText` of its `html`, recomputed by a migration if that rule changes), read and written only by `db/summaries.ts` (`savePages`, which keeps a page only under its true SHA-256 and `SUMMARY_MAX_BYTES`, and `prunePages`, called only by `importReport`), and add it to the existing stored-facts line beside `finding_labels`; `imports`' list there gains `change_summaries`; (b) pages reach an account only through the page command (`pagesCommand`, `fetchPages` after a stored import, never failing it) and `/api/collect/pages`, `POST /api/collect` unchanged; (c) a unit's summary as any view shows it comes only from `runSummary` and `changeSummary` in `views/summaries.ts`, held back under a scope by a hidden root or by `summaryShown` over `pageText` (whole words; branches not tested; the home folders of `Scope.homes`), a held-back one reading as none, `link` only with no scope; (d) reporter HTML is served only by the summary page route, with its exact headers, and drawn only by `SummaryPage`'s sandboxed frame; Add the summary routes to the `leaks`/check:real convention line. In `README.md`, where the collector and the config are described: the `pagesCommand` config key and its default, and that the collector sends pages after an export.
- [ ] **Step 6: Run the whole suite once (`pnpm test`, `pnpm typecheck`, `pnpm build`); pass. Commit** `feat: check:real counts summaries; conventions for summaries`.

---

## Waits on the workflow

Tasks 1 to 9 run on fixtures. Before the run starts, read the workflow's merged reporter (`~/.claude/scripts/workflow-report.py --schema`, and its `--json` on one run) and set the field names in Task 1 and the page command's option in Task 3 to what it ships; if its shape differs from the spec's "What the workflow must supply" beyond names (no `hash`, pages inline, no whole `change_summaries` list), stop and ask the owner. After Task 9, run `pnpm --filter @cwd/server check:real` on the real data and pass its `summaries:` and `showing:` lines to the owner.
