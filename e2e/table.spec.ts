import { test, expect } from '@playwright/test';
import { createRoom, status } from './helpers';

test('four-player table fits the screen and chat is reachable', async ({ page }) => {
  await createRoom(page, 'Islander', 'seas');
  await page.getByRole('button', { name: /Fill with bots/ }).click();
  await page.getByRole('button', { name: /Add bot/ }).click();
  await expect(page.locator('.seat')).toHaveCount(4);
  await page.getByRole('button', { name: "I'm ready" }).click();
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(status(page)).toBeVisible();

  for (const width of [1280, 1100, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.locator('.player')).toHaveCount(4);
    await expect(page.locator('.player').last()).toBeInViewport();
    await expect(page.locator('.board-area')).toBeInViewport();
    await expect(page.locator('.turn-actions')).toBeInViewport();
    for (const section of ['.game', '.players', '.handbar']) {
      const overflow = await page.locator(section).evaluate(el => el.scrollWidth - el.clientWidth);
      expect(overflow, section + ' at ' + width).toBeLessThanOrEqual(1);
    }
  }
  await page.getByRole('button', { name: /Log and chat/ }).click();
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await expect(page.locator('.chat form input')).toBeInViewport();
});
