# Several Claude accounts on edward: design

Goal: dashboard-ui

Approved by the owner on 2026-11-27.

The reporter's contract is gilead's `docs/superpowers/specs/2026-11-27-multi-account-design.md` (branch
`claude/multi-account-design`), approved 2026-11-27.

## Intent

The owner now runs Claude Code under two Claude accounts (a Max and a Pro) on one machine. Each account has its own
weekly quota, plan and reset. The reporter will say which account each run and session used, and give usage % per
account, since a % of one quota and a % of another can't be added.

What the owner wants from edward is no more than today: the impact of a session, a run or a change on the accounts'
quotas. Everything else stays one unit. A change can be built across accounts, a session can hand over to another
account, and a run, session, change, goal or chain stays whole whatever accounts it used (owner).

## Goals

- Wherever edward shows usage %, it shows one value per account the work touched, named by the account's label.
- No usage % total in edward adds two accounts' values.
- With one account in the data, every screen looks as it does today.
- Showing mode masks the account labels, and its leak check looks for them.

## Non-goals

- Hiding an account's work in showing mode: it only masks the label (owner).
- An account filter, an account page, or an account column anywhere usage % isn't shown.
- Splitting dollars, tokens, findings, context or any other fact by account: they add up across accounts as today.
- The points the reporter splits by account (`points_by_account`): points aren't on screen, so the schema strips them.
- Computing an account or a reset week in edward: the reporter is the only parser.

## Anti-goals

- A usage % total that mixes two accounts.
- An account label, or a raw uuid, in a showing-mode response.
- A unit with two accounts counted as "not estimated" because its plain `all_pct` is null.
- A Pro account's missing Fable % counted as "not estimated" (Pro has no Fable limit).

## What the reporter gives (from gilead's spec, sections 2 to 4, with the owner's settled answers)

- A top-level `accounts` list, oldest first: `{key, label, plan, first, last}`. `key` is 16 hex, `label` the owner's
  name ("personal"), else the plan name ("Pro", "Pro 2").
- On every run and session: `accounts`, the keys of the accounts its rows belong to, in order of first row.
- Every points or % sum has a `by_account` list beside it, always present: one entry for one account (the same values
  as the sum), `[]` when no account is known. A unit's is `pct_by_account: [{account, fable_pct, all_pct}]`. When the
  unit spans two accounts, its plain `fable_pct` and `all_pct` are null.
- `totals.weeks` (and the context and advisor weeks) stay on Sunday 07:00 UTC weeks, with `pct_by_account` inside each
  row. Only `totals.usage` rows carry `account`, `plan` and `start` (the account week's start, an ISO time; `week` is its UTC
  date) and are dated by that account's own reset week.
- On an account with no Fable window (Pro), `fable_pct` is null and not counted in `pct_unknown`.
- **A null account** (gilead plan 1720c05): rows with no credential row of their own count under the original account
  (the first `credential_org` seen); account null appears only when no transcript has any `credential_org` row (a
  fresh install, or a log from before CLI 2.1.215 with nothing newer), never in the owner's data, but it is legal,
  so edward keeps it as a small fallback. Under it: a unit's `accounts` may hold null, a `pct_by_account` entry may be
  `{account: null, …}` and a `totals.usage` row's `account` may be null. `[]` means only a part with no rows at all.
  Edward treats null as one more account: its own column and values, named "No account" (also with a scope), last
  in order, its Fable limit unknown (a null `fable_pct` on it is not estimated). It counts toward "two or more
  stored accounts" only when it appears in a stored unit's `accounts`.
- Each `accounts` entry carries `fable_limit`: true when its newest reading has a Fable window, false when it has
  none (Pro), null with no reading. A null `fable_pct` on a `fable_limit: false` account is no limit, not unknown; any
  other null `fable_pct` is unknown. `pct_by_account` entries are `{account, fable_pct, all_pct}`.

## Approaches

- **A. One value per account wherever usage % shows (chosen, owner).** The server sums each total by account from the
  units' `pct_by_account`; each response carries the accounts it shows and one estimate per account; the web app
  draws one column per account in lists, one series per account in charts and one value per account in totals. With
  one account nothing changes on screen. Costs the most screens touched, and columns that vary with the data.
- **B. An account switch per page.** Every % shows for one account at a time. Keeps every layout, but a change's two
  accounts are never side by side, and a total silently shows part of a change's impact.
- **C. Show % only where one account is involved.** Smallest, but a week that used both accounts goes blank.

## Design

### Data

- **Schema** (`packages/shared/src/report.ts`): `ReportSchema` gains `accounts: [{key, label, plan, fable_limit,
  first, last}]` (every field nullish but `key`). Run and session entries gain `accounts` (strings) and `pct_by_account`
  (`[{account, fable_pct, all_pct}]`, `account` required). `WeekSchema` gains `pct_by_account` (read only by
  check:real). `UsageWeekSchema` gains `account` and `start`. Nothing else is declared.
- **Stored**: the import row stores the export's `accounts` beside its `categories` (a new `json` column, a generated
  migration). The account list a view uses is the last good import's, through one reader beside `activeList`.
- **Merge** (`mergeKnown`): `accounts` and `pct_by_account` come from the transcript, so a version whose `tool_results`
  isn't null replaces them, null included, with `fable_pct` and `all_pct`.
- **A unit from an export before this change** has no `pct_by_account`: it reads as one entry of the null account, with
  its plain `fable_pct` and `all_pct`, as the reporter counts rows whose account it can't know. With no `accounts` list at all (an older reporter), every unit is one unnamed account, and
  the screens look as today.

### The per-account sum

- `estimateSum` in `packages/shared/src/facts.ts` becomes a sum per account: `Estimates` is `{byAccount: [{account,
  all, fable}], notEstimated}`. Each account's `all` and `fable` add that account's known entries through `addKnown`
  (null when none is known), accounts in the stored list's order (an unlisted key last). `notEstimated` counts the
  units the reporter's `pct_unknown` rule counts: a unit with `[]` (no rows, so no estimate), or with an entry whose `all_pct` is null, or whose
  `fable_pct` is null on an account whose `fable_limit` isn't false.
- Every existing caller (a week, a change, a goal, Home's per run) keeps calling it; its result's shape changes.
  Home's "Usage per run" is, per account, that account's known sum over the week's runs with a known value on it.
- A week's units stay in their Sunday week (`unitWeeks`), Home's "This week" included, for every account whatever
  its reset (owner, in the grill: one meaning of week; the live quota is `get_usage`'s); a unit's per-account parts fall in the unit's week, as the
  reporter's `totals.weeks` puts them.

### Accounts in a response

- Each response that carries estimates also carries `accounts: [{key, label}]`: the accounts its estimates name, in
  the stored list's order. A list's columns follow it, so a list whose units all used one account shows one column.
- An account's label is made in one place (beside `projectNames`): the stored label; an unlisted key reads
  "Unknown account". **With a scope, every label reads "Account N"**, N its position in the stored list (from 1),
  so the same account has the same name on every page.
- Whether values are named by label follows the **stored** list, not the response: with at most one stored account
  the screens show "All models (%)" and "Fable" as today; with two or more, every usage value is named by its
  account's label, even on a screen whose units all used one account, so the reader always knows whose quota it is.
  A response therefore also carries `named` (the stored list holds two or more accounts). Columns still follow the
  response's `accounts` (my call, from the builder check).

### Showing mode and the leak check

- No new control: showing mode never hides an account's work.
- `scopeOf` gains the stored labels: `maskText` writes each, as a whole word in any case, "another account", so a
  headline or warning naming "client A" is masked like a hidden project name.
- `forbiddenStrings` gains the labels, kind `account label`, so `leaks` and check:real's showing line look for them.
  A label that is a plan name (`plan`, or `plan` followed by a space and a number) is neither masked in text nor
  forbidden: it says nothing personal, and "Pro" inside "project" would fail every response.
- Labels are masked inside text as whole words, so the owner names accounts with words that aren't everyday ones
  ("client A", not "work"), or headlines holding the word read "another account" in showing mode (owner, in the
  grill).
- Invented fixture labels follow the leak rule already written for hidden names: no part of a response key or of
  other fixture text.

### Screens

| Screen | Today | With two accounts |
|---|---|---|
| Runs, Sessions, a change's or goal's sessions, Changes | "All models (%)" column; "Fable (%)" first fact | one "<label> (%)" column per account, a unit's cell the dash under an account it didn't use; first facts "Fable, <label>" per account |
| Work's goal sections | all-models total | one total per account, in columns every section shares (the page's accounts) |
| Change page, goal page, run page headers | "All-models usage", "Fable usage" | "<label>, all models" and "<label>, Fable" per account |
| Home's feed, a finished run | "All models" pair | one pair per account it used |
| Home's "This week" usage tables | rows All models, Fable | per account, its label as a row header over its All models and Fable lines (`Lines`); "Not estimated" stays one row |
| Home's and Weeks' "All-models usage by week (%)" chart | one chart | one chart per account, each on its own axis, titled "<label>, all-models usage by week (%)" (owner: bars of two quotas on one axis invite a false comparison); each its own table view |
| Weeks' By week table, "Est. usage (%)" group | All models, Fable, Not estimated | one group per account ("<label> (%)": All models, Fable), then Not estimated |
| Weeks' Usage estimates | one row per week | rows by account, its label a row header spanning its weeks (`Lines`), weeks newest first, each account on its own reset week |

- **An account whose `fable_limit` is false has no Fable value anywhere** (my call, from the mockups): its group in By
  week holds All models only, its Home lines All models only, a unit's opened row no Fable fact for it, a header no
  Fable fact for it, and its rows in Usage estimates one cell spanning the Fable group, "No Fable limit", since a
  row of dashes there reads as "not borrowed". It is never a "not estimated" count.
- A unit's Fable facts in an opened row read "Fable, <label> (%)", keeping the unit; a header's per-account facts
  come grouped by account, all models then Fable.
- **Borrowed marker** (Weeks' By week): shown for an account's values when that account has a `totals.usage` row with
  the same week date and borrowed rates, as today. An account whose reset week isn't the Sunday week shows no marker
  there; its "From" column in Usage estimates says where its rates came from.
- **Usage estimates** lists an account's rows whose `start` (read through `parseTime`) falls inside the Period's span.
- Spend, Steps, Models, Context, the run page's phases and agents: unchanged.

### Weekly points

`weekSums`' `fablePoints` and `allPoints` and check:real's `weeks:` comparison of them go: no screen shows them since
the usage % change, and the reporter now nulls a week's points that span accounts, which edward would have to copy
(my call, from the builder check: simplest first). The `weekSums` convention loses "Fable and all points".

### check:real

- `usage:` compares, per week and account, `weekSums`' runs-only per-account estimates with that row's
  `pct_by_account`, and `notEstimated` with `pct_unknown`; a line names differing weeks only (labels can be personal).
- `work:` compares per account.
- The showing check's forbidden strings include the labels (kind `account label`).

### Fixtures

The fixture dev:fixtures loads last gets two invented accounts (one Max with a Fable limit, one Pro without), units on
each, one change and one handoff chain spanning both, and `totals.usage` rows per account with the Pro account on a
non-Sunday reset week. Every `report-*.json` fixture's units gain `accounts` and `pct_by_account` agreeing with their
plain sums by the reporter's rule; the fixture-totals convention gains the per-account rule.

### Conventions this adds to `CLAUDE.md`

- A usage % total adds only one account's parts: `estimateSum` sums per account from units' `pct_by_account` (a unit
  without one reads as one entry of the null account), and `notEstimated` follows `pct_unknown`, a missing
  Fable % on a `fable_limit: false` account not counted.
- An account is named only by the one label helper: its stored label, "Unknown account" when unlisted, "Account N"
  with a scope; a response carries the accounts its estimates name.
- Showing mode masks account labels (`maskText`'s "another account") and forbids them (`account label`), plan names
  aside; it never hides an account's work.
- The weekly sums convention drops "Fable and all points"; whether a usage value is named by label follows the
  stored account list.
- The `mergeKnown` line gains `accounts` and `pct_by_account`; the stored facts' import row gains `accounts`.

### Spec points (ui kit)

- **Questions**: lists and headers: "how much of each account's week did this take?"; Home: "how much of each
  account's quota has this week taken, and what does a run take?"; Weeks: "how did each account's usage go week by
  week, and can I trust its estimates?".
- **States**: empty, loading and error unchanged. One account, or an export with no `accounts`: as today. A unit with
  no known account: the dash in every account column, counted in "Not estimated".
- **Widths**: 1440 shows every account column; below 768 the lists fold their account columns into the opened row, as
  the one column folds today; at 375 the Weeks tables scroll in their own regions with the edge fade.
- **Screens**: `/`, `/weeks`, `/work`, `/work?view=runs`, `/work?view=sessions`, a change page, a goal page, a run page
  that spans both accounts (the plan names the fixture keys).
- **Mockups**: `docs/design/2026-11-27-multi-account/` (Home, Weeks, the Runs view with a row opened, a change page; 1440
  light and dark, 375 dark), drawn on the throwaway branch `claude/multi-account-mock` with faked values and the
  label "Lantern", which the real fixtures can't use (a fixture project holds it). This document wins where they
  differ: they were redrawn after approval (f051f30) and match it, and they don't draw the Sessions lists or Home's feed.
- **Components**: existing `DataList`, `Num`, `Unknown`, `Pairs`, `GroupHead`, `Panel`, `Chart`,
  `ReporterMark`; `Lines` gains a plain-table form beside it for Home's "This week" and Usage estimates, which are
  plain in-panel tables (`Lines` is shadcn's `TableRow`); adapted `usageColumn` and `FABLE_FACT` (`RunsTable`), `estimateFacts` and `backdropUsage`
  (`ChangePage`), `WorkPage`'s totals, `WeekTiles`, `WeeklyCharts` (the usage chart drawn once per account),
  `WeeksPage`, `Feed`, `RunPage`'s header; new: none.

## Left to the builder

- Field names in the response types, and the label helper's name.
- Which fixtures carry which invented values, within the rules above.
- How the chart grid places an odd number of tiles (Weeks gains one tile per account, Home one chart per account),
  within `DESIGN.md`.
