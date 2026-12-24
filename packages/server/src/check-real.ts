// Runs the configured reporter once and says whether the loader reads its output: the version, the failing field
// paths, the run key counts, the count of the reporter's unit keys that differ from the app's, the weeks, run time
// groups, step kinds, rules, unit figures, usage weeks and context weeks whose sums differ from the reporter's totals,
// the count of skills, of models, of the kit reviews' figures and of units whose phases differ from their models and
// advisor, whether the units' usage adds up by change and by goal, the counts of units carrying each Work fact, of
// summary references and of their pages stored, missing and held back by showing mode, and the leaks showing mode lets
// through, each by route and kind. It prints no value from the data but those weeks' dates, and
// no skill, agent or kit name, since a project can name one. Usage:
// `pnpm --filter @cwd/server check:real [dataDir]`; the data dir defaults to the real one.
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  loadReport,
  modelsCost,
  PATHS,
  splitSessionId,
  unitPcts,
  type AccountPct,
  type Estimates,
  type KitsResponse,
  type RunEntry,
  type RunsResponse,
  type SessionEntry,
  type SummaryResponse,
  type WorkResponse,
} from '@cwd/shared';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { importReport } from './db/import.ts';
import { openDb } from './db/open.ts';
import { listUnits, setSeenAt, setShowing, type StoredUnit } from './db/read.ts';
import { missingHashes, pageText, summaryRefs, summaryStore } from './db/summaries.ts';
import { goalKey, projectKey, runKey, sessionKey } from './keys.ts';
import { fetchPages, runReporter } from './reporter.ts';
import { contextSums } from './views/context.ts';
import { weekSums } from './views/home.ts';
import { dispatchCost, kitsOf, reviewSums } from './views/kits.ts';
import { modelSums } from './views/models.ts';
import { storedBranches, storedNames, storedSessionRoots } from './views/runs.ts';
import { forbiddenStrings, leaks } from './views/scope.ts';
import { skillSums } from './views/skills.ts';
import { cr6Of, ruleSums, stepSums, unitSums } from './views/steps.ts';
import { changeSummary, runSummary } from './views/summaries.ts';
import { runTime } from './views/weeks.ts';
import { goalHomes, goalView, levels } from './views/work.ts';

/** A JSON value with its strings left out, so leaks finds only its keys, each still in its place. */
const withoutStrings = (json: unknown): unknown =>
  JSON.parse(JSON.stringify(json, (_, value) => (typeof value === 'string' ? null : value)));

/** A JSON value's leaf values, at any depth. */
const values = (json: unknown): unknown[] =>
  json && typeof json === 'object' ? Object.values(json).flatMap(values) : [json];

type Counts = Record<string, number | null | undefined> | null | undefined;

/** The keys of the records, each once. */
const keysOf = (...records: (object | null | undefined)[]) => [
  ...new Set(records.flatMap((record) => Object.keys(record ?? {}))),
];

/** Whether two counts agree on every key, a missing or null count being 0. */
const sameCounts = (a: Counts, b: Counts) => keysOf(a, b).every((key) => (a?.[key] ?? 0) === (b?.[key] ?? 0));

/** A cost to the cent (or a share to 0.01 points), null when unknown. */
const cents = (cost: number | null | undefined) => (cost == null ? null : Math.round(cost * 100));

/** Whether two lists of usage parts agree per account on each limit, to 0.01 points, a missing or null value being 0. */
function sameParts(a: AccountPct[], b: AccountPct[]): boolean {
  const sums = (parts: AccountPct[], limit: 'all' | 'fable') => {
    const byAccount = new Map<string | null, number>();
    for (const part of parts) byAccount.set(part.account, (byAccount.get(part.account) ?? 0) + (part[limit] ?? 0));
    return byAccount;
  };
  return (['all', 'fable'] as const).every((limit) => {
    const [x, y] = [sums(a, limit), sums(b, limit)];
    return [...new Set([...x.keys(), ...y.keys()])].every((key) => cents(x.get(key) ?? 0) === cents(y.get(key) ?? 0));
  });
}

/**
 * A figure's line: how many of its keys differ, then, when named, their names (never a value); null differ when the
 * export's totals lack the figure (the old reporter's).
 */
function differLine(label: string, compared: string, differ: string[] | null, named = true): void {
  if (differ === null) return console.log(`${label}: not in the export`);
  console.log(`${label}: ${compared}${differ.length} differ`);
  if (named) for (const key of differ) console.log(key);
}

const config = loadConfig(process.argv[2]);
const result = await runReporter(config.reporterCommand, config.reporterTimeoutMs);
if (!result.ok) {
  // The summary only: the full error can hold stderr's last line, which may name a path or session ID.
  console.error(result.summary);
  process.exit(1);
}

const json = result.json as { version?: unknown; runs?: unknown; sessions?: unknown } | null;
console.log(`version: ${typeof json?.version === 'number' ? json.version : 'none'}`);

const loaded = loadReport(result.json);
console.log(loaded.ok ? 'fields: none' : loaded.fields.join('\n'));

// Counted on the raw runs, so a bad shape elsewhere still gives the counts; a run that isn't an object has no key.
const runs = Array.isArray(json?.runs) ? (json.runs as unknown[]) : [];
const keys = runs.map((run) => (typeof run === 'object' && run !== null ? runKey(run as RunEntry) : null));
const present = keys.filter((key) => key !== null);
console.log(`run keys: ${present.length - new Set(present).size} duplicates, ${keys.length - present.length} missing`);

// The reporter's unit keys against the app's, since an export's removed keys match stored units only if the recipes
// agree. A run with no app key is left out, as run keys counts it missing; a session with no string file differs
// unhashed, as sessionKey would throw on it.
const sessions = Array.isArray(json?.sessions) ? (json.sessions as unknown[]) : [];
type Keyed = { key: string; file?: unknown };
const keyed = (units: unknown[]) =>
  units.filter((unit): unit is Keyed => typeof (unit as Keyed | null)?.key === 'string');
const keyedRuns = keyed(runs).filter((run) => runKey(run as RunEntry) !== null);
const keyedSessions = keyed(sessions);
const keysDiffer = [
  ...keyedRuns.filter((run) => run.key !== runKey(run as RunEntry)),
  ...keyedSessions.filter((s) => typeof s.file !== 'string' || s.key !== sessionKey(s as SessionEntry)),
].map((unit) => unit.key);
const compared = keyedRuns.length + keyedSessions.length;
differLine('reporter keys', `${compared} compared, `, compared ? keysDiffer : null, false);

if (!loaded.ok) process.exitCode = 1;
else {
  const { runs: entries, sessions: sessionEntries, totals } = loaded.report;
  const accounts = loaded.report.accounts ?? [];
  // The app's week sums over the export's runs alone (the reporter's week rows hold no sessions) against the export's
  // totals.weeks, every field, cost to the cent with a null read as 0 on both sides, since the reporter writes 0.0
  // where the dashboard writes null.
  const sums = weekSums(entries, [], accounts);
  const weeks = totals.weeks ?? [];
  const differ = weeks.filter((week) => {
    const sum = sums.get(week.week ?? '');
    return (
      !sum ||
      PATHS.some((path) => sum.runs[path] !== (week.runs?.[path] ?? 0)) ||
      !sameCounts(sum.findings, week.findings) ||
      !sameCounts(
        { tasks: sum.tasks, fix_rounds: sum.fixRounds, stops: sum.stops, later_fixes: sum.laterFixes },
        { tasks: week.tasks, fix_rounds: week.fix_rounds, stops: week.stops, later_fixes: week.later_fixes },
      ) ||
      sum.minutesPerRun !== (week.minutes_per_run ?? null) ||
      cents(sum.cost ?? 0) !== cents(week.cost ?? 0)
    );
  });
  console.log(`weeks: ${weeks.length} compared, ${differ.length} differ`);
  for (const week of differ) console.log(week.week);
  // The runs' usage estimates per week and account against the reporter's (a row with no pct_by_account read as one
  // entry of the null account, as unitPcts reads a unit), and its not-estimated count; only the weeks are named.
  differLine(
    'usage',
    `${weeks.length} compared, `,
    weeks.some((week) => week.all_pct !== undefined)
      ? weeks
          .filter((week) => {
            const estimates = sums.get(week.week ?? '')?.estimates;
            return (
              !estimates ||
              !sameParts(estimates.byAccount, unitPcts(week)) ||
              estimates.notEstimated !== (week.pct_unknown ?? 0)
            );
          })
          .map((week) => week.week ?? '')
      : null,
  );

  // The other pages' sums over every run (and session, for skills) of the export against its all-time totals.
  const time = runTime(entries);
  const groups = [
    ['with_waves', time.withWaves],
    ['without_waves', time.withoutWaves],
  ] as const;
  const runTimes = totals.run_time;
  differLine(
    'run time',
    'compared, ',
    runTimes
      ? groups
          .filter(([name, got]) => {
            const want = runTimes[name];
            return (
              !sameCounts({ runs: got.runs, timed: got.timed }, { runs: want?.runs, timed: want?.timed }) ||
              got.medianMinutes !== (want?.median_minutes ?? null)
            );
          })
          .map(([name]) => name)
      : null,
  );

  const board = totals.scoreboard;
  const steps = stepSums(entries);
  differLine(
    'steps',
    `${steps.length} compared, `,
    board
      ? steps
          .filter((row) => {
            const want = board[row.step];
            const out = (...keys: string[]) => keys.reduce((n, key) => n + (want?.outcomes?.[key] ?? 0), 0);
            return (
              !want ||
              !sameCounts(
                { ran: row.ran, found: row.found, fixed: row.fixedOrApplied, declined: row.declined },
                { ran: want.ran, found: want.found, fixed: out('fixed', 'applied'), declined: out('declined') },
              ) ||
              !sameCounts(
                { deferred: row.deferred, open: row.openOrToOwner },
                { deferred: out('deferred'), open: out('open', 'to_owner') },
              ) ||
              !sameCounts(row.counts, want.counts) ||
              !sameCounts(row.tokens, want.tokens) ||
              cents(row.cost ?? 0) !== cents(want.cost ?? 0)
            );
          })
          .map((row) => row.step)
      : null,
  );

  // The kit reviews and their dispatches' cost, summed over kits plus those in no kit; a count only, since a project can
  // name a kit.
  const sum = (values: (number | null | undefined)[]) => values.reduce<number>((n, value) => n + (value ?? 0), 0);
  const kitKeys = [...new Set(entries.flatMap(kitsOf)), null];
  const kitRan = sum(kitKeys.map((kit) => reviewSums(entries, kit, 'kit_review').ran));
  const kitCost = sum(
    kitKeys.flatMap((kit) =>
      entries.map((run) => dispatchCost(run, (d, k) => d.kind === 'kit_review' && k === kit)),
    ),
  );
  const kitReview = board?.kit_review;
  differLine(
    'kits',
    '2 compared, ',
    kitReview
      ? [kitRan === (kitReview.ran ?? 0), cents(kitCost) === cents(kitReview.cost ?? 0)]
          .filter((same) => !same)
          .map(() => '')
      : null,
    false,
  );

  const rules = ruleSums(entries);
  const sameOffers = keysOf(rules.offers, totals.offers).every((skill) =>
    sameCounts(rules.offers[skill], totals.offers?.[skill]),
  );
  differLine(
    'rules',
    '',
    board
      ? Object.entries({
          failing_test: sameCounts(rules.failingTest, board.failing_test),
          fix_round_cap: sameCounts(rules.fixRoundCap, board.fix_round_cap),
          stop_rule: rules.stopRule === (board.stop_rule?.stops ?? 0),
          offers: sameOffers,
        })
          .filter(([, same]) => !same)
          .map(([name]) => name)
      : null,
  );

  // Every skill, a skill required but never loaded included, with its loads, last load and missing count.
  const skills = new Map(skillSums([...entries, ...sessionEntries]).map((row) => [row.name, row]));
  const skillTotals = totals.skills;
  const skillNames = keysOf(Object.fromEntries(skills), skillTotals);
  differLine(
    'skills',
    `${skillNames.length} compared, `,
    skillTotals
      ? skillNames.filter((name) => {
          const [got, want] = [skills.get(name), skillTotals[name]];
          return (
            !sameCounts({ runs: got?.runs, missing: got?.missing }, { runs: want?.runs, missing: want?.missing }) ||
            (got?.last ?? null) !== (want?.last ?? null)
          );
        })
      : null,
    false,
  );

  const models = modelSums(entries);
  const modelTotals = totals.models;
  differLine(
    'models',
    '',
    modelTotals
      ? [
          ...keysOf(models.agents, modelTotals.agents).filter((name) => {
            const [got, want] = [models.agents[name], modelTotals.agents?.[name]];
            return !sameCounts(got?.requested, want?.requested) || !sameCounts(got?.actual, want?.actual);
          }),
          ...PATHS.filter((path) => !sameCounts(models.main[path], modelTotals.main?.[path]?.actual)),
        ]
      : null,
    false,
  );

  // The dispatch guard, startup and advisor over every run and session against the scoreboard's and totals.advisor,
  // cost to the cent and share to 0.01 points. Only the figures unitSums gives are compared: it gives none the
  // export's units predate (cr6Of), as the pages show none, and the line is not in the export when it gives none.
  const { dispatchGuard, startup, advisor } = unitSums(entries, sessionEntries, cr6Of(entries, sessionEntries));
  const wantAdvisor = totals.advisor;
  const scalars = (a: { calls?: number | null; notes?: number | null; changed?: number | null; missing?: number | null }) => ({
    calls: a.calls,
    notes: a.notes,
    changed: a.changed,
    missing: a.missing,
  });
  const unitFigures = {
    ...(dispatchGuard && {
      dispatch_guard: !!board?.dispatch_guard && sameCounts(dispatchGuard, board.dispatch_guard),
    }),
    ...(startup && { startup: !!board?.startup && sameCounts(startup, board.startup) }),
    ...(advisor && {
      advisor:
        !!wantAdvisor &&
        sameCounts(scalars(advisor), scalars(wantAdvisor)) &&
        sameCounts(advisor.tokens, wantAdvisor.tokens) &&
        sameCounts(advisor.failed, wantAdvisor.failed) &&
        keysOf(advisor.byRole, wantAdvisor.by_role).every((role) => {
          const [got, want] = [advisor.byRole[role], wantAdvisor.by_role?.[role]];
          return (got?.calls ?? 0) === (want?.calls ?? 0) && (got?.flagged ?? false) === (want?.flagged ?? false);
        }) &&
        cents(advisor.cost) === cents(wantAdvisor.cost) &&
        cents(advisor.share) === cents(board?.advisor?.share),
    }),
  };
  differLine(
    'units',
    '',
    Object.keys(unitFigures).length
      ? Object.entries(unitFigures)
          .filter(([, same]) => !same)
          .map(([name]) => name)
      : null,
  );

  // The weekly context over every run and session against totals.context, week by week; a week in only one differs.
  const context = contextSums(entries, sessionEntries);
  const contextTotals = totals.context;
  const contextWeeks = new Map((contextTotals ?? []).map((row) => [row.week ?? '', row]));
  const contextNames = keysOf(Object.fromEntries(context), Object.fromEntries(contextWeeks)).sort();
  differLine(
    'context',
    `${contextNames.length} compared, `,
    contextTotals
      ? contextNames.filter((week) => {
          const [got, want] = [context.get(week), contextWeeks.get(week)];
          return (
            !got ||
            !want ||
            !sameCounts(
              { calls: got.calls, tokens: got.tokens, units_over_cap: got.unitsOverCap },
              { calls: want.calls, tokens: want.tokens, units_over_cap: want.units_over_cap },
            ) ||
            got.maxTokens !== (want.max_tokens ?? null) ||
            !sameCounts(got.toolResults, want.tool_results) ||
            !sameCounts(got.sweeps, want.sweeps)
          );
        })
      : null,
  );

  // Each run's and session's phases against its own models cost and advisor, cost to the cent, a missing figure 0; a
  // count only, since a unit can name a project.
  const phased = [...entries, ...sessionEntries].filter((unit) => unit.phases != null);
  differLine(
    'phases',
    `${phased.length} compared, `,
    phased.length
      ? phased
          .filter(({ phases, models, advisor }) => {
            const list = phases ?? [];
            return (
              cents(sum(list.map((phase) => modelsCost(phase.models)))) !== cents(modelsCost(models) ?? 0) ||
              sum(list.map((phase) => phase.advisor?.calls)) !== (advisor?.calls ?? 0) ||
              cents(sum(list.map((phase) => phase.advisor?.cost))) !== cents(advisor?.cost ?? 0)
            );
          })
          .map(() => '') // a count only: differLine prints no name
      : null,
    false,
  );

  // Showing mode on the first root, in a fresh database in a temp folder (never the real one): every response's
  // forbidden strings (forbiddenStrings, and the home folder) are counted, never printed.
  const dir = mkdtempSync(join(tmpdir(), 'cwd check real '));
  const db = openDb(join(dir, 'dashboard.sqlite'));
  try {
    importReport(db, loaded.report, result.json as { runs: unknown[]; sessions: unknown[]; totals: unknown }, new Date());
    const pagesFailed = await fetchPages(db, config, () => new Date());
    const storedRuns = listUnits(db, 'run');
    const storedSessions = listUnits(db, 'session');
    const units = [...storedRuns, ...storedSessions];
    const work = levels(storedRuns, storedSessions, accounts);

    // Every stored unit's known usage estimates against the changes' plus the loose sessions', and against the goals'
    // pages' plus No goal's, per account, to 0.01 points, so a unit counted twice or dropped shows; only the two sums
    // are named.
    const unitParts = (unit: StoredUnit<RunEntry | SessionEntry>) => unitPcts(unit.merged);
    const estimateParts = (estimates: Estimates | undefined) => estimates?.byAccount ?? [];
    const names = storedNames(storedRuns);
    const store = summaryStore(db);
    const goalParts = (goal: string) =>
      estimateParts(
        goalView({ runs: storedRuns, sessions: storedSessions, key: goalKey(goal), scope: null, names, accounts, store })
          ?.estimates,
      );
    const workParts = {
      changes: [...work.changes.flatMap((change) => estimateParts(change.estimates)), ...work.loose.flatMap(unitParts)],
      goals: [
        ...[...goalHomes(work).keys()].flatMap(goalParts),
        ...work.changes.filter((change) => !change.goal).flatMap((change) => estimateParts(change.estimates)),
        ...work.loose.filter((session) => !session.merged.goal).flatMap(unitParts),
      ],
    };
    const unitsParts = units.flatMap(unitParts);
    differLine(
      'work',
      '2 compared, ',
      Object.entries(workParts)
        .filter(([, parts]) => !sameParts(parts, unitsParts))
        .map(([name]) => name),
    );
    // How many stored units carry each Work fact, and the starters no stored session has, so a renamed or reshaped
    // field shows as zeros.
    const carrying = (list: StoredUnit<RunEntry | SessionEntry>[], fact: 'headline' | 'goal' | 'spec' | 'started_by') =>
      list.filter((unit) => (unit.merged as Partial<Record<typeof fact, unknown>>)[fact] != null).length;
    const sessionKeys = new Set(storedSessions.map((session) => session.key));
    const starters = storedSessions.flatMap((session) => session.merged.started_by?.key ?? []);
    console.log(
      `work facts: ${carrying(storedRuns, 'headline')} headline, ${carrying(units, 'goal')} goal, ` +
        `${carrying(units, 'spec')} spec, ${carrying(storedSessions, 'started_by')} started_by, ` +
        `${starters.filter((key) => !sessionKeys.has(key)).length} starters not stored`,
    );

    // The summary references and how many of their pages, each once, are stored, missing or too large to ask for; a
    // failed page command prints a fixed line, since its error can name a hash or a path.
    const refs = summaryRefs(db);
    const referenced = new Set(refs.map((ref) => ref.hash));
    const missing = missingHashes(db).length;
    const tooLarge = referenced.size - store.stored.size - missing;
    console.log(
      `summaries: ${refs.length} references, ${store.stored.size} pages stored, ${missing} missing` +
        (tooLarge ? `, ${tooLarge} too large` : ''),
    );
    if (pagesFailed) console.log('summary pages: not fetched');

    // Everything was seen before the import, so the home feed holds every run and warning.
    setSeenAt(db, new Date(0));
    const branches = storedBranches(storedRuns);
    const roots = [...branches.keys()].sort();
    const shown = roots.slice(0, 1);
    setShowing(db, shown.map(projectKey));
    const files = [...sessionEntries.map((s) => s.file), ...entries.map((run) => run.window?.transcript)];
    const sessionIds = files.flatMap((file) => splitSessionId(file ?? '').sessionId ?? []);
    const sessionRoots = storedSessionRoots(storedSessions);
    const homes = goalHomes(work);
    // The home folder too, so any path under it is a leak.
    const strings = forbiddenStrings(roots, branches, shown, sessionIds, sessionRoots, homes, accounts);
    const forbidden = [...strings.forbidden, homedir()];
    const app = createApp({
      db,
      port: config.port,
      requestImport: () => {},
      importing: () => false,
      webDist: null,
      now: () => new Date(),
      aliases: config.aliases,
      labeller: null,
    });
    // A route's error goes to the catch below, not to Hono's log.
    app.onError((error) => {
      throw error;
    });
    const request = (path: string) => app.request(path, { headers: { Host: `localhost:${config.port}` } });
    const get = async (path: string) => (await request(path)).json();
    const list = (await get('/api/runs?weeks=52')) as RunsResponse;
    const paths = [
      '/api/status',
      '/api/showing',
      '/api/home',
      '/api/findings?weeks=52',
      '/api/weeks?weeks=52',
      '/api/steps?weeks=52',
      '/api/skills?weeks=52',
      '/api/models?weeks=52',
      '/api/compliance?resolved=1&weeks=52',
      '/api/sessions?weeks=52',
      '/api/context?weeks=52',
      '/api/spend?weeks=52',
    ];
    // Work's listed goals and changes, each page fetched too.
    const listed = (await get('/api/work?weeks=52')) as WorkResponse;
    const changePages = listed.goals.flatMap((goal) => goal.rows.map((row) => `/api/work/changes/${row.key}`));
    const goalPages = listed.goals.flatMap((goal) => (goal.key ? [`/api/work/goals/${goal.key}`] : []));
    // The Kits page's default kit, then each kit it lists, printed as one route, since a project can name a kit.
    const kits = (await get('/api/kits?weeks=52')) as KitsResponse;
    const kitPages = kits.kits.map((kit) => `/api/kits?weeks=52&kit=${encodeURIComponent(kit)}`);
    const pages = list.runs.map((run) => `/api/runs/${run.key}`);
    // Each listed change's and run's summary.
    const summaries = [
      ...listed.goals.flatMap((goal) => goal.rows.map((row) => ({ of: 'change' as const, key: row.key }))),
      ...list.runs.map((run) => ({ of: 'run' as const, key: run.key })),
    ];
    const summaryPaths = summaries.map(({ of, key }) => `/api/summaries/${of}/${key}`);
    const routes = [
      '/api/runs?weeks=52',
      '/api/work?weeks=52',
      '/api/kits?weeks=52',
      ...paths,
      ...pages.map(() => '/api/runs/:key'),
      ...changePages.map(() => '/api/work/changes/:key'),
      ...goalPages.map(() => '/api/work/goals/:key'),
      ...kitPages.map(() => '/api/kits?weeks=52'),
      ...summaries.map(({ of }) => `/api/summaries/${of}/:key`),
    ];
    const fetched = [...paths, ...pages, ...changePages, ...goalPages, ...kitPages];
    const facts = (await Promise.all(summaryPaths.map(get))) as SummaryResponse[];
    const bodies = [list, listed, kits, ...(await Promise.all(fetched.map(get))), ...facts];
    // The references of the listed units whose page is stored and whose summary showing mode answers as none; a change
    // of one run shows that run's (its `of`), counted there.
    const changesByKey = new Map(work.changes.map((change) => [change.key, change]));
    const runsByKey = new Map(storedRuns.map((run) => [run.key, run]));
    const heldBack = summaries.filter(({ of, key }, i) => {
      const own = (
        of === 'change'
          ? changeSummary(changesByKey.get(key)!, store, null)
          : runSummary(runsByKey.get(key)!, store, null)
      )?.facts;
      return own?.of === of && own.arrived && facts[i]!.summary === null;
    });
    console.log(`summaries held back: ${heldBack.length}`);
    // A leak's kinds of hidden string, never the string itself.
    const kindsOf = (s: string) => (s === homedir() ? ['home folder'] : (strings.kinds.get(s) ?? [])).join(', ');
    // A leak found as a whole word in no response (leaks' words) is counted apart, since it may be part of a key or a
    // word, as a folder named patch is in dispatchGuard; it still fails. Each leak's line names its route, kinds and place.
    let [count, inside] = [0, 0];
    const lines = new Set<string>();
    for (const [i, body] of bodies.entries()) {
      const found = leaks(body, forbidden, strings.shown);
      const words = leaks(body, forbidden, strings.shown, true);
      count += found.length;
      inside += found.filter((s) => !words.includes(s)).length;
      const inKeys = found.length ? leaks(withoutStrings(body), found, strings.shown) : [];
      const inValues = found.length ? leaks(values(body), found, strings.shown) : [];
      for (const s of found) {
        const place = [inKeys.includes(s) && 'a key', inValues.includes(s) && 'a value'].filter(Boolean).join(' and ');
        const word = words.includes(s) ? '' : ', inside a word';
        lines.add(`showing leak: ${routes[i]}: ${kindsOf(s)}, in ${place}${word}`);
      }
    }
    // The summary pages showing mode serves, by the page's own rule (summaryShown): whole words of its pageText, hidden
    // branches aside.
    const inPages = forbidden.filter((s) => kindsOf(s) !== 'branch');
    for (const [i, path] of summaryPaths.entries()) {
      const page = await request(`${path}/page`);
      if (page.status !== 200) continue;
      const found = leaks(pageText(await page.text()), inPages, strings.shown, true);
      count += found.length;
      for (const s of found) {
        lines.add(`showing leak: /api/summaries/${summaries[i]!.of}/:key/page: ${kindsOf(s)}, in a value`);
      }
    }
    console.log(count === 0 ? 'showing: pass' : `showing: ${count} leaks (${inside} inside words)`);
    for (const line of lines) console.log(line);
    if (count > 0) process.exitCode = 1;
  } catch {
    // A fixed message: an error's text can quote the data.
    console.error('showing: the check failed');
    process.exitCode = 1;
  } finally {
    db.$client.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
