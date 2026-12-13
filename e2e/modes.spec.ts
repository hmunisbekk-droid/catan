import { expect, test } from '@playwright/test';
import { createRoom, status } from './helpers';

test('each scenario has its own illustration and description', async ({page}) => {
  await page.goto('/catan');
  const modes = page.locator('[data-mode]');
  await expect(modes).toHaveCount(10);
  const sources = new Set<string>();
  for (const button of await modes.all()) {
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.mode-feature h2')).toHaveText(await button.innerText());
    await expect(page.locator('.mode-feature p')).not.toBeEmpty();
    const hero = page.locator('.mode-feature img');
    await hero.evaluate((img: HTMLImageElement) => img.decode());
    sources.add(await hero.getAttribute('src') ?? '');
  }
  expect(sources.size).toBe(10);
});

test('development card gallery opens in a game and shows the five card types', async ({page}) => {
  await createRoom(page, 'Daria');
  await page.getByRole('button', {name: /Fill with bots/}).click();
  await page.getByRole('button', {name: "I'm ready"}).click();
  await page.getByRole('button', {name: 'Start game'}).click();
  await expect(status(page)).toBeVisible();
  await page.getByRole('button', {name: 'Development cards (0)'}).click();
  const gallery = page.getByRole('dialog', {name: /Development cards/});
  await expect(gallery.getByRole('img')).toHaveCount(5);
  await expect(gallery.getByRole('button', {name: 'Play'})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(gallery).not.toBeVisible();
});
