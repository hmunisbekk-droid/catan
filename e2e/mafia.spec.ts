import { expect, test } from '@playwright/test';

// Mafia: the front page lists it, a room opens, and a second player sees the same lobby.
test('a Mafia room opens from the front page and a friend joins it', async ({ browser, page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Play Mafia' }).click();
  await expect(page).toHaveURL(/\/mafia$/);
  await page.getByLabel('Nickname').fill('Narrator');
  await page.getByRole('button', { name: 'Create private room' }).click();
  await expect(page).toHaveURL(/\/mafia\/room\/[A-Z0-9]{6}$/);
  await expect(page.getByText('Players (1/12)')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start game' })).toBeDisabled();

  const friend = await (await browser.newContext({ locale: 'en-US' })).newPage();
  await friend.goto(page.url());
  await friend.getByLabel('Nickname').fill('Guest');
  await friend.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByText('Players (2/12)')).toBeVisible();
  await expect(friend.getByText('Narrator')).toBeVisible();
});

test('the Mafia rules page lists every role', async ({ page }) => {
  await page.goto('/mafia/rules');
  for (const role of ['Civilian', 'Mafia', 'Don', 'Sheriff', 'Doctor', 'Maniac', 'Lover', 'Bodyguard']) {
    await expect(page.locator('.mf-roles b', { hasText: new RegExp(`^${role}$`) })).toBeVisible();
  }
});
