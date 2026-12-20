import { PanelSheet } from '../../components/PanelSheet';
import { MoreView } from './MoreView';
import { UpdateCheck } from '../../components/UpdateCheck';

type MoreProps = Parameters<typeof MoreView>[0];

type Props = MoreProps & {
  open: boolean;
  onClose: () => void;
};

/**
 * Settings, opened from the gear in the header. Rows that open another sheet (or a page, or a confirmation)
 * close this one first so the next sheet is not left underneath it. Switches keep it open. The two file
 * pickers close it only after a file was chosen, so their hidden inputs stay mounted while the picker is up.
 */
export function SettingsSheet({ open, onClose, ...p }: Props) {
  const then = (fn: () => void) => () => { onClose(); fn(); };
  const afterFile = (fn: (f: File) => void) => (f: File) => { fn(f); onClose(); };
  return (
    <PanelSheet open={open} onClose={onClose} label="Settings">
      <section className="card panel b-settings">
        <div className="panel-head"><h3>Settings</h3></div>
        <MoreView
          {...p}
          onInsights={then(p.onInsights)}
          onSync={then(p.onSync)}
          onPay={then(p.onPay)}
          onPlan={then(p.onPlan)}
          onCategories={then(p.onCategories)}
          onSample={then(p.onSample)}
          onBackup={then(p.onBackup)}
          onCsv={then(p.onCsv)}
          onSendQr={then(p.onSendQr)}
          onReset={then(p.onReset)}
          onImport={afterFile(p.onImport)}
          onImportQr={afterFile(p.onImportQr)}
        />
        <UpdateCheck className="b-build" />
      </section>
    </PanelSheet>
  );
}
