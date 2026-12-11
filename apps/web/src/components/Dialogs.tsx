import { useEffect, useState } from 'react';
import { RESOURCES, type GameView, type Hand, type Resource } from '@hex/engine';
import { useStore } from '../store';
import { RES_LABEL } from '../ui';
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
  const total = RESOURCES.reduce((t, r) => t + (value[r] ?? 0), 0);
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
            <span className="small">{RES_LABEL[r]}</span>
            <div className="stepper">
              <button aria-label={`Less ${r}`} disabled={v === 0} onClick={() => onChange({ ...value, [r]: v - 1 })}>
                −
              </button>
              <b>{v}</b>
              <button aria-label={`More ${r}`} disabled={capped} onClick={() => onChange({ ...value, [r]: v + 1 })}>
                +
              </button>
            </div>
            {max && <small className="muted">of {max[r] ?? 0}</small>}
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

const sum = (h: Partial<Hand>) => RESOURCES.reduce((t, r) => t + (h[r] ?? 0), 0);

export function Dialogs({ game: g, toast }: { game: GameView; toast: (t: string, k?: 'error' | 'info') => void }) {
  const act = useStore((s) => s.act);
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
      <Modal title={`Discard ${discard} cards`}>
        <p className="muted">A 7 was rolled and you hold more than 7 cards. Choose {discard} to return to the bank.</p>
        <ResourcePicker value={cards} onChange={setCards} max={me.hand!} limit={discard} />
        <button className="primary" disabled={sum(cards) !== discard} onClick={() => act({ type: 'discard', cards })}>
          Discard {sum(cards)}/{discard}
        </button>
      </Modal>
    );
  }
  if (gold) {
    return (
      <Modal title={`Gold field: pick ${gold}`}>
        <p className="muted">Choose any {gold} resource(s).</p>
        <ResourcePicker value={cards} onChange={setCards} limit={gold} />
        <button className="primary" disabled={sum(cards) !== gold} onClick={() => act({ type: 'chooseGold', cards })}>
          Take {sum(cards)}/{gold}
        </button>
      </Modal>
    );
  }
  if (g.phase === 'steal' && g.turn.active === me.id && g.robber) {
    return (
      <Modal title="Steal a card">
        <p className="muted">Pick a player to steal 1 random resource from{g.robber.target === 'pirate' && Object.keys(g.scenario.villages).length ? ', or 1 cloth' : ''}.</p>
        <div className="row gap wrap">
          {g.robber.candidates.map((id) => {
            const p = g.players.find((x) => x.id === id)!;
            const cloth = g.robber!.target === 'pirate' && p.cloth > 0;
            return (
              <span key={id} className="row gap">
                <button className="primary" disabled={!p.handCount} onClick={() => act({ type: 'steal', target: id, take: 'resource' })}>
                  {p.name} ({p.handCount} {p.handCount === 1 ? 'card' : 'cards'})
                </button>
                {cloth && (
                  <button onClick={() => act({ type: 'steal', target: id, take: 'cloth' })}>
                    <Icon name="cloth" /> {p.name}'s cloth ({p.cloth})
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
      <Modal title="Year of Plenty">
        <p className="muted">Take any 2 resources from the bank.</p>
        <div className="row gap wrap">
          {RESOURCES.map((r) => (
            <button key={r} disabled={yop.length >= 2 || g.bank[r] <= yop.filter((x) => x === r).length} onClick={() => setYop([...yop, r])}>
              <ResIcon r={r} /> {RES_LABEL[r]}
            </button>
          ))}
        </div>
        <p>Chosen: {yop.length ? yop.map((r, i) => <ResIcon key={i} r={r} />) : '—'}</p>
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
            Take them
          </button>
          <button onClick={() => (setYop([]), setDev(null))}>Cancel</button>
        </div>
      </Modal>
    );
  }
  if (dev === 'monopoly') {
    return (
      <Modal title="Monopoly">
        <p className="muted">Name a resource: every other player gives you all of theirs.</p>
        <div className="row gap wrap">
          {RESOURCES.map((r) => (
            <button
              key={r}
              onClick={async () => {
                if (!(await useStore.getState().ask(`Play Monopoly on ${RES_LABEL[r]}? Every other player gives you all their ${RES_LABEL[r].toLowerCase()}.`))) return;
                act({ type: 'playDevCard', card: 'monopoly', resource: r });
                setDev(null);
              }}
            >
              <ResIcon r={r} /> {RES_LABEL[r]}
            </button>
          ))}
        </div>
        <button onClick={() => setDev(null)}>Cancel</button>
      </Modal>
    );
  }
  return null;
}
