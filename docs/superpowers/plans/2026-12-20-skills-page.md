# Skills page: the skills check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rework the Skills page into one row per skill the workflow relies on, from the reporter's `skills_check`, with each skill's role, state, last decision, overlaps and conflicts and the period's usage.

**Architecture:** The loader reads `skills_check` (every field nullish, `searches` stripped); each import stores it in a new nullable JSON `imports.skills_check` column, returned by `lastGoodImport`. `skillsView` joins the last good import's check skills with the period's `skillSums` rows by `commandSkill` name; the page draws the check's facts and a `DataList` of its skills.

**Tech Stack:** TypeScript, zod, Drizzle over SQLite, Hono, React, TanStack Table (`DataList`), Vitest, Storybook, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-20-skills-page-design.md` (approved). Captures: `docs/design/2026-12-20-skills/`. The reporter's shape: gilead's `docs/superpowers/specs/2026-12-20-skills-check-design.md`, "What the dashboard sees", **Key names** bullet, at `12e50e0`; if gilead's approved spec renames a key, follow it.

## Global Constraints

- Every fact comes from the reporter; a missing fact is unknown (the dash), never zero or empty; nothing is parsed here.
- The loader accepts an export with no `skills_check` key (every fixture but `report-work.json`).
- Every schema field is `.nullish()`; `kind` and `decision` are strings, never enums, so a new value never fails an import.
- `skills_check.searches` is not read (left out of the schema, so stripped).
- Relative imports carry `.ts`; type-only imports use `import type`; erasable TypeScript only.
- Migrations come from `pnpm --filter @cwd/server db:generate`, never hand-edited.
- Fixtures are invented: no real path, project, branch or session ID.
- Display formatting lives in `packages/web/src/lib/format.ts`; unknowns render through `Unknown`.
- Text on the backdrop is primary ink only: the Last check facts and its "No skills check facts" line take no muted or status ink.
- With a scope, every text from the check goes through `maskText` before the join; the view's tests run `leaks`.

## Review Focus

1. A check skill whose loads are recorded as `x:name` (`superpowers:brainstorming`) and also as `name` in one unit: counts once in Runs and sessions (Task 2 test).
2. A check skill the period never loaded: Runs and sessions 0, Last loaded the dash, not a missing row (Task 2 test).
3. An unknown `kind` or `decision` string (`"vendored"`, `"deferred"`): imports, and shows as its slug capitalised with spaces (Tasks 1 and 3 tests).
4. A hidden project's name inside a role, summary or overlap reason under showing mode: masked, no leak (Task 2 test).
5. A check whose `skills` is null (unreadable result file): reads as unknown, never as an empty list (Tasks 2 and 3 tests).

---

### Task 1: Read and store `skills_check`

**Failing-test check:** the tests in `packages/shared/test/load.test.ts` and `packages/server/test/import.test.ts` named below.

**Files:**
- Modify: `packages/shared/src/report.ts` (schema, exported types)
- Modify: `packages/server/src/db/schema.ts` (`imports`), `packages/server/src/db/import.ts` (`importReport`), `packages/server/src/db/read.ts` (`lastGoodImport`)
- Create: the migration `drizzle-kit generate` writes under `packages/server/drizzle/`
- Modify: `packages/shared/fixtures/report-work.json` (add `skills_check`)
- Test: `packages/shared/test/load.test.ts`, `packages/server/test/import.test.ts`

**Interfaces:**
- Produces: `SkillsCheckSchema`, `type SkillsCheck = z.infer<typeof SkillsCheckSchema>`, exported from `@cwd/shared`; `Report['skills_check']: SkillsCheck | null | undefined`.
- Produces: `lastGoodImport(db)` returns `{ at; totals; categories; accounts; skillsCheck: SkillsCheck | null } | null`.

The schema, in `report.ts` beside `CategoryListSchema` (uses the file's `str` and `bool`):

```ts
const SkillPairSchema = z.object({ skill: str, reason: str });
const CheckedSkillSchema = z.object({
  name: str, description: str, role: str, kind: str, source: str,
  version_before: str, version_after: str, upstream_changed: bool,
  decision: str, redirect: str,
  overlaps: z.array(SkillPairSchema).nullish(), conflicts: z.array(SkillPairSchema).nullish(),
  lock_updated_at: str,
});
export const SkillsCheckSchema = z.object({ last: str, due: bool, skills: z.array(CheckedSkillSchema).nullish() });
```

`ReportSchema` gains `skills_check: SkillsCheckSchema.nullish()`.

The fixture's `skills_check` (invented; all times before its `now`, 2026-11-12T10:00):

- `last` `"2026-11-10T09:20:00Z"`, `due` `false`, `searches` one invented entry `{ "topic": "seo", "matches": [] }` (as a real export carries it).
- `skills`, each with every key of the **Key names** bullet:
  - `brainstorming`: kind `lock`, source `acme/superskills`, versions `3f9a1c2e…` → `8b04e7d1…` (40 hex), `upstream_changed` true, decision `updated`, overlaps `[{ skill: "grill-me", reason: "both question a design before approval" }]`.
  - `subagent-driven-development`: `lock`, `upstream_changed` true, decision `held`, redirect `"Waits for the Agents rule to name its new review step."`, conflicts `[{ skill: "executing-plans", reason: "both run a plan, one inline and one through agents" }]`.
  - `grill-me`: `lock`, source `pat/grill-me`, `upstream_changed` false, decision null, the overlap back to `brainstorming`.
  - `find-skills`: `lock`, `upstream_changed` null, `role` null.
  - `executing-plans`: `lock`, `upstream_changed` true, decision `turned_off`, the conflict back.
  - `simplify`: `builtin`, source null, versions null, `lock_updated_at` null.
  - `karpathy-guidelines`: `plugin`, source `karpathy-skills@example-market`, versions null.
  - `session-summary`: `local`, source null.
  - Every one a `description` and a `role` (but `find-skills`'s), short invented lines like the captures'.

- [ ] **Step 1: Write the failing loader tests** in `load.test.ts`:
  - `test("an export's skills_check loads, every skill with its facts")`: `loadReport(fixture('report-work'))` is ok; `report.skills_check.last === '2026-11-10T09:20:00Z'`; `skills.length === 8`; the `brainstorming` entry's `upstream_changed === true` and `overlaps[0].skill === 'grill-me'`.
  - `test('a skills_check with an unknown kind or decision, or null facts, still loads')`: a copy of report-work with `skills[0].kind = 'vendored'`, `skills[0].decision = 'deferred'`, `last = null`, and `skills[1].lock_updated_at = null`: ok, values kept as given; and a copy with `skills = null` loads with `skills` null.
- [ ] **Step 2: Run** `pnpm vitest run packages/shared/test/load.test.ts`. Expected: both FAIL (no `skills_check` on the report).
- [ ] **Step 3: Add the schema and the fixture's key** as above.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Write the failing import test** in `import.test.ts`: `test("an import stores the export's skills_check, and an export without one stores null")`: import report-work, `lastGoodImport(db).skillsCheck.skills.length === 8` and `.last === '2026-11-10T09:20:00Z'`; then import report-full into the same database, `lastGoodImport(db).skillsCheck` is `null`.
- [ ] **Step 6: Run** `pnpm vitest run packages/server/test/import.test.ts`. Expected: FAIL.
- [ ] **Step 7: Add the column** `skillsCheck: text('skills_check', { mode: 'json' }).$type<SkillsCheck | null>()` to `imports` with a comment as its neighbours have; run `pnpm --filter @cwd/server db:generate`; store `skillsCheck: report.skills_check ?? null` in `importReport`'s insert; return `skillsCheck: row.skillsCheck ?? null` from `lastGoodImport` (update its return type and doc comment).
- [ ] **Step 8: Run** the import test and `pnpm typecheck`. Expected: PASS, no type error.
- [ ] **Step 9: Commit** `feat: the loader reads skills_check and each import stores it`.

---

### Task 2: The Skills view joins the check with the period's usage

**Failing-test check:** the tests in `packages/server/test/skills.test.ts` named below.

**Files:**
- Modify: `packages/shared/src/api/skills.ts` (`SkillsResponse` and new types; keep `SkillRow`, Home's)
- Modify: `packages/server/src/views/skills.ts` (`skillsView`)
- Modify: `packages/server/src/routes.ts` (`/api/skills` block)
- Test: `packages/server/test/skills.test.ts` (replace the page tests; keep the `skillSums` tests)

**Interfaces:**
- Consumes: `SkillsCheck` and `lastGoodImport(db).skillsCheck` (Task 1).
- Produces, in `packages/shared/src/api/skills.ts`:

```ts
export type SkillPair = { skill: string | null; reason: string | null };
export type CheckedSkill = {
  name: string; description: string | null; role: string | null; kind: string | null; source: string | null;
  versionBefore: string | null; versionAfter: string | null; upstreamChanged: boolean | null;
  decision: string | null; redirect: string | null; overlaps: SkillPair[]; conflicts: SkillPair[];
  lockUpdatedAt: string | null;
  runs: number; missing: number; lastLoaded: string | null;
};
export type SkillsCheckView = { last: string | null; due: boolean | null; skills: CheckedSkill[] | null };
export type SkillsResponse = { check: SkillsCheckView | null };
```

- Produces: `skillsView(input: { runs; sessions; skillsCheck: SkillsCheck | null; weeks: number; now: Date; scope: Scope | null }): SkillsResponse`.

Rules the view follows (spec, "The view and response"):
- `check` null when `skillsCheck` is null; `skills` null when the check's `skills` is null (gilead: the result file exists but can't be read; `[]` means no check ran), never `[]` for it.
- Usage: today's `skillSums` over the period's loads of every run and every session, `missing` over `periodUnits`, with the period built from `{ weeks }` alone (no path or project). Each load's, missing skill's and typed trigger's name goes through `commandSkill`, then `maskText` under a scope, before summing.
- A check skill's name, description, role, source, redirect and each pair's skill and reason go through `maskText`; it joins the usage row named `commandSkill` of its masked name; with none, `runs` 0, `missing` 0, `lastLoaded` null.
- A null `name` reads as `''`; null `overlaps`/`conflicts` read as `[]`. Skills keep the export's order (the page sorts).

- [ ] **Step 1: Write the failing tests** in `skills.test.ts`, each on a database holding report-v5 changed by `dbWith`'s `change` to add a `skills_check` (and the route through `createApp` as the file's tests do):
  - `test('with no skills_check in the last good import, the page has no check')`: response `{ check: null }`.
  - `test("each checked skill carries the check's facts and the period's usage")`: a check with `last` null of `brainstorming` and `never-loaded`; brainstorming's `runs`/`lastLoaded` equal `skillSums`' brainstorming row over the period, and its `upstreamChanged`, `decision`, `redirect`, `overlaps` and `lockUpdatedAt` passed as given; `never-loaded` has `runs` 0, `missing` 0, `lastLoaded` null, and its null `upstream_changed`, `role` and `decision` stay null; the response's `last` is null.
  - `test("a check whose skills couldn't be read has skills null, not none")`: `skills` null in the export → `check.skills` null.
  - `test('a load recorded as x:name counts under name, a unit once')`: one unit loading `superpowers:brainstorming` and `brainstorming`: brainstorming's `runs` goes up by 1, not 2.
  - `test("with showing on, the check's texts are masked and hold no hidden project's name")`: a hidden project's folder name inside a role and an overlap reason: `leaks(response, forbiddenStrings(...))` is empty, as the file's existing showing test does.
- [ ] **Step 2: Run** `pnpm vitest run packages/server/test/skills.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the types, `skillsView` and the route: the route reads `listUnits` for runs and sessions, `lastGoodImport(c.var.db)?.skillsCheck ?? null`, `periodQuery(c).weeks`, `deps.now()`, `scopeFor(c, runs, sessions)`. Delete the page tests the new response makes wrong (the old `skills` list's), keeping every `skillSums` test.
- [ ] **Step 4: Run** the skills tests, `pnpm vitest run packages/server/test/home.test.ts packages/server/test/check-real.test.ts packages/server/test/showing.test.ts` and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the Skills view lists the last check's skills with the period's usage`.

---

### Task 3: The Skills page

**Kit:** ui [react-tailwind-shadcn]
**Screens:** /skills
**Failing-test check:** `packages/web/src/skills/SkillsPage.stories.tsx`, `packages/web/src/lib/format.test.ts`.

**Files:**
- Modify: `packages/web/src/lib/format.ts` (+ `format.test.ts`)
- Modify: `packages/web/src/runs/RunsPage.tsx` (`ListFilters`: a `projectFilter` prop)
- Modify: `packages/web/src/skills/SkillsPage.tsx`, `SkillsPage.stories.tsx`
- Modify: `packages/web/src/test/skills.ts` (story fixtures)
- Modify: `packages/web/e2e/skills.spec.ts`; the baselines under `packages/web/e2e/skills.screens.ts-snapshots/`
- Test: the stories, `format.test.ts`, `e2e/skills.spec.ts`, `e2e/shell.spec.ts` (unchanged, must pass)

**Interfaces:**
- Consumes: `SkillsResponse`, `CheckedSkill`, `SkillPair` (Task 2).
- Produces, in `format.ts`:
  - `SKILL_KIND_LABELS = { lock: 'Lock file', builtin: 'Built in' }` and `skillKindLabel(kind: string | null): string | null`: its map, else `countName(kind)` ("Plugin", "Local", any other slug capitalised), null for null.
  - `upstreamLabel(kind: string | null, changed: boolean | null): string | null`: for `lock`, "Changed", "No change" or null; for any other non-null kind, `skillKindLabel(kind)`; null when `kind` is null.
  - `shortSha(sha: string | null): string | null`: its first 7 characters.
- Produces: `ListFilters`' `projectFilter?: boolean` (default `true`; false leaves the Project select out, as `paths` does Path).

The page (spec, "The page"; captures in `docs/design/2026-12-20-skills/`):
- `PageTitle` "Skills"; `query` state `{ weeks: 4 }`; data from `useLiveQuery<SkillsResponse>(listPath('/api/skills', query))`.
- One `Section` "Last check" whose `aside` is `ListFilters` with `paths={false}`, `projectFilter={false}`, `projects={undefined}` (the Period select alone); the page no longer calls `useProjects()`, so it fetches no runs; while `check` is null, no aside.
- Facts: `Pairs inline="over" backdrop`: Ran (`Time`, "No check yet" when `last` null), Due ("Yes"/"No", `Unknown backdrop` when null), Skills (the count, `Unknown backdrop` when `skills` is null).
- `DataList` label "Skills", rows `check.skills`, `rowKey` the name, columns:
  - Skill: `names`, `text` the name, `textClass` `whitespace-normal` (wraps at a hyphen, never mid-word).
  - Role: `wide`, `fold`, `Unknown` "not known" when null.
  - Upstream: `fold`, `upstreamLabel`, `Unknown` "not known" when null.
  - Decision: `fold`, `countName(decision)` ("Updated", "Held", "Turned off"), `Unknown` "no decision" when null.
  - Overlaps, Conflicts: `num`, `fold`, `Num` of the list's length.
  - Runs and sessions: `num`, `Num` of `runs`.
- Facts of the opened row, in order: Summary, Kind (`skillKindLabel`), Source, Redirect, Version before and Version after (`shortSha`; only for kind `lock`, `Unknown` when null; left out otherwise), Lock updated (`Time`), Overlaps and Conflicts (one line per pair, "<skill>: <reason>", left out when empty), Required but missing (`Num`), Last loaded (`Time`, `Unknown` "not loaded" when null).
- States: loading "Loading the skills…" and the error `State` as today. `check` null: in the section, `Line` "No skills check facts: the export is from before the reporter exported the skills check." and no list. `last` null: the list's `empty` "The skills show here after the first skills check."; a check with skills `[]` and a `last`: "The last check listed no skills."; `skills` null: in place of the list, `Line` "The last check's skills couldn't be read."
- Under the section: `Details` "How usage is counted", one paragraph: "The period chooses the runs and sessions counted in Runs and sessions, Required but missing and Last loaded. Every other fact is the last check's."

- [ ] **Step 1: Write the failing `format.test.ts` cases**: `skillKindLabel('builtin') === 'Built in'`, `skillKindLabel('vendored') === 'Vendored'`; `upstreamLabel('lock', true) === 'Changed'`, `upstreamLabel('lock', false) === 'No change'`, `upstreamLabel('lock', null) === null`, `upstreamLabel('plugin', null) === 'Plugin'`; `shortSha('8b04e7d1a2…') === '8b04e7d'`, `shortSha(null) === null`.
- [ ] **Step 2: Rewrite the story fixtures** in `src/test/skills.ts`: `skillsNoFacts` (`{ check: null }`), `skillsNoCheck` (`last` null, `skills` []), `skillsEmpty` (a `last`, `skills` []), `skillsUnreadable` (a `last`, `skills` null), `skillsFull` (the captures' nine skills, `last` `2026-11-10T09:20:00Z`, `due` false).
- [ ] **Step 3: Rewrite the stories, each a failing test**:
  - Loading, Error: as today.
  - NoFacts: the "No skills check facts…" line, no Period select, no table.
  - NoCheckYet: Ran reads "No check yet"; the empty row's text.
  - Empty: "The last check listed no skills."
  - Unreadable: "The last check's skills couldn't be read.", no table, the Skills fact read out "not known".
  - Full: rows in name order; `cells` of brainstorming's row `['brainstorming', <role>, 'Changed', 'Updated', '1', '0', '14']` (at the `width` decorator's 1440); find-skills' Role, Upstream and Decision read out "not known", "not known", "no decision"; simplify's Upstream "Built in"; a click on Conflicts sorts subagent-driven-development and executing-plans first.
  - Opened: `openedRow` of subagent-driven-development: `visibleFact('Redirect')`, Conflicts "executing-plans: both run a plan, one inline and one through agents", Version before 7 characters; simplify's opened row has no Version before.
  - Narrow (375): only Skill and Runs and sessions columns; Role in the opened row.
  - Period: choosing "Last 12 weeks" fetches `/api/skills?weeks=12`; no Path or Project select.
- [ ] **Step 4: Run** `pnpm vitest run packages/web/src/lib/format.test.ts packages/web/src/skills`. Expected: FAIL.
- [ ] **Step 5: Implement** the format helpers, `ListFilters`' `projectFilter`, and `SkillsPage`.
- [ ] **Step 6: Run** the same command and `pnpm --filter @cwd/web typecheck`. Expected: PASS.
- [ ] **Step 7: Rewrite `e2e/skills.spec.ts`**: through the menu to Skills; the brainstorming row's Upstream "Changed" and Decision "Updated" (report-work's check); the Details text "How usage is counted"; no axe violations. Run `pnpm build` then `pnpm --filter @cwd/web exec playwright test e2e/skills.spec.ts e2e/shell.spec.ts --project checks --project checks-dark`. Expected: PASS (shell's `/skills` mask check finds the "Skills" table that fits, mask `none`).
- [ ] **Step 8: Update the screens baselines**: `pnpm test:screens --workers=1 --update-snapshots e2e/skills.screens.ts`, then the same without `--update-snapshots`. Expected: PASS; look at the new `skills.png` in light and dark against the captures.
- [ ] **Step 9: Commit** `feat: the Skills page shows the last skills check and each skill's usage`.
