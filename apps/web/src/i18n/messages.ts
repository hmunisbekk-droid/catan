// The game engine and server speak English. Their game-log lines and error messages are
// matched here against known sentence shapes and rebuilt in the reader's language.
// Unknown text is shown as it came, so a new engine message never breaks the page.
import { RESOURCES, type Resource } from '@hex/engine';
import type { Dict } from './en';

// Tokens inside a translated log line, drawn as icons by the chat (or as words in plain text).
const AMT = ['', ''] as const; // "2 lumber" → 2 + lumber icon
const RES = ['', ''] as const; // "lumber"   → lumber icon
const DICE = ['', ''] as const; // "3 + 4 = 7" → two dice faces and the sum

const RES_WORDS = RESOURCES.join('|');
export const TOKEN_RE = new RegExp(
  `${AMT[0]}(\\d+) (${RES_WORDS})${AMT[1]}|${RES[0]}(${RES_WORDS})${RES[1]}|${DICE[0]}(\\d) (\\d) (\\d+)${DICE[1]}`,
  'g',
);

/** Marks resource amounts and dice in an English line, so they survive translation. */
function tokenize(text: string) {
  return text
    .replace(/(\d) \+ (\d) = (\d+)/g, `${DICE[0]}$1 $2 $3${DICE[1]}`)
    .replace(new RegExp(`(?<![:\\d])(\\d+) (${RES_WORDS})\\b`, 'g'), `${AMT[0]}$1 $2${AMT[1]}`);
}

/** A translated line with its tokens written out as words, for toasts and titles. */
export function plain(text: string, t: Dict) {
  return text.replace(TOKEN_RE, (_, n, r, r2, a, b, sum) =>
    n ? `${n} ${t.res[r as Resource].toLowerCase()}` : r2 ? t.res[r2 as Resource].toLowerCase() : `${a} + ${b} = ${sum}`,
  );
}

// How to translate each captured piece before it goes into a sentence.
type Kind = 'x' | 'res' | 'hand' | 'terrain' | 'dev' | 'wonder' | 'mode' | 'award' | 'harbor';
const byName = <K extends string>(rec: Record<K, string>, english: Record<K, string>, word: string) => {
  const k = (Object.keys(english) as K[]).find((x) => english[x] === word || x === word);
  return k ? rec[k] : word;
};

function convert(kind: Kind, v: string | undefined, t: Dict, en: Dict): string {
  if (v === undefined) return '';
  switch (kind) {
    case 'x':
      return v;
    case 'res':
      return (RESOURCES as readonly string[]).includes(v) ? `${RES[0]}${v}${RES[1]}` : v === 'cloth' ? t.cloth : v;
    case 'hand':
      return v === 'nothing' ? t.log.nothing : v;
    case 'terrain':
      return byName(t.terrain, en.terrain, v);
    case 'dev':
      return byName(t.dev, en.dev, v);
    case 'wonder':
      return byName(
        Object.fromEntries(Object.entries(t.wonders).map(([k, w]) => [k, w.name])),
        Object.fromEntries(Object.entries(en.wonders).map(([k, w]) => [k, w.name])),
        v,
      );
    case 'mode':
      return byName(
        Object.fromEntries(Object.entries(t.modes).map(([k, m]) => [k, m.name])),
        Object.fromEntries(Object.entries(en.modes).map(([k, m]) => [k, m.name])),
        v,
      );
    case 'award':
      return v === 'Longest Route' ? t.log.longestRoute : t.log.longestRoad;
    case 'harbor':
      return v === '3:1' ? t.log.anyHarbor : `2:1 ${convert('res', v.replace('2:1 ', ''), t, en)}`;
  }
}

type Rule<Id> = [Id, RegExp, Kind[]];
const N = '(.+?)';

// Most specific shapes first: "Set-up complete. X's turn." before "X's turn.".
const LOG: Rule<keyof Dict['log']>[] = [
  ['fleetGone', /^Every stronghold has fallen: the pirate fleet leaves\.$/, []],
  ['noProduce', /^No one produces anything\.$/, []],
  ['setAside', /^(Longest Road|Longest Route) is set aside\.$/, ['award']],
  ['newGame', /^New (.+) game\. First to (\d+) VP wins\.$/, ['mode', 'x']],
  ['setupDone', new RegExp(`^Set-up complete\\. ${N}'s turn\\.$`), ['x']],
  ['bankShortSome', new RegExp(`^The bank is short of (\\w+): ${N} gets only (\\d+)\\.$`), ['res', 'x', 'x']],
  ['bankShortNone', /^The bank is short of (\w+): no one gets \w+\.$/, ['res']],
  ['pirateSails', /^The pirate fleet sails (\d+) and attacks with strength \d+\.$/, ['x']],
  ['raid', new RegExp(`^The pirates raid ${N}: (\\d+) card\\(s\\) lost\\.$`), ['x', 'x']],
  ['youSteal', new RegExp(`^You steal (.+) from ${N}\\.$`), ['x', 'x']],
  ['youFind', /^You find: (.+)\.$/, ['dev']],
  ['youDiscard', /^You discard (.+)\.$/, ['hand']],
  ['youBuy', /^You buy: (.+)\.$/, ['dev']],
  ['mustDiscard', new RegExp(`^${N} must discard (\\d+)\\.$`), ['x', 'x']],
  ['takesAward', new RegExp(`^${N} takes (Longest Road|Longest Route) \\((\\d+)\\)\\.$`), ['x', 'award', 'x']],
  ['largestArmy', new RegExp(`^${N} takes Largest Army \\((\\d+) knights\\)\\.$`), ['x', 'x']],
  ['goldPicks', new RegExp(`^${N} picks (\\d+) resource\\(s\\) from a gold field\\.$`), ['x', 'x']],
  ['receives', new RegExp(`^${N} receives (.+)\\.$`), ['x', 'hand']],
  ['rollsStart', new RegExp(`^${N} rolls (\\d+) for the start\\.$`), ['x', 'x']],
  ['rolls', new RegExp(`^${N} rolls (${DICE[0]}.+${DICE[1]})\\.$`), ['x', 'x']],
  ['clothVillage', new RegExp(`^${N} takes 1 cloth from a village\\.$`), ['x']],
  ['starts', new RegExp(`^${N} starts\\. Place a settlement and a (road|road or ship)\\.$`), ['x', 'x']],
  ['respond', new RegExp(`^${N} (accepts|declines) ${N}'s offer\\.$`), ['x', 'x', 'x']],
  ['attackWin', new RegExp(`^${N} attacks the stronghold \\((\\d+) warships vs (\\d+)\\) and destroys a lair\\.$`), ['x', 'x', 'x']],
  ['attackLose', new RegExp(`^${N} attacks the stronghold \\((\\d+) warships vs (\\d+)\\) and loses (\\d+) ship\\(s\\)\\.$`), ['x', 'x', 'x', 'x']],
  ['beatPirates', new RegExp(`^${N} beats off the pirates \\((\\d+) warships\\) and takes 1 resource\\.$`), ['x', 'x']],
  ['wonderLevel', new RegExp(`^${N} builds level (\\d+) of the (.+)\\.$`), ['x', 'x', 'wonder']],
  ['builds', new RegExp(`^${N} builds a (road|ship|settlement|city)( \\(Road Building\\))?\\.$`), ['x', 'x', 'x']],
  ['buysDev', new RegExp(`^${N} buys a development card\\.$`), ['x']],
  ['captures', new RegExp(`^${N} captures their corsair stronghold!$`), ['x']],
  ['counters', new RegExp(`^${N} counters: (.+) for (.+)\\.$`), ['x', 'hand', 'hand']],
  ['discards', new RegExp(`^${N} discards (\\d+) cards\\.$`), ['x', 'x']],
  ['discoversGold', new RegExp(`^${N} discovers a gold field and picks 1 resource\\.$`), ['x']],
  ['discoversTakes', new RegExp(`^${N} discovers (\\w+)(?: \\((\\d+)\\))? and takes (.+)\\.$`), ['x', 'terrain', 'x', 'x']],
  ['discovers', new RegExp(`^${N} discovers (\\w+)\\.$`), ['x', 'terrain']],
  ['vpToken', new RegExp(`^${N} finds a VP token \\(\\+1 VP\\)\\.$`), ['x']],
  ['findsDev', new RegExp(`^${N} finds a development card\\.$`), ['x']],
  ['findsHarbor', new RegExp(`^${N} finds a (3:1|2:1 \\w+) harbor\\.$`), ['x', 'harbor']],
  ['holdsOff', new RegExp(`^${N} holds off the pirates\\.$`), ['x']],
  ['movesShip', new RegExp(`^${N} moves a ship\\.$`), ['x']],
  ['moves', new RegExp(`^${N} moves the (robber|pirate)\\.$`), ['x', 'x']],
  ['opensTrade', new RegExp(`^${N} opens trade with a village and takes 1 cloth\\.$`), ['x']],
  ['offers', new RegExp(`^${N} offers (.+) for (.+)\\.$`), ['x', 'hand', 'hand']],
  ['placesHarbor', new RegExp(`^${N} places a (3:1|2:1 \\w+) harbor\\.$`), ['x', 'harbor']],
  ['places', new RegExp(`^${N} places a (road|ship|settlement)\\.$`), ['x', 'x']],
  ['monopoly', new RegExp(`^${N} plays Monopoly on (\\w+) and collects (\\d+)\\.$`), ['x', 'res', 'x']],
  ['playsRoadBuilding', new RegExp(`^${N} plays Road Building\\.$`), ['x']],
  ['yearOfPlenty', new RegExp(`^${N} plays Year of Plenty and takes (.+)\\.$`), ['x', 'hand']],
  ['knightWarship', new RegExp(`^${N} plays a Knight: a ship becomes a warship\\.$`), ['x']],
  ['knight', new RegExp(`^${N} plays a Knight\\.$`), ['x']],
  ['openSea', new RegExp(`^${N} reveals open sea\\.$`), ['x']],
  ['newIsland', new RegExp(`^${N} settles a new island: \\+(\\d+) VP\\.$`), ['x', 'x']],
  ['startsWonder', new RegExp(`^${N} starts the (.+)\\.$`), ['x', 'wonder']],
  ['bankTrade', new RegExp(`^${N} trades (.+) with the bank for (.+)\\.$`), ['x', 'x', 'x']],
  ['trade', new RegExp(`^${N} and ${N} trade: (.+) for (.+)\\.$`), ['x', 'x', 'hand', 'hand']],
  ['stealCloth', new RegExp(`^${N} steals 1 cloth from ${N}\\.$`), ['x', 'x']],
  ['stealCard', new RegExp(`^${N} steals a card from ${N}\\.$`), ['x', 'x']],
  ['stealsFromYou', new RegExp(`^${N} steals (.+) from you\\.$`), ['x', 'x']],
  ['turn', new RegExp(`^${N}'s turn\\.$`), ['x']],
];

/** Why someone won, from the end of the English line. */
function winReason(why: string): [string, string] {
  const vp = why.match(/(\d+) VP/)?.[1] ?? '';
  if (why.includes('stronghold')) return ['fortress', vp];
  if (why.includes('completing a wonder')) return ['wonder', ''];
  if (why.includes('highest wonder')) return ['wonderVp', vp];
  if (why.includes('villages')) return ['villages', ''];
  if (vp) return ['vp', vp];
  return ['', ''];
}

/** One game-log line in the reader's language, with resource and dice tokens left in. */
export function translateLog(text: string, t: Dict, en: Dict): string {
  const s = tokenize(text);
  const win = s.match(/^🏆 (.+?) wins(.*)!$/);
  if (win) return `🏆 ${t.log.win(win[1], ...winReason(win[2]))}`;
  for (const [id, re, kinds] of LOG) {
    const m = s.match(re);
    if (!m) continue;
    const args = kinds.map((k, i) => convert(k, m[i + 1], t, en));
    return (t.log[id] as (...a: string[]) => string)(...args);
  }
  return s;
}

type ErrId = { [K in keyof Dict['errors']]: Dict['errors'][K] extends string ? K : never }[keyof Dict['errors']];
type ErrFn = Exclude<keyof Dict['errors'], ErrId>;

/** Fixed messages: the English text is the key. */
const FIXED = (en: Dict) => new Map(Object.entries(en.errors).filter(([, v]) => typeof v === 'string').map(([k, v]) => [v as string, k as ErrId]));
let fixed: Map<string, ErrId> | null = null;

const ERR: Rule<ErrFn>[] = [
  ['badSpot', /^Illegal (\w+) spot$/, ['x']],
  ['playerNoCards', /^(.+) no longer has those cards$/, ['x']],
  ['bankNo', /^The bank has no (\w+)$/, ['res']],
  ['needRate', /^You need (.+)$/, ['x']],
  ['chooseExactly', /^Choose exactly (\d+)$/, ['x']],
  ['discardExactly', /^Discard exactly (\d+) cards$/, ['x']],
  ['noPieces', /^No (road|ship)s left$/, ['x']],
];

/** An error or notice from the game or the server, in the reader's language. */
export function translateMessage(msg: string, t: Dict, en: Dict): string {
  fixed ??= FIXED(en);
  const id = fixed.get(msg);
  if (id) return t.errors[id];
  if (/^Not allowed now \(\w+\)$/.test(msg)) return t.errors.notAllowed;
  const failed = msg.match(/^Request failed \((\d+)\)$/);
  if (failed) return t.toasts.requestFailed(+failed[1]);
  const s = tokenize(msg);
  for (const [eid, re, kinds] of ERR) {
    const m = s.match(re);
    if (!m) continue;
    const args = kinds.map((k, i) => convert(k, m[i + 1], t, en));
    return plain((t.errors[eid] as (...a: string[]) => string)(...args), t);
  }
  return msg;
}
