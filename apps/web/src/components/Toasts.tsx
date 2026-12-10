import { useStore } from '../store';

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
  if (!box) return null;
  return (
    <div className="modal-backdrop">
      <div className="modal card" role="alertdialog" aria-label="Confirm">
        <p>{box.text}</p>
        <div className="row gap">
          <button className="primary" autoFocus onClick={() => box.resolve(true)}>
            Yes
          </button>
          <button onClick={() => box.resolve(false)}>No</button>
        </div>
      </div>
    </div>
  );
}
