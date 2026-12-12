// The site's languages. Uzbek comes first: Nastolki.uz is made for Uzbekistan.
export type Lang = 'uz' | 'ru' | 'en';

export const LANGS: { id: Lang; label: string; short: string }[] = [
  { id: 'uz', label: 'Oʻzbekcha', short: 'UZ' },
  { id: 'ru', label: 'Русский', short: 'RU' },
  { id: 'en', label: 'English', short: 'EN' },
];

const KEY = 'nastolki-lang';
const isLang = (x: unknown): x is Lang => x === 'uz' || x === 'ru' || x === 'en';

/** The saved choice, else the first browser language we speak, else Uzbek. */
export function initialLang(): Lang {
  const saved = localStorage.getItem(KEY);
  if (isLang(saved)) return saved;
  for (const l of navigator.languages ?? [navigator.language]) {
    const base = l.toLowerCase().split('-')[0];
    if (isLang(base)) return base;
  }
  return 'uz';
}

export function saveLang(l: Lang) {
  localStorage.setItem(KEY, l);
  document.documentElement.lang = l;
}
