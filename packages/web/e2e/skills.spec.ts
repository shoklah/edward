import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { pinClock } from './fixed-time.ts';

// dev:fixtures' data: report-work's skills_check, the last export, whose brainstorming changed upstream and was updated.

test.beforeEach(async ({ page }) => {
  await pinClock(page);
});

test('the skills page lists the last check’s skills and has no axe violations', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation').getByRole('link', { name: 'Skills' }).click();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Skills', level: 1 })).toBeVisible();
  // A row's cells: Skill, Role, Upstream, Decision, Overlaps, Conflicts, Runs and sessions.
  const list = main.getByRole('region', { name: 'Last check table' });
  const row = list.getByRole('row').filter({ has: page.getByRole('button', { name: 'brainstorming', exact: true }) });
  await expect(row.getByRole('cell').nth(2)).toHaveText('Changed');
  await expect(row.getByRole('cell').nth(3)).toHaveText('Updated');
  await expect(main.getByText('How usage is counted')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
