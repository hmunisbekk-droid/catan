import { expect, test } from '@playwright/test';
import { createRoom, joinRoom, newPlayer, playUntil, status } from './helpers';

test('home, rules page and lobby options', async ({ browser }) => {
  const page = await newPlayer(browser);
  await page.goto('/rules');
  await expect(page.getByRole('heading', { name: 'Scenarios' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Grand Works/ })).toBeVisible();

  const code = await createRoom(page, 'Host');
  await expect(page.getByText(code, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Players (1/4)' })).toBeVisible();
  // The host can switch to a scenario; the preview and rules follow.
  await page.getByLabel('Mode').selectOption('weavers');
  await expect(page.getByText('Set-up: 2 settlements with no resources, then a 3rd that pays resources.')).toBeVisible();
  await expect(page.locator('.preview .badge').first()).toBeVisible();
  // Start stays disabled with one player.
  await page.getByRole('button', { name: "I'm ready" }).click();
  await expect(page.getByRole('button', { name: 'Start game' })).toBeDisabled();
});

test('bad room codes and nicknames are refused', async ({ browser }) => {
  const page = await newPlayer(browser);
  await page.goto('/');
  const name = page.getByPlaceholder('3–16 characters');
  await name.fill('Al');
  await expect(page.getByRole('button', { name: 'Create private room' })).toBeDisabled();
  // The server refuses profanity even though the form allows the length.
  await name.fill('dickens99');
  await page.getByRole('button', { name: 'Create private room' }).click();
  await expect(page.locator('.error')).toContainText('Nickname');
  await expect(page).toHaveURL(/\/$/);
  await name.fill('Alfred');
  await page.getByPlaceholder('Room code').fill('ABC');
  await expect(page.getByRole('button', { name: 'Join with code' })).toBeDisabled();
  await page.getByPlaceholder('Room code').fill('ZZZZZZ');
  await page.getByRole('button', { name: 'Join with code' }).click();
  await expect(page.getByText(/not found|no longer exists/i)).toBeVisible();
});

for (const mode of ['base', 'seas', 'weavers', 'corsairs'] as const) {
  test(`three players play ${mode} from set-up through a full round`, async ({ browser }) => {
    const host = await newPlayer(browser);
    const code = await createRoom(host, 'Alice', mode);
    const guests = [await newPlayer(browser), await newPlayer(browser)];
    await joinRoom(guests[0], code, 'Bobby');
    await joinRoom(guests[1], code, 'Carol');
    const pages = [host, ...guests];
    await expect(host.getByRole('heading', { name: 'Players (3/4)' })).toBeVisible();
    for (const p of pages) await p.getByRole('button', { name: "I'm ready" }).click();
    await host.getByRole('button', { name: 'Start game' }).click();
    for (const p of pages) await expect(status(p)).toBeVisible();

    // Set-up: every player places all their pieces (weavers: 3 rounds).
    const rounds = mode === 'weavers' ? 3 : 2;
    let log = await playUntil(pages, (l) => l.filter((x) => x === 'road').length >= rounds * 3);
    expect(log.filter((x) => x === 'settlement')).toHaveLength(rounds * 3);

    // Everyone now owns pieces on the board.
    const buildings = await host.locator('.building').count();
    expect(buildings).toBeGreaterThanOrEqual(rounds * 3);

    // Three turns: roll, handle any 7, end turn.
    log = await playUntil(pages, (l) => l.filter((x) => x === 'end').length >= 3);
    expect(log.filter((x) => x === 'end')).toHaveLength(3);
    expect(log.filter((x) => x === 'roll')).toHaveLength(3);

    // Each player sees their own cards only.
    for (const p of pages) await expect(p.locator('.hand .rcard')).toHaveCount(5);
  });
}

test('spectators see no hands, and a reload rejoins the game', async ({ browser }) => {
  const host = await newPlayer(browser);
  const code = await createRoom(host, 'Alice');
  const guests = [await newPlayer(browser), await newPlayer(browser)];
  await joinRoom(guests[0], code, 'Bobby');
  await joinRoom(guests[1], code, 'Carol');
  const pages = [host, ...guests];
  await expect(host.getByRole('heading', { name: 'Players (3/4)' })).toBeVisible();
  for (const p of pages) await p.getByRole('button', { name: "I'm ready" }).click();
  await host.getByRole('button', { name: 'Start game' }).click();
  await playUntil(pages, (l) => l.filter((x) => x === 'road').length >= 6);

  const watcher = await newPlayer(browser);
  await joinRoom(watcher, code, 'Watcher', true);
  await expect(watcher.getByText('Spectating — hands are hidden.')).toBeVisible();
  await expect(watcher.locator('.hand')).toHaveCount(0);
  await expect(watcher.locator('.building')).toHaveCount(6);

  // A player reloads mid-game and is back in their seat with their hand.
  const before = await status(guests[0]).textContent();
  await guests[0].reload();
  await expect(status(guests[0])).toHaveText(before!);
  await expect(guests[0].locator('.hand .rcard')).toHaveCount(5);
  await expect(guests[0].locator('.player.me')).toContainText('Bobby');
});

test('chat messages reach everyone in the room', async ({ browser }) => {
  const host = await newPlayer(browser);
  const code = await createRoom(host, 'Alice');
  const guest = await newPlayer(browser);
  await joinRoom(guest, code, 'Bobby');
  await guest.getByPlaceholder('Message').fill('hello there');
  await guest.getByPlaceholder('Message').press('Enter');
  await expect(host.getByText('hello there')).toBeVisible();
});
