import { describe, expect, test } from 'vitest';
import { loadReport } from '../src/load.ts';
import { reporterTotals } from '../src/report.ts';
import { modelsCost } from '../src/facts.ts';
import { fixture } from './fixture.ts';

describe('loadReport', () => {
  test('accepts the full fixture', () => {
    const result = loadReport(fixture('report-full'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.runs).toHaveLength(5);
    expect(result.report.sessions).toHaveLength(2);
  });

  test('reads the merged reporter keys of the schema 5 fixture', () => {
    const result = loadReport(fixture('report-v5'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { report } = result;
    const run = report.runs.find((r) => r.schema === 5)!;
    expect(run.warnings?.map((w) => [w.kind, w.step?.step ?? null])).toEqual([
      ['step_agent_missing', 'final_review'],
      ['brand_new_check', null],
    ]);
    expect(run.warnings?.map((w) => w.text)).toEqual(run.warns);
    expect(run.title).toBe('Webhook delivery with retries');
    expect(report.sessions[0].warnings).toEqual([]);
    const findings = run.steps!.flatMap((s) => s.findings ?? []);
    expect(findings.find((f) => f.id === 'F3')).toMatchObject({ category: 'error_handling', validity: 'valid' });
    expect(findings.find((f) => f.id === 'F4')).toMatchObject({ category: null, validity: null });
    expect(run.steps!.filter((s) => s.strengths?.length).map((s) => s.step)).toEqual(['task_review', 'final_review']);
    expect(run.offers?.[0]).toEqual({ skill: 'graphify', outcome: 'accepted' });
    expect(run.record?.failing_test?.[1]).toEqual({ result: 'no_tests' });
    expect(report.categories?.areas?.[0].list?.[0].id).toBe('scope');
    expect(report.categories?.validity?.invalid).toBe("The problem isn't there, or the reviewer misread the brief or the code.");
    expect(report.totals.scoreboard?.task_review?.ran).toBe(12);
    expect(report.totals.run_time?.with_waves?.runs).toBe(1);
    expect(report.totals.advisor?.weeks?.[0].stop).toBe(false);
  });

  test('reads the session facts, the units’ advisor and the runs’ typed triggers of the v6 fixture', () => {
    const result = loadReport(fixture('report-v6'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { report } = result;
    const session = report.sessions.find((s) => s.title === "Port lantern-notes' sync to tidepool-api")!;
    expect(session.start).toBe('2026-11-09T13:40:12.551Z');
    expect(session.end).toBe('2026-11-09T15:12:48.006Z');
    expect(session.project).toBe('/Users/example/Work/tidepool-api');
    expect(session.commands?.[0].name).toBe('superpowers:brainstorming');
    expect(session.advisor?.by_role).toEqual({ main: { calls: 1, flagged: false } });
    expect(session.advisor?.weeks).toEqual([{ fable: 0 }]);
    expect(session.notes).toEqual({ notes: 1, changed: 1, missing: 0 });
    expect(session.refusals).toEqual({ no_model: 1 });
    expect(report.sessions.find((s) => s.title === null)).toMatchObject({ start: null, end: null, project: null });
    const webhooks = report.runs.find((r) => r.record?.branch === 'feature/webhooks')!;
    expect(webhooks.typed).toEqual([{ skill: 'grill-me', time: '2026-11-12T02:45:10.000Z', met: false }]);
    expect(webhooks.advisor?.failed).toEqual({ overloaded_error: 1 });
  });

  test('reads each unit’s context, tool results and sweeps of the v7 fixture', () => {
    const result = loadReport(fixture('report-v7'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { report } = result;
    const full = report.runs.find((r) => r.record?.date === '2026-11-10T16:45:00Z')!;
    expect(full.context?.calls_over_cap).toBe(87);
    expect(full.tool_results?.read).toBe(624800);
    expect(full.sweeps?.delegated).toBe(3);
    const windowless = report.runs.find((r) => r.record?.branch === 'feature/rate-limits')!;
    expect(windowless).toMatchObject({ context: null, tool_results: null, sweeps: null });
  });

  test('reads the runs’ headline, goal and spec and the sessions’ starter of the work fixture', () => {
    const result = loadReport(fixture('report-work'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { report } = result;
    const full = report.runs.find((r) => r.record?.date === '2026-11-10T16:45:00Z')!;
    expect(full.headline).toBe('Queue edits offline and replay them on reconnect');
    expect(full.goal).toBe('Offline sync');
    expect(full.spec).toEqual({
      project: '/Users/example/Work/lantern-notes',
      path: 'docs/superpowers/specs/2026-11-05-offline-sync-design.md',
    });
    const build = report.sessions.find((s) => s.file.endsWith('/7d1e4b90-3c2a-4f6e-8b5d-1a9c0e2f6b47.jsonl'))!;
    // 52e8f40878fa827a is session 5a9d…'s reporter key; a shared test can't import the server's sessionKey.
    expect(build.started_by).toEqual({ key: '52e8f40878fa827a', how: 'started' });
  });

  test("reads the runs' kits, check results and finding labels of the kits fixture, never a kit's files", () => {
    const result = loadReport(fixture('report-kits'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const run = result.report.runs[3];
    expect(run.kits).toEqual([{ name: 'ui', version: '0.2.0', tasks: [1, 2, 3] }]);
    expect(run.kit_checks).toEqual([
      { kit: 'ui', task: 1, result: 'passed' },
      { kit: 'ui', task: 2, result: 'failed' },
      { kit: 'ui', task: 3, result: 'couldnt_run' },
    ]);
    expect(run.steps![1].findings!.map((f) => f.label)).toEqual(['Every width', 'States', 'Every width']);
  });

  test('accepts a failing-test entry whose task isn’t a number, as the raw record a session wrote', () => {
    const json = fixture('report-v5');
    const run = json.runs.find((r: { schema: number }) => r.schema === 5);
    run.record.failing_test = [{ task: 'wave A', result: 'passed' }, { task: null, result: 'exempt' }];
    const result = loadReport(json);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const loaded = result.report.runs.find((r) => r.schema === 5)!;
    expect(loaded.record?.failing_test?.map((item) => item.result)).toEqual(['passed', 'exempt']);
  });

  test('refuses version 2', () => {
    const raw = fixture('report-full');
    raw.version = 2;
    const result = loadReport(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('version');
  });

  test('reports field paths for a bad shape', () => {
    const result = loadReport(fixture('report-shape'));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('shape');
    expect(result.fields).toEqual(['runs[].steps']);
  });

  test("report-v7's phases add up to each unit's models and advisor", () => {
    const result = loadReport(fixture('report-v7'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const units = [...result.report.runs, ...result.report.sessions].filter((u) => u.phases != null);
    expect(units).toHaveLength(9);
    for (const unit of units) {
      const phases = unit.phases!;
      const sum = (f: (p: (typeof phases)[number]) => number) => phases.reduce((total, p) => total + f(p), 0);
      expect(sum((p) => modelsCost(p.models) ?? 0)).toBeCloseTo(modelsCost(unit.models) ?? 0, 6);
      expect(sum((p) => p.advisor?.calls ?? 0)).toBe(unit.advisor?.calls ?? 0);
      expect(sum((p) => p.advisor?.cost ?? 0)).toBeCloseTo(unit.advisor?.cost ?? 0, 6);
    }
  });

  test('keeps a phase name the app does not know', () => {
    const raw = fixture('report-v7');
    raw.runs[4].phases[0].name = 'a_new_phase';
    const result = loadReport(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.runs[4].phases?.[0].name).toBe('a_new_phase');
  });

  test('reads a null phases', () => {
    const result = loadReport(fixture('report-v7'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.runs[0].phases).toBeNull();
  });

  test('parses a report with accounts and per-account parts', () => {
    const raw = fixture('report-work');
    const parts = [
      { account: 'a1', all_pct: 1, fable_pct: 0.5 },
      { account: null, all_pct: 2, fable_pct: null },
    ];
    raw.accounts = [{ key: 'a1', label: 'Kestrel', plan: 'Max', fable_limit: true }];
    raw.runs[0].accounts = ['a1', null];
    raw.runs[0].pct_by_account = parts;
    raw.sessions[0].accounts = ['a1'];
    raw.sessions[0].pct_by_account = parts.slice(0, 1);
    raw.totals.weeks[0].pct_by_account = parts;
    raw.totals.usage[0].account = 'a1';
    raw.totals.usage[0].start = '2026-11-08T07:00:00Z';
    const result = loadReport(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { report } = result;
    expect(report.accounts).toEqual([{ key: 'a1', label: 'Kestrel', plan: 'Max', fable_limit: true }]);
    expect(report.runs[0].accounts).toEqual(['a1', null]);
    expect(report.runs[0].pct_by_account).toEqual(parts);
    expect(report.sessions[0].accounts).toEqual(['a1']);
    expect(report.sessions[0].pct_by_account).toEqual(parts.slice(0, 1));
    expect(report.totals.weeks?.[0].pct_by_account).toEqual(parts);
    expect(report.totals.usage?.[0]).toMatchObject({ account: 'a1', start: '2026-11-08T07:00:00Z' });
  });

  test('ignores unknown keys', () => {
    const raw = fixture('report-full');
    raw.runs[0].extra = 'x';
    const result = loadReport(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.runs[0]).not.toHaveProperty('extra');
  });

  test("reads a kit_review step, the reporter's schema 6 kind", () => {
    const raw = fixture('report-full');
    raw.runs[0].steps.push({ step: 'kit_review', task: 1, round: 0 });
    const result = loadReport(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.runs[0].steps!.at(-1)!.step).toBe('kit_review');
  });

  test('treats a missing key as absent', () => {
    const raw = fixture('report-full');
    delete raw.runs[0].minutes;
    const result = loadReport(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.runs[0].minutes).toBeUndefined();
  });

  test('treats a missing skill outcome as absent', () => {
    const raw = fixture('report-full');
    const run = raw.runs.find((r: any) => r.skills?.length);
    delete run.skills[0].outcome;
    expect(loadReport(raw).ok).toBe(true);
  });

  test("accepts a plan pair's not-built finding (schema 9)", () => {
    const raw = fixture('report-full');
    const review = raw.runs.flatMap((r: any) => r.steps ?? []).find((s: any) => s.step === 'plan_review');
    review.findings[0].outcome = 'not_built';
    expect(loadReport(raw).ok).toBe(true);
  });

  test('accepts an implement step (schema 10)', () => {
    const raw = fixture('report-full');
    const run = raw.runs.find((r: any) => r.steps?.length);
    run.steps.unshift({ step: 'implement', task: 1, rounds: [1], agent: 'implementer', counts: {}, findings: [] });
    const result = loadReport(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const steps = result.report.runs.find((r) => r.steps?.[0]?.step === 'implement')!.steps!;
    expect(steps).toHaveLength(run.steps.length);
  });

  test('reads a step of a kind it does not know as an empty step, in its place', () => {
    const raw = fixture('report-full');
    const run = raw.runs.find((r: any) => r.steps?.length);
    const kinds = run.steps.map((s: any) => s.step);
    run.steps.unshift({ step: 'a_later_kind', task: 1, kit: 'invented-kit', findings: [{ id: 'Z1', outcome: 'ruled' }] });
    const result = loadReport(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const loaded = result.report.runs.find((r) => r.record?.branch === run.record.branch && r.record?.date === run.record.date)!;
    expect(loaded.steps!.map((s) => s.step)).toEqual([null, ...kinds]);
    // Nothing of it is read, so no page counts its findings or its kit.
    expect(loaded.steps![0]).toEqual({ step: null });
  });

  test("names a bad field of a step by its path", () => {
    const raw = fixture('report-full');
    raw.runs.flatMap((r: any) => r.steps ?? []).find((s: any) => s.findings?.length).findings[0].outcome = 'x';
    const result = loadReport(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.fields).toEqual(['runs[].steps[].findings[].outcome']);
  });

  test('writes map keys as {}', () => {
    const raw = fixture('report-full');
    const run = raw.runs.find((r: any) => r.models !== null);
    const model = Object.keys(run.models)[0];
    run.models[model].cost = 'x';
    const result = loadReport(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.fields).toEqual(['runs[].models{}.cost']);
  });

  test("an export's skills_check loads, every skill with its facts", () => {
    const result = loadReport(fixture('report-work'));
    if (!result.ok) throw new Error('the work fixture does not load');
    const check = result.report.skills_check!;
    expect(check.last).toBe('2026-11-10T09:20:00Z');
    expect(check.skills).toHaveLength(8);
    const brainstorming = check.skills!.find((s) => s.name === 'brainstorming')!;
    expect(brainstorming.upstream_changed).toBe(true);
    expect(brainstorming.overlaps?.[0].skill).toBe('grill-me');
  });

  test('a skills_check with an unknown kind or decision, or null facts, still loads', () => {
    const raw = fixture('report-work');
    raw.skills_check.skills[0].kind = 'vendored';
    raw.skills_check.skills[0].decision = 'deferred';
    raw.skills_check.last = null;
    raw.skills_check.skills[1].lock_updated_at = null;
    const result = loadReport(raw);
    if (!result.ok) throw new Error('the changed check does not load');
    const check = result.report.skills_check!;
    expect(check.skills![0]).toMatchObject({ kind: 'vendored', decision: 'deferred' });
    expect(check.last).toBeNull();
    expect(check.skills![1].lock_updated_at).toBeNull();

    const none = fixture('report-work');
    none.skills_check.skills = null;
    const loaded = loadReport(none);
    if (!loaded.ok) throw new Error('a check with no skills does not load');
    expect(loaded.report.skills_check!.skills).toBeNull();
  });

  const A = 'a'.repeat(64);
  const B = 'b'.repeat(64);

  test("a run's summary reference loads with it", () => {
    const raw = fixture('report-full');
    const summary = { link: 'summaries/run.html', hash: A, bytes: 2048, written_at: '2026-11-10T12:00:00Z' };
    raw.runs[0].summary = { ...summary, account: 'a1' };
    const result = loadReport(raw);
    if (!result.ok) throw new Error('a run with a summary does not load');
    expect(result.report.runs[0].summary).toEqual(summary);
  });

  test.each([{ link: 'x' }, { hash: 5 }, { hash: '--cache' }, 3])(
    'a malformed run summary %j loads as null, the report still ok',
    (summary) => {
      const raw = fixture('report-full');
      raw.runs[0].summary = summary;
      const result = loadReport(raw);
      if (!result.ok) throw new Error('a malformed summary fails the import');
      expect(result.report.runs[0].summary).toBeNull();
    },
  );

  test("change_summaries keeps only the entries that parse", () => {
    const raw = fixture('report-full');
    const spec = { project: '/invented/lantern', path: 'docs/specs/notes-design.md' };
    raw.change_summaries = [{ spec, hash: A }, { hash: B }, { spec, hash: 'short' }, 7];
    const result = loadReport(raw);
    if (!result.ok) throw new Error('change_summaries fails the import');
    expect(result.report.change_summaries).toEqual([{ spec, hash: A }]);
  });

  test('a report without summaries loads', () => {
    const raw = fixture('report-full');
    expect(raw).not.toHaveProperty('change_summaries');
    const result = loadReport(raw);
    if (!result.ok) throw new Error('the full fixture does not load');
    expect(result.report.change_summaries).toBeUndefined();
    expect(result.report.runs[0].summary).toBeUndefined();
  });
});

describe('reporterTotals', () => {
  test('parses the stored totals as the schema reads them', () => {
    const totals = reporterTotals(fixture('report-v5').totals);
    expect(totals?.scoreboard?.dispatch_guard).toEqual({ no_model: 1, no_simplify: 1 });
    expect(reporterTotals(fixture('report-full').totals)?.scoreboard).toBeUndefined();
  });

  test('parses the weekly context totals and the information lines', () => {
    const totals = reporterTotals(fixture('report-v7').totals);
    expect(totals?.context?.[1].units_over_cap).toBe(4);
    expect(totals?.health?.info).toHaveLength(3);
  });

  test("parses the weekly usage calibration, a borrowed week included, and the units' estimates", () => {
    const report = loadReport(fixture('report-work'));
    if (!report.ok) throw new Error('the work fixture does not load');
    const usage = report.report.totals.usage ?? [];
    expect(usage.some((row) => row.fable?.borrowed_from != null || row.all?.borrowed_from != null)).toBe(true);
    expect(report.report.runs.some((run) => run.all_pct != null)).toBe(true);
  });

  test('loads a usage row with no week', () => {
    const raw = fixture('report-work') as { totals: { usage: { week: string | null }[] } };
    raw.totals.usage[0].week = null;
    expect(loadReport(raw).ok).toBe(true);
  });

  test('is null with no import, or for totals the schema rejects', () => {
    expect(reporterTotals(undefined)).toBeNull();
    expect(reporterTotals(null)).toBeNull();
    expect(reporterTotals({ weeks: 'not a list' })).toBeNull();
  });
});
