import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// rooms.ts reads DATA_DIR when it loads, so set it before importing.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'hex-login-'));
const { createGuest, userFromToken, users } = await import('../src/rooms');

describe('guest logins', () => {
  it('still work after a restart wipes the server memory', () => {
    const u = createGuest('Returner');
    users.clear(); // what a restart on the free host does
    expect(userFromToken(u.token)).toMatchObject({ id: u.id, name: 'Returner' });
  });

  it('reject a changed name or a made-up signature', () => {
    const u = createGuest('Honest');
    users.clear();
    const [body, mac] = u.token.split('.');
    const other = Buffer.from(JSON.stringify({ id: u.id, name: 'Cheater', createdAt: 1 })).toString('base64url');
    expect(userFromToken(`${other}.${mac}`)).toBeNull();
    expect(userFromToken(`${body}.AAAA`)).toBeNull();
    expect(userFromToken('forgotten')).toBeNull();
    expect(userFromToken(42)).toBeNull();
  });
});
