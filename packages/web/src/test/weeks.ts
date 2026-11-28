import type { UsageWeek, WeekRow, WeeksResponse } from '@cwd/shared';
import { JUNIPER, KESTREL, NO_ACCOUNT, TWO_ACCOUNTS } from './runs.ts';

// Invented answers of GET /api/weeks for the Weeks page's stories: twelve weeks, oldest first as the API gives them.

const WEEKS = [
  '2026-08-23',
  '2026-08-30',
  '2026-09-06',
  '2026-09-13',
  '2026-09-20',
  '2026-09-27',
  '2026-10-04',
  '2026-10-11',
  '2026-10-18',
  '2026-10-25',
  '2026-11-01',
  '2026-11-08',
];

const empty: WeekRow = {
  runs: { small: 0, full: 0, plan: 0 },
  tasks: 0,
  findings: { critical: 0, important: 0, minor: 0, unneeded: 0 },
  fixRounds: 0,
  stops: 0,
  cost: null,
  estimates: { all: null, fable: null, byAccount: [], notEstimated: 0 },
  minutesPerRun: null,
  laterFixes: 0,
};

/** A week with runs: its paths' runs and final review findings as given, the rest made up from them. */
function week(
  runs: WeekRow['runs'],
  findings: WeekRow['findings'],
  more: Partial<WeekRow> = {},
): WeekRow {
  const count = runs.small + runs.full + runs.plan;
  return {
    runs,
    tasks: runs.full * 4 + runs.small,
    findings,
    fixRounds: runs.full * 2 + runs.small,
    stops: 0,
    cost: count * 5.5,
    // Runs and sessions: a session's share on top of the runs'.
    estimates: {
      all: count * 0.45 + 0.3,
      fable: count * 0.25,
      byAccount: [{ account: null, all: count * 0.45 + 0.3, fable: count * 0.25 }],
      notEstimated: 0,
    },
    minutesPerRun: 140,
    laterFixes: 0,
    ...more,
  };
}

const ROWS: WeekRow[] = [
  empty,
  empty,
  empty,
  empty,
  // Before the reporter's coverage: no window, so no cost or estimate.
  week({ small: 1, full: 0, plan: 0 }, { critical: 0, important: 0, minor: 0, unneeded: 0 }, {
    cost: null,
    estimates: { all: null, fable: null, byAccount: [], notEstimated: 1 },
    minutesPerRun: 50,
  }),
  empty,
  week({ small: 0, full: 1, plan: 0 }, { critical: 0, important: 1, minor: 2, unneeded: 0 }, {
    cost: null,
    estimates: { all: null, fable: null, byAccount: [], notEstimated: 1 },
    minutesPerRun: 135,
  }),
  week({ small: 2, full: 0, plan: 0 }, { critical: 0, important: 0, minor: 1, unneeded: 0 }, { minutesPerRun: 35 }),
  week({ small: 1, full: 2, plan: 0 }, { critical: 0, important: 2, minor: 4, unneeded: 2 }, { minutesPerRun: 190 }),
  week({ small: 2, full: 1, plan: 1 }, { critical: 1, important: 1, minor: 3, unneeded: 0 }),
  week({ small: 3, full: 1, plan: 0 }, { critical: 0, important: 2, minor: 5, unneeded: 1 }, { stops: 1, minutesPerRun: 165.5 }),
  week({ small: 4, full: 2, plan: 1 }, { critical: 0, important: 3, minor: 8, unneeded: 0 }, { laterFixes: 1, cost: 38.4 }),
];

/** A week's calibration as the reporter gives it; `borrowed` names the week whose all-models rates it used. */
function calibration(week: string, borrowed: string | null = null): UsageWeek {
  return {
    week,
    readings: borrowed ? 3 : 14,
    pairs: borrowed ? 1 : 9,
    fable: { points: 9, cost: 52.2, rate: 5.8, chunks: 3, error: 1.1, borrowed_from: null },
    all: {
      points: 7.2,
      fable_cost: 52.2,
      other_cost: 70,
      fable_rate: 12.5,
      other_rate: 25,
      chunks: borrowed ? null : 3,
      error: borrowed ? null : 0.9,
      borrowed_from: borrowed,
    },
  };
}

/** Full: runs in most weeks, the reporter's coverage starting in the week of Oct 11. */
export const weeksFull: WeeksResponse = {
  ...NO_ACCOUNT,
  weeks: WEEKS.map((w, i) => ({ week: w, ...ROWS[i] })),
  runTime: {
    withWaves: { runs: 3, timed: 3, medianMinutes: 150 },
    withoutWaves: { runs: 4, timed: 3, medianMinutes: 185.4 },
  },
  coverageFrom: '2026-10-13T09:00:00Z',
  // Newest first; the week of Nov 1 borrowed its all-models rates from the week before.
  // The week of Oct 25's Fable fit is under 0.05 points.
  usage: [
    calibration('2026-11-08'),
    calibration('2026-11-01', '2026-10-25'),
    { ...calibration('2026-10-25'), fable: { ...calibration('2026-10-25').fable!, error: 0.04 } },
  ],
  usageSource: 'reporter',
};

/** Empty: twelve weeks with no runs, and no coverage known. */
export const weeksEmpty: WeeksResponse = {
  ...NO_ACCOUNT,
  weeks: WEEKS.map((w) => ({ week: w, ...empty })),
  runTime: {
    withWaves: { runs: 0, timed: 0, medianMinutes: null },
    withoutWaves: { runs: 0, timed: 0, medianMinutes: null },
  },
  coverageFrom: null,
  usage: [],
  usageSource: 'reporter',
};

/** A Juniper week's calibration: a Pro account, so no Fable rates, its week starting on its Tuesday 21:00 UTC reset. */
function juniper(week: string, borrowed: string | null = null): UsageWeek {
  const { fable: _, ...rest } = calibration(week, borrowed);
  return { ...rest, account: JUNIPER, start: `${week}T21:00:00Z`, fable: null, readings: borrowed ? 2 : 10 };
}

/** Two accounts: Kestrel (Max, a Fable limit) and Juniper (Pro, none) in the last two weeks; Kestrel's week of Nov 1
 * borrowed its all-models rates, and so did Juniper's week of Nov 3, which no Sunday week names. */
export const weeksTwoAccounts: WeeksResponse = {
  ...weeksFull,
  ...TWO_ACCOUNTS,
  weeks: weeksFull.weeks.map((w) => {
    const parts = {
      '2026-11-01': [
        { account: KESTREL, all: 0.1, fable: 0.04 },
        { account: JUNIPER, all: 0.1, fable: null },
      ],
      '2026-11-08': [
        { account: KESTREL, all: 1.6, fable: 1.2 },
        { account: JUNIPER, all: 1.3, fable: null },
      ],
    }[w.week];
    return parts ? { ...w, estimates: { all: null, fable: null, byAccount: parts, notEstimated: 0 } } : w;
  }),
  // Newest first by start, the two accounts' rows interleaved as the API gives them.
  usage: [
    juniper('2026-11-10'),
    { ...calibration('2026-11-08'), account: KESTREL, start: '2026-11-08T07:00:00Z' },
    juniper('2026-11-03', '2026-10-27'),
    { ...calibration('2026-11-01', '2026-10-25'), account: KESTREL, start: '2026-11-01T07:00:00Z' },
    { ...calibration('2026-10-25'), account: KESTREL, start: '2026-10-25T07:00:00Z' },
  ],
};
