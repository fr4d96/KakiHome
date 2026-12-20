import { useRef, type ReactNode } from 'react';
import { useSheetDrag } from '../lib/useSheetDrag';
import { SheetTop } from './SheetTop';

type Props = { open: boolean; onClose: () => void; label: string; children: ReactNode };

/** A bottom sheet that holds one of the game panels (quests, map, log) opened from the top button row. */
export function PanelSheet({ open, onClose, label, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useSheetDrag(ref, open, onClose);
  return (
    <div className={`sheet-wrap ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet panel-sheet" ref={ref} role="dialog" aria-label={label}>
        <SheetTop onClose={onClose} />
        {children}
      </div>
    </div>
  );
}
