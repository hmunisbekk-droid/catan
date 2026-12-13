// Where saved games live when the server itself keeps no files (Render's free plan).
//
// With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set, the whole saved state is one
// JSON value in a free Upstash Redis database, reached over plain HTTPS. Without them this
// module does nothing and the server saves to a file as before.

const URL_ = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, '');
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = process.env.STATE_KEY || 'nastolki:state';

export const remote = Boolean(URL_ && TOKEN);

/** What is saved. stoppedAt is set by the last write of a server that is shutting down. */
export interface Saved<R> {
  savedAt: number;
  stoppedAt: number | null;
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

export async function readRemote<R>(): Promise<Saved<R> | null> {
  const raw = await redis(['GET', KEY]);
  return typeof raw === 'string' ? (JSON.parse(raw) as Saved<R>) : null;
}

export async function writeRemote<R>(saved: Saved<R>): Promise<void> {
  await redis(['SET', KEY, JSON.stringify(saved)]);
}
