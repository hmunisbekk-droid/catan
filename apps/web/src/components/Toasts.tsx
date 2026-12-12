import { useStore } from '../store';
import { useT } from '../i18n';

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function ConfirmModal() {
  const box = useStore((s) => s.confirmBox);
  const t = useT();
  if (!box) return null;
  return (
    <div className="modal-backdrop">
      <div className="modal card" role="alertdialog" aria-label="Confirm">
        <p>{box.text}</p>
        <div className="row gap">
          <button className="primary" autoFocus onClick={() => box.resolve(true)}>
            {t.common.yes}
          </button>
          <button onClick={() => box.resolve(false)}>{t.common.no}</button>
        </div>
      </div>
    </div>
  );
}
