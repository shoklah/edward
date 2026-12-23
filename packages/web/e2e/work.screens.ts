import { expect, test } from '@playwright/test';
import { pinClock } from './fixed-time.ts';

test('the Work page matches its screenshot', async ({ page }) => {
  await pinClock(page);
  await page.goto('/work');
  await expect(page.getByRole('region', { name: 'Offline sync', exact: true })).toBeVisible();
  await expect(page.getByRole('main')).toHaveScreenshot('work.png');
});

test("a change's page matches its screenshot", async ({ page }) => {
  await pinClock(page);
  await page.goto('/work/changes/6acb252ca65f81f8');
  await expect(page.getByRole('region', { name: 'Sessions of this change, as a graph' })).toBeVisible();
  await expect(page.getByRole('main')).toHaveScreenshot('change.png');
});

test("a change's summary page matches its screenshot", async ({ page }) => {
  await pinClock(page);
  await page.goto('/work/changes/93550f5e88ff2028/summary');
  await expect(page.frameLocator('iframe').getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('main')).toHaveScreenshot('change-summary.png');
});

test("a run's summary page matches its screenshot", async ({ page }) => {
  await pinClock(page);
  await page.goto('/runs/2e10cc2ee4d14576/summary');
  await expect(page.frameLocator('iframe').getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('main')).toHaveScreenshot('run-summary.png');
});

test("a goal's page matches its screenshot", async ({ page }) => {
  await pinClock(page);
  await page.goto('/work/goals/843fdb9f8959fb12');
  await expect(page.getByRole('region', { name: 'Sessions of this goal, as a graph' })).toBeVisible();
  await expect(page.getByRole('main')).toHaveScreenshot('goal.png');
});
