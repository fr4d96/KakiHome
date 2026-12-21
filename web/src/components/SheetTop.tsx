/**
 * The top of every bottom sheet: the drag handle in the middle and an X that closes it on the right. The row stays put
 * while a long sheet scrolls, so the X is always there. Dragging down and tapping outside still close the sheet too.
 */
export function SheetTop({ onClose, label = 'Close' }: { onClose: () => void; label?: string }) {
  return (
    <div className="sheet-top">
      <div className="sheet-handle" />
      <button type="button" className="sheet-close" aria-label={label} onClick={onClose}>
        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}
