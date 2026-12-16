// Where saved games live when the server itself keeps no files (Render's free plan).
//
// With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set, each room is one
// compressed field of a hash in a free Upstash Redis database, reached over plain HTTPS.
// Without them this module does nothing and the server saves to a file as before.

import { gunzipSync, gzipSync } from 'node:zlib';

const KEY = process.env.STATE_KEY || 'nastolki:rooms';
const OLD_KEY = 'nastolki:state';
const META = '#meta';
/** A setting as pasted, without surrounding spaces or quotes (Upstash shows them quoted). */
const setting = (name: string) => process.env[name]?.trim().replace(/^(["'])(.*)\1$/, '$2').trim() || undefined;
const TOKEN = setting('UPSTASH_REDIS_REST_TOKEN');

/** The database's web address, or undefined if it is missing or not a web address. The value is
 *  never written to the log: a key pasted into the wrong box would end up there. */
function databaseUrl(): string | undefined {
  const raw = setting('UPSTASH_REDIS_REST_URL');
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' || url.protocol === 'http:') return raw.replace(/\/$/, '');
  } catch {
    // reported below
  }
  console.error(
    'UPSTASH_REDIS_REST_URL is not a web address (it should start with https:// and end in .upstash.io). ' +
      'Games are not being saved.',
  );
  return undefined;
}
const URL_ = databaseUrl();
if (URL_ && !TOKEN) console.error('UPSTASH_REDIS_REST_TOKEN is missing. Games are not being saved.');

export const remote = Boolean(URL_ && TOKEN);

/** stoppedAt is set by the last write of a server that is shutting down. */
export interface Meta {
  savedAt: number;
  stoppedAt: number | null;
}
export interface Saved<R> extends Meta {
  rooms: R[];
}

async function redis(command: string[]): Promise<unknown> {
  const res = await fetch(URL_!, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(8000),
  });
  const data = (await res.json().catch(() => ({}))) as { result?: unknown; error?: string };
  if (!res.ok || data.error) throw new Error(`Upstash ${res.status}: ${data.error ?? 'request failed'}`);
  return data.result;
}

const pack = (json: string) => gzipSync(json).toString('base64');
const unpack = (value: string) => gunzipSync(Buffer.from(value, 'base64')).toString();

/** Games as saved before December 2026: one uncompressed value holding everything. */
async function readOld<R>(): Promise<Saved<R> | null> {
  const raw = await redis(['GET', OLD_KEY]);
  return typeof raw === 'string' ? (JSON.parse(raw) as Saved<R>) : null;
}

export async function readRemote<R>(): Promise<Saved<R> | null> {
  const flat = ((await redis(['HGETALL', KEY])) ?? []) as string[];
  if (!flat.length) return readOld<R>();
  const saved: Saved<R> = { savedAt: 0, stoppedAt: null, rooms: [] };
  for (let i = 0; i < flat.length; i += 2) {
    if (flat[i] === META) Object.assign(saved, JSON.parse(flat[i + 1]) as Meta);
    else saved.rooms.push(JSON.parse(unpack(flat[i + 1])) as R);
  }
  return saved;
}

/** When the last server stopped: null while it runs, undefined if there is no mark yet. */
export async function readStoppedAt(): Promise<number | null | undefined> {
  const raw = await redis(['HGET', KEY, META]);
  return typeof raw === 'string' ? (JSON.parse(raw) as Meta).stoppedAt : undefined;
}

/** Write the changed rooms and the mark in one step, then drop rooms that no longer exist. */
export async function writeRemote(meta: Meta, changed: { code: string; json: string }[], gone: string[]): Promise<void> {
  await redis(['HSET', KEY, META, JSON.stringify(meta), ...changed.flatMap((r) => [r.code, pack(r.json)])]);
  if (gone.length) await redis(['HDEL', KEY, ...gone]);
}
