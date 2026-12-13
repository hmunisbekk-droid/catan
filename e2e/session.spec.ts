import { expect, test } from '@playwright/test';

// The free host forgets every guest when it restarts, so a phone can hold a login the server
// no longer knows. One tap must still create the room (it used to say "Not signed in" first).
test('a login the server forgot still creates a room on the first tap', async ({ page }) => {
  await page.goto('/hex-settlers');
  await page.evaluate(() =>
    localStorage.setItem('hex-settlers-session', JSON.stringify({ token: 'forgotten', id: 'old', name: 'Returner' })),
  );
  await page.reload();
  await expect(page.getByPlaceholder('3–16 characters')).toHaveValue('Returner');
  await page.getByRole('button', { name: 'Create private room' }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
  await expect(page.getByText('Not signed in')).toHaveCount(0);
});

test('a forgotten login opening a room link joins without asking again', async ({ browser, page }) => {
  await page.goto('/hex-settlers');
  await page.getByPlaceholder('3–16 characters').fill('Host');
  await page.getByRole('button', { name: 'Create private room' }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
  const url = page.url();

  const other = await (await browser.newContext()).newPage();
  await other.goto('/hex-settlers');
  await other.evaluate(() =>
    localStorage.setItem('hex-settlers-session', JSON.stringify({ token: 'forgotten', id: 'old', name: 'Returner' })),
  );
  await other.goto(url);
  await expect(page.getByRole('list').getByText('Returner')).toBeVisible();
});
