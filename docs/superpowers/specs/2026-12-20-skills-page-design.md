# Skills page: the skills the workflow relies on, and the last skills check

Status: approved by the owner on 2026-12-20, after the grilling, with its captures. Goal: kits. Path: Full (a new import column and migration, a reworked
view, response, route and page, showing mode, fixtures). Build waits for gilead's skills check spec
(`docs/superpowers/specs/2026-12-20-skills-check-design.md` on gilead's `claude/find-skills-design`) to be approved and
its export shape settled; where that shape moves, this design follows it. Captures: `docs/design/2026-12-20-skills/`, rendered on the real components with invented data from a throwaway
worktree cut from `main` at `73648ec` (1440 light and dark, 768 dark, 375 light and dark, and 1440 and 375 with every row opened), re-rendered after the
grilling. The captures' opened rows show each overlap and conflict with its reason.

## Intent

The Skills page today is a table of skill loads over a period. The owner never used it, and to someone who does not
know the workflow it says little: Home's Skills and commands table already counts the same loads.

Gilead is adding `/skills-check`, which reviews the skills the workflow relies on against their upstream changes, checks
them for overlap and conflict, and updates them only with the owner's yes. Its reporter exports the last check as a
top-level `skills_check` key.

The page becomes the place to explore the workflow's skills: **which skills does the workflow rely on, what does each do
there, and is each one current and earning its place?** It serves the owner monitoring the skills, and a visitor who
does not know the workflow reading what each skill is for.

## Goals

- One row per skill the last check lists (lock file skills and those installed elsewhere: plugins, local and built-in),
  with its role in the workflow, its summary, its upstream state and the owner's last decision, and the overlaps and
  conflicts found.
- The check's own state: when it last ran and whether one is due.
- A usage hint per skill, from facts edward already holds: the period's runs and sessions that loaded it, the times it
  was required and missing, its last load. A relied-on skill nobody loads shows as a muted zero beside its decision.

## Non-goals

- A history of checks. Only the latest check is shown (the owner); each import replaces it.
- A Home feed item for a due check (the owner, for now).
- Suggestions of new skills. The reporter exports `skills_check.searches`, but suggestions are a follow-up the owner
  parked, as is whether they come from edward or from the workflow itself; this change neither reads nor shows
  `searches`.
- The old loads table: it goes. Home's Skills and commands keeps counting loads, typed commands included.
- A skill loaded but not relied on (not in the check): it is not listed here; Home still counts it.
- Changes to roland or gilead from this repo: what the page needs went to gilead as requests (below).

## Anti-goals

- A summary or role written by edward or a model. The text comes from the reporter, so it follows the workflow as its
  rules change.
- A null read as zero or empty: a missing `skills_check`, a null `last`, `upstream`, `role` or any other unknown fact
  shows as unknown.
- A due date worked out here: the 30-day rule is gilead's; the page shows the reporter's `due`.

## Constraints

- The data rules hold: every fact comes from the reporter, nothing is parsed here, raw exports are kept.
- The loader accepts an export with no `skills_check` key (older reporters).
- `skills_check` is exported whole in every mode, `--changed-since` included (gilead's spec), so it is a whole-export
  fact, not a unit.
- No dependency is added. `DESIGN.md` and `## Code conventions` hold.

## Approaches

Where the check is stored decided the build:

- **A. A new column on each import** (chosen by the owner). A nullable JSON `skills_check` on `imports`, beside
  `totals`, `categories` and `accounts`, read through `lastGoodImport`: the pattern edward already uses for whole-export
  facts, one generated migration.
- **B. A row in `state`**, replaced on each import. No column, but `state` holds edward's own state (the cursor, showing
  mode), not an export's facts.
- **C. Each skill as a unit** beside runs and sessions: brings missing-since, merging and warnings that a whole-export
  snapshot does not need.

The page's text: **the reporter exports each skill's description and role** (the owner), over edward writing the roles
(stale as rules change, against "facts only from the reporter") or the labeller writing summaries (guesses what gilead
knows).

## Design

### The shape read

`ReportSchema` gets `skills_check: SkillsCheckSchema.nullish()`, every field `.nullish()` as the convention says:

- `last` (a time), `due` (bool), `skills` (a list).
- Each skill (gilead's **Key names**, at `12e50e0`): `name`, `description`, `role`, `kind`, `source`,
  `version_before`, `version_after`, `upstream_changed` (bool), `decision`, `redirect`, `overlaps` and `conflicts`
  (each a list of `{ skill, reason }`), and `lock_updated_at`. Every time is ISO 8601 in UTC ending `Z`.

`kind` and `decision` are read as strings, not enums, so a new value never fails an import; the page labels the known
ones (`lock`, `plugin`, `local`, `builtin`; `updated`, `held`, `turned_off`) and shows any other through the slug with
spaces, capitalised, as `kindLabel` does. `searches` is left out of the schema, so it is stripped, until the suggestions
follow-up reads it.

### Storage

- `imports` gets a nullable JSON `skills_check` column (`text` in `json` mode), migration generated by `drizzle-kit`.
- `importReport` stores the export's `skills_check` as the loader read it, null when the export has none.
- `lastGoodImport` returns it. It is a stored fact like `totals` (nothing in `unit_versions` rebuilds it), so the
  stored-facts convention gains it.

### The view and response

`skillsView` keeps its inputs and adds `skillsCheck` (the last good import's, through the route's `lastGoodImport`):

- `SkillsResponse` becomes `{ check: SkillsCheckView | null }`, null when the last good import has no `skills_check`
  (or there is no import).
- `SkillsCheckView`: `last` (time or null), `due` (bool or null), and `skills`: per skill the check's facts plus
  `runs`, `missing` and `lastLoaded`, the period's usage.
- The usage is today's computation with two changes: the query takes only `weeks` (no path or project filter, so
  `skillsView` passes none: every run's and session's loads in the period count, and `missing` is over `periodUnits`
  of the period alone), and each load's, missing skill's
  and typed trigger's name first goes through `commandSkill` (the reporter records `superpowers:brainstorming`), so a
  unit that loaded a skill under both names counts once and its last load is the latest of both. A check skill joins
  the usage row of its own `commandSkill` name; a skill with no usage row has `runs` 0, `missing` 0 and `lastLoaded`
  null: the export lists every load, so no load in the period is a known zero, not unknown. Two check skills sharing a
  name (a plugin and a local skill) show the same usage, since the loads cannot tell them apart (my call).
- `source` is the lock's `owner/repo` or a plugin's `<plugin>@<marketplace>`, null for local and built-in skills, and
  never a path (gilead's spec); the `leaks` check covers the home folder as it does today.
- `last` and `lock_updated_at` are read through `parseTime` and shown through `Time`.
- With a scope, every text from the check (name, description, role, source, redirect, overlaps, conflicts) goes
  through `maskText` before the join, so names that mask alike still join the same usage row, and the view's tests
  run the `leaks` check.
- `skillSums` stays for Home's `usageSums` and check:real.

### The page

```
Skills

Last check  Period [Last 4 weeks ▾]
Ran Dec 20, 10:20   Due No   Skills 9
┌─────────────────┬────────────────────────────┬──────────┬──────────┬──────────┬───────────┬──────────┐
│ Skill           │ Role                       │ Upstream │ Decision │ Overlaps │ Conflicts │ Runs and │
│                 │                            │          │          │          │           │ sessions │
│ ▸ brainstorming │ Opens every Full and Small │ Changed  │ Updated  │        1 │         0 │       14 │
│ ▸ simplify      │ Runs once before the final │ Built in │ –        │        0 │         0 │        9 │
│ ▾ find-skills   │ Searches the ecosystem     │ –        │ –        │        0 │         0 │        0 │
│     Summary  Helps users discover and install agent skills.                                     │
│     Kind  Lock file   Source  example/skills   Lock updated  Nov 30                              │
│     Version before  a1b2c3d   Version after  a1b2c3d   Required but missing  0   Last loaded  –  │
└─────────────────┴────────────────────────────┴──────────┴──────────┴──────────┴───────────┴──────────┘
```

- **Filters:** only the Period select, in the Last check section's title row (`aside`), since it drives only the usage
  facts (the owner). Path and Project go: a path filter left sessions out of Runs and sessions, and Home and Work slice
  usage by path and project already. `ListFilters` gains a way to leave Project out, beside its `paths` prop, so the
  period select stays one control (reuse, not a copy).
- **Last check:** a `Section` titled "Last check" on the backdrop, its facts as `Pairs inline="over" backdrop`: Ran
  (`Time`, or "No check yet" when `last` is null, since gilead's null means none ever ran), Due ("Yes", "No", or
  `Unknown backdrop`; plain primary ink, since text on the backdrop takes no status ink, and the word carries it),
  Skills (the count). The list sits in the same section, under the facts.
- **The list:** a `DataList` of the check's skills, sorted by name:
  - Skill (`names`; its name wraps at a hyphen, `whitespace-normal` through `textClass`, never inside a word), Role
    (`wide`), Upstream, Decision, Overlaps and Conflicts (`num`, each the count of its entries, zero muted, so sorting
    by Conflicts brings them to the top: the owner's consistency risk at first glance), Runs and sessions (`num`).
  - Default order by name; every column sorts on a header click (the owner).
  - Upstream: a `lock` skill's "Changed", "No change" or `Unknown`'s dash read "not known"; any other kind its kind's
    label ("Plugin", "Local", "Built in"), since it has no upstream check.
  - Decision: "Updated", "Held", "Turned off", or the dash read "no decision" when null.
  - Opened row facts, through `Pairs text`: Summary, Kind, Source, Redirect (a hold's line), Version before, Version
    after (the SHA's first 7 characters, as git shortens it), Lock updated, Overlaps, Conflicts (each entry on its own line, the other skill's name then its reason: "grill-me: both
    question a design before approval"), Required but
    missing, Last loaded. Empty facts are left out, as `DataList` does; a version outside the lock file is null by
    definition and left out; a lock skill's null version shows the dash.
  - Under 768 px, Role, Upstream, Decision, Overlaps and Conflicts fold into the opened row's top, as `DataList` does, leaving Skill and
    Runs and sessions at first glance: with Role kept, the 375 px capture scrolled sideways.
- **States:** loading and error as today ("Loading the skills…"; the error `State`). With `check` null, the Last check
  section shows one `Line` (primary ink, on the backdrop) and no Period select, "No skills check facts: the export is from before the reporter exported the skills
  check.", as Models' advisor line, and no list. With `last` null (no check yet; gilead exports an empty
  `skills` then), the facts read "No check yet" and the list's `EmptyRow` says "The skills show here after the first
  skills check." (the owner: accept the gap until the first check, which is offered at the first session with no
  stamp). With a check and no skills, the `EmptyRow` says "The last check listed no skills." With `skills` null (gilead: the result file exists
  but can't be read), the skills are unknown, not none: the list is replaced by one `Line`, "The last check's skills
  couldn't be read.", and the Skills fact shows `Unknown backdrop`; `SkillsCheckView.skills` is `CheckedSkill[] |
  null` for it. (Added after approval, from gilead's plan review: null `skills` means unreadable, `[]` means no check
  has run.)
- **Explanatory text:** one line under the list, in a `Details` titled "How usage is counted": the period chooses the
  runs and sessions counted in Runs and sessions, Required but missing and Last loaded, and every other fact is the
  last check's. It stays because nothing drawn says which columns the period drives; it replaces today's "How skills
  are counted".
- Labels go in `format.ts`: a kind's through a map of its two exceptions ("Lock file", "Built in") over `countName`, upstream's through one function of kind and flag, and a decision's through `countName` itself, which already gives "Updated", "Held" and "Turned off" (reuse, after the plan simplify).

### UI kit points

- **The question:** which skills does the workflow rely on, what does each do there, and is each current and used?
- **States:** loading, error, no `skills_check` (above), a check with no skills, `last` null.
- **Widths:** 375, 768 and 1440 px: under 768 the list folds Role, Upstream, Decision, Overlaps and Conflicts; nothing of a first glance scrolls
  sideways (`data-list`).
- **Screens:** `/skills`.
- **Components:** existing: `PageTitle`, `Section`, `Pairs`, `DataList`, `Unknown`, `Time`, `State`, `Details`,
  `ListFilters` (adapted: Project can be left out). None new.

### Fixtures and tests

- `report-work.json`, the last export dev:fixtures imports, gains an invented `skills_check` covering each kind, each
  decision, a null `upstream`, a null `role`, an overlap and a conflict, and a skill with no loads. The older fixtures
  stay without the key, so every export without it still imports (`reportFixtures`).
- Server: the import stores and returns `skills_check` (null without the key); `skillsView`'s join, its unknowns and
  its showing-mode `leaks` check.
- Web: `SkillsPage` stories for loading, error, no facts, empty and full, the opened row, and 375 px; the `/skills`
  screens baselines and the shell checks updated.
- check:real: its skills line (skillSums against `totals.skills`) is unchanged, and its showing check still fetches
  `/api/skills`.

### Conventions this adds

- `imports.skills_check` joins the stored facts (`units.missing_since`, `imports` …), carried over by any migration.
- The Skills page's rows are the last good import's `skills_check.skills`, each joined to the period's `skillSums` row
  by `commandSkill`; a skill the check does not list is not on the page.

## Requests to gilead

Sent to the gilead design session and now in its spec at `4d44bb6` and after: each skill's `name`, `description`,
`role` and `kind`; skills installed elsewhere exported; the version as the folder's git tree SHA; `redirect` for a
hold; `searches` exported; `skills_check` whole in every mode. After the builder check, also in at `12e50e0`: the
key names, every time in UTC ending `Z`, and `source` never a path. Nothing is open there for this page.

## Settled

From the grilling (owner, 2026-12-20):

- Before the first check, an empty state, not a list of installed skills without roles.
- Default order by name, every column sortable.
- karpathy-guidelines shows a false zero today: its session-start block is recorded as `startup`, not a load. Gilead
  fixes the reporter as its own change ("Reporter: count the karpathy-guidelines startup block as a load"); edward adds
  no special case, and shows 0 until that change merges.
- Only the Period filter, in the Last check section's title row.
- Overlaps and Conflicts as count columns at first glance.

Before:

- The latest check only; no feed item for now (owner).
- Usage hints now; search results requested from gilead; suggestions a parked follow-up, its source (edward or the
  workflow) undecided (owner).
- The old loads table goes; the page lists the skills the workflow relies on, with summary and role (owner).
- Description and role exported by the reporter (owner).
- Stored as a new column on `imports` (owner).
- The page's layout, the unknowns' wording, the column folds and the explanatory line: my calls, shown in the captures.
- After the builder check, my call: load names normalised through `commandSkill` before summing. The source and time
  questions it raised were settled by gilead's spec.

## Left to the builder

- Any key gilead's approved spec renames after `12e50e0`.
