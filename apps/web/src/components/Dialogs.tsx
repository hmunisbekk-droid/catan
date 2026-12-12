import { useEffect, useState } from 'react';
import { RESOURCES, type GameView, type Hand, type Resource } from '@hex/engine';
import { useStore } from '../store';
import { useT } from '../i18n';
import { Icon, ResIcon } from '../art';

export function ResourcePicker({
  value,
  onChange,
  max,
  limit,
}: {
  value: Partial<Hand>;
  onChange: (h: Partial<Hand>) => void;
  /** Per-resource maximum (e.g. your hand). */
  max?: Partial<Hand>;
  /** Total maximum. */
  limit?: number;
}) {
  const t = useT();
  const total = RESOURCES.reduce((n, r) => n + (value[r] ?? 0), 0);
  return (
    <div className="picker">
      {RESOURCES.map((r) => {
        const v = value[r] ?? 0;
        const capped = (max && v >= (max[r] ?? 0)) || (limit !== undefined && total >= limit);
        return (
          <div key={r} className="pick">
            <span className="ricon" aria-hidden>
              <ResIcon r={r} size={30} />
            </span>
            <span className="small">{t.res[r]}</span>
            <div className="stepper">
              <button aria-label={t.dialogs.less(t.res[r])} disabled={v === 0} onClick={() => onChange({ ...value, [r]: v - 1 })}>
                −
              </button>
              <b>{v}</b>
              <button aria-label={t.dialogs.more(t.res[r])} disabled={capped} onClick={() => onChange({ ...value, [r]: v + 1 })}>
                +
              </button>
            </div>
            {max && <small className="muted">{t.dialogs.of(max[r] ?? 0)}</small>}
          </div>
        );
      })}
    </div>
  );
}

function Modal({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="modal-backdrop">
      <div className="modal card" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

const sum = (h: Partial<Hand>) => RESOURCES.reduce((n, r) => n + (h[r] ?? 0), 0);

export function Dialogs({ game: g, toast }: { game: GameView; toast: (t: string, k?: 'error' | 'info') => void }) {
  const act = useStore((s) => s.act);
  const t = useT();
  const RES_LABEL = t.res;
  const d = t.dialogs;
  const me = g.players.find((p) => p.id === g.me);
  const [cards, setCards] = useState<Partial<Hand>>({});
  const [dev, setDev] = useState<'yearOfPlenty' | 'monopoly' | null>(null);
  const [yop, setYop] = useState<Resource[]>([]);
  void toast;

  useEffect(() => {
    const on = (e: Event) => setDev((e as CustomEvent).detail);
    window.addEventListener('hex:dev', on);
    return () => window.removeEventListener('hex:dev', on);
  }, []);

  useEffect(() => setCards({}), [g.phase, g.turn.number]);

  if (!me) return null;
  const discard = g.phase === 'discard' ? g.pendingDiscards[me.id] : undefined;
  const gold = g.phase === 'goldChoice' ? g.pendingGold[me.id] : undefined;

  if (discard) {
    return (
      <Modal title={d.discardTitle(discard)}>
        <p className="muted">{d.discardHelp(discard)}</p>
        <ResourcePicker value={cards} onChange={setCards} max={me.hand!} limit={discard} />
        <button className="primary" disabled={sum(cards) !== discard} onClick={() => act({ type: 'discard', cards })}>
          {d.discardBtn(sum(cards), discard)}
        </button>
      </Modal>
    );
  }
  if (gold) {
    return (
      <Modal title={d.goldTitle(gold)}>
        <p className="muted">{d.goldHelp(gold)}</p>
        <ResourcePicker value={cards} onChange={setCards} limit={gold} />
        <button className="primary" disabled={sum(cards) !== gold} onClick={() => act({ type: 'chooseGold', cards })}>
          {d.take(sum(cards), gold)}
        </button>
      </Modal>
    );
  }
  if (g.phase === 'steal' && g.turn.active === me.id && g.robber) {
    return (
      <Modal title={d.stealTitle}>
        <p className="muted">{d.stealHelp(g.robber.target === 'pirate' && Object.keys(g.scenario.villages).length > 0)}</p>
        <div className="row gap wrap">
          {g.robber.candidates.map((id) => {
            const p = g.players.find((x) => x.id === id)!;
            const cloth = g.robber!.target === 'pirate' && p.cloth > 0;
            return (
              <span key={id} className="row gap">
                <button className="primary" disabled={!p.handCount} onClick={() => act({ type: 'steal', target: id, take: 'resource' })}>
                  {p.name} ({d.cards(p.handCount)})
                </button>
                {cloth && (
                  <button onClick={() => act({ type: 'steal', target: id, take: 'cloth' })}>
                    <Icon name="cloth" /> {d.clothOf(p.name)} ({p.cloth})
                  </button>
                )}
              </span>
            );
          })}
        </div>
      </Modal>
    );
  }
  if (dev === 'yearOfPlenty') {
    return (
      <Modal title={t.dev.yearOfPlenty}>
        <p className="muted">{d.yopHelp}</p>
        <div className="row gap wrap">
          {RESOURCES.map((r) => (
            <button key={r} disabled={yop.length >= 2 || g.bank[r] <= yop.filter((x) => x === r).length} onClick={() => setYop([...yop, r])}>
              <ResIcon r={r} /> {RES_LABEL[r]}
            </button>
          ))}
        </div>
        <p>{d.chosen} {yop.length ? yop.map((r, i) => <ResIcon key={i} r={r} />) : '—'}</p>
        <div className="row gap">
          <button
            className="primary"
            disabled={yop.length !== 2}
            onClick={() => {
              act({ type: 'playDevCard', card: 'yearOfPlenty', resources: yop });
              setYop([]);
              setDev(null);
            }}
          >
            {d.takeThem}
          </button>
          <button onClick={() => (setYop([]), setDev(null))}>{t.common.cancel}</button>
        </div>
      </Modal>
    );
  }
  if (dev === 'monopoly') {
    return (
      <Modal title={t.dev.monopoly}>
        <p className="muted">{d.monopolyHelp}</p>
        <div className="row gap wrap">
          {RESOURCES.map((r) => (
            <button
              key={r}
              onClick={async () => {
                if (!(await useStore.getState().ask(d.monopolyAsk(RES_LABEL[r])))) return;
                act({ type: 'playDevCard', card: 'monopoly', resource: r });
                setDev(null);
              }}
            >
              <ResIcon r={r} /> {RES_LABEL[r]}
            </button>
          ))}
        </div>
        <button onClick={() => setDev(null)}>{t.common.cancel}</button>
      </Modal>
    );
  }
  return null;
}
