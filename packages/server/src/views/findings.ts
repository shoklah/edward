import {
  areaOf,
  AREAS,
  parseTime,
  splitFindings,
  weekOf,
  type FindingCell,
  type FindingItem,
  type FindingRow,
  type FindingsQuery,
  type FindingsResponse,
  type RunEntry,
  type Step,
  type ScoredKind,
} from '@cwd/shared';
import { categoryLabels, type ActiveList } from '../categories.ts';
import type { StoredLabel } from '../db/labels.ts';
import type { StoredUnit } from '../db/read.ts';
import { period, runView, storedFacts, storedNames } from './runs.ts';
import type { Scope } from './scope.ts';

const sum = <T>(items: T[], of: (item: T) => number) => items.reduce((n, item) => n + of(item), 0);

// A cell's findings and its count of strengths.
type Bucket = { findings: FindingRow[]; strengths: number };

function cell({ findings, strengths }: Bucket): FindingCell {
  return {
    raised: findings.length,
    actedOn: splitFindings([{ findings }]).actedOn,
    invalid: findings.filter((f) => (f.validity ?? f.relevance) === 'invalid').length,
    strengths,
    byApp: findings.filter((f) => f.judge === 'app').length,
    appDiffers: findings.filter((f) => f.appCategory !== null || f.appRelevance !== null).length,
  };
}

/** The signals over the runs: their later fixes, final review findings after task reviews that all found nothing,
 * fix checks' findings not proportionate, findings declined or ruled, and findings the session judged invalid. */
function signals(runs: RunEntry[]): FindingsResponse['signals'] {
  const steps = runs.flatMap((run) => run.steps ?? []);
  const findings = steps.flatMap((s) => s.findings ?? []);
  const found = (of: Step[]) => sum(of, (s) => s.findings?.length ?? 0);
  return {
    laterFixes: sum(runs, (run) => run.later_fixes?.length ?? 0),
    finalAfterClean: sum(runs, (run) => {
      const reviews = (run.steps ?? []).filter((s) => s.step === 'task_review');
      const clean = reviews.length > 0 && found(reviews) === 0;
      return clean ? found((run.steps ?? []).filter((s) => s.step === 'final_review')) : 0;
    }),
    notProportionate: sum(
      steps.filter((s) => s.step === 'fix_check' || s.step === 'final_fix_check'),
      (s) => s.counts?.not_proportionate ?? 0,
    ),
    declinedOrRuled: findings.filter((f) => f.outcome === 'declined' || f.outcome === 'ruled').length,
    judgedInvalid: findings.filter((f) => f.validity === 'invalid').length,
  };
}

/**
 * The Findings page: over the stored runs in the query's period (period), each area's categories by week in `list`'s
 * (the active list's) order, then the area's unlabelled row when any of its findings or strengths has no category; a
 * finding or strength counts in its run's week, its step's area and its category as runView gives it (the workflow's,
 * else the app's from `labels`, currentLabels), or in the area's unlabelled row when that isn't one of the area's ids.
 * Then the findings as runView gives them, the signals, and the list's display labels. With no list, every area has
 * only its unlabelled row. With a scope, the cells and signals still count every project, but the findings are only
 * the shown projects', masked as runView masks them, and `hidden` counts those left out.
 */
export function findingsView(input: {
  runs: StoredUnit<RunEntry>[];
  labels: Map<string, StoredLabel>;
  list: ActiveList | null;
  query: FindingsQuery;
  now: Date;
  scope: Scope | null;
  labeller: FindingsResponse['labeller'];
}): FindingsResponse {
  const { labels, list, query, scope } = input;
  const { weeks, matches } = period(query, input.now, scope);
  const names = storedNames(input.runs);
  // Stored runs always have a date: the import skips a run without one.
  const runs = input.runs.flatMap((unit) => {
    const facts = storedFacts(unit, names);
    return matches(facts) ? [{ unit, week: weekOf(parseTime(facts.finishedAt!)) }] : [];
  });

  // Each row's findings and strengths, by week, under `${area} ${category}`; a null category is the unlabelled row.
  const rowKeys = AREAS.flatMap((area) =>
    [...(list?.areas[area].map((c) => c.id) ?? []), null].map((category) => ({ area, category })),
  );
  const byRow = new Map(
    rowKeys.map(({ area, category }) => [
      `${area} ${category}`,
      weeks.map((): Bucket => ({ findings: [], strengths: 0 })),
    ]),
  );
  const findings: FindingItem[] = [];
  let hidden = 0;
  for (const { unit, week } of runs) {
    // runView gives null only for a hidden project's run, so never with no scope. Masking changes no step, category,
    // outcome or relevance, so a shown run's masked rows count in the cells as they are.
    const shown = runView(unit, [], names, scope, labels, list);
    const all = shown ?? runView(unit, [], names, null, labels, list)!;
    // A category outside the list's ids for the step's area counts in the area's unlabelled row.
    const bucket = (step: ScoredKind, category: string | null) =>
      (byRow.get(`${areaOf(step)} ${category}`) ?? byRow.get(`${areaOf(step)} null`))?.[weeks.indexOf(week)];
    for (const f of all.findings) bucket(f.step, f.category)?.findings.push(f);
    for (const s of all.strengths) {
      const at = bucket(s.step, s.category);
      if (at) at.strengths++;
    }
    if (!shown) {
      hidden += all.findings.length;
      continue;
    }
    const { project, branch, headline } = shown.facts;
    findings.push(
      ...shown.findings.map((f) => ({ ...f, runKey: unit.key, project, branch, headline, week, area: areaOf(f.step) })),
    );
  }

  return {
    weeks,
    rows: rowKeys
      .map(({ area, category }) => ({ area, category, cells: byRow.get(`${area} ${category}`)!.map(cell) }))
      .filter((row) => row.category !== null || row.cells.some((c) => c.raised > 0 || c.strengths > 0)),
    findings,
    hidden,
    signals: signals(runs.map(({ unit }) => unit.merged)),
    labeller: input.labeller,
    categoryLabels: categoryLabels(list),
  };
}
