import { MODES, type Mode } from '@hex/engine';
import { useT } from '../i18n';

const cover = (mode: Mode) => mode === 'base' ? '/settlers.webp' : `/modes/${mode}.webp`;

export function ModePicker({ mode, onChange, compact }: {
  mode: Mode;
  onChange?: (mode: Mode) => void;
  compact?: boolean;
}) {
  const t = useT();
  const current = t.modes[mode];
  const index = MODES.findIndex(m => m.id === mode);
  const target = MODES[index].vpTarget;
  const previous = MODES[(index + MODES.length - 1) % MODES.length].id;
  const next = MODES[(index + 1) % MODES.length].id;
  function step(id: Mode, button: HTMLButtonElement) {
    onChange?.(id);
    button.closest('.mode-picker')?.querySelector(`[data-mode="${id}"]`)?.scrollIntoView({block: 'nearest', inline: 'center'});
  }
  return (
    <section className={compact ? 'mode-picker compact' : 'mode-picker'} aria-label={t.home.mode}>
      <div className="mode-feature" aria-live="polite">
        <img src={cover(mode)} alt="" />
        <div>
          <span className="mode-target">{target} {t.common.vp}</span>
          <h2>{current.name}</h2>
          <p>{current.description}</p>
        </div>
      </div>
      {onChange && <>
        <div className="mode-heading">
          <h3>{t.home.mode}</h3>
          <div className="mode-paging">
            <button aria-label={t.modes[previous].name} onClick={e => step(previous, e.currentTarget)}>‹</button>
            {index + 1} / {MODES.length}
            <button aria-label={t.modes[next].name} onClick={e => step(next, e.currentTarget)}>›</button>
          </div>
        </div>
        <div className="mode-grid">
          {MODES.map(({ id }) => (
            <button key={id} data-mode={id} aria-label={t.modes[id].name} aria-pressed={id === mode}
              title={t.modes[id].description} onClick={() => onChange(id)}>
              <img src={cover(id)} alt="" />
              <span>{t.modes[id].name}</span>
            </button>
          ))}
        </div>
      </>}
    </section>
  );
}
