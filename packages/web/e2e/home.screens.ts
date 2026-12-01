import { expect, test } from '@playwright/test';
import { pinClock } from './fixed-time.ts';

test('home matches its screenshot', async ({ page }) => {
  await pinClock(page);
  await page.goto('/');
  await expect(page.getByRole('figure', { name: 'Final review' })).toBeVisible();
  await expect(page.getByRole('main')).toHaveScreenshot('home.png');
});

// The lens, asked for in software, in the whole window: its backdrop, the panels' lenses and the rail's staying put.
test('home with the lens matches its screenshot', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await pinClock(page);
  await page.goto('/?lens=software');
  await expect(page.getByRole('figure', { name: 'Final review' })).toBeVisible();
  await expect(page.locator('canvas[data-lens="lenses"]')).toHaveCount(1);
  await expect(page).toHaveScreenshot('home-lens.png');
});
