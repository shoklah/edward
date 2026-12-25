import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  loadReport,
  type FindingsResponse,
  type HomeResponse,
  type SpendResponse,
  type WorkResponse,
} from '@cwd/shared';
import { fixture } from '../../shared/test/fixture.ts';
import { createApp } from '../src/app.ts';
import { importReport } from '../src/db/import.ts';
import { openDb, type Db } from '../src/db/open.ts';

// What the screens show on the fixtures README's command for showing the app names, in its order: enough of a past for
// each page to say something.
const PORT = 4317;
const NOW = new Date('2026-11-12T12:00:00Z');
const NAMES = [
  'report-full',
  'report-later',
  'report-v6',
  'report-v7',
  'report-kits',
  'report-history',
  'report-work',
];

let dir: string;
let db: Db;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'cwd history '));
  db = openDb(join(dir, 'dashboard.sqlite'));
  for (const name of NAMES) {
    const raw = fixture(name);
    const loaded = loadReport(raw);
    if (!loaded.ok) throw new Error(`${name} does not load`);
    importReport(db, loaded.report, { runs: raw.runs, sessions: raw.sessions, totals: raw.totals }, NOW);
  }
});

afterAll(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

async function get<T>(path: string): Promise<T> {
  const app = createApp({ db, port: PORT, requestImport: () => {}, importing: () => false, webDist: null, now: () => NOW, aliases: {}, labeller: null });
  const res = await app.request(path, { headers: { Host: `localhost:${PORT}` } });
  expect(res.status).toBe(200);
  return res.json() as Promise<T>;
}

test('Spend has a cost in at least eight of its twelve weeks, one clearly dearer, split by phase', async () => {
  const { weeks } = await get<SpendResponse>('/api/spend?weeks=12');
  const spent = weeks.filter((week) => (week.total ?? 0) > 1);
  expect(spent.length).toBeGreaterThanOrEqual(8);
  const [dearest, second] = spent.sort((a, b) => b.total! - a.total!);
  expect(dearest.total).toBeGreaterThan(second.total! * 1.5);
  for (const group of ['plan', 'implement', 'review', 'coordination'] as const) {
    expect(dearest.groups[group]).toBeGreaterThan(0);
  }
});

test('Findings has an Implementation category in every week and one that stops after the first', async () => {
  const { rows } = await get<FindingsResponse>('/api/findings?weeks=4');
  const raised = (category: string) =>
    rows.find((row) => row.area === 'implementation' && row.category === category)!.cells.map((cell) => cell.raised);
  // The last week's correctness findings are the app's labels in dev:fixtures (labels.json), which this test leaves out.
  for (const count of raised('correctness').slice(0, 3)) expect(count).toBeGreaterThanOrEqual(3);
  const [first, ...after] = raised('performance');
  expect(first).toBeGreaterThanOrEqual(3);
  expect(after).toEqual([0, 0, 0]);
});

test('Work has at least two goals with several changes each', async () => {
  const { goals } = await get<WorkResponse>('/api/work?weeks=4');
  expect(goals.filter((goal) => goal.name !== null && goal.changes >= 3).length).toBeGreaterThanOrEqual(2);
});

test("the current week's numbers are report-work's own", async () => {
  const { thisWeek } = await get<HomeResponse>('/api/home');
  expect(thisWeek.runs).toEqual({ small: 1, full: 2, plan: 1 });
});
