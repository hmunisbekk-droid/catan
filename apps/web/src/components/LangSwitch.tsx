import { LANGS } from '../i18n';
import { useT } from '../i18n';
import { useStore } from '../store';

/** UZ · RU · EN: switches the whole site at once and remembers the choice. */
export function LangSwitch({ className = '' }: { className?: string }) {
  const lang = useStore((s) => s.lang);
  const setLang = useStore((s) => s.setLang);
  const t = useT();
  return (
    <div className={`lang-switch ${className}`} role="group" aria-label={t.common.language}>
      {LANGS.map((l) => (
        <button key={l.id} lang={l.id} className={l.id === lang ? 'selected' : ''} aria-pressed={l.id === lang} title={l.label} onClick={() => setLang(l.id)}>
          {l.short}
        </button>
      ))}
    </div>
  );
}
