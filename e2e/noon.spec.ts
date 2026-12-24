import { test, expect } from '@playwright/test';
import { newPlayer } from './helpers';

test('High Noon cast, rules and solo game on a phone', async ({ page }) => {
  await page.goto('/');
  await page
    .locator('article')
    .filter({ hasText: 'High Noon' })
    .getByRole('link', { name: 'Play', exact: true })
    .click();
  await expect(page.locator('.hn-faces button')).toHaveCount(16);
  await page.getByLabel('Nickname').fill('Dusty');
  await page.locator('.hn-faces button').last().click();
  await expect(page.locator('.hn-faces button').last()).toHaveAttribute('aria-pressed', 'true');
  if (process.env.NOON_SHOTS) await page.screenshot({ path: '/tmp/noon-home.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'How to play' }).click();
  await expect(page.locator('dialog .hn-art')).toHaveCount(9);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Play with bots' }).click();
  await expect(page.locator('.hn-players article')).toHaveCount(4);
  await expect(page.locator('.hn-hand .hn-card').first()).toBeVisible();
  await expect(page.locator('.hn-players')).toContainText('Hidden');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (process.env.NOON_SHOTS) await page.screenshot({ path: '/tmp/noon-mobile.png', fullPage: true });
});

test('High Noon room invitation, bot seats and two player views', async ({ page, browser }) => {
  const guest = await newPlayer(browser);
  await page.goto('/high-noon');
  await page.getByLabel('Nickname').fill('Morgan');
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page.locator('.hn-seat')).toHaveCount(1);
  await guest.goto(page.url());
  await guest.getByLabel('Nickname').fill('Jones');
  await guest.getByRole('button', { name: 'Join' }).click();
  await expect(page.locator('.hn-seat')).toHaveCount(2);
  for (const seats of [3, 4]) {
    await page.getByRole('button', { name: /Add bot/ }).click();
    await expect(page.locator('.hn-seat')).toHaveCount(seats);
  }
  await page.getByRole('button', { name: 'Start showdown' }).click();
  for (const player of [page, guest]) {
    await expect(player.locator('.hn-players article')).toHaveCount(4);
    await expect(player.locator('.hn-players')).toContainText('Hidden');
    await expect(player.locator('.hn-players')).toContainText('Sheriff');
  }
  if (process.env.NOON_SHOTS) await page.screenshot({ path: '/tmp/noon-match.png', fullPage: true });
  await guest.context().close();
});

test('play through a bot match and reopen the lobby', async ({ page }) => {
  await page.goto('/high-noon');
  await page.getByLabel('Nickname').fill('Jesse');
  await page.getByRole('button', { name: 'Play with bots' }).click();
  const again = page.getByRole('button', { name: 'Play again' });
  const action = page
    .locator('.hn-actions button')
    .filter({ hasText: /Draw cards|Take hit|End turn|Discard/ })
    .first();
  const usable = page.locator('.hn-hand .usable').first();
  await expect(page.locator('.hn-match')).toBeVisible();
  for (let i = 0; i < 180 && !(await again.isVisible()); i++) {
    await action.or(usable).or(again).first().waitFor({ timeout: 30000 });
    if (await again.isVisible()) break;
    if (await action.isVisible()) {
      const match = page.locator('.hn-match');
      const before = await match.getAttribute('data-revision');
      await action.click();
      await expect(match).not.toHaveAttribute('data-revision', before!);
    } else await usable.click();
  }
  await expect(page.locator('.hn-center')).toContainText('Winners');
  await again.click();
  await expect(page.locator('.hn-seat')).toHaveCount(4);
});
