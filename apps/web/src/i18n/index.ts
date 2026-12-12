// Translations: useT() in components, tNow() elsewhere. Every language fills in the shape of en.
import { useStore } from '../store';
import { en, type Dict } from './en';
import { uz } from './uz';
import { ru } from './ru';
import type { Lang } from './lang';
import { translateLog, translateMessage } from './messages';

export type { Dict } from './en';
export { LANGS, type Lang } from './lang';
export { plain, TOKEN_RE } from './messages';

export const DICTS: Record<Lang, Dict> = { uz, ru, en };

/** The texts in the reader's language; the component updates when the language changes. */
export function useT(): Dict {
  return DICTS[useStore((s) => s.lang)];
}

/** The texts in the current language, for code outside components. */
export function tNow(): Dict {
  return DICTS[useStore.getState().lang];
}

export const logLine = (text: string, t: Dict) => translateLog(text, t, en);
export const message = (text: string, t: Dict = tNow()) => translateMessage(text, t, en);
