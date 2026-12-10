import { expect, test } from '@playwright/test';
import { createRoom, newPlayer, playUntil, status } from './helpers';

// Not part of the suite: run with SHOTS=dir to capture design screenshots.
test.skip(!process.env.SHOTS, 'screenshots only');

for (const mode of ['base', 'seas'] as const) {
  test(`screenshots ${mode}`, async ({ browser }) => {
    const dir = process.env.SHOTS!;
    const host = await newPlayer(browser);
    await createRoom(host, 'Alice', mode);
    await host.getByRole('button', { name: /Fill with bots/ }).click();
    await expect(host.getByRole('heading', { name: 'Players (3/4)' })).toBeVisible();
    await host.screenshot({ path: `${dir}/${mode}-lobby.png` });
    await host.getByRole('button', { name: "I'm ready" }).click();
    await host.getByRole('button', { name: 'Start game' }).click();
    await expect(status(host)).toBeVisible();
    await playUntil([host], (l) => l.filter((x) => x === 'end').length >= 2, 200);
    await host.waitForTimeout(800);
    await host.screenshot({ path: `${dir}/${mode}-desktop.png` });
    for (let i = 0; i < 3; i++) await host.getByRole('button', { name: 'Zoom in' }).click();
    await host.waitForTimeout(300);
    await host.locator('.board-area').screenshot({ path: `${dir}/${mode}-zoom.png` });
    await host.getByRole('button', { name: 'Fit board' }).click();
    await host.setViewportSize({ width: 390, height: 844 });
    await host.waitForTimeout(400);
    await host.screenshot({ path: `${dir}/${mode}-phone.png` });
  });
}
