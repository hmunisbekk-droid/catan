import { expect, test } from '@playwright/test';

test('catalog and setup fit narrow screens in every language', async ({ page }) => {
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    for (const url of ['/', '/hex-settlers']) {
      await page.goto(url);
      for (const lang of ['EN', 'UZ', 'RU']) {
        await page.getByRole('button', { name: lang, exact: true }).click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      }
    }
  }
});
