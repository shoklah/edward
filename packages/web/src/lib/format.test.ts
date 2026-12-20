import { describe, expect, it, test } from 'vitest';
import { closedFindings, foundFindings, parseTime, type FindingRow } from '@cwd/shared';
import {
  appCallLabel,
  taskLabel,
  cellShade,
  countLabel,
  countName,
  skillKindLabel,
  upstreamLabel,
  shortSha,
  outcomeLabel,
  outcomeWarns,
  roundsLabel,
  laterFixesLabel,
  LATER_FIXES_TERM,
  stepBy,
  reviewerLabel,
  byLabel,
  roundVerdictLabel,
  verdictLabel,
  FAMILY_LABELS,
  KIND_LABELS,
  kindLabel,
  RULE_LABELS,
  phaseLabel,
  SPEND_GROUP_LABELS,
  spendUncountedLabel,
  countLines,
  formatCount,
  formatMinutes,
  formatPercent,
  formatTokens,
  formatCompact,
  formatShare,
  total,
  hiddenWarningsLabel,
  warningsSummary,
  usageName,
  reporterMark,
  stepWarningsLabel,
  weekLabel,
  yesNoLabel,
  timelineTimes,
  projectLabel,
  sessionName,
  pathLabel,
  modelLabel,
  splitPair,
  formatDollars,
  formatCost,
  formatUsage,
  formatUsagePercent,
  notEstimatedLabel,
  formatWhole,
  formatCompactFixed,
  formatLength,
  capitalize,
  warningBody,
  STEP_LABELS,
  formatDay,
  formatDayTime,
} from './format.ts';

describe('formatMinutes', () => {
  it('shows minutes alone below an hour, and hours with two-digit minutes above', () => {
    expect(formatMinutes(25)).toBe('25 min');
    expect(formatMinutes(130)).toBe('2 h 10');
    expect(formatMinutes(125)).toBe('2 h 05');
  });

  it('rounds the reporter’s fractional minutes once, before splitting into hours', () => {
    expect(formatMinutes(119.6)).toBe('2 h 00');
    expect(formatMinutes(25.5)).toBe('26 min');
    expect(formatMinutes(130.25)).toBe('2 h 10');
    expect(formatMinutes(59.6)).toBe('1 h 00');
  });

  it('shows a dash when the time is not known', () => {
    expect(formatMinutes(null)).toBe('–');
  });
});

describe('stepWarningsLabel', () => {
  it('names the count and the step', () => {
    expect(stepWarningsLabel(1, 'final_review')).toBe('1 warning on Final review');
    expect(stepWarningsLabel(2, 'task_review')).toBe('2 warnings on Task review');
  });
});

describe('countLabel', () => {
  it('writes a count line key as words', () => {
    expect(countLabel('not_proportionate')).toBe('not proportionate');
  });
});

describe('countName', () => {
  it('names a count key capitalised, the keys whose words aren’t their slug’s by name', () => {
    expect(countName('not_proportionate')).toBe('Not proportionate');
    expect(countName('important')).toBe('Important');
    expect(countName('unneeded')).toBe('Not required');
    expect(countName('couldnt_run')).toBe("Couldn't run");
  });
});

describe('skillKindLabel', () => {
  it('names a skill kind by its two exceptions, else as a count key, null for null', () => {
    expect(skillKindLabel('lock')).toBe('Lock file');
    expect(skillKindLabel('builtin')).toBe('Built in');
    expect(skillKindLabel('vendored')).toBe('Vendored');
    expect(skillKindLabel(null)).toBeNull();
  });
});

describe('upstreamLabel', () => {
  it('says whether a lock skill changed upstream, null when not known', () => {
    expect(upstreamLabel('lock', true)).toBe('Changed');
    expect(upstreamLabel('lock', false)).toBe('No change');
    expect(upstreamLabel('lock', null)).toBeNull();
  });

  it('names any other kind, which has no upstream check, and is null with no kind', () => {
    expect(upstreamLabel('plugin', null)).toBe('Plugin');
    expect(upstreamLabel('builtin', true)).toBe('Built in');
    expect(upstreamLabel(null, true)).toBeNull();
  });
});

describe('shortSha', () => {
  it('keeps a SHA\'s first 7 characters, null for null', () => {
    expect(shortSha('8b04e7d1a2f3c4b5')).toBe('8b04e7d');
    expect(shortSha(null)).toBeNull();
  });
});

describe('laterFixesLabel', () => {
  test('counts later fixes, the term its tooltip explains', () => {
    expect(laterFixesLabel(1)).toBe('1 later fix');
    expect(laterFixesLabel(2)).toBe('2 later fixes');
    expect(LATER_FIXES_TERM).toBe('Commits starting with "fix" that touched this run\'s files in the 14 days after it.');
  });
});

describe('roundsLabel', () => {
  it("reads a loop's rounds, and says so when the last left findings open", () => {
    expect(roundsLabel(1, false)).toBe('1 round');
    expect(roundsLabel(3, true)).toBe('3 rounds, the last left findings open');
  });
});

describe('outcomeLabel', () => {
  it("names an outcome as a count key, and none as 'No outcome'", () => {
    expect(outcomeLabel('to_owner')).toBe('To owner');
    expect(outcomeLabel('none')).toBe('No outcome');
    expect(outcomeLabel(null)).toBe('No outcome');
  });
});

describe('stepBy', () => {
  it("names who ran a step: the agent, then its model and effort, 'in the session' without an agent", () => {
    expect(stepBy({ agent: 'task-reviewer', model: 'claude-opus-5-5', effort: 'high' })).toBe('task-reviewer · Opus 5.5, high');
    expect(stepBy({ agent: 'fix-checker', model: 'opus', effort: null })).toBe('fix-checker · Opus');
    expect(stepBy({ agent: 'simplify', model: null, effort: null })).toBe('simplify');
    expect(stepBy(null)).toBe('in the session');
    expect(stepBy({ agent: null, model: 'claude-opus-5-5', effort: 'high' })).toBe('in the session');
  });
});

describe('reviewerLabel', () => {
  it("names who ran a step by its agent alone, 'in the session' without one", () => {
    expect(reviewerLabel({ agent: 'task-reviewer' })).toBe('task-reviewer');
    expect(reviewerLabel({ agent: null })).toBe('in the session');
    expect(reviewerLabel(null)).toBe('in the session');
  });
});

describe('byLabel', () => {
  it("says who ran a step after a verb: 'by' its agent, or 'in the session'", () => {
    expect(byLabel({ agent: 'fix-checker', model: 'opus', effort: null })).toBe('by fix-checker · Opus');
    expect(byLabel({ agent: null, model: null, effort: null })).toBe('in the session');
    expect(byLabel(null)).toBe('in the session');
  });
});

describe('roundVerdictLabel', () => {
  it("names a round's verdict on the stacked list: 'Round 2: still open'", () => {
    expect(roundVerdictLabel(2, 'open')).toBe('Round 2: still open');
    expect(roundVerdictLabel(1, 'not_proportionate')).toBe('Round 1: not proportionate');
  });
});

describe('verdictLabel', () => {
  it("names a fix-check verdict, open as 'Still open'", () => {
    expect(verdictLabel('open')).toBe('Still open');
    expect(verdictLabel('fixed')).toBe('Fixed');
    expect(verdictLabel('not_proportionate')).toBe('Not proportionate');
    expect(verdictLabel('later')).toBe('Later');
  });
});

describe('outcomeWarns', () => {
  it('takes the warning ink for Open and No outcome only', () => {
    expect(outcomeWarns('open')).toBe(true);
    expect(outcomeWarns('none')).toBe(true);
    expect(outcomeWarns(null)).toBe(true);
    for (const outcome of ['fixed', 'applied', 'ruled', 'declined', 'deferred', 'to_owner', 'not_built'] as const) expect(outcomeWarns(outcome)).toBe(false);
  });
});

describe('countLines', () => {
  it('writes each count as a line, its name capitalised, the keys whose words aren’t their slug’s by name', () => {
    expect(countLines({ ran: 7, not_proportionate: 0, couldnt_run: 1, unneeded: null })).toEqual([
      ['Ran', 7],
      ['Not proportionate', 0],
      ["Couldn't run", 1],
      ['Not required', null],
    ]);
  });

  it('is null when the counts aren’t known', () => {
    expect(countLines(null)).toBeNull();
  });
});

describe('formatCount', () => {
  it('writes a count, or a dash when it isn’t known', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(14)).toBe('14');
    expect(formatCount(null)).toBe('–');
  });
});

describe('formatTokens', () => {
  it('writes every kind of token together, compact', () => {
    expect(formatTokens({ input: 210_000, output: 90_000, cache_read: 9_200_000, cache_write: 300_000 })).toBe('9.8M');
    expect(formatTokens({ input: 333_000 })).toBe('333K');
  });

  it('writes 0 for no tokens, and a dash when they aren’t known', () => {
    expect(formatTokens({ input: 0, output: 0 })).toBe('0');
    expect(formatTokens({})).toBe('0');
    expect(formatTokens(null)).toBe('–');
  });
});

describe('formatCompact', () => {
  it('writes a number compact, with its default rounding', () => {
    expect(formatCompact(281_449)).toBe('281K');
    expect(formatCompact(1_300_000)).toBe('1.3M');
    expect(formatCompact(87)).toBe('87');
  });

  it('writes a dash when the number isn’t known', () => {
    expect(formatCompact(null)).toBe('–');
  });
});

describe('formatShare', () => {
  it('writes a share as a whole percent', () => {
    expect(formatShare(52.4)).toBe('52%');
  });

  it('writes a dash when the share isn’t known', () => {
    expect(formatShare(null)).toBe('–');
  });
});

describe('cellShade', () => {
  it("shades a value on the theme's five ramp steps by its share of the max, each step with its own ink", () => {
    expect(cellShade(1, 10)).toBe('bg-shade-1 text-on-shade-1');
    expect(cellShade(4, 10)).toBe('bg-shade-2 text-on-shade-2');
    expect(cellShade(6, 10)).toBe('bg-shade-3 text-on-shade-3');
    expect(cellShade(8, 10)).toBe('bg-shade-4 text-on-shade-4');
    expect(cellShade(10, 10)).toBe('bg-shade-5 text-on-shade-5');
  });

  it('gives the smallest value the lightest step, never the zero cell', () => {
    expect(cellShade(1, 100)).toBe('bg-shade-1 text-on-shade-1');
  });

  it('gives a 0 the zero cell, in a grid of zeros too', () => {
    expect(cellShade(0, 10)).toBe('bg-shade-zero text-on-shade-zero');
    expect(cellShade(0, 0)).toBe('bg-shade-zero text-on-shade-zero');
  });
});

describe('formatPercent', () => {
  it('shows a whole percent, or a dash when it is not known', () => {
    expect(formatPercent(67)).toBe('67%');
    expect(formatPercent(null)).toBe('–');
  });
});

describe('weekLabel', () => {
  it('names a week by its start date, read as UTC', () => {
    expect(weekLabel('2026-11-08')).toBe('Nov 8');
  });
});

describe('reporterMark', () => {
  it('names the latest export\'s all-time figure, and says why in its tooltip', () => {
    expect(reporterMark.text).toBe('reporter, all time');
    expect(reporterMark.tooltip).toBe(
      "The latest export's figure over everything the reporter reads; it isn't summed by period yet.",
    );
  });
});

describe('RULE_LABELS', () => {
  it('names each rule capitalised', () => {
    expect(RULE_LABELS.failingTest).toBe('Failing-test check');
    expect(RULE_LABELS.offer).toBe('Offer');
  });
});

describe('kindLabel', () => {
  it('words each of PR #8’s, CR10’s and the kits’ 37 kinds by hand, capitalised', () => {
    expect(Object.keys(KIND_LABELS)).toHaveLength(37);
    expect(kindLabel('step_agent_missing')).toBe('Step has no agent id');
    expect(kindLabel('model_less_dispatch')).toBe('Model-less dispatch');
    expect(kindLabel('findings_unlabelled')).toBe('Findings unlabelled');
    expect(kindLabel('kit_unverified')).toBe('Kit checks not passed');
  });

  it('shows a kind it doesn’t hold as its slug with spaces, and no kind as "Other", capitalised', () => {
    expect(kindLabel('brand_new_check')).toBe('Brand new check');
    expect(kindLabel(null)).toBe('Other');
  });
});

describe('FAMILY_LABELS', () => {
  it('names the families, "other" included', () => {
    expect(FAMILY_LABELS).toEqual({
      review_flow: 'Review flow',
      steps_record: 'Steps and the record',
      kits: 'Kits',
      agents_models: 'Agents and models',
      skills_offers: 'Skills and offers',
      sessions: 'Sessions',
      other: 'Other',
    });
  });
});

describe('warningsSummary', () => {
  it("sums the grid's warnings over its weeks and says how many are new", () => {
    expect(warningsSummary(41, 8, 6)).toBe('41 warnings in 8 weeks, 6 of them new since you last looked.');
    expect(warningsSummary(1, 1, 0)).toBe('1 warning in 1 week, 0 of them new since you last looked.');
  });
});

describe('hiddenWarningsLabel', () => {
  it('says what showing mode left out of Compliance’s list, and that the grid counts all but other kinds', () => {
    expect(hiddenWarningsLabel(3)).toBe(
      '+ 3 warnings left out while showing (other projects, sessions and other kinds); the grid counts all but other kinds',
    );
    expect(hiddenWarningsLabel(1)).toMatch(/^\+ 1 warning left out/);
  });
});

describe('appCallLabel', () => {
  const labels = { correctness: 'Correctness', tests: 'Tests' };
  const f = (row: Partial<FindingRow>) =>
    ({ category: 'tests', validity: 'valid', judge: 'workflow', relevance: 'valid', appCategory: null, appRelevance: null, ...row }) as FindingRow;

  it('says "agrees" only when the workflow made both calls and the app matches them', () => {
    expect(appCallLabel(f({}), labels)).toBe('agrees');
  });

  it("names the app's category and call where they differ", () => {
    expect(appCallLabel(f({ appCategory: 'correctness', appRelevance: 'invalid', relevance: 'invalid' }), labels)).toBe(
      'Correctness · Invalid',
    );
    expect(appCallLabel(f({ appRelevance: 'invalid', relevance: 'invalid' }), labels)).toBe('Invalid');
  });

  it("shows the app's call where the workflow made none", () => {
    expect(appCallLabel(f({ validity: null, relevance: 'invalid' }), labels)).toBe('Invalid');
    expect(appCallLabel(f({ validity: null, relevance: 'valid', appCategory: 'correctness' }), labels)).toBe(
      'Correctness · Valid',
    );
    expect(appCallLabel(f({ judge: 'app', validity: null, relevance: 'unclear' }), labels)).toBe('Unclear');
  });

  it('is a dash with no app label', () => {
    expect(appCallLabel(f({ relevance: null }), labels)).toBe('–');
  });
});

describe('taskLabel', () => {
  it("names a finding's or strength's task, else its wave, else nothing", () => {
    expect(taskLabel({ task: 3, wave: null })).toBe('3');
    expect(taskLabel({ task: null, wave: 'A' })).toBe('Wave A');
    expect(taskLabel({ task: null, wave: null })).toBeNull();
  });
});

describe('total', () => {
  it('sums a record’s counts, a count that isn’t known as 0', () => {
    expect(total({ small: 4, full: 2 })).toBe(6);
    expect(total({ with: 3, without: null })).toBe(3);
    expect(total({})).toBe(0);
  });

  it('sums a list’s counts the same way', () => {
    expect(total([3, null, 2])).toBe(5);
    expect(total([])).toBe(0);
  });
});

describe('usageName', () => {
  it('writes a command with its slash and a skill bare', () => {
    expect(usageName({ name: 'model', kind: 'command' })).toBe('/model');
    expect(usageName({ name: 'grill-me', kind: 'skill' })).toBe('grill-me');
  });
});

describe('yesNoLabel', () => {
  it('writes yes or no, a dash when it isn’t known', () => {
    expect(yesNoLabel(true)).toBe('yes');
    expect(yesNoLabel(false)).toBe('no');
    expect(yesNoLabel(null)).toBe('–');
  });
});

describe('sessionName', () => {
  it('names a session by its title, "no title" without one', () => {
    expect(sessionName('Plan the search index')).toBe('Plan the search index');
    expect(sessionName(null)).toBe('no title');
  });
});

describe('projectLabel', () => {
  it('names a project, "Other project" for a session in no stored run\'s project', () => {
    expect(projectLabel('atlas')).toBe('atlas');
    expect(projectLabel(null)).toBe('Other project');
  });
});

describe('timelineTimes', () => {
  it('writes the time of day, with the date on the first entry and on the first of each new day', () => {
    // The two-run session's timeline: three entries on Nov 8, then three on Nov 12.
    const times = timelineTimes([
      '2026-11-08T08:02:40.120Z',
      '2026-11-08T08:05:02.300Z',
      '2026-11-08T08:10:00Z',
      '2026-11-12T02:36:05.410Z',
      '2026-11-12T02:40:00Z',
      '2026-11-12T02:45:10.000Z',
    ]);
    expect(times.map((t) => /^[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}/.test(t))).toEqual([true, false, false, true, false, false]);
    expect(times[0]).toMatch(/^Nov [78], /);
    expect(times[3]).toMatch(/^Nov 1[12], /);
    expect(times[1]).toMatch(/^\d{1,2}:\d{2}(\s|\u202f)?(AM|PM)?$/);
  });
});

describe('phaseLabel', () => {
  it('names a step kind by its step label, capitalised', () => {
    expect(phaseLabel('fix_check')).toBe('Fix-check');
    expect(phaseLabel('plan_simplify')).toBe('Plan simplify');
  });
  it('writes another phase with spaces, capitalised', () => {
    expect(phaseLabel('plan_writing')).toBe('Plan writing');
    expect(phaseLabel('design')).toBe('Design');
  });
  it('lower-cases an unknown name after its first letter', () => {
    expect(phaseLabel('Deploy_Check')).toBe('Deploy check');
  });
});

describe('spendUncountedLabel', () => {
  it('counts the units, runs and sessions, then the week from which every week is counted', () => {
    expect(spendUncountedLabel({ runs: 3, sessions: 1 }, '2026-10-04')).toBe(
      'Not counted: 4 units with no spend by phase (3 runs, 1 session); every week from Oct 4 is fully counted.',
    );
  });
  it('ends at the counts when the last week has an uncounted unit', () => {
    expect(spendUncountedLabel({ runs: 1, sessions: 0 }, null)).toBe(
      'Not counted: 1 unit with no spend by phase (1 run, 0 sessions).',
    );
  });
});

describe('SPEND_GROUP_LABELS', () => {
  it('names the five groups', () => {
    expect(Object.values(SPEND_GROUP_LABELS)).toEqual(['Plan', 'Implement', 'Review and cleanup', 'Coordination', 'Unattributed']);
  });
});

test('pathLabel names a path, keeps an unknown one, and passes null', () => {
  expect(pathLabel('small')).toBe('Small'); expect(pathLabel('wide')).toBe('wide'); expect(pathLabel(null)).toBeNull();
});
test('modelLabel writes an id in the reader\'s words', () => {
  expect(modelLabel('claude-opus-5-5')).toBe('Opus 5.5');
  expect(modelLabel('claude-fable-6-preview')).toBe('Fable 6 preview');
  expect(modelLabel('opus')).toBe('Opus');
  // A dated id drops its date, and the older "claude-3-5-family" shape names its family first.
  expect(modelLabel('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
  expect(modelLabel('claude-3-5-sonnet-20241022')).toBe('Sonnet 3.5');
  expect(modelLabel('<synthetic>')).toBe('<synthetic>');
  for (const none of ['-', '', null, undefined]) expect(modelLabel(none)).toBeNull();
});
test('splitPair gives a pair\'s two parts', () => {
  expect(splitPair('claude-opus-5-5/medium')).toEqual({ model: 'Opus 5.5', effort: 'medium' });
  expect(splitPair('-/xhigh')).toEqual({ model: null, effort: 'xhigh' });
  expect(splitPair('-/-')).toEqual({ model: null, effort: null });
});
test('numbers under a header that names their unit', () => {
  expect(formatDollars(12.4)).toBe('12.40'); expect(formatDollars(1234.5)).toBe('1,234.50');
  expect(formatWhole(5759.4)).toBe('5,759'); expect(formatCompactFixed(2_000_000)).toBe('2.0M'); expect(formatCompactFixed(333_000)).toBe('333.0K');
});
test('formatCost and formatDollars round the same way, so a total agrees with its rows', () => {
  expect(formatDollars(8.975)).toBe('8.98');
  expect(formatCost(8.975)).toBe('$8.98');
  expect(formatCost(1234.5)).toBe('$1,234.50');
});
test('formatUsage writes one decimal, "<0.1" for a known value under 0.05 and "0.0" for 0', () => {
  expect(formatUsage(0)).toBe('0.0');
  expect(formatUsage(0.04)).toBe('<0.1');
  expect(formatUsage(0.05)).toBe('0.1');
  expect(formatUsage(12.345)).toBe('12.3');
});
test('formatUsagePercent adds the percent sign', () => {
  expect(formatUsagePercent(2.7)).toBe('2.7%');
  expect(formatUsagePercent(0.01)).toBe('<0.1%');
  // A chart's empty bar.
  expect(formatUsagePercent(null)).toBe('–');
});
test('notEstimatedLabel counts the units left out', () => {
  expect(notEstimatedLabel(1)).toBe('1 unit not estimated');
  expect(notEstimatedLabel(3)).toBe('3 units not estimated');
});
test('formatLength uses the largest units that fit', () => {
  expect(formatLength(0)).toBe('0 min'); expect(formatLength(45)).toBe('45 min'); expect(formatLength(466.3)).toBe('7 h 46');
  expect(formatLength(1439.6)).toBe('1 d 0 h'); expect(formatLength(4996.6)).toBe('3 d 11 h');
});
test('warningBody drops the log prefix and the run\'s own lead', () => {
  expect(warningBody('WARN: feat/sync (2026-11-08): no session transcript', 'feat/sync')).toBe('No session transcript');
  expect(warningBody('WARN: feat/other (2026-11-08): no session transcript', 'feat/sync')).toBe('feat/other (2026-11-08): no session transcript');
  expect(warningBody('final_review step 1 ran late')).toBe('final_review step 1 ran late');
  expect(warningBody('session {session}: startup guidelines missing')).toBe('Startup guidelines missing');
  expect(warningBody('the handoff in {session} came late')).toBe('The handoff in the session came late');
  expect(warningBody('already plain')).toBe('Already plain'); expect(warningBody('WARN:')).toBe('');
});
test('week and timeline times are written in en-US, on the 24-hour clock', () => {
  expect(weekLabel('2026-11-09')).toBe('Nov 9');
  // The reader's time zone decides the day and hour, so the shape is asserted, as the existing timelineTimes test does.
  const [first, second] = timelineTimes(['2026-11-08T08:02:00Z', '2026-11-08T08:07:00Z']);
  expect(first).toMatch(/^Nov [78], \d{2}:\d{2}$/);
  expect(second).toMatch(/^\d{2}:\d{2}$/);
});
test('a day and a day and time are written in en-US, in the reader\'s time zone, on the 24-hour clock', () => {
  // Midday UTC is the same day in every time zone but the date line's edges; the hour is the reader's.
  const date = parseTime('2026-11-12T12:20:00Z');
  expect(formatDay(date)).toMatch(/^Nov 1[12]$/);
  expect(formatDayTime(date)).toMatch(/^Nov 1[12], \d{2}:20$/);
  expect(formatDayTime(date).startsWith(`${formatDay(date)}, `)).toBe(true);
});
test('capitalize', () => { expect(capitalize('important')).toBe('Important'); expect(capitalize('')).toBe(''); });
test('STEP_LABELS names simplify as a step, capitalised', () => { expect(STEP_LABELS.simplify).toBe('Simplify'); });

describe('foundFindings', () => {
  it('counts every finding of the run', () => {
    expect(foundFindings({ beforeSteps: false, findings: { total: 6, actedOn: 3, notActedOn: 2, open: 1 } })).toBe(6);
  });

  it('is unknown for a record from before steps', () => {
    expect(foundFindings({ beforeSteps: true, findings: { total: 0, actedOn: 0, notActedOn: 0, open: 0 } })).toBeNull();
  });
});

describe('closedFindings', () => {
  it('counts the findings acted on and not acted on, the open ones left out', () => {
    expect(closedFindings({ beforeSteps: false, findings: { total: 6, actedOn: 3, notActedOn: 2, open: 1 } })).toBe(5);
  });

  it('is unknown for a record from before steps', () => {
    expect(closedFindings({ beforeSteps: true, findings: { total: 0, actedOn: 0, notActedOn: 0, open: 0 } })).toBeNull();
  });
});
