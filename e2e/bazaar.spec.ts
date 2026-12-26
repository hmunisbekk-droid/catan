import { expect, test } from '@playwright/test';

// Bazaar: the front page lists it, a game opens with a bot, and a first turn plays out.
test('a Bazaar game with a bot opens the market and plays a turn', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Play Bazaar' }).click();
  await expect(page).toHaveURL(/\/bazaar$/);
  await page.getByLabel('Nickname').fill('Trader');
  await page.getByRole('button', { name: 'Create private game' }).click();
  await expect(page).toHaveURL(/\/bazaar\/game\/[A-Z0-9]{6}$/);
  await expect(page.getByRole('button', { name: 'Open the market' })).toBeDisabled();
  await page.getByRole('button', { name: /Add a bot/ }).click();
  await expect(page.getByText('Merchants (2/6)')).toBeVisible();
  await page.getByRole('button', { name: "I'm ready" }).click();
  await page.getByRole('button', { name: 'Open the market' }).click();
  await expect(page.locator('.bz-space')).toHaveCount(24);

  // Whoever goes first, the dice get rolled within a few seconds (the bot plays quickly).
  await expect(async () => {
    const roll = page.getByRole('button', { name: 'Roll the dice' });
    if (await roll.count()) await roll.click();
    await expect(page.locator('.bz-log')).toContainText('rolls', { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
});

test('the Bazaar rules page explains guilds and trading', async ({ page }) => {
  await page.goto('/bazaar/rules');
  await expect(page.getByRole('heading', { name: 'How to play Bazaar' })).toBeVisible();
  for (const h of ['Guilds and building', 'Trading', 'Going broke']) await expect(page.getByRole('heading', { name: h })).toBeVisible();
});
