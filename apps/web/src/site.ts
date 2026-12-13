// The site around the games: Nastolki.uz, a home for board games played online.
import { MODES } from '@hex/engine';
import type { Dict } from './i18n';

export const BRAND = { name: 'Nastolki.uz' };

/** Where the settling game lives on the site. */
export const HEX_PATH = '/hex-settlers';

export interface GameInfo {
  id: string;
  cover: string;
  name: string;
  /** Card text in the reader's language. */
  text: (t: Dict) => { blurb: string; facts: string[] };
  path: string;
  rules: string;
}

/** The games on the front page, in shelf order. */
export const GAMES: GameInfo[] = [
  {
    id: 'hex-settlers',
    cover: '/settlers.webp',
    name: 'Hex Settlers',
    text: (t) => ({ blurb: t.portal.hexBlurb, facts: t.portal.hexFacts(MODES.length) }),
    path: HEX_PATH,
    rules: `${HEX_PATH}/rules`,
  },
];
