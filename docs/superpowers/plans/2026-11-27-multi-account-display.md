# Multi-account display Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show usage % per Claude account wherever edward shows usage %, never adding two accounts' %, with showing mode masking account labels.

**Architecture:** The reporter's new keys (`accounts`, a unit's `accounts` and `pct_by_account`, `totals.usage`'s `account`/`start`) are declared, stored and merged; `estimateSum` sums per account; each response that shows usage carries the accounts it names and whether labels show; the web app draws one column, fact, line or chart per account. During the change `Estimates` and `RunFacts` keep their single-value fields with the reporter's rule (null when two accounts mix), so every task's tests and types stay green; the last task removes the ones no screen reads. From Task 2, dev:fixtures serves two accounts, so `/`, `/weeks` and `/work` screens show the single values going null until Tasks 4 to 7 draw them per account; each task updates the baselines it changes.

**Commands:** tests `pnpm test [paths]` (Vitest, all packages, stories included); types `pnpm typecheck`; build `pnpm build`; e2e checks `pnpm --filter @cwd/web exec playwright test --project checks --project checks-dark`; screens `pnpm test:screens --workers=1 e2e/<page>.screens.ts` (container).

**Tech Stack:** TypeScript, zod, Hono, Drizzle (SQLite), React, TanStack, shadcn/ui, ECharts, Vitest, Storybook, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-27-multi-account-display-design.md` (read it; the mockups are in `docs/design/2026-11-27-multi-account/`).

## Global Constraints

- `workflow-report.py` is the only parser: edward computes no account, week boundary or estimate; it only sums the reporter's per-account values.
- No usage % total adds two accounts' values; dollars and tokens are unchanged.
- An account key may be `null` (the reporter's "no account"): it is one more account, named "No account" (with a scope too), last in order, Fable limit unknown.
- Labels show (`named`) only when the stored account list plus every stored unit's keys (`unitPcts`' accounts, so an older unit counts as null) hold two or more distinct accounts; otherwise every screen reads exactly as today ("All models (%)", "Fable (%)", "All-models usage", "Fable usage").
- With a scope, a label reads `Account N` (N its 1-based position in the stored list); an unlisted key reads "Unknown account".
- An account with `fable_limit: false` shows no Fable value anywhere and never counts as not estimated for its Fable.
- Invented account labels in fixtures: `Kestrel` (plan Max, `fable_limit: true`) and `Juniper` (plan Pro, `fable_limit: false`); neither is part of any fixture text or response key (checked: fixture projects are brave-otter, lantern, lantern-notes, offline-sync, tidepool-api).
- Every convention in `CLAUDE.md` applies (relative imports with `.ts`, `import type`, `.nullish()` schema fields, `parseTime`, generated migrations, `addKnown`, `Num`/`Unknown`, `Pairs`, `DataList`, `format.ts`).
- Kit: ui [react-tailwind-shadcn] on tasks 2 and 4 to 7 (1 and 3 exempt, 8 none); screens `/`, `/weeks`, `/work`, `/work?view=runs`, `/work?view=sessions`, `/work/changes/6acb252ca65f81f8`, `/work/goals/843fdb9f8959fb12`, and `/runs/97d6367dec7d9739` (the change's newest run, `report-work`'s 2026-11-10 `feature/offline-sync`, which spans both accounts from Task 2).

## Review Focus

- A unit stored from an older export (no `pct_by_account`) must still show its plain estimate, under the null account, not vanish: tests in Task 2 (`unitPcts` fallback, and the runs list over `report-v7` carrying `pcts` `[{account: null, …}]`).
- An export with no top-level `accounts` (every older fixture) must render every screen exactly as today: tests in Task 2 (`named` false) and the unnamed `Full` stories kept in Tasks 4 to 7.
- A Pro unit's null `fable_pct` must not raise "Not estimated", while a Max unit's must: test in Task 2.
- A label that equals a plan name ("Pro", "Pro 2") must not fail the leak check or be masked in "project": test in Task 3.
- An incremental export that drops `pct_by_account` from a version that read the transcript must replace the stored list, not keep a stale one: test in Task 1 (`mergeKnown`).

---

### Task 1: Declare, store and merge the account keys

**Failing-test check:** applies.
**Kit:** exempt: schema, storage and merge only; nothing served changes.

**Files:**
- Modify: `packages/shared/src/report.ts` (ReportSchema, RunEntrySchema, SessionEntrySchema, WeekSchema, UsageWeekSchema)
- Modify: `packages/server/src/db/schema.ts:51-61` (imports gains `accounts`), generate a migration with `pnpm --filter @cwd/server db:generate`
- Modify: `packages/server/src/db/import.ts:128` (insert `accounts`), `packages/server/src/db/read.ts:134` (`lastGoodImport` returns it), `packages/server/src/db/merge.ts:31-37`
- Test: `packages/server/test/import.test.ts`, `packages/server/test/merge.test.ts` (existing tests), `packages/shared/test/load.test.ts`

**Interfaces:**
- Produces: `ReportAccount = { key: string; label?: string|null; plan?: string|null; fable_limit?: boolean|null; first?: string|null; last?: string|null }` exported from `report.ts`; `PctPart = { account: string|null; fable_pct?: number|null; all_pct?: number|null }`; `RunEntry`/`SessionEntry` gain `accounts?: (string|null)[]|null` and `pct_by_account?: PctPart[]|null`; `UsageWeek` gains `account?: string|null` and `start?: string|null`; WeekSchema gains `pct_by_account`; `lastGoodImport(db)` returns `accounts: ReportAccount[] | null`; `storedAccounts(db: Db): ReportAccount[]` in `db/read.ts` (the last good import's list, `[]` when none).

- [ ] **Step 1: Write the failing tests**
  - schema: `parses a report with accounts and per-account parts` — a minimal report with `accounts: [{key:'a1', label:'Kestrel', plan:'Max', fable_limit:true}]` and a run with `accounts: ['a1', null]`, `pct_by_account: [{account:'a1', all_pct:1, fable_pct:0.5}, {account:null, all_pct:2, fable_pct:null}]` keeps both.
  - import: `stores the export's accounts and storedAccounts reads the last good import's` — import `report-v7` with an added `accounts: [Kestrel, Juniper]` (keys below), expect `storedAccounts(db).map(a => a.label)` to equal `['Kestrel', 'Juniper']`; import `report-v7` as it is, expect `[]`.
  - merge: extend "a read transcript's usage estimates replace the stored ones, null included" (`merge.test.ts:99`) and "an unread transcript keeps the stored usage estimates" (`:108`) with `accounts` and `pct_by_account`.
- [ ] **Step 2: Run them; expect FAIL** — `pnpm test packages/server/test/import.test.ts packages/server/test/merge.test.ts packages/shared/test/load.test.ts`.
- [ ] **Step 3: Implement** the schema fields (`accounts` entries `z.array(z.string().nullable()).nullish()`, `pct_by_account` `account: z.string().nullable()`), the `accounts` json column (`$type<ReportAccount[] | null>()`), the insert, `lastGoodImport`/`storedAccounts`, and `mergeKnown` adding `accounts: next.accounts, pct_by_account: next.pct_by_account` beside `fable_pct`/`all_pct`.
- [ ] **Step 4: Run** `pnpm test` and `pnpm typecheck`; expect PASS.
- [ ] **Step 5: Commit** — `feat: store the reporter's account keys`.

### Task 2: Per-account estimates, account names and two-account fixtures

**Failing-test check:** applies.
**Kit:** ui [react-tailwind-shadcn]
**Screens:** /, /weeks, /work, /work/changes/6acb252ca65f81f8

**Files:**
- Modify: `packages/shared/src/facts.ts:78-89` (Estimates, estimateSum), `:17-18`, `:150-152` (RunFacts gains `pcts`)
- Modify: `packages/shared/src/projects.ts` (account names beside `projectNames`)
- Modify: every `estimateSum` caller to take the accounts: `views/home.ts:70,114,249` (`weekSums` gains an `accounts` parameter), `views/work.ts:139,528,586`, `views/weeks.ts:44`, and `check-real.ts:116,366` (passing the export's own `accounts`, since check:real has no database)
- Modify: `sessionRow` gains `pcts` through its whole path: `packages/shared/src/api/sessions.ts:25-26` (`SessionRow`), `views/sessions.ts:110-123,138-139` (its return type and fields), `packages/shared/src/api/work.ts:96-98` (`WorkSessionRow`'s pick), `views/work.ts:356-373` (`workRow` copies it)
- Modify: `routes.ts` blocks for `/api/home`, `/api/weeks`, `/api/work*`, `/api/runs*`, `/api/sessions` pass `accounts: storedAccounts(db)` to their views
- Modify: `packages/shared/fixtures/report-work.json`, `packages/shared/fixtures/report-full.json`
- Modify: the existing tests whose `report-work` values change: `packages/server/test/work.test.ts:203-205,325,361,393,544,691,726-728,756`, `weeks.test.ts:158`, `home.test.ts` (the `weekSums` fixture test), `check-real.test.ts`; screen baselines of `/`, `/weeks`, `/work` and the change page
- Test: `packages/shared/test/facts.test.ts`, `packages/shared/test/projects.test.ts`, `packages/server/test/runs.test.ts`

**Interfaces:**
- Consumes: `ReportAccount`, `PctPart`, `storedAccounts` (Task 1).
- Produces:
  - `AccountPct = { account: string|null; all: number|null; fable: number|null }`
  - `unitPcts(unit: { pct_by_account?: PctPart[]|null; all_pct?: number|null; fable_pct?: number|null }): AccountPct[]` — the unit's list, or, without one, `[{account: null, all: all_pct ?? null, fable: fable_pct ?? null}]`.
  - `Estimates = { all: number|null; fable: number|null; byAccount: AccountPct[]; notEstimated: number }` — `all`/`fable` the single-account sum, null when `byAccount` has two or more entries (transitional, removed in Task 8).
  - `estimateSum(units, accounts: ReportAccount[]): Estimates`
  - `RunFacts` and `SessionRow` gain `pcts: AccountPct[]`.
  - `AccountName = { key: string|null; label: string; fableLimit: boolean|null }` and `accountNames(listed: ReportAccount[], keys: Iterable<string|null>, masked: boolean): AccountName[]` in `projects.ts`, ordered by `listed`, unlisted keys after, null last.
  - `AccountsView = { accounts: AccountName[]; named: boolean }` beside `accountNames` in `projects.ts`; `accountsView(listed: ReportAccount[], storedKeys: Iterable<string|null>, shownKeys: Iterable<string|null>, scope: Scope|null): AccountsView` in `views/runs.ts`, beside `storedFacts` (`named`: two or more distinct keys among `listed` and every stored unit's `unitPcts` accounts; `accounts`: `accountNames(listed, shownKeys, scope !== null)`).
  - Each response type carrying `Estimates` or unit `pcts` (`HomeResponse`, `WeeksResponse`, `WorkResponse`, change and goal responses, runs and sessions list responses, the run page) gains `AccountsView`'s two fields.

- [ ] **Step 1: Write the failing tests**
  - `estimateSum sums each account apart` — two units on `a1` (1 and 2) and one on `a2` (4): `byAccount` = `[{account:'a1', all:3, …}, {account:'a2', all:4, …}]`, `all` null.
  - `estimateSum keeps the single value with one account` — `all` 3, `byAccount` one entry.
  - `a null Fable on a fable_limit false account is not "not estimated"` — Juniper unit `{all_pct:1, fable_pct:null}`: `notEstimated` 0; same on a `fable_limit: true` account: 1; on the null account: 1.
  - `a unit with an empty list counts as not estimated and adds nothing`.
  - `unitPcts reads an older unit as the null account`.
  - `accountNames` — labels in list order, unlisted key "Unknown account", null "No account" last, `masked` gives "Account 1", "Account 2" and still "No account".
  - `accountsView is named only with two or more accounts` — one listed account and no null key: `named` false; two listed: true; one listed plus a stored unit with no `pct_by_account` (null): true; no list and only older units: false.
  - runs list over `report-v7`: each row's `pcts` is `[{account: null, all, fable}]` with its plain values, and `named` false.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement** the shared functions and `accountsView`; thread `accounts` through the callers and routes; existing callers keep reading `all`/`fable`. Each view's response adds `...accountsView(...)` with the stored units' keys (`unit.merged.accounts`) and the keys its own estimates or rows name.
- [ ] **Step 4: Fixtures.** `report-work.json` gains top-level `accounts` Kestrel (key `4b1d9e0c7a2f5e81`, Max, `fable_limit: true`) and Juniper (key `9c3e6a1f0b7d2c44`, Pro, `fable_limit: false`); every run and session gains `accounts` and `pct_by_account` agreeing with its plain `all_pct`/`fable_pct` (one entry where one account; both accounts on run `97d6367dec7d9739` and on one handoff chain of sessions, those units' plain sums null); Juniper entries carry `fable_pct: null`; `totals.weeks` rows gain `pct_by_account` by the reporter's rule (plain sums null where a week spans both), `pct_unknown` leaving Juniper's null Fable out; `totals.usage` rows gain `account` and `start` (Kestrel's on Sunday 07:00 UTC, Juniper's at Tuesday 21:00 UTC, `week` the UTC date of `start`), Juniper's `fable` null. `report-full.json` gains Kestrel alone and one-entry lists. `report-v5`, `-v6`, `-v7`, `-shape`, `-later` and `-projects` stay older exports with no account keys (they cover the fallback; a ruling against the spec's "every fixture", on the owner's list).
- [ ] **Step 5: Update** the listed existing tests to the new values (a two-account change or week reads `estimates.byAccount`; `all` is null there), then run `pnpm test`, `pnpm typecheck`, `pnpm build`, the e2e checks and `pnpm test:screens --workers=1 e2e/home.screens.ts e2e/weeks.screens.ts e2e/work.screens.ts`, updating the baselines these values change; expect PASS.
- [ ] **Step 6: Commit** — `feat: sum usage estimates per account`.

### Task 3: Showing mode masks account labels

**Failing-test check:** applies.
**Wave:** A
**Kit:** exempt: masks text in server responses under showing mode; no layout, component or style change, covered by the leak tests.

**Files:**
- Modify: `packages/server/src/views/scope.ts` (`Scope` gains `accounts: string[]`; `scopeOf` and `forbiddenStrings` take the labels; `maskText` masks them "another account")
- Modify: `packages/server/src/routes.ts:137` (`scopeFor` passes `storedAccounts(db)`), `packages/server/src/check-real.ts:406` (passes the export's `accounts`)
- Test: `packages/server/test/showing.test.ts`, `packages/server/test/work.test.ts`

**Interfaces:**
- Consumes: `storedAccounts`, `ReportAccount` (Task 1).
- Produces: `scopeOf(showing, branches, aliases, sessionRoots, goalHomes, accounts: ReportAccount[] = [])`; `forbiddenStrings(roots, branches, shownRoots, sessionIds, sessionRoots, goalHomes, accounts: ReportAccount[] = [])`, kind `account label`; `secretLabels(accounts: ReportAccount[]): string[]` in `scope.ts` (labels that aren't `plan` or `plan N`).

- [ ] **Step 1: Write the failing tests**
  - `maskText writes an account label "another account"` — scope with Kestrel: "Hand off to kestrel" → "Hand off to another account".
  - `a plan-name label is neither masked nor forbidden` — account `{label:'Pro 2', plan:'Pro'}`: `maskText` leaves "project Pro 2" as is; `forbiddenStrings(...).forbidden` lacks it.
  - `forbiddenStrings names account labels` — `kinds.get('Kestrel')` is `['account label']`.
  - extend the showing test at `packages/server/test/work.test.ts:384` (it builds `forbiddenStrings` over `report-work` and runs `leaks`): pass the accounts, expect no leak, and the runs view's `accounts` labels `Account 1`, `Account 2`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** `maskText`'s masks map gains the scope's account labels after goals, before hidden names.
- [ ] **Step 4: Run** `pnpm test packages/server`; expect PASS.
- [ ] **Step 5: Commit** — `feat: showing mode masks account labels`.

### Task 4: Lists show one usage column per account

**Failing-test check:** applies.
**Wave:** A
**Kit:** ui [react-tailwind-shadcn]
**Screens:** /work?view=runs, /work?view=sessions, /work/changes/6acb252ca65f81f8, /work/goals/843fdb9f8959fb12

**Files:**
- Modify: `packages/web/src/runs/RunsTable.tsx:56-73` (`usageColumn`, `fableFact`, `FABLE_FACT` become per-account builders), `RunsTable.tsx:46,84,93`
- Modify: `packages/web/src/sessions/SessionsTable.tsx:110,138`, `packages/web/src/work/SessionsByWork.tsx:38,47-49`, `packages/web/src/work/ChangesTable.tsx:60-65`: their module-level column and fact arrays become functions of an `AccountsView` prop
- Modify: the callers that pass the response's `AccountsView` to those lists: `runs/RunsPage.tsx:148`, `sessions/SessionsPage.tsx:40`, `work/ChangePage.tsx:98,101`, `work/GoalPage.tsx:61,64`, `work/WorkPage.tsx:79`
- Modify: story fixtures `packages/web/src/test/runs.ts`, `sessions.ts`, `work.ts` (a two-account variant beside each full one)
- Test: `RunsTable.stories.tsx`, `SessionsTable.stories.tsx`, `SessionsByWork.stories.tsx`, `ChangesTable.stories.tsx` (new `TwoAccounts` stories with interaction tests)

**Interfaces:**
- Consumes: `AccountsView`, `AccountPct`, `RunFacts.pcts`, `SessionRow.pcts`, `Estimates.byAccount` (Task 2).
- Produces: `usageColumns<T>(view: AccountsView, get: (row: T) => AccountPct[]): ListColumn<T>[]` (one column per `view.accounts`, header "All models (%)" when `!view.named`, else "<label> (%)"; a row without that account's entry shows `Unknown`'s dash) and `fableFacts<T>(view, get): ListFact<T>[]` (term "Fable (%)" when unnamed, else "Fable, <label> (%)"; none for an account with `fableLimit === false`) in `RunsTable.tsx`; `FABLE_FACT` is removed in favour of `fableFacts`.

- [ ] **Step 1: Write the failing stories** — `RunsTable` `TwoAccounts`: headers include "Kestrel (%)" and "Juniper (%)" (`cells` of the header row), a Juniper-only row reads the dash under Kestrel, an opened row's `visibleTerms` include "Fable, Kestrel (%)" and not "Fable, Juniper (%)"; `OneAccount` (existing `Full`) still reads "All models (%)" and "Fable (%)". Same pattern for `SessionsTable`, `SessionsByWork` and `ChangesTable`; at the `width` decorator's 375 the account columns fold into the opened row.
- [ ] **Step 2: Run** `pnpm test packages/web/src/runs packages/web/src/sessions packages/web/src/work`; expect FAIL.
- [ ] **Step 3: Implement** the builders and their uses; the row types expose `pcts` (or `estimates.byAccount`).
- [ ] **Step 4: Run** `pnpm test`, `pnpm typecheck`, `pnpm build`, the e2e checks and `pnpm test:screens --workers=1 e2e/runs.screens.ts e2e/work.screens.ts`, updating the baselines this task changes; expect PASS.
- [ ] **Step 5: Commit** — `feat: lists show usage per account`.

### Task 5: Headers, Work's goal sections and Home's feed show usage per account

**Failing-test check:** applies.
**Kit:** ui [react-tailwind-shadcn]
**Screens:** /work, /work/changes/6acb252ca65f81f8, /work/goals/843fdb9f8959fb12, /runs/97d6367dec7d9739, /

**Files:**
- Modify: `packages/web/src/work/ChangePage.tsx:24-30` (`estimateFacts`, `backdropUsage`), `GoalPage.tsx:13,26`, `WorkPage.tsx:29-73` (`GoalUsage`, totals columns), `packages/web/src/runs/RunPage.tsx:288-289`, `packages/web/src/home/Feed.tsx:62`
- Modify: `packages/server/src/views/home.ts`' feed items and `FeedItem` in `packages/shared/src/api/home.ts:35` gain `pcts` (it copies `facts.allPct` today)
- Modify: story fixtures `src/test/work.ts`, `runs.ts`, `home.ts` (its feed items, `fullHome`'s `:148-190`)
- Test: `ChangePage.stories.tsx`, `GoalPage.stories.tsx`, `WorkPage.stories.tsx`, `RunPage.stories.tsx`, `Feed.stories.tsx` (`TwoAccounts` stories)

**Interfaces:**
- Consumes: Task 2's types.
- Produces: `estimateFacts(estimates: Estimates, view: AccountsView): [string, ReactNode][]` — unnamed: today's facts; named: per account, "<label>, all models" then "<label>, Fable" (none when `fableLimit === false`), then "Not estimated" when not 0. Work's goal sections: one total column per `view.accounts` of the Work response, each `TOTAL_WIDTHS` wide, `GoalUsage`'s marker on the section once. Feed: one pair per entry of the item's `pcts` ("All models" unnamed, else the label).

- [ ] **Step 1: Write the failing stories** — ChangePage `TwoAccounts`: header terms `["Kestrel, all models", "Kestrel, Fable", "Juniper, all models", "Not estimated"]` in that order; `Full` unchanged. WorkPage `TwoAccounts`: each goal section's totals row has a Kestrel and a Juniper pair, aligned across sections. RunPage `TwoAccounts`: header terms include both accounts' all-models facts. Feed `TwoAccounts`: a finished run's pairs read "Kestrel" and "Juniper".
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm test`, `pnpm typecheck`, `pnpm build`, the e2e checks and `pnpm test:screens --workers=1 e2e/work.screens.ts e2e/home.screens.ts e2e/runs.screens.ts`; expect PASS.
- [ ] **Step 5: Commit** — `feat: headers and feed show usage per account`.

### Task 6: Home's This week and usage chart per account

**Failing-test check:** applies.
**Kit:** ui [react-tailwind-shadcn]
**Screens:** /

**Files:**
- Modify: `packages/web/src/components/Num.tsx` (beside `Lines`: its plain-table form)
- Modify: `packages/web/src/home/WeekTiles.tsx:15-79`, `packages/web/src/home/WeeklyCharts.tsx:202-280` (`ChartsTable`, the usage chart)
- Modify: `packages/server/src/views/home.ts:249-262` (`perRun` per account: an `AccountPct[]`)
- Modify: `packages/shared/src/api/home.ts` (`perRun` type), story fixture `src/test/home.ts` (`fullHome`'s `perRun`, `:33, :92, :100`)
- Test: `WeekTiles.stories.tsx`, `WeeklyCharts.stories.tsx`, `Num.stories.tsx`, `packages/server/test/home.test.ts`

**Interfaces:**
- Consumes: Task 2's types.
- Produces: `PlainLines({name, lines, line, none, span})` in `Num.tsx`, rows of a plain `<table>`: its first row's `<th scope="rowgroup" rowSpan>` names the item, each line a `<th scope="row">` and its cells; `WeeklyCharts` draws today's usage `Chart` once per `view.accounts` (one unnamed when `!view.named`), titled "All-models usage by week (%)" unnamed, else "<label>, all-models usage by week (%)", each through `singleBars`; `ChartsTable` gains one column per account. Task 7 uses `PlainLines`.

- [ ] **Step 1: Write the failing tests** — home view: `perRun sums each account over the week's runs with a known value on it` (report-work, a week holding both accounts). Stories: WeekTiles `TwoAccounts` — the usage table has row groups "Kestrel" (All models, Fable) and "Juniper" (All models only) and one "Not estimated" row; `FullWeek` unchanged. WeeklyCharts `TwoAccounts` — two charts named "Kestrel, all-models usage by week (%)" and "Juniper, all-models usage by week (%)" (`role="img"` aria-labels); `Full` keeps one. Num `PlainLines`.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement**; the grid places an odd tile count within `DESIGN.md` (the builder's call, one line in the report).
- [ ] **Step 4: Run** `pnpm test`, `pnpm typecheck`, `pnpm build`, the e2e checks (`e2e/home.spec.ts`'s legend check still applies to the findings chart) and `pnpm test:screens --workers=1 e2e/home.screens.ts`; expect PASS.
- [ ] **Step 5: Commit** — `feat: Home shows usage per account`.

### Task 7: Weeks per account, without weekly points

**Failing-test check:** applies.
**Kit:** ui [react-tailwind-shadcn]
**Screens:** /weeks

**Files:**
- Modify: `packages/web/src/weeks/WeeksPage.tsx:25-170` (SUBS, SmallMultiples' one usage entry → one entry per account, titled as on Home, its table view staying the By week table, WeeksTable's "Est. usage (%)" groups, `Estimate`'s borrowed lookup, UsageEstimates)
- Modify: `packages/server/src/views/home.ts:62-100` (`weekSums` drops `fablePoints`/`allPoints`), `packages/shared/src/api/weeks.ts:14-15`, `packages/server/src/views/weeks.ts` (usage rows in the Period by `parseTime(start ?? week)`, an older export's rows having no `start`), `packages/server/src/check-real.ts:121-134` (weeks line drops points)
- Modify: story fixture `src/test/weeks.ts`; `packages/server/test/weeks.test.ts:77-97,170-177` (the listed usage weeks gain Juniper's)
- Modify: `packages/web/e2e/weeks.screens.ts` (its chart count) and `packages/web/e2e/weeks.spec.ts` (its two `toHaveCount(4)` and the Usage estimates' first row header at `:26`)
- Test: `WeeksPage.stories.tsx` (`TwoAccounts`), `packages/server/test/weeks.test.ts`, `check-real.test.ts`

**Interfaces:**
- Consumes: `PlainLines` (Task 6); Task 2's types.
- Produces: `WeekRow` without `fablePoints`/`allPoints`; Weeks' `usage` rows each with `account` and `start`.

- [ ] **Step 1: Write the failing tests** — weeks view: `usage rows follow the Period by their start` (a Juniper row whose `start` is a Tuesday inside the span is listed, one before it isn't; a row with no `start` follows its `week`, as an older export's); `WeekRow has no points`. Stories: `TwoAccounts` — By week headers hold groups "Kestrel (%)" (All models, Fable) and "Juniper (%)" (All models), then "Not estimated"; a Kestrel week borrowed shows the History marker, Juniper's never in By week; Usage estimates rows grouped under "Kestrel" then "Juniper", weeks newest first, Juniper's Fable group one cell "No Fable limit"; two usage charts. `Full` unchanged.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement.** The borrowed lookup becomes `usage.find(u => u.account === key && u.week === w.week)`, unnamed: the row with no other account.
- [ ] **Step 4: Run** `pnpm test`, `pnpm typecheck`, `pnpm build`, the e2e checks and `pnpm test:screens --workers=1 e2e/weeks.screens.ts`; expect PASS.
- [ ] **Step 5: Commit** — `feat: Weeks shows usage per account`.

### Task 8: check:real per account, drop the single values, record conventions

**Failing-test check:** applies.

**Files:**
- Modify: `packages/server/src/check-real.ts:136-152` (`usage:`), `:361-383` (`work:`)
- Modify: `packages/shared/src/facts.ts` (`Estimates` drops `all`/`fable`; `RunFacts`/`SessionRow` drop `allPct`/`fablePct` once no reader is left; grep first) and the leftovers
- Modify: `CLAUDE.md` `## Code conventions` (the spec's five convention lines; edit in place the `estimateSum`, weekly sums, `mergeKnown`, stored facts and fixture-totals lines, the usage-estimate display line (`usageColumns`/`fableFacts` for `usageColumn`/`FABLE_FACT`, Weeks' borrowed lookup by account and week), the `Lines` and small-table lines (`PlainLines`), and the check:real line (`usage:` and `work:` per account))
- Test: `packages/server/test/check-real.test.ts`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write the failing tests** — check-real with `report-work`: `usage: N compared, 0 differ` compares per week and account (`weekSums`' runs-only `byAccount` against the row's `pct_by_account`, `notEstimated` against `pct_unknown`); a doctored fixture copy whose Juniper week differs prints the differing week's date only, never a label; `work: 2 compared, 0 differ` per account.
- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement**, then remove the transitional single values and their readers.
- [ ] **Step 4: Run** `pnpm test`, `pnpm typecheck`, `pnpm build` and the e2e checks; expect PASS.
- [ ] **Step 5: Commit** — `feat: check:real compares usage per account`.
