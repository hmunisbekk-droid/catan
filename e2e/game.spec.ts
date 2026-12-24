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
  const timer = page.getByRole('button', {name: '90 s', exact: true});
  await timer.click();
  await expect(timer).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-mode="weavers"]').click();
  await expect(page.getByText('Set-up: 2 settlements with no resources, then a 3rd that pays resources.')).toBeVisible();
  await expect(page.locator('.preview .badge').first()).toBeVisible();
  // Start stays disabled with one player.
  await page.getByRole('button', { name: "I'm ready" }).click();
  await expect(page.getByRole('button', { name: 'Start game' })).toBeDisabled();
});

test('the Nastolki.uz front page lists the games and opens one', async ({ browser }) => {
  const page = await newPlayer(browser);
  await page.goto('/');
  await expect(page).toHaveTitle(/Nastolki\.uz/);
  await expect(page.getByRole('heading', { name: 'Nastolki.uz', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Catan' })).toBeVisible();
  await page.locator('article').filter({hasText:'Catan'}).getByRole('link', { name: 'Play', exact: true }).click();
  await expect(page).toHaveURL(/\/catan$/);
  await expect(page.getByPlaceholder('3–16 characters')).toBeVisible();
  // Back to the shelf.
  await page.getByRole('link', { name: /Nastolki\.uz/ }).click();
  await expect(page.getByRole('heading', { name: 'Games', exact: true })).toBeVisible();
});

test('the language switcher changes the whole site and is remembered', async ({ browser }) => {
  const page = await newPlayer(browser);
  await page.goto('/');
  await page.getByRole('button', { name: 'UZ', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Oʻyinlar', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'uz');
  await page.locator('article').filter({hasText:'Catan'}).getByRole('link', { name: 'Oʻynash', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Yopiq xona ochish' })).toBeVisible();
  // Russian, kept after a reload.
  await page.getByRole('button', { name: 'RU', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Создать закрытую комнату' })).toBeVisible();
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Create private room' })).toBeVisible();
});

test('bad room codes and nicknames are refused', async ({ browser }) => {
  const page = await newPlayer(browser);
  await page.goto('/hex-settlers');
  const name = page.getByPlaceholder('3–16 characters');
  await name.fill('Al');
  await expect(page.getByRole('button', { name: 'Create private room' })).toBeDisabled();
  // The server refuses profanity even though the form allows the length.
  await name.fill('dickens99');
  await page.getByRole('button', { name: 'Create private room' }).click();
  await expect(page.locator('.error')).toContainText('Nickname');
  await expect(page).toHaveURL(/\/hex-settlers$/);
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
    // (The last piece can reach this page a moment after the log line that ended set-up.)
    await expect.poll(() => host.locator('.building').count()).toBeGreaterThanOrEqual(rounds * 3);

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

test('players vote to wait for, then end the game without, a disconnected player', async ({ browser }) => {
  const host = await newPlayer(browser);
  const code = await createRoom(host, 'Alice');
  const bobby = await newPlayer(browser);
  const carol = await newPlayer(browser);
  await joinRoom(bobby, code, 'Bobby');
  await joinRoom(carol, code, 'Carol');
  await expect(host.getByRole('heading', { name: 'Players (3/4)' })).toBeVisible();
  for (const p of [host, bobby, carol]) await p.getByRole('button', { name: "I'm ready" }).click();
  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(status(carol)).toBeVisible();

  // Carol leaves; after the seat hold (4 s in tests) Alice and Bobby are asked to vote.
  await carol.context().close();
  const vote = (p: typeof host) => p.getByRole('dialog', { name: 'Disconnect vote' });
  await expect(host.locator('.player', { hasText: 'Carol' })).toContainText('reconnecting');
  await expect(vote(host)).toBeVisible({ timeout: 15_000 });
  await expect(vote(bobby)).toContainText('Carol has left');

  // One "wait" out of two voters is a tie, and a tie waits.
  await vote(host).getByRole('button', { name: /^Wait \d+ (seconds|minutes) more$/ }).click();
  await expect(vote(host)).toBeHidden();
  await expect(host.getByText(/will wait .* more for Carol/).first()).toBeAttached();

  // The seat is held again, then the vote reopens; both vote to end.
  await expect(vote(host)).toBeVisible({ timeout: 15_000 });
  await vote(host).getByRole('button', { name: 'End game, no winner' }).click();
  await expect(vote(bobby)).toContainText('End 1 of 2');
  await vote(bobby).getByRole('button', { name: 'End game, no winner' }).click();
  for (const p of [host, bobby]) {
    await expect(p.getByRole('dialog', { name: 'Results' })).toContainText('Game ended by vote — no winner');
  }

  // Any player, not only the host, can bring the table back for another match.
  await bobby.getByRole('dialog', { name: 'Results' }).getByRole('button', { name: 'Play again' }).click();
  for (const p of [host, bobby]) await expect(p.getByRole('button', { name: "I'm ready" })).toBeVisible();
});

test('a lobby disappears when its last player leaves', async ({ browser }) => {
  const host = await newPlayer(browser);
  const code = await createRoom(host, 'Lonely');
  await expect(host.getByRole('heading', { name: 'Players (1/4)' })).toBeVisible();
  expect((await host.request.get(`/api/rooms/${code}`)).status()).toBe(200);
  await host.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(host).not.toHaveURL(/\/room\//);
  await expect.poll(async () => (await host.request.get(`/api/rooms/${code}`)).status()).toBe(404);
});

test('one person fills the room with bots and plays with them', async ({ browser }) => {
  const host = await newPlayer(browser);
  await createRoom(host, 'Solo');
  await expect(host.getByText('Waiting for at least 2 more players…')).toBeVisible();
  await host.getByRole('button', { name: 'Fill with bots (2)' }).click();
  await expect(host.getByRole('heading', { name: 'Players (3/4)' })).toBeVisible();
  await expect(host.locator('.seat', { hasText: '🤖 bot' })).toHaveCount(2);
  // A bot can be removed and another added.
  await host.getByRole('button', { name: 'Remove Bot Bram' }).click();
  await expect(host.getByRole('heading', { name: 'Players (2/4)' })).toBeVisible();
  await host.getByRole('button', { name: '🤖 Add bot' }).click();
  await expect(host.getByRole('heading', { name: 'Players (3/4)' })).toBeVisible();

  await host.getByRole('button', { name: "I'm ready" }).click();
  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(status(host)).toBeVisible();
  await expect(host.locator('.player', { hasText: 'Bot Ada' }).locator('.tag')).toHaveText('bot');

  // The person places their pieces and plays two turns; the bots do the rest.
  const log = await playUntil([host], (l) => l.filter((x) => x === 'end').length >= 2, 200);
  expect(log.filter((x) => x === 'settlement')).toHaveLength(2);
  expect(await host.locator('.building').count()).toBeGreaterThanOrEqual(6);
  // Bots took their turns too.
  await expect(host.locator('.log').getByText(/Bot (Ada|Cleo) rolls [⚀-⚅]{2} \d+/).first()).toBeAttached();
});
