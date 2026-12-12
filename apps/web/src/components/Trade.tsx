import { useState } from 'react';
import { RESOURCES, type GameView, type Hand, type Resource, type TradeOffer } from '@hex/engine';
import { useStore } from '../store';
import { tNow, useT } from '../i18n';
import { ResIcon } from '../art';
import { ResourcePicker } from './Dialogs';

const fmt = (h: Partial<Hand>) => {
  const rs = RESOURCES.filter((r) => (h[r] ?? 0) > 0);
  if (!rs.length) return '—';
  return (
    <span className="res-list">
      {rs.map((r) => (
        <span key={r}>
          {h[r]}
          <ResIcon r={r} title={tNow().res[r]} />
        </span>
      ))}
    </span>
  );
};
const sum = (h: Partial<Hand>) => RESOURCES.reduce((n, r) => n + (h[r] ?? 0), 0);
const has = (h: Hand, need: Partial<Hand>) => RESOURCES.every((r) => h[r] >= (need[r] ?? 0));

export function TradePanel({ game: g, onClose }: { game: GameView; onClose: () => void }) {
  const act = useStore((s) => s.act);
  const t = useT();
  const tr = t.trade;
  const RES_LABEL = t.res;
  const me = g.players.find((p) => p.id === g.me);
  const myTurn = me && g.turn.active === me.id && g.phase === 'main';
  const [tab, setTab] = useState<'players' | 'bank'>(myTurn ? 'players' : 'players');
  const [give, setGive] = useState<Partial<Hand>>({});
  const [get, setGet] = useState<Partial<Hand>>({});
  const [to, setTo] = useState<string[]>([]);
  const [counterFor, setCounterFor] = useState<TradeOffer | null>(null);
  const [bankGive, setBankGive] = useState<Resource | null>(null);
  if (!me) return null;
  const hand = me.hand!;
  const name = (id: string) => g.players.find((p) => p.id === id)?.name ?? '?';
  const others = g.players.filter((p) => p.id !== me.id);
  const likeForLike = RESOURCES.some((r) => (give[r] ?? 0) > 0 && (get[r] ?? 0) > 0);
  const valid = sum(give) > 0 && sum(get) > 0 && !likeForLike && has(hand, give);
  const tradeClosed = g.settings.separatePhases && g.turn.built;

  const myOffers = g.tradeOffers.filter((o) => o.from === me.id);
  const forMe = g.tradeOffers.filter((o) => o.to.includes(me.id));

  function send() {
    if (counterFor) {
      act({ type: 'counterTrade', offerId: counterFor.id, give, receive: get });
      setCounterFor(null);
    } else {
      act({ type: 'offerTrade', give, receive: get, to: to.length ? to : 'all' });
    }
    setGive({});
    setGet({});
  }

  return (
    <div className="sheet trade card" role="dialog" aria-label={tr.title}>
      <div className="row spread">
        <h2>{tr.title}</h2>
        <button onClick={onClose} aria-label={tr.close}>
          ✕
        </button>
      </div>
      {myTurn && (
        <div className="tabs">
          <button className={tab === 'players' ? 'selected' : ''} onClick={() => setTab('players')}>
            {tr.players}
          </button>
          <button className={tab === 'bank' ? 'selected' : ''} onClick={() => setTab('bank')}>
            {tr.bank}
          </button>
        </div>
      )}
      {tradeClosed && myTurn && <p className="muted">{tr.separate}</p>}

      {tab === 'bank' && myTurn && g.legal && (
        <div>
          <p className="muted small">{tr.bankHelp}</p>
          <div className="row gap wrap">
            {RESOURCES.map((r) => {
              const rate = g.legal!.rates[r];
              return (
                <button key={r} className={bankGive === r ? 'selected' : ''} disabled={hand[r] < rate || tradeClosed} onClick={() => setBankGive(r)}>
                  {rate}× <ResIcon r={r} /> <small>{rate}:1</small>
                </button>
              );
            })}
          </div>
          {bankGive && (
            <>
              <p>
                {tr.giveFor(g.legal.rates[bankGive], RES_LABEL[bankGive].toLowerCase())}
              </p>
              <div className="row gap wrap">
                {RESOURCES.filter((r) => r !== bankGive).map((r) => (
                  <button
                    key={r}
                    className="primary"
                    disabled={!g.bank[r] || hand[bankGive] < g.legal!.rates[bankGive]}
                    onClick={() => act({ type: 'bankTrade', give: bankGive, receive: r })}
                  >
                    <ResIcon r={r} /> {RES_LABEL[r]}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'players' && (
        <>
          {(myTurn || counterFor) && !tradeClosed && (
            <div className="offer-builder">
              {counterFor && <p className="muted">{tr.counterTo(name(counterFor.from))}</p>}
              <h4>{tr.youGive}</h4>
              <ResourcePicker value={give} onChange={setGive} max={hand} />
              <h4>{tr.youGet}</h4>
              <ResourcePicker value={get} onChange={setGet} />
              {!counterFor && (
                <div className="row gap wrap">
                  <span className="muted small">{tr.sendTo}</span>
                  {others.map((p) => (
                    <label key={p.id} className="small">
                      <input type="checkbox" checked={to.includes(p.id)} onChange={(e) => setTo(e.target.checked ? [...to, p.id] : to.filter((x) => x !== p.id))} /> {p.name}
                    </label>
                  ))}
                  <span className="muted small">{tr.everyone}</span>
                </div>
              )}
              {likeForLike && <p className="error small">{tr.likeForLike}</p>}
              <div className="row gap">
                <button className="primary" disabled={!valid} onClick={send}>
                  {counterFor ? tr.sendCounter : tr.sendOffer}
                </button>
                {counterFor && <button onClick={() => setCounterFor(null)}>{t.common.cancel}</button>}
              </div>
            </div>
          )}

          {myOffers.length > 0 && <h4>{tr.yourOffers}</h4>}
          {myOffers.map((o) => (
            <div key={o.id} className="offer">
              <div>
                {o.counterTo !== null && <span className="tag">{tr.counter}</span>} {tr.give} {fmt(o.give)} · {tr.get} {fmt(o.receive)} → {o.to.map(name).join(', ')}
              </div>
              <div className="row gap wrap">
                {o.to.map((pid) => (
                  <span key={pid} className="small">
                    {name(pid)}: {o.responses[pid] ? tr.responses[o.responses[pid]!] ?? o.responses[pid] : '…'}
                    {o.responses[pid] === 'accept' && o.counterTo === null && (
                      <button className="primary" onClick={() => act({ type: 'confirmTrade', offerId: o.id, with: pid })}>
                        {tr.tradeWith(name(pid))}
                      </button>
                    )}
                  </span>
                ))}
                <button onClick={() => act({ type: 'cancelTrade', offerId: o.id })}>{tr.withdraw}</button>
              </div>
            </div>
          ))}

          {forMe.length > 0 && <h4>{tr.toYou}</h4>}
          {forMe.map((o) => {
            const responded = o.responses[me.id];
            return (
              <div key={o.id} className="offer incoming">
                <div>
                  <b>{name(o.from)}</b> {o.counterTo !== null ? tr.counters : tr.offers}: {tr.youGetLower} {fmt(o.give)} · {tr.youGiveLower} {fmt(o.receive)}
                </div>
                {responded ? (
                  <span className="muted small">{tr.youResponded(responded)}</span>
                ) : (
                  <div className="row gap">
                    <button className="primary" disabled={!has(hand, o.receive)} onClick={() => act({ type: 'respondTrade', offerId: o.id, response: 'accept' })}>
                      {tr.accept}
                    </button>
                    <button onClick={() => act({ type: 'respondTrade', offerId: o.id, response: 'decline' })}>{tr.decline}</button>
                    {o.counterTo === null && (
                      <button
                        onClick={() => {
                          setCounterFor(o);
                          setGive({ ...o.receive });
                          setGet({ ...o.give });
                        }}
                      >
                        {tr.counterBtn}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {!myTurn && forMe.length === 0 && !counterFor && <p className="muted">{tr.onlyActive}</p>}
        </>
      )}
    </div>
  );
}
