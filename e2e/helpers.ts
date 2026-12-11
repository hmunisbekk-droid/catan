import { expect, type Browser, type Locator, type Page } from '@playwright/test';

/** A fresh browser context = a fresh guest (own localStorage session). */
export async function newPlayer(browser: Browser) {
  const ctx = await browser.newContext();
  return ctx.newPage();
}

export async function createRoom(page: Page, name: string, mode = 'base'): Promise<string> {
  await page.goto('/hex-settlers');
  await page.getByPlaceholder('3–16 characters').fill(name);
  await page.getByLabel('Game mode').selectOption(mode);
  await page.getByRole('button', { name: 'Create private room' }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
  return page.url().split('/').pop()!;
}

export async function joinRoom(page: Page, code: string, name: string, spectate = false) {
  await page.goto(`/room/${code}${spectate ? '?spectate' : ''}`);
  await expect(page.getByRole('heading', { name: `Join room ${code}` })).toBeVisible();
  await page.getByLabel('Nickname').fill(name);
  await page.getByRole('button', { name: 'Join' }).click();
}

export const status = (page: Page) => page.locator('header .status');

/**
 * Clicks if the target is still there. The board can change between reading the
 * status and clicking (another player's move arrives), so a miss is retried next step.
 */
async function tryClick(target: Locator, force = false): Promise<boolean> {
  return target
    .click({ timeout: 2000, force })
    .then(() => true)
    .catch(() => false);
}

/**
 * Whether a set-up click was accepted: the status moves on once the server has the
 * piece. Counting the click alone can run ahead of the server and miscount pieces.
 */
async function took(page: Page, before: string): Promise<boolean> {
  return expect
    .poll(async () => (await status(page).textContent()) ?? '', { timeout: 3000 })
    .not.toBe(before)
    .then(() => true)
    .catch(() => false);
}

/** Clears whatever dialog this page is showing (discard, gold, steal). Returns true if it acted. */
async function clearDialog(page: Page): Promise<boolean> {
  const dialog = page.getByRole('dialog');
  if (!(await dialog.isVisible())) return false;
  // The dialog may close between the two calls (the server answered first).
  const title = await dialog.getAttribute('aria-label', { timeout: 1000 }).catch(() => null);
  if (!title) return false;
  if (title.startsWith('Discard') || title.startsWith('Gold')) {
    const submit = dialog.getByRole('button', { name: /^(Discard|Take) / });
    for (let i = 0; i < 40 && !(await submit.isEnabled()); i++) {
      const more = dialog.locator('button[aria-label^="More"]:enabled');
      if (!(await more.count())) break;
      if (!(await tryClick(more.first()))) return false;
    }
    return tryClick(submit);
  }
  if (title.startsWith('Steal')) {
    return tryClick(dialog.locator('button:enabled').first());
  }
  return false;
}

/**
 * Plays the simplest legal move for whichever page is waiting: place set-up pieces,
 * roll, deal with 7s and end the turn. Returns what was done, or null if nobody acted.
 */
export async function step(pages: Page[]): Promise<string | null> {
  for (const page of pages) {
    if (await clearDialog(page)) return 'dialog';
  }
  for (const page of pages) {
    const text = (await status(page).textContent()) ?? '';
    if (text.startsWith('Place a settlement')) {
      if ((await tryClick(page.locator('.corner-target .hit').first(), true)) && (await took(page, text))) return 'settlement';
      continue;
    }
    if (text.startsWith('Place a road')) {
      if (!(await tryClick(page.locator('.edge-target .hit').first(), true))) continue;
      // Coastal edges ask "Road or Ship?".
      const choice = page.locator('.floating-choice');
      if (await choice.isVisible()) await tryClick(choice.getByRole('button', { name: 'Road', exact: true }));
      if (await took(page, text)) return 'road';
      continue;
    }
    if (text.startsWith('Roll the dice')) {
      if (await tryClick(page.getByRole('button', { name: 'Roll dice' }))) return 'roll';
      continue;
    }
    if (text.startsWith('Move the')) {
      if (await tryClick(page.locator('.hex.target polygon').first(), true)) return 'robber';
      continue;
    }
    if (text.startsWith('Trade and build')) {
      if (await tryClick(page.getByRole('button', { name: 'End turn' }))) return 'end';
      continue;
    }
  }
  return null;
}

/** Runs `step` until `done` holds; waits briefly when nobody can act yet. */
export async function playUntil(pages: Page[], done: (log: string[]) => boolean, maxSteps = 120) {
  const log: string[] = [];
  for (let i = 0; i < maxSteps && !done(log); i++) {
    const before = await Promise.all(pages.map((p) => status(p).textContent()));
    const did = await step(pages);
    if (process.env.E2E_DEBUG) console.log(did, before.join(' | '));
    if (did) log.push(did);
    // Wait for the server's answer to reach the pages.
    await expect
      .poll(async () => (await Promise.all(pages.map((p) => status(p).textContent()))).join('|'), { timeout: 5000 })
      .not.toBe(before.join('|'))
      .catch(() => {});
  }
  return log;
}
