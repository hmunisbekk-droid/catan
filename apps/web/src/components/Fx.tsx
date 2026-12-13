// Table animations: cards flying between the board, the bank and the players, plus a
// banner for big moments (a steal, a Monopoly, a Knight). Driven by the `fx` data on
// new log lines, so every player sees the same thing (a stolen card's face is only
// shown to the thief and the victim).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PRODUCES, RESOURCES, type DevCard, type GameView, type Hand, type LogFx, type Resource } from '@hex/engine';
import { useStore } from '../store';
import { PLAYER_COLOR, RES_COLOR } from '../ui';
import { tNow } from '../i18n';
import { Icon, ResIcon, type IconName } from '../art';
import { cardArt } from './DevelopmentCards';
import { play } from '../sound';

type Face = Resource | 'back' | 'dev' | 'cloth';
type Pt = { x: number; y: number };
interface Flight { id: number; face: Face; from: Pt; to: Pt; delay: number }
interface Banner { card?: DevCard; id: number; icon: IconName; text: string; tone: 'bad' | 'good' | 'info' }

let nextId = 0;
const MAX_CARDS = 4; // per flight group, so a big Monopoly doesn't flood the screen

const center = (el: Element | null): Pt | null => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** Where a player's cards live on screen: your own hand, or their panel. */
function playerAt(g: GameView, pid: string, res?: Face): Pt | null {
  if (pid === g.me) {
    const card = res && RESOURCES.includes(res as Resource) ? document.querySelector(`.hand [data-res="${res}"]`) : null;
    return center(card) ?? center(document.querySelector('.hand'));
  }
  return center(document.querySelector(`.players [data-pid="${pid}"]`));
}

/** The bank has no place of its own: cards come from and go to the middle of the board. */
const bankAt = (): Pt | null => center(document.querySelector('.board-wrap'));

/** A lit hex that produced this resource on the last roll, if one is on screen. */
function sourceHex(r: Resource): Pt | null {
  const lit = [...document.querySelectorAll('.board-wrap .hex.lit')];
  const hit = lit.find((el) => [...el.classList].some((c) => PRODUCES[c as keyof typeof PRODUCES] === r));
  return center(hit ?? null);
}

function flash(g: GameView, pid: string, color: string) {
  const el = pid === g.me ? document.querySelector('.hand') : document.querySelector(`.players [data-pid="${pid}"]`);
  el?.animate(
    [{ boxShadow: `0 0 0 0 ${color}` }, { boxShadow: `0 0 16px 2px ${color}` }, { boxShadow: `0 0 0 0 ${color}` }],
    { duration: 900, easing: 'ease-out' },
  );
}

const handCards = (h: Partial<Hand>): Resource[] => RESOURCES.flatMap((r) => Array<Resource>(h[r] ?? 0).fill(r));

export function FxLayer({ game: g }: { game: GameView }) {
  const reduceMotion = useStore((s) => s.reduceMotion);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [banner, setBanner] = useState<Banner | null>(null);
  const seen = useRef<{ game: string; n: number } | null>(null);

  useEffect(() => {
    const last = g.log.at(-1)?.n ?? -1;
    // Only animate what happens while you watch, not the history on first load.
    if (!seen.current || seen.current.game !== g.id) {
      seen.current = { game: g.id, n: last };
      return;
    }
    const fresh = g.log.filter((l) => l.n > seen.current!.n && l.fx).slice(-8);
    seen.current.n = last;
    if (!fresh.length) return;

    const out: Flight[] = [];
    const name = (pid: string | null) => g.players.find((p) => p.id === pid)?.name ?? '';
    const color = (pid: string) => PLAYER_COLOR[g.players.find((p) => p.id === pid)?.color ?? 'white'].fill;
    const fly = (faces: Face[], from: (f: Face) => Pt | null, to: (f: Face) => Pt | null, delay = 0) => {
      faces.slice(0, MAX_CARDS).forEach((face, i) => {
        const a = from(face);
        const b = to(face);
        if (a && b) out.push({ id: ++nextId, face, from: a, to: b, delay: delay + i * 110 });
      });
    };
    const say = (b: Omit<Banner, 'id'>) => setBanner({ ...b, id: ++nextId });

    for (const { fx } of fresh as { fx: LogFx }[]) {
      switch (fx.k) {
        case 'gain':
          // After the dice have landed.
          fly(handCards(fx.hand), (f) => sourceHex(f as Resource) ?? bankAt(), (f) => playerAt(g, fx.pid, f), 700);
          break;
        case 'steal': {
          const face: Face = fx.res ?? 'back';
          fly([face], (f) => playerAt(g, fx.from, f), (f) => playerAt(g, fx.to, f), 150);
          flash(g, fx.from, 'rgba(200,40,30,0.75)');
          const t = tNow();
          const what = fx.res === 'cloth' ? t.fx.oneCloth : fx.res ? t.fx.oneOf(t.res[fx.res]) : t.fx.aCard;
          if (fx.from === g.me) say({ icon: 'robber', text: t.fx.stoleFromYou(name(fx.to), what), tone: 'bad' });
          else if (fx.to === g.me) say({ icon: 'robber', text: t.fx.youStole(what, name(fx.from)), tone: 'good' });
          else say({ icon: 'robber', text: t.fx.stoleCard(name(fx.to), name(fx.from)), tone: 'info' });
          setTimeout(() => play('card'), 250);
          break;
        }
        case 'discard':
          fly(Array<Face>(fx.count).fill('back'), () => playerAt(g, fx.pid), bankAt);
          break;
        case 'devBuy':
          fly(['dev'], bankAt, () => playerAt(g, fx.pid));
          break;
        case 'devPlay':
          fly(['dev'], () => playerAt(g, fx.pid), bankAt);
          say({ card: fx.card, icon: fx.card === 'knight' ? 'knight' : 'dev', text: tNow().fx.plays(fx.pid === g.me ? null : name(fx.pid), tNow().dev[fx.card]), tone: 'info' });
          break;
        case 'plenty':
          fly(handCards(fx.hand), bankAt, (f) => playerAt(g, fx.pid, f), 300);
          break;
        case 'monopoly': {
          const total = Object.values(fx.from).reduce((a, b) => a + b, 0);
          Object.entries(fx.from).forEach(([pid, n], i) => {
            fly(Array<Face>(n).fill(fx.res), (f) => playerAt(g, pid, f), (f) => playerAt(g, fx.pid, f), 300 + i * 200);
            flash(g, pid, 'rgba(200,40,30,0.75)');
          });
          say({ card: 'monopoly', icon: 'coins', text: tNow().fx.monopoly(fx.pid === g.me ? null : name(fx.pid), tNow().res[fx.res], total), tone: fx.pid === g.me ? 'good' : 'bad' });
          break;
        }
        case 'bank':
          fly(Array<Face>(fx.rate).fill(fx.give), (f) => playerAt(g, fx.pid, f), bankAt);
          fly([fx.get], bankAt, (f) => playerAt(g, fx.pid, f), 500);
          break;
        case 'trade':
          fly(handCards(fx.aGives), (f) => playerAt(g, fx.a, f), (f) => playerAt(g, fx.b, f));
          fly(handCards(fx.aGets), (f) => playerAt(g, fx.b, f), (f) => playerAt(g, fx.a, f), 150);
          flash(g, fx.a, color(fx.a));
          flash(g, fx.b, color(fx.b));
          break;
        case 'award':
          if (fx.pid) flash(g, fx.pid, 'rgba(242,193,78,0.9)');
          break;
        case 'roll':
          if (fx.dice[0] + fx.dice[1] === 7) say({ icon: 'robber', text: tNow().fx.seven(fx.pid === g.me ? null : name(fx.pid)), tone: 'bad' });
          break;
        case 'turn':
          flash(g, fx.pid, color(fx.pid));
          break;
      }
    }
    if (!reduceMotion && out.length) setFlights((f) => [...f, ...out]);
  }, [g, reduceMotion]);

  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 2800);
    return () => clearTimeout(t);
  }, [banner]);

  return (
    <div className="fx-layer" aria-hidden={!banner}>
      {flights.map((f) => (
        <FlyingCard key={f.id} f={f} onDone={() => setFlights((all) => all.filter((x) => x.id !== f.id))} />
      ))}
      {banner && (
        <div key={banner.id} className={`fx-banner ${banner.tone} ${reduceMotion ? '' : 'pop'}`} role="status">
          <span className="fx-banner-icon">{banner.card ? <img className="played-card" src={cardArt(banner.card)} alt="" /> : <Icon name={banner.icon} size={40} />}</span>
          {banner.text}
        </div>
      )}
    </div>
  );
}

function FlyingCard({ f, onDone }: { f: Flight; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const dx = f.to.x - f.from.x;
    const dy = f.to.y - f.from.y;
    // An arc: lift the card above the straight line, more for longer throws.
    const lift = Math.min(120, Math.hypot(dx, dy) * 0.3);
    const spin = (Math.random() - 0.5) * 30;
    const anim = el.animate(
      [
        { transform: 'translate(-50%,-50%) translate(0,0) scale(0.6) rotate(0deg)', opacity: 0 },
        { opacity: 1, offset: 0.12 },
        { transform: `translate(-50%,-50%) translate(${dx / 2}px,${dy / 2 - lift}px) scale(1.15) rotate(${spin}deg)`, offset: 0.5 },
        { transform: `translate(-50%,-50%) translate(${dx}px,${dy}px) scale(0.7) rotate(0deg)`, opacity: 1, offset: 0.92 },
        { transform: `translate(-50%,-50%) translate(${dx}px,${dy}px) scale(0.5)`, opacity: 0 },
      ],
      { duration: 850, delay: f.delay, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' },
    );
    anim.onfinish = onDone;
    return () => anim.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} className={`fly-card ${f.face}`} style={{ left: f.from.x, top: f.from.y }}>
      {RESOURCES.includes(f.face as Resource) ? (
        <span className="fly-face" style={{ background: `radial-gradient(circle at 50% 35%, #fffaf0 0%, ${RES_COLOR[f.face as Resource]} 140%)` }}>
          <ResIcon r={f.face as Resource} size={26} />
        </span>
      ) : f.face === 'cloth' ? (
        <span className="fly-face"><Icon name="cloth" size={26} /></span>
      ) : f.face === 'dev' ? (
        <span className="fly-face"><Icon name="dev" size={30} /></span>
      ) : null}
    </div>
  );
}
