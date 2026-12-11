// The site around the games: Nastolki.uz, a home for board games played online.
import { MODES } from '@hex/engine';

export const BRAND = {
  name: 'Nastolki.uz',
  tagline: 'Board games online with friends',
};

/** Where the settling game lives on the site. */
export const HEX_PATH = '/hex-settlers';

export interface GameInfo {
  id: string;
  name: string;
  blurb: string;
  facts: string[];
  path: string;
  rules: string;
}

/** The games on the front page, in shelf order. */
export const GAMES: GameInfo[] = [
  {
    id: 'hex-settlers',
    name: 'Hex Settlers',
    blurb: 'Settle an island, trade resources and race to build the biggest colony. Real-time with friends, or alone against bots.',
    facts: ['3–4 players', 'Friends or bots', `${MODES.length} maps and scenarios`],
    path: HEX_PATH,
    rules: `${HEX_PATH}/rules`,
  },
];
