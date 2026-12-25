import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { fixture, fixturePath } from '../../shared/test/fixture.ts';
import { sha256 } from '../src/keys.ts';

const SCRIPT = fileURLToPath(new URL('../src/check-real.ts', import.meta.url));

// Every test here starts a Node process, which takes seconds on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const dirs: string[] = [];

const LANTERN = '/Users/example/Work/lantern-notes';

// An export from the old reporter, as report-full, has no totals but its weeks.
const OLD_TOTALS = ['run time', 'steps', 'kits', 'rules', 'skills', 'models', 'units', 'context', 'phases']
  .map((name) => `${name}: not in the export\n`)
  .join('');

// An export with none of the Work facts: its usage estimates still add up the same by change and by goal.
const WORK = 'work: 2 compared, 0 differ\nwork facts: 0 headline, 0 goal, 0 spec, 0 started_by, 0 starters not stored\n';

// An export with no summary reference.
const NO_SUMMARIES = 'summaries: 0 references, 0 pages stored, 0 missing\nsummaries held back: 0\n';

// Two runs of report-work in lantern-notes, the one project check:real shows, and the spec of its one change with one.
const TIDY_RUN = 'db2cf90d5739f4d0';
const SYNC_LOG_RUN = 'd583c5133a67a663';
const SYNC_SPEC = { project: LANTERN, path: 'docs/superpowers/specs/2026-11-05-offline-sync-design.md' };

/** Writes a changed copy of a fixture to a temp file and returns its path. */
function changed(name: string, change: (raw: any) => void): string {
  const raw = fixture(name);
  change(raw);
  const dir = mkdtempSync(join(tmpdir(), 'cwd check real '));
  dirs.push(dir);
  const file = join(dir, `${name}.json`);
  writeFileSync(file, JSON.stringify(raw));
  return file;
}

/** The config whose page command prints a file, whatever hashes it is asked for. */
const pagesFrom = (file: string) => ({ pagesCommand: ['sh', '-c', 'cat "$0"', file] });

/** report-work with these pages as its lantern-notes runs' summaries, by run key, and the config that prints them. */
function withPages(pages: Record<string, string>, change: (raw: any) => void = () => {}) {
  const file = changed('report-work', (raw) => {
    for (const [key, html] of Object.entries(pages)) {
      raw.runs.find((run: { key: string }) => run.key === key).summary = { hash: sha256(html) };
    }
    change(raw);
  });
  const byHash = Object.fromEntries(Object.values(pages).map((html) => [sha256(html), html]));
  return { file, config: pagesFrom(changed('summary-pages', (raw) => (raw.pages = byHash))) };
}

/**
 * Runs check:real against a temp data dir whose config.json sets the reporter command and any other config, with its
 * own temp folder (TMPDIR) and any other env, and returns what is left in both.
 */
function checkReal(
  reporterCommand: string[],
  config: Record<string, unknown> = {},
  env: Record<string, string> = {},
): { stdout: string; stderr: string; status: number | null; dataDir: string[]; tmp: string[] } {
  const dir = mkdtempSync(join(tmpdir(), 'cwd check real '));
  dirs.push(dir);
  const dataDir = join(dir, 'data dir');
  const tmp = join(dir, 'tmp');
  mkdirSync(dataDir);
  mkdirSync(tmp);
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ ...config, reporterCommand }));
  const result = spawnSync(process.execPath, [SCRIPT, dataDir], {
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: tmp, ...env },
  });
  const { stdout, stderr, status } = result;
  return { stdout, stderr, status, dataDir: readdirSync(dataDir), tmp: readdirSync(tmp) };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('check:real', () => {
  test('prints version, fields and key counts only', () => {
    const { stdout, status } = checkReal(['cat', fixturePath('report-full')]);
    expect(stdout).toBe(`version: 1\nfields: none\nrun keys: 0 duplicates, 0 missing\nreporter keys: not in the export\nweeks: 4 compared, 0 differ\nusage: 4 compared, 0 differ\n${OLD_TOTALS}${WORK}${NO_SUMMARIES}showing: pass\n`);
    expect(status).toBe(0);
  });

  test("compares the new pages' sums with the reporter's totals and checks their routes", () => {
    const { stdout, stderr, status } = checkReal(['cat', fixturePath('report-v5')]);
    expect(stdout).toBe(
      'version: 1\nfields: none\nrun keys: 0 duplicates, 0 missing\nreporter keys: not in the export\nweeks: 4 compared, 0 differ\nusage: 4 compared, 0 differ\n' +
        'run time: compared, 0 differ\nsteps: 8 compared, 0 differ\nkits: 2 compared, 0 differ\nrules: 0 differ\nskills: 6 compared, 0 differ\n' +
        'models: 0 differ\nunits: 0 differ\ncontext: not in the export\nphases: not in the export\n' + WORK + NO_SUMMARIES + 'showing: pass\n',
    );
    for (const line of `${stdout}${stderr}`.split('\n')) expect(line).not.toContain('/Users/');
    expect(status).toBe(0);
  });

  test('names the differing weeks, groups, step kinds and rules, and counts the skills and models only', () => {
    const file = changed('report-v5', (raw) => {
      const { totals } = raw;
      totals.weeks.find((w: { week: string }) => w.week === '2026-10-18').tasks += 1;
      totals.weeks.find((w: { week: string }) => w.week === '2026-11-08').all_pct += 0.01;
      totals.run_time.with_waves.timed += 1;
      totals.scoreboard.task_review.outcomes.fixed += 1;
      totals.scoreboard.final_review.cost += 0.01;
      // The dashboard's tokens for a kind with no dispatch carrying models are null, read as zeros: still differs.
      totals.scoreboard.final_fix_check.tokens.input += 1;
      totals.scoreboard.stop_rule.stops += 1;
      totals.offers.graphify.accepted += 1;
      totals.skills['test-driven-development'].runs += 1;
      totals.models.agents['plan-reviewer'].actual['claude-fable-5-1/high'] += 1;
      totals.models.main.small.actual = {};
      // A skill required but never loaded, as skill_totals counts it, which no unit of report-v5 misses: compared too.
      totals.skills['grill-me'] = { runs: 0, last: null, outcomes: {}, missing: 1 };
    });
    const { stdout, stderr } = checkReal(['cat', file]);
    expect(stdout).toBe(
      'version: 1\nfields: none\nrun keys: 0 duplicates, 0 missing\nreporter keys: not in the export\nweeks: 4 compared, 1 differ\n2026-10-18\nusage: 4 compared, 1 differ\n2026-11-08\n' +
        'run time: compared, 1 differ\nwith_waves\nsteps: 8 compared, 3 differ\ntask_review\nfinal_review\nfinal_fix_check\n' +
        'kits: 2 compared, 0 differ\nrules: 2 differ\nstop_rule\noffers\nskills: 7 compared, 2 differ\nmodels: 2 differ\nunits: 0 differ\ncontext: not in the export\nphases: not in the export\n' + WORK + NO_SUMMARIES + 'showing: pass\n',
    );
    // A skill or agent name can come from a project, so neither is printed.
    for (const name of ['test-driven-development', 'plan-reviewer', 'graphify', 'grill-me']) {
      expect(`${stdout}${stderr}`).not.toContain(name);
    }
  });

  test("compares the units' sums and skills' missing with the reporter's totals and checks the sessions route", () => {
    const { stdout, stderr, status } = checkReal(['cat', fixturePath('report-v6')]);
    expect(stdout).toBe(
      'version: 1\nfields: none\nrun keys: 0 duplicates, 0 missing\nreporter keys: 12 compared, 0 differ\nweeks: 4 compared, 0 differ\nusage: 4 compared, 0 differ\n' +
        'run time: compared, 0 differ\nsteps: 8 compared, 0 differ\nkits: 2 compared, 0 differ\nrules: 0 differ\nskills: 8 compared, 0 differ\n' +
        'models: 0 differ\nunits: 0 differ\ncontext: not in the export\nphases: not in the export\n' + WORK + NO_SUMMARIES + 'showing: pass\n',
    );
    for (const line of `${stdout}${stderr}`.split('\n')) expect(line).not.toContain('/Users/');
    expect(status).toBe(0);
  });

  test("names the differing unit sums, counts a skill's differing missing, and allows a share 0.01 points off", () => {
    const file = changed('report-v6', (raw) => {
      const { totals } = raw;
      totals.scoreboard.dispatch_guard.no_model += 1;
      totals.scoreboard.startup.without += 1;
      totals.advisor.by_role['task-reviewer'].flagged = false;
      totals.skills['grill-me'].missing += 1;
      // Under 0.01 points off: the reporter's share is a float sum.
      totals.scoreboard.advisor.share += 0.004;
    });
    const { stdout, stderr } = checkReal(['cat', file]);
    expect(stdout).toBe(
      'version: 1\nfields: none\nrun keys: 0 duplicates, 0 missing\nreporter keys: 12 compared, 0 differ\nweeks: 4 compared, 0 differ\nusage: 4 compared, 0 differ\n' +
        'run time: compared, 0 differ\nsteps: 8 compared, 0 differ\nkits: 2 compared, 0 differ\nrules: 0 differ\nskills: 8 compared, 1 differ\n' +
        'models: 0 differ\nunits: 3 differ\ndispatch_guard\nstartup\nadvisor\ncontext: not in the export\nphases: not in the export\n' + WORK + NO_SUMMARIES + 'showing: pass\n',
    );
    for (const name of ['grill-me', 'task-reviewer', 'no_model']) expect(`${stdout}${stderr}`).not.toContain(name);
  });

  test("the advisor's share differs from 0.01 points off", () => {
    const file = changed('report-v6', (raw) => {
      raw.totals.scoreboard.advisor.share += 0.01;
    });
    expect(checkReal(['cat', file]).stdout).toContain('units: 1 differ\nadvisor\n');
  });

  test("compares the weekly context with the reporter's and checks the context route", () => {
    for (const name of ['report-v7', 'report-projects']) {
      const { stdout, stderr, status } = checkReal(['cat', fixturePath(name)]);
      expect(stdout).toMatch(/\ncontext: 2 compared, 0 differ\nphases: [^\n]+\nwork: [^\n]+\nwork facts: [^\n]+\nsummaries: [^\n]+\nsummaries held back: 0\nshowing: pass\n/);
      for (const line of `${stdout}${stderr}`.split('\n')) expect(line).not.toContain('/Users/');
      expect(status).toBe(0);
    }
  });

  test('prints the whole check of report-v7, its context line after the units', () => {
    expect(checkReal(['cat', fixturePath('report-v7')]).stdout).toBe(
      'version: 1\nfields: none\nrun keys: 0 duplicates, 0 missing\nreporter keys: 12 compared, 0 differ\nweeks: 4 compared, 0 differ\nusage: 4 compared, 0 differ\n' +
        'run time: compared, 0 differ\nsteps: 8 compared, 0 differ\nkits: 2 compared, 0 differ\nrules: 0 differ\nskills: 8 compared, 0 differ\n' +
        'models: 0 differ\nunits: 0 differ\ncontext: 2 compared, 0 differ\nphases: 9 compared, 0 differ\n' + WORK + NO_SUMMARIES + 'showing: pass\n',
    );
  });

  test.each([
    ['calls', (row: any) => (row.calls += 1)],
    ['a tool result class', (row: any) => (row.tool_results.read += 1)],
    ['sweeps', (row: any) => (row.sweeps.delegated += 1)],
    ['the units over the cap', (row: any) => (row.units_over_cap += 1)],
    ['the largest tokens', (row: any) => (row.max_tokens += 1)],
  ])("names a week whose context differs in %s", (_, change) => {
    const file = changed('report-v7', (raw) => change(raw.totals.context.find((w: any) => w.week === '2026-11-08')));
    expect(checkReal(['cat', file]).stdout).toContain('\ncontext: 2 compared, 1 differ\n2026-11-08\nphases: 9 compared, 0 differ\n' + WORK + NO_SUMMARIES + 'showing: pass\n');
  });

  test('names a week only in the reporter\'s context', () => {
    const file = changed('report-v7', (raw) => {
      raw.totals.context.push({ ...raw.totals.context[0], week: '2026-11-15' });
    });
    expect(checkReal(['cat', file]).stdout).toContain('\ncontext: 3 compared, 1 differ\n2026-11-15\nphases: 9 compared, 0 differ\n' + WORK + NO_SUMMARIES + 'showing: pass\n');
  });

  test("names a week only in the units' context", () => {
    const file = changed('report-v7', (raw) => {
      raw.totals.context = raw.totals.context.filter((w: any) => w.week !== '2026-11-01');
    });
    expect(checkReal(['cat', file]).stdout).toContain('\ncontext: 2 compared, 1 differ\n2026-11-01\nphases: 9 compared, 0 differ\n' + WORK + NO_SUMMARIES + 'showing: pass\n');
  });

  test.each([
    ['a phase cost', (phase: any) => (phase.models['claude-opus-5-5'].cost += 0.01)],
    ["a phase's advisor calls", (phase: any) => (phase.advisor.calls += 1)],
  ])("counts a unit whose phases differ from its models or advisor in %s, naming none", (_, change) => {
    const file = changed('report-v7', (raw) => {
      const unit = raw.runs.find((run: any) => run.phases?.some((p: any) => p.name === 'implement' && p.models['claude-opus-5-5']));
      change(unit.phases.find((p: any) => p.name === 'implement'));
    });
    const { stdout, stderr } = checkReal(['cat', file]);
    expect(stdout).toContain('\nphases: 9 compared, 1 differ\n' + WORK + NO_SUMMARIES + 'showing: pass\n');
    for (const key of fixture('report-v7').runs.map((run: any) => run.key)) expect(`${stdout}${stderr}`).not.toContain(key);
  });

  test('prints usage: not in the export from an export whose weeks have no usage', () => {
    const file = changed('report-v6', (raw) => {
      for (const week of raw.totals.weeks) {
        delete week.all_pct;
        delete week.fable_pct;
        delete week.pct_unknown;
      }
    });
    expect(checkReal(['cat', file]).stdout).toContain('\nweeks: 4 compared, 0 differ\nusage: not in the export\nrun time: ');
  });

  test("reads an unpriced week's null cost as the reporter's 0", () => {
    expect(checkReal(['cat', fixturePath('report-projects')]).stdout).toContain('weeks: 4 compared, 0 differ\nusage: 4 compared, 0 differ\n');
  });

  test('prints phases: not in the export from an export with no phases', () => {
    expect(checkReal(['cat', fixturePath('report-v6')]).stdout).toContain('\nphases: not in the export\n' + WORK + NO_SUMMARIES + 'showing: pass\n');
  });

  test("compares the units' usage estimates with the changes' and the goals', counts the Work facts and checks the Work routes", () => {
    const { stdout, stderr, status } = checkReal(['cat', fixturePath('report-work')]);
    expect(stdout).toContain(
      '\nphases: 9 compared, 0 differ\nwork: 2 compared, 0 differ\n' +
        'work facts: 5 headline, 8 goal, 6 spec, 2 started_by, 0 starters not stored\nsummaries: 3 references, ',
    );
    for (const line of `${stdout}${stderr}`.split('\n')) expect(line).not.toContain('/Users/');
    expect(status).toBe(0);
  });

  test('counts the summary references, the pages stored and those missing, printing no hash or link', () => {
    const { stdout, stderr, status } = checkReal(['cat', fixturePath('report-work')], pagesFrom(fixturePath('summary-pages')));
    expect(stdout).toContain(
      '\nsummaries: 3 references, 2 pages stored, 1 missing\nsummaries held back: 0\nshowing: pass\n',
    );
    expect(`${stdout}${stderr}`).not.toMatch(/[0-9a-f]{64}|https:/);
    expect(status).toBe(0);
  });

  test('counts a page its reference says is too large apart from the missing ones', () => {
    const file = changed('report-work', (raw) => {
      raw.runs.find((run: { key: string }) => run.key === TIDY_RUN).summary.bytes = 5 * 1024 * 1024;
    });
    expect(checkReal(['cat', file], pagesFrom(fixturePath('summary-pages'))).stdout).toContain(
      '\nsummaries: 3 references, 2 pages stored, 0 missing, 1 too large\nsummaries held back: 0\n',
    );
  });

  test('says when the pages were not fetched, with no error text, and still checks showing mode', () => {
    // The default page command, `cat <file> --summary-pages <hash>...`, fails.
    const { stdout, stderr, status } = checkReal(['cat', fixturePath('report-work')]);
    expect(stdout).toContain(
      '\nsummaries: 3 references, 0 pages stored, 3 missing\nsummary pages: not fetched\nsummaries held back: 0\nshowing: pass\n',
    );
    expect(stderr).toBe('');
    expect(status).toBe(0);
  });

  test("counts a shown run's summary held back once, its one-run change's too, and passes", () => {
    const { file, config } = withPages({
      [TIDY_RUN]: '<p>Sorted every import</p>',
      [SYNC_LOG_RUN]: '<p>As in <b>tidepool</b>-api</p>',
    });
    const { stdout, stderr, status } = checkReal(['cat', file], config);
    expect(stdout).toContain(
      '\nsummaries: 4 references, 2 pages stored, 2 missing\nsummaries held back: 1\nshowing: pass\n',
    );
    expect(`${stdout}${stderr}`).not.toContain('tidepool');
    expect(status).toBe(0);
  });

  test("counts a listed change's own summary held back, a session of it being in a hidden project", () => {
    const html = '<p>Sorted every import</p>';
    const { file, config } = withPages({ [TIDY_RUN]: html }, (raw) => {
      const { hash } = raw.runs.find((run: { key: string }) => run.key === TIDY_RUN).summary;
      raw.change_summaries.push({ spec: SYNC_SPEC, hash });
    });
    expect(checkReal(['cat', file], config).stdout).toContain('\nsummaries held back: 1\nshowing: pass\n');
  });

  test("counts the leaks in a summary's page and facts, a branch in its page aside", () => {
    // The home folder is no stored root's, so the page naming it is shown, and only check:real's own test finds it; the
    // headline holds a hidden folder name inside a word, which maskText keeps.
    const { file, config } = withPages(
      { [TIDY_RUN]: '<p>Merged after fix/retry-backoff, from /Users/rowan/notes</p>' },
      (raw) => {
        raw.runs.find((run: { key: string }) => run.key === TIDY_RUN).headline = 'Tidy the tidepool-apis';
      },
    );
    const { stdout, stderr, status } = checkReal(['cat', file], config, { HOME: '/Users/rowan' });
    expect(stdout).toContain('\nsummaries held back: 0\n');
    for (const of of ['change', 'run']) {
      expect(stdout).toContain(`\nshowing leak: /api/summaries/${of}/:key: project folder name, in a value, inside a word\n`);
      expect(stdout).toContain(`\nshowing leak: /api/summaries/${of}/:key/page: home folder, in a value\n`);
    }
    expect(stdout).not.toContain('/page: branch');
    expect(`${stdout}${stderr}`).not.toMatch(/rowan|tidepool|retry-backoff/);
    expect(status).toBe(1);
  });

  test('compares usage per week and account, naming a differing week by its date only', () => {
    expect(checkReal(['cat', fixturePath('report-work')]).stdout).toContain('\nusage: 4 compared, 0 differ\n');
    // Juniper's part of its one week, which the week's plain all_pct (null, two accounts) doesn't show.
    const file = changed('report-work', (raw) => {
      const week = raw.totals.weeks.find((w: { week: string }) => w.week === '2026-11-08');
      week.pct_by_account.find((part: { account: string }) => part.account === raw.accounts[1].key).all_pct += 0.1;
    });
    const { stdout, stderr } = checkReal(['cat', file]);
    expect(stdout).toContain('\nusage: 4 compared, 1 differ\n2026-11-08\n');
    for (const label of ['Juniper', 'Kestrel']) expect(`${stdout}${stderr}`).not.toContain(label);
  });

  test("compares a week's parts per account, so two accounts' parts never balance each other", () => {
    const file = changed('report-work', (raw) => {
      const week = raw.totals.weeks.find((w: { week: string }) => w.week === '2026-11-08');
      const [kestrel, juniper] = week.pct_by_account;
      kestrel.all_pct += 0.1;
      juniper.all_pct -= 0.1;
    });
    expect(checkReal(['cat', file]).stdout).toContain('\nusage: 4 compared, 1 differ\n2026-11-08\n');
  });

  test("report-kits' totals agree with its runs", () => {
    const { stdout, status } = checkReal(['cat', fixturePath('report-kits')]);
    expect(stdout).toContain('\nreporter keys: 4 compared, 0 differ\n');
    expect(stdout).toContain('\nsteps: 8 compared, 0 differ\n');
    expect(stdout).toContain('\nkits: 2 compared, 0 differ\n');
    expect(stdout).not.toMatch(/ [1-9]\d* differ/);
    expect(stdout).toContain('\nshowing: pass\n');
    expect(status).toBe(0);
  });

  test("report-history's totals agree with its runs", () => {
    const { stdout, status } = checkReal(['cat', fixturePath('report-history')]);
    expect(stdout).toContain('\nreporter keys: 17 compared, 0 differ\n');
    expect(stdout).toContain('\nphases: 17 compared, 0 differ\n');
    expect(stdout).not.toMatch(/ [1-9]\d* differ/);
    expect(stdout).toContain('\nshowing: pass\n');
    expect(status).toBe(0);
  });

  test("compares the kit reviews and their cost, summed over kits, with the scoreboard's, naming no kit", () => {
    const file = changed('report-kits', (raw) => {
      raw.totals.scoreboard.kit_review.ran += 1;
      raw.totals.scoreboard.kit_review.cost += 0.01;
    });
    const { stdout, stderr } = checkReal(['cat', file]);
    expect(stdout).toContain('\nkit_review\nkits: 2 compared, 2 differ\nrules: ');
    expect(`${stdout}${stderr}`).not.toContain('prose');
  });

  test('counts a kit review with no kit, and its cost, in the kits line', () => {
    const file = changed('report-kits', (raw) => {
      delete raw.runs[1].steps.find((step: { step?: string }) => step.step === 'kit_review').kit;
    });
    expect(checkReal(['cat', file]).stdout).toContain('\nkits: 2 compared, 0 differ\n');
  });

  test('prints kits: not in the export from a scoreboard with no kit_review row', () => {
    const file = changed('report-kits', (raw) => delete raw.totals.scoreboard.kit_review);
    expect(checkReal(['cat', file]).stdout).toContain('\nkits: not in the export\nrules: ');
  });

  test("counts the leaks in the kits route, each kit's", () => {
    // Only the prose kit ran in the shown project, aliased as the hidden one, so the default kit's (ui's) response names none.
    const file = changed('report-kits', (raw) => {
      const [tagWrap, , , syncLog] = raw.runs;
      tagWrap.kits[0].name = 'prose';
      for (const step of tagWrap.steps) if (step.kit) step.kit = 'prose';
      syncLog.record.project = '/Users/example/Work/tidepool-api';
    });
    const { stdout, stderr, status } = checkReal(['cat', file], { aliases: { [LANTERN]: 'tidepool-api' } });
    expect(stdout).toContain('\nshowing leak: /api/kits?weeks=52: project folder name, in a value\n');
    expect(`${stdout}${stderr}`).not.toContain('tidepool-api');
    expect(status).toBe(1);
  });

  test("names the goals' sum when a goal's cost drops out, printing no goal name", () => {
    // A loose session with no project: its goal has no home, so no goal page holds its cost.
    const file = changed('report-work', (raw) => {
      raw.sessions.find((s: { goal?: string }) => s.goal === 'Release checklist').project = null;
    });
    const { stdout, stderr } = checkReal(['cat', file]);
    expect(stdout).toContain('\nwork: 2 compared, 1 differ\ngoals\nwork facts: ');
    expect(`${stdout}${stderr}`).not.toContain('Release checklist');
  });

  test('counts a starter matching no stored session, printing no key', () => {
    const file = changed('report-work', (raw) => {
      raw.sessions.find((s: { started_by?: unknown }) => s.started_by).started_by.key = '0000000000000000';
    });
    const { stdout, stderr } = checkReal(['cat', file]);
    expect(stdout).toContain('\nwork facts: 5 headline, 8 goal, 6 spec, 2 started_by, 1 starters not stored\n');
    expect(`${stdout}${stderr}`).not.toContain('0000000000000000');
  });

  test('names a hidden goal name leaking in the Work routes by its kind, never the name', () => {
    // The shown project (the first root, Work lantern-notes) aliased as Webhooks, the goal of the hidden tidepool-api.
    const { stdout, stderr, status } = checkReal(['cat', fixturePath('report-work')], { aliases: { [LANTERN]: 'Webhooks' } });
    for (const route of ['/api/work?weeks=52', '/api/work/changes/:key', '/api/work/goals/:key']) {
      expect(stdout).toContain(`\nshowing leak: ${route}: goal name, in a value\n`);
    }
    expect(`${stdout}${stderr}`).not.toContain('Webhooks');
    expect(status).toBe(1);
  });

  test('counts the leaks in the context route', () => {
    // The shown project (the first root, Work lantern-notes) aliased as the hidden tidepool-api leaks in the context
    // route, which lists its runs with a context.
    const { stdout, stderr, status } = checkReal(['cat', fixturePath('report-v7')], { aliases: { [LANTERN]: 'tidepool-api' } });
    expect(stdout).toContain('\nshowing leak: /api/context?weeks=52: project folder name, in a value\n');
    expect(`${stdout}${stderr}`).not.toContain('tidepool-api');
    expect(status).toBe(1);
  });

  test('counts reporter keys that differ', () => {
    const file = changed('report-v6', (raw) => {
      raw.runs[0].key = '0000000000000000';
      raw.sessions[0].key = '0000000000000000';
    });
    const { stdout, stderr } = checkReal(['cat', file]);
    expect(stdout).toContain('\nreporter keys: 12 compared, 2 differ\n');
    expect(`${stdout}${stderr}`).not.toContain('0000000000000000');
  });

  test('leaves a keyed run with no app key out of the reporter keys, counted as a missing run key', () => {
    const file = changed('report-v6', (raw) => {
      delete raw.runs.find((run: { key?: string }) => run.key).record.date;
    });
    const { stdout } = checkReal(['cat', file]);
    expect(stdout).toContain('\nrun keys: 0 duplicates, 1 missing\nreporter keys: 11 compared, 0 differ\n');
  });

  test('counts the leaks in the sessions route', () => {
    // The shown project (the first root, Work lantern-notes) aliased as the hidden tidepool-api leaks in every response
    // naming it, the sessions route's too while it lists the project's sessions, and in no response with them left out
    // of every period (no start), since only the sessions route names a session's project.
    const aliases = { [LANTERN]: 'tidepool-api' };
    const leakCount = (file: string) => {
      const { stdout, stderr } = checkReal(['cat', file], { aliases });
      expect(`${stdout}${stderr}`).not.toContain('tidepool-api');
      return Number(/^showing: (\d+) leaks \(0 inside words\)$/m.exec(stdout)![1]);
    };
    const unlisted = changed('report-v6', (raw) => {
      for (const s of raw.sessions) if (s.project?.startsWith(LANTERN)) s.start = null;
    });
    expect(leakCount(fixturePath('report-v6'))).toBe(leakCount(unlisted) + 1);
  });

  test('counts the leaks found only inside words apart, still failing, never printing a value', () => {
    // A hidden session folder named patch is inside response keys (dispatchGuard) and as a whole word nowhere.
    const file = changed('report-v6', (raw) => {
      raw.sessions.find((s: { project?: string }) => s.project === '/Users/example/Scratch/lantern').project =
        '/Users/example/Work/patch';
    });
    const { stdout, stderr, status } = checkReal(['cat', file]);
    const [, leakCount, inside] = /^showing: (\d+) leaks \((\d+) inside words\)$/m.exec(stdout) ?? [];
    expect(Number(inside)).toBeGreaterThan(0);
    expect(Number(inside)).toBe(Number(leakCount));
    // Each leak named by its route and kind, in a key here.
    expect(stdout).toContain('\nshowing leak: /api/steps?weeks=52: project folder name, in a key, inside a word\n');
    for (const value of ['/Users/', 'patch']) expect(`${stdout}${stderr}`).not.toContain(value);
    expect(status).toBe(1);
  });

  test("a hidden branch named as a kept advisor role passes beside it, and the role is no leak's place", () => {
    const onBranch = (raw: any, branch: string) => {
      raw.runs.find((r: any) => r.record.project.endsWith('/tidepool-api')).record.branch = branch;
    };
    for (const branch of ['main', 'subagent']) {
      const file = changed('report-v6', (raw) => onBranch(raw, branch));
      expect(checkReal(['cat', file]).stdout).toContain('\nshowing: pass\n');
    }
    // An agent's name holding it inside a word leaks as a value, whatever the byRole's own key subagent.
    const inAgent = changed('report-v6', (raw) => {
      onBranch(raw, 'subagent');
      raw.runs[5].dispatches[1].agent = 'subagents-checker';
    });
    expect(checkReal(['cat', inAgent]).stdout).toContain(
      '\nshowing leak: /api/models?weeks=52: branch, in a value, inside a word\n',
    );
  });

  test('names a hidden branch found as a response key, a limit of the strict check', () => {
    // A hidden tidepool-api run on a branch named docs, a category id the findings responses hold as a key.
    const file = changed('report-v6', (raw) => {
      const run = raw.runs.find((r: { record: { project: string } }) => r.record.project.endsWith('/tidepool-api'));
      run.record.branch = 'docs';
    });
    const { stdout, status } = checkReal(['cat', file]);
    expect(stdout).toContain('\nshowing leak: /api/findings?weeks=52: branch, in a key and a value\n');
    expect(status).toBe(1);
  });

  test('prints field paths for a bad shape', () => {
    const { stdout, status } = checkReal(['cat', fixturePath('report-shape')]);
    expect(stdout).toBe('version: 1\nruns[].steps\nrun keys: 0 duplicates, 0 missing\nreporter keys: not in the export\n');
    expect(status).toBe(1);
  });

  test('counts duplicate and missing run keys', () => {
    const report = fixture('report-full');
    report.runs.push(structuredClone(report.runs[0]));
    delete report.runs[1].record.date;
    const dir = mkdtempSync(join(tmpdir(), 'cwd check real '));
    dirs.push(dir);
    const file = join(dir, 'report keys.json');
    writeFileSync(file, JSON.stringify(report));
    // The extra run and the one with no date also change their weeks' sums, their unestimated counts too.
    expect(checkReal(['cat', file]).stdout).toBe(
      `version: 1\nfields: none\nrun keys: 1 duplicates, 1 missing\nreporter keys: not in the export\nweeks: 4 compared, 2 differ\n2026-10-04\n2026-10-18\nusage: 4 compared, 2 differ\n2026-10-04\n2026-10-18\n${OLD_TOTALS}${WORK}${NO_SUMMARIES}showing: pass\n`,
    );
  });

  test("check:real doesn't compare a week's points", () => {
    const report = fixture('report-full');
    const week = report.totals.weeks.find((w: { week: string }) => w.week === '2026-11-01');
    week.fable_points = (week.fable_points ?? 0) + 1;
    week.all_points = (week.all_points ?? 0) + 1;
    const dir = mkdtempSync(join(tmpdir(), 'cwd check real '));
    dirs.push(dir);
    const file = join(dir, 'report points.json');
    writeFileSync(file, JSON.stringify(report));
    expect(checkReal(['cat', file]).stdout).toContain('\nweeks: 4 compared, 0 differ\nusage: 4 compared, 0 differ\n');
  });

  test('check:real reports a differing week', () => {
    const report = fixture('report-full');
    const week = report.totals.weeks.find((w: { week: string }) => w.week === '2026-11-01');
    week.cost += 0.01;
    const dir = mkdtempSync(join(tmpdir(), 'cwd check real '));
    dirs.push(dir);
    const file = join(dir, 'report weeks.json');
    writeFileSync(file, JSON.stringify(report));
    const { stdout, status } = checkReal(['cat', file]);
    expect(stdout).toBe(`version: 1\nfields: none\nrun keys: 0 duplicates, 0 missing\nreporter keys: not in the export\nweeks: 4 compared, 1 differ\n2026-11-01\nusage: 4 compared, 0 differ\n${OLD_TOTALS}${WORK}${NO_SUMMARIES}showing: pass\n`);
    expect(status).toBe(0);
  });

  test("a failing reporter's stderr is never printed", () => {
    const branch = fixture('report-full').runs[0].record.branch;
    const { stdout, stderr, status } = checkReal([process.execPath, '-e', `console.error(${JSON.stringify(branch)}); process.exit(1)`]);
    expect(`${stdout}${stderr}`).not.toContain(branch);
    expect(stderr).toBe('reporter exited with 1\n');
    expect(status).toBe(1);
  });

  test('checks showing mode on a fresh temp database, printing no path', () => {
    const { stdout, stderr, status, dataDir, tmp } = checkReal(['cat', fixturePath('report-projects')]);
    expect(stdout.split('\n')).toContain('showing: pass');
    for (const line of `${stdout}${stderr}`.split('\n')) expect(line).not.toContain('/Users/');
    expect(status).toBe(0);
    // No database in the data dir, and the temp folder is gone.
    expect(dataDir).toEqual(['config.json']);
    expect(tmp).toEqual([]);
  });

  test('counts the leaks, never printing a leaked value', () => {
    // The shown project (the first root, Archive lantern-notes) aliased as the hidden tidepool-api.
    const aliases = { '/Users/example/Archive/lantern-notes': 'tidepool-api' };
    const { stdout, stderr, status, tmp } = checkReal(['cat', fixturePath('report-projects')], { aliases });
    expect(stdout).toMatch(/^showing: [1-9]\d* leaks \(0 inside words\)$/m);
    // Each leak named by its route (a run's key as :key) and kind, once per route.
    expect(stdout).toContain(
      '\nshowing leak: /api/home: project folder name, in a value\n' +
        'showing leak: /api/runs/:key: project folder name, in a value\n',
    );
    expect(`${stdout}${stderr}`).not.toContain('tidepool-api');
    expect(status).toBe(1);
    expect(tmp).toEqual([]);
  });

  test('counts a path under the home folder as a leak', () => {
    // With the fixture's /Users/example as home, no response holds a path under it.
    const home = { HOME: '/Users/example' };
    expect(checkReal(['cat', fixturePath('report-projects')], {}, home).stdout).toMatch(/^showing: pass$/m);
    // The shown project's alias, a path under home, is in every shown run's name.
    const aliases = { '/Users/example/Archive/lantern-notes': '/Users/example/notes' };
    const { stdout, status } = checkReal(['cat', fixturePath('report-projects')], { aliases }, home);
    expect(stdout).toMatch(/^showing: [1-9]\d* leaks \(0 inside words\)$/m);
    expect(status).toBe(1);
  });

  test("a failing showing check's error text is never printed", () => {
    // A port holding a newline and a root makes the request's Host header throw a TypeError that quotes it.
    const port = '1\n/Users/example/Archive/lantern-notes';
    const { stdout, stderr, status, tmp } = checkReal(['cat', fixturePath('report-projects')], { port });
    expect(`${stdout}${stderr}`).not.toContain('/Users/');
    expect(stderr).toBe('showing: the check failed\n');
    expect(status).toBe(1);
    expect(tmp).toEqual([]);
  });

  test('never prints a value', () => {
    const names = ['report-full', 'report-shape', 'report-v5'];
    const values = new Set<string>();
    for (const run of names.flatMap((name) => fixture(name).runs ?? [])) {
      if (run.record?.project) values.add(run.record.project);
      if (run.record?.branch) values.add(run.record.branch);
    }
    expect(values.size).toBeGreaterThan(0);
    for (const name of names) {
      const { stdout, stderr } = checkReal(['cat', fixturePath(name)]);
      for (const line of `${stdout}${stderr}`.split('\n')) {
        for (const value of values) expect(line).not.toContain(value);
      }
    }
  });
});
