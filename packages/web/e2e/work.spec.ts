import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { pinClock } from './fixed-time.ts';

// dev:fixtures' data: report-work's goals, each a section of the Changes view.

test.beforeEach(async ({ page }) => {
  await pinClock(page);
});

test('the Changes view has no axe violations, and a goal section opens and closes', async ({ page }) => {
  await page.goto('/work');
  await expect(page.getByRole('heading', { name: 'Work', level: 1 })).toBeVisible();
  const toggle = page.getByRole('region', { name: 'Offline sync', exact: true }).getByRole('button', { name: 'Offline sync' });
  await expect(toggle).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  const open = (await toggle.getAttribute('aria-expanded')) === 'true';
  const table = page.getByRole('region', { name: 'Offline sync table' });
  await expect(table).toHaveCount(open ? 1 : 0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', String(!open));
  await expect(table).toHaveCount(open ? 0 : 1);
  await toggle.click();
  await expect(table).toHaveCount(open ? 1 : 0);
  if (!open) await toggle.click();
  await expect(table).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('the old Runs and Sessions paths land on their views of Work', async ({ page }) => {
  await page.goto('/runs');
  await expect(page).toHaveURL(/\/work\?view=runs$/);
  await expect(page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Runs' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Runs table' })).toBeVisible();

  await page.goto('/sessions');
  await expect(page).toHaveURL(/\/work\?view=sessions$/);
  await expect(page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Sessions' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Sessions', exact: true })).toBeVisible();
});

test("the menu marks Work current on Work and on a run's page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const work = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Work' });
  await page.goto('/work');
  await expect(work).toHaveAttribute('aria-current', 'page');

  await page.goto('/work?view=runs');
  await page.getByRole('link', { name: 'Send webhooks for note changes' }).first().click();
  await expect(page).toHaveURL(/\/runs\/[0-9a-f]{16}$/);
  await expect(work).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('navigation', { name: 'Main' }).locator('[aria-current="page"]')).toHaveCount(1);
});

test('a link to one session lists it open under a chip that clears it, and passes axe', async ({ page, request }) => {
  const sessions = (await (await request.get('/api/sessions?weeks=52')).json()) as { sessions: { key: string; title: string | null }[] };
  const plan = sessions.sessions.find((s) => s.title === 'Offline sync plan')!;
  await page.goto(`/work?view=sessions&session=${plan.key}`);
  await expect(page.getByText('Session: Offline sync plan')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Offline sync plan' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('table', { name: 'Timeline of Offline sync plan' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole('link', { name: 'Clear the session filter' }).click();
  await expect(page).toHaveURL(/\/work\?view=sessions$/);
  await expect(page.getByText(/^Session: /)).toHaveCount(0);
});

// The offline sync change of report-work: `changeKey` of its spec (server/test/work.test.ts).
const CHANGE = '/work/changes/6acb252ca65f81f8';

test("a change's page has no axe violations, and its graph scrolls sideways at 375 px with no page scroll", async ({ page }) => {
  await page.goto(CHANGE);
  const graph = page.getByRole('region', { name: 'Sessions of this change, as a graph' });
  await expect(graph).toBeVisible();
  await expect(page.getByRole('region', { name: 'Sessions table' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.setViewportSize({ width: 375, height: 900 });
  await expect(graph).toHaveAttribute('tabindex', '0');
  expect(await graph.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test("an unknown change's key says it isn't in the data any more", async ({ page }) => {
  await page.goto('/work/changes/0000000000000000');
  await expect(page.getByText("This change isn't in the data any more.")).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Work' })).toHaveAttribute('href', '/work');
});

test("a change's row opens to a link to its summary's page", async ({ page }) => {
  await page.goto('/work');
  await page.getByRole('button', { name: 'Details of Send webhooks for note changes' }).click();
  await page.getByRole('link', { name: 'Read the summary' }).click();
  await expect(page).toHaveURL(/\/work\/changes\/93550f5e88ff2028\/summary$/);
  await expect(page.getByRole('heading', { name: 'Summary', level: 1 })).toBeVisible();
  await expect(page.frameLocator('iframe').getByRole('heading', { name: 'Send webhooks for note changes', level: 1 })).toBeVisible();
});

// The Offline sync goal of report-work: `goalKey('Offline sync')` (server/test/work.test.ts).
const GOAL = '/work/goals/843fdb9f8959fb12';

// Its graph, two sessions, fits at 375 px; the shell checks keep the page from scrolling sideways.
test("a goal's page has no axe violations", async ({ page }) => {
  await page.goto(GOAL);
  await expect(page.getByRole('heading', { name: 'Offline sync', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Sessions of this goal, as a graph' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Changes table' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Sessions table' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("an unknown goal's key says it isn't in the data any more", async ({ page }) => {
  await page.goto('/work/goals/0000000000000000');
  await expect(page.getByText("This goal isn't in the data any more.")).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Work' })).toHaveAttribute('href', '/work');
});
