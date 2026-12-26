import { expect, test } from '@playwright/test';

// 101: the front page lists it, a table opens, bots join and the cards are dealt.
test('a 101 table with a bot deals cards and plays a round', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Play 101' }).click();
  await expect(page).toHaveURL(/\/101$/);
  await page.getByLabel('Nickname').fill('Dealer');
  await page.getByRole('button', { name: 'Create private table' }).click();
  await expect(page).toHaveURL(/\/101\/table\/[A-Z0-9]{6}$/);
  await expect(page.getByRole('button', { name: 'Deal the cards' })).toBeDisabled();
  await page.getByRole('button', { name: /Add a bot/ }).click();
  await expect(page.getByText('Players (2/6)')).toBeVisible();
  await page.getByRole('button', { name: "I'm ready" }).click();
  await page.getByRole('button', { name: 'Deal the cards' }).click();
  await expect(page.locator('.st-bar')).toContainText('Round 1');
  await expect(page.locator('.st-hand .st-cardbtn')).toHaveCount(5);

  // Play whatever fits, or draw and pass, until the bot has moved.
  await expect(async () => {
    const ok = page.locator('.st-cardbtn.ok');
    if (await ok.count()) {
      await ok.first().click();
      const suit = page.locator('.st-suits button').first();
      if (await suit.isVisible().catch(() => false)) await suit.click();
    } else if (await page.getByRole('button', { name: 'Draw a card' }).count()) {
      await page.getByRole('button', { name: 'Draw a card' }).click();
    } else if (await page.getByRole('button', { name: 'Pass' }).count()) {
      await page.getByRole('button', { name: 'Pass' }).click();
    }
    await expect(page.locator('.st-log')).toContainText(/Bot \w+ (plays|draws|passes|misses)/, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
});

test('the 101 rules page explains the special cards', async ({ page }) => {
  await page.goto('/101/rules');
  await expect(page.getByRole('heading', { name: 'How to play 101' })).toBeVisible();
  for (const h of ['Queens', 'Sixes', 'Scoring']) await expect(page.getByRole('heading', { name: h })).toBeVisible();
});
