import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { Noon } from '@hex/engine';
import { ensureSession, getSession, signIn } from '../api';
import { navigate } from '../nav';
import { message, useT } from '../i18n';
import { LangSwitch } from '../components/LangSwitch';
import { useNoon, type copy } from './words';
import './noon.css';

const pathBase = '/high-noon';
type Send = (type: string, data?: Record<string, unknown>) => void;
function Portrait({ id }: { id: string }) {
  const h = Noon.hero(id);
  return <img src={'/noon/' + h.portrait + '?v=sepia'} alt={h.name} draggable={false} />;
}
function Cast({ id, seats = [], choose }: { id: string; seats?: Noon.Seat[]; choose: (hero: string) => void }) {
  const { t, ability } = useNoon();
  const h = Noon.hero(id);
  return (
    <section className="hn-cast">
      <h2>{t('cast')}</h2>
      <div className="hn-selected">
        <Portrait id={id} />
        <div>
          <h3>{h.name}</h3>
          <span className="hn-life">{'♥'.repeat(h.baseLife)}</span>
          <p>{ability(id)}</p>
        </div>
      </div>
      <div className="hn-faces">
        {Noon.cast.map((c) => (
          <button
            key={c.id}
            title={c.name}
            aria-pressed={id === c.id}
            disabled={c.id !== id && seats.some((s) => s.hero === c.id)}
            onClick={() => choose(c.id)}
          >
            <Portrait id={c.id} />
          </button>
        ))}
      </div>
    </section>
  );
}
function Art({ kind }: { kind: Noon.Kind }) {
  const i = Noon.kinds.indexOf(kind);
  return (
    <span
      className="hn-art"
      aria-hidden
      style={{ backgroundPosition: `${[0, 50, 100][i % 3]}% ${[0, 45, 100][Math.floor(i / 3)]}%` }}
    />
  );
}
function Guide() {
  const { t, effect } = useNoon();
  return (
    <section className="hn-guide">
      <h2>{t('goals')}</h2>
      <p>{t('basics')}</p>
      <p>
        <b>
          {t('sheriff')} + {t('deputy')}
        </b>{' '}
        · {t('lawGoal')}
      </p>
      <p>
        <b>{t('outlaw')}</b> · {t('outlawGoal')}
      </p>
      <p>
        <b>{t('drifter')}</b> · {t('drifterGoal')}
      </p>
      <h2>{t('turn')}</h2>
      <p>{t('flow')}</p>
      <p>{t('danger')}</p>
      <h2>{t('cards')}</h2>
      <div>
        {Noon.kinds.map((k) => (
          <div key={k}>
            <Art kind={k} />
            <span>
              <b>{t(k)}</b>
              <br />
              {effect(k)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
function Lobby({ table, send }: { table: Noon.Table; send: Send }) {
  const { t } = useNoon();
  const tr = useT();
  const [copied, setCopied] = useState(false);
  const host = table.host === table.me;
  const me = table.seats.find((p) => p.id === table.me)!;
  return (
    <div className="hn-layout">
      <section className="hn-room">
        <div className="hn-row">
          <div>
            {t('code')}
            <h2>{table.code}</h2>
          </div>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(location.href);
                setCopied(true);
                setTimeout(() => setCopied(false), 2500);
              } catch {
                window.prompt(t('copy'), location.href);
              }
            }}
          >
            {copied ? t('copied') : t('copy')}
          </button>
        </div>
        <p>{t('need')}</p>
        {table.seats.map((p) => (
          <div className="hn-seat" key={p.id}>
            <Portrait id={p.hero} />
            <b>{p.name}</b>{' '}
            {p.id === table.host
              ? '★'
              : p.bot
                ? tr.lobby.bot
                : table.online.includes(p.id)
                  ? '●'
                  : tr.lobby.offline}
            {host && p.id !== table.me && (
              <button aria-label={tr.lobby.removeName(p.name)} onClick={() => send('remove', { id: p.id })}>
                ×
              </button>
            )}
          </div>
        ))}
        {host && (
          <div className="hn-row">
            <button disabled={table.seats.length >= 7} onClick={() => send('add')}>
              + {tr.lobby.addBot}
            </button>
            <button className="hn-gold" disabled={table.seats.length < 4} onClick={() => send('start')}>
              {t('ready')}
            </button>
          </div>
        )}
      </section>
      <Cast
        id={me.hero}
        seats={table.seats}
        choose={(hero) => {
          if (hero !== me.hero) send('hero', { hero });
        }}
      />
    </div>
  );
}

const pip = (c: Noon.Card) =>
  ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'][c.rank] + c.suit;
function PlayingCard({
  c,
  selected,
  select,
  usable,
}: {
  c: Noon.Card;
  selected: boolean;
  select: () => void;
  usable: boolean;
}) {
  const { t, effect } = useNoon();
  return (
    <button
      className={'hn-card' + (usable ? ' usable' : '')}
      aria-pressed={selected}
      onClick={select}
      title={effect(c.kind)}
    >
      <Art kind={c.kind} />
      <span className={'♥♦'.includes(c.suit) ? 'red' : ''}>{pip(c)}</span>
      <b>{t(c.kind)}</b>
    </button>
  );
}
function Match({ table, send }: { table: Noon.Table; send: Send }) {
  const { t, ability, effect } = useNoon();
  const tr = useT();
  const g = table.game!;
  const me = g.players.find((p) => p.id === table.me)!;
  const actor = g.players.find((p) => p.id === g.actor)!;
  const mine = g.actor === me.id;
  const [selected, setSelected] = useState<number>();
  const card = g.hand.find((c) => c.id === selected);
  const can = (id: number) => g.moves.some((m) => m.card === id || m.other === id);
  const choice = g.moves.filter(
    (m) => m.card === undefined || m.card === card?.id || (m.verb === 'heal' && m.other === card?.id),
  );
  const act = (m: Noon.Move) => {
    send('move', { index: g.moves.indexOf(m) });
    setSelected(undefined);
  };
  const goal = me.role === 'outlaw' ? 'outlawGoal' : me.role === 'drifter' ? 'drifterGoal' : 'lawGoal';
  const label = mine
    ? g.phase === 'play' && g.hand.length > me.hp
      ? t('trim') + ' ' + me.hp
      : g.phase === 'defend'
        ? t('defend') + ' ×' + g.needed
        : g.phase === 'check'
          ? t('check') + ' · ' + t(g.check)
          : g.phase === 'ended'
            ? ''
            : t(g.phase)
    : actor.name;
  const finish = g.moves.find((m) => m.verb === 'finish');
  const last = g.events.at(-1)!;
  return (
    <div className="hn-match" data-revision={table.revision}>
      <div className="hn-row hn-strip">
        <span>
          {t('code')} <b>{table.code}</b>
        </span>
        <span>
          {t('turn')} {g.turn}
        </span>
        <span>
          {t('pile')} · {g.top ? t(g.top.kind) + ' ' + pip(g.top) : '—'}
        </span>
      </div>
      <div className="hn-players">
        {g.players.map((p) => (
          <article
            className={p.hp ? (p.id === g.actor ? 'current' : '') : 'dead'}
            key={p.id}
            title={ability(p.hero)}
          >
            <Portrait id={p.hero} />
            <div>
              <b>
                {p.name}
                {p.id === me.id ? ' · ' + tr.players.you : ''}
              </b>
              <small>
                {p.role ? t(p.role) : t('hidden')}{' '}
                {p.bot ? ' · ' + tr.lobby.bot : !table.online.includes(p.id) ? ' · ' + tr.lobby.offline : ''}
              </small>
              <span className="hn-life">{p.hp ? '♥'.repeat(p.hp) : t('out')}</span>
              <small>
                ▣ {p.count} {p.distance ? ' · ' + t('distance') + ' ' + p.distance : ''}
              </small>
            </div>
            <div className="hn-gear">
              {p.gear.map((c) => (
                <span key={c.id} title={t(c.kind) + ' · ' + effect(c.kind)}>
                  <Art kind={c.kind} />
                  {t(c.kind)}
                </span>
              ))}
            </div>
          </article>
        ))}
      </div>
      <div className="hn-table">
        <section className="hn-felt">
          <div className="hn-center" role="status">
            {g.winner ? (
              <>
                <h2>
                  {t('won')} · {t(g.winner)}
                </h2>
                {table.host === me.id && (
                  <button className="hn-gold" onClick={() => send('again')}>
                    {t('again')}
                  </button>
                )}
              </>
            ) : (
              <>
                <small>{!me.hp ? t('out') : mine ? t('your') : t('turn')}</small>
                <h2>{label}</h2>
                <p>
                  {last.who} · {t(last.what)} {last.target} {last.card && t(last.card.kind) + ' ' + pip(last.card)}
                </p>
              </>
            )}
          </div>
          {!!g.pending.length && (
            <div className="hn-hand">
              {g.pending.map((c) => (
                <PlayingCard
                  key={c.id}
                  c={c}
                  selected={false}
                  usable
                  select={() => act(g.moves.find((m) => m.card === c.id)!)}
                />
              ))}
            </div>
          )}
          {!!me.hp && !g.winner && (
            <>
              <div className="hn-actions">
                {card && (
                  <span>
                    {t(card.kind)} · {effect(card.kind)}
                  </span>
                )}
                {choice
                  .filter((m) => m.verb !== 'finish' && m.verb !== 'return' && m.verb !== 'choose')
                  .map((m) => {
                    const second = g.hand.find((c) => c.id === (selected === m.card ? m.other : m.card));
                    return (
                      <button
                        key={g.moves.indexOf(m)}
                        className={m.verb === 'discard' || m.verb === 'hit' ? '' : 'hn-gold'}
                        onClick={() => act(m)}
                      >
                        {t(m.verb)} {g.players.find((p) => p.id === m.target)?.name}
                        {m.verb === 'heal' && second ? ' + ' + t(second.kind) + ' ' + pip(second) : ''}
                        {m.verb === 'salvage' && g.top ? ' · ' + t(g.top.kind) : ''}
                      </button>
                    );
                  })}
                {finish && <button onClick={() => act(finish)}>{t('finish')}</button>}
              </div>
              <div className="hn-hand" aria-label={t('hand')}>
                {g.hand.map((c) => (
                  <PlayingCard
                    key={c.id}
                    c={c}
                    selected={c.id === selected}
                    usable={can(c.id)}
                    select={() => setSelected(c.id === selected ? undefined : c.id)}
                  />
                ))}
              </div>
            </>
          )}
        </section>
        <aside>
          <small>{t('role')}</small>
          <h2>★ {t(me.role!)}</h2>
          <p>{t(goal)}</p>
          <h3>{Noon.hero(me.hero).name}</h3>
          <p>{ability(me.hero)}</p>
          <h3>{t('log')}</h3>
          <div className="hn-log">
            {g.events
              .slice()
              .reverse()
              .map((e, i) => (
                <div key={i}>
                  <b>{e.who}</b> · {t(e.what)} {e.target} {e.card && t(e.card.kind) + ' ' + pip(e.card)}
                </div>
              ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

export function HighNoon({ path }: { path: string }) {
  const { t } = useNoon();
  const tr = useT();
  const rules = path === pathBase + '/rules';
  const invite = rules ? '' : (path.split('/')[2]?.toUpperCase() ?? '');
  const [name, setName] = useState(getSession()?.name ?? '');
  const [code, setCode] = useState(invite);
  const [hero, setHero] = useState('black-jack');
  const [table, setTable] = useState<Noon.Table | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef<Socket | null>(null);
  const guide = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    document.title = 'High Noon · Nastolki.uz';
    return () => {
      ref.current?.disconnect();
    };
  }, []);
  function send(type: string, data: Record<string, unknown> = {}) {
    const socket = ref.current;
    if (!socket?.connected) return;
    setError('');
    socket
      .timeout(10000)
      .emit(
        'command',
        { type, revision: table?.revision, ...data },
        (timeout: unknown, err: keyof typeof copy) => {
          if (timeout || err) {
            setBusy(false);
            setError(timeout ? t('lost') : t(err));
          }
        },
      );
  }
  async function connect(type: string) {
    setBusy(true);
    setError('');
    try {
      const session =
        (getSession()?.name === name.trim() ? await ensureSession() : null) ?? (await signIn(name.trim()));
      ref.current?.disconnect();
      const socket = io('/high-noon', { auth: { token: session.token } });
      ref.current = socket;
      let joined = '';
      socket.on('connect', () => {
        setBusy(false);
        setError('');
        send(joined ? 'join' : type, { hero, code: joined || code });
      });
      socket.on('connect_error', () => {
        setBusy(false);
        setError(t('lost'));
      });
      socket.on('disconnect', (reason) => {
        if (reason === 'io client disconnect') return;
        setError(t('lost'));
        if (reason === 'io server disconnect') {
          setBusy(false);
          setTable(null);
        }
      });
      socket.on('table', (data: Noon.Table) => {
        if (ref.current !== socket) return;
        joined = data.code;
        setTable(data);
        setError('');
        setBusy(false);
        const url = pathBase + '/' + joined;
        if (location.pathname !== url) history.replaceState(null, '', url);
      });
    } catch (e) {
      setError(message((e as Error).message));
      setBusy(false);
    }
  }
  function leave() {
    const socket = ref.current;
    if (socket?.connected) socket.timeout(2000).emit('command', { type: 'leave' }, () => socket.disconnect());
    else socket?.disconnect();
    ref.current = null;
    setTable(null);
    setError('');
    setCode('');
    history.replaceState(null, '', pathBase);
    navigate(pathBase);
  }
  return (
    <main className="noon">
      <header>
        <button onClick={() => (table ? leave() : navigate(rules ? pathBase : '/'))}>
          ← {table ? tr.common.leave : rules ? 'High Noon' : 'Nastolki.uz'}
        </button>
        {table && <strong>High Noon</strong>}
        {!rules && <button onClick={() => guide.current?.showModal()}>{t('rules')}</button>}
        <LangSwitch />
      </header>
      {error && <p role="alert">{error}</p>}
      {rules ? (
        <Guide />
      ) : table ? (
        table.game ? (
          <Match table={table} send={send} />
        ) : (
          <Lobby table={table} send={send} />
        )
      ) : (
        <>
          <div className="hn-cover">
            <div>
              <span>
                ★ {t('seats')} · {t('castSize')}
              </span>
              <h1>High Noon</h1>
              <p>{t('intro')}</p>
            </div>
          </div>
          <div className="hn-layout">
            <section className="hn-room">
              <h2>{t('start')}</h2>
              <label>
                {tr.home.nickname}
                <input
                  placeholder={tr.home.nicknameHint}
                  maxLength={16}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <button
                className="hn-gold"
                disabled={busy || name.trim().length < 3}
                onClick={() => connect('solo')}
              >
                {t('solo')}
              </button>
              <button disabled={busy || name.trim().length < 3} onClick={() => connect('create')}>
                {t('create')}
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void connect('join');
                }}
              >
                <input
                  aria-label={t('code')}
                  maxLength={6}
                  value={code}
                  placeholder={t('code')}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
                <button disabled={busy || name.trim().length < 3 || code.length !== 6}>{tr.home.join}</button>
              </form>
            </section>
            <Cast id={hero} choose={setHero} />
          </div>
        </>
      )}
      <dialog ref={guide}>
        <button onClick={() => guide.current?.close()}>{tr.common.close} ×</button>
        <Guide />
      </dialog>
    </main>
  );
}
