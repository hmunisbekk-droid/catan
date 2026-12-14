import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// rooms.ts reads DATA_DIR when it loads, so set it before importing.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'hex-lobby-'));
const { addBot, createGuest, createRoom, leaveRoom, markConnected, rooms, seatUser, tidyLobby, LOBBY_SEAT_MS } =
  await import('../src/rooms');

describe('lobbies', () => {
  it('disappear when the last person leaves, even with bots still seated', () => {
    const host = createGuest('Host');
    const room = createRoom(host, {}, false);
    seatUser(room, host);
    addBot(room);
    expect(leaveRoom(room, host.id)).toBe(true);
    expect(rooms.has(room.code)).toBe(false);
  });

  it('stay while someone is left, and the host role passes to a person, not a bot', () => {
    const host = createGuest('Host');
    const guest = createGuest('Guest');
    const room = createRoom(host, {}, false);
    seatUser(room, host);
    addBot(room);
    seatUser(room, guest);
    expect(leaveRoom(room, host.id)).toBe(false);
    expect(rooms.has(room.code)).toBe(true);
    expect(room.hostId).toBe(guest.id);
  });

  it('keep a closed page’s seat for a while, then drop it and the empty lobby', () => {
    const host = createGuest('Host');
    const room = createRoom(host, {}, false);
    seatUser(room, host);
    const seat = room.seats.find((s) => s.id === host.id)!;
    const t0 = Date.now();
    markConnected(room, seat, false, t0);
    expect(tidyLobby(room, t0 + LOBBY_SEAT_MS - 1000)).toBeNull(); // a reload in time keeps it
    expect(rooms.has(room.code)).toBe(true);
    expect(tidyLobby(room, t0 + LOBBY_SEAT_MS + 1)).toBe('removed');
    expect(rooms.has(room.code)).toBe(false);
  });

  it('give a new room time for its creator to arrive, then remove it if nobody came', () => {
    const room = createRoom(createGuest('Ghost'), {}, false);
    expect(tidyLobby(room, room.createdAt + 1000)).toBeNull();
    expect(rooms.has(room.code)).toBe(true);
    expect(tidyLobby(room, room.createdAt + LOBBY_SEAT_MS + 1)).toBe('removed');
  });

  it('drop only the one who is gone when others are still there', () => {
    const host = createGuest('Host');
    const guest = createGuest('Guest');
    const room = createRoom(host, {}, false);
    seatUser(room, host);
    seatUser(room, guest);
    const t0 = Date.now();
    markConnected(room, room.seats.find((s) => s.id === guest.id)!, false, t0);
    expect(tidyLobby(room, t0 + LOBBY_SEAT_MS + 1)).toBe('changed');
    expect(room.seats.map((s) => s.id)).toEqual([host.id]);
  });
});
