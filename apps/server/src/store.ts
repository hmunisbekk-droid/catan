// Where saved games live when the server itself keeps no files (Render's free plan).
//
// With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set, the whole saved state is one
// JSON value in a free Upstash Redis database, reached over plain HTTPS. Without them this
// module does nothing and the server saves to a file as before.

const KEY = process.env.STATE_KEY || 'nastolki:state';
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
