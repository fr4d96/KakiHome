import { useRef, type ReactNode } from 'react';

type Props = {
  onInsights: () => void;
  /** Sub-text for the Sheet row ("Synced with Sheets", "Optional. Keep your devices in step."). */
  syncLabel: string;
  /** Colour of the sync dot: ok, warn, busy, local, idle or demo (the b-sync-dot classes). */
  syncKind: string;
  onSync: () => void;
  qrCount: number;
  onPay: () => void;
  onPlan: () => void;
  onCategories: () => void;
  /** Animations are running (neither the device nor the app asks for less). */
  motionOn: boolean;
  motionLabel: string;
  /** The device's reduce-motion setting is on: the switch is locked off. */
  motionLocked: boolean;
  onMotion: () => void;
  sample: boolean;
  onSample: () => void;
  onBackup: () => void;
  onImport: (file: File) => void;
  onCsv: () => void;
  onSendQr: () => void;
  onImportQr: (file: File) => void;
  onReset: () => void;
};

/** One settings row: icon, title, and an optional short value or control on the right. One line, no sub-text. */
function Row({ icon, tint, title, value, onClick, end, pressed, disabled }: { icon: string; tint: string; title: string; value?: string; onClick: () => void; end?: ReactNode; pressed?: boolean; disabled?: boolean }) {
  return (
    <li>
      <button className="b-set-row b-tap" onClick={onClick} aria-pressed={pressed} disabled={disabled}>
        <span className="b-set-icon" style={{ background: tint }} aria-hidden="true">{icon}</span>
        <span className="b-set-title">{title}</span>
        {value && <span className="b-set-value">{value}</span>}
        {end ?? <span className="b-chev" aria-hidden="true">›</span>}
      </button>
    </li>
  );
}

/** A row whose actions sit on the right as small buttons (Download | Import), instead of two rows. */
function PairRow({ icon, tint, title, actions }: { icon: string; tint: string; title: string; actions: { label: string; onClick: () => void }[] }) {
  return (
    <li className="b-set-row b-set-pair">
      <span className="b-set-icon" style={{ background: tint }} aria-hidden="true">{icon}</span>
      <span className="b-set-title">{title}</span>
      <span className="b-set-actions">
        {actions.map((a) => (
          <button key={a.label} type="button" className="b-set-chip b-tap" onClick={a.onClick} aria-label={`${a.label}: ${title}`}>{a.label}</button>
        ))}
      </span>
    </li>
  );
}

const GREEN = '#dff0e8';
const BLUE = '#e1eefb';
const SUN = '#fdf0cf';
const PINK = '#fbe3ea';

/**
 * KakiBudget's settings (shown in the Settings sheet), grouped like iPhone Settings: Google Sheet, Budget, App, Your data.
 * One line per row; paired actions (backup, QR file) share a row.
 */
export function MoreView(p: Props) {
  const backup = useRef<HTMLInputElement>(null);
  const qrFile = useRef<HTMLInputElement>(null);
  const pick = (fn: (f: File) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) fn(f);
  };
  return (
    <div className="b-more-page b-set">
      <ul className="b-set-group">
        <li>
          <button className="b-set-row b-set-sync b-tap" onClick={p.onSync}>
            <span className="b-set-icon" style={{ background: BLUE }} aria-hidden="true">☁️</span>
            <span className="b-set-title">
              Google Sheet
              <small><span className={`b-sync-dot ${p.syncKind}`} aria-hidden="true" />{p.syncLabel}</small>
            </span>
            <span className="b-chev" aria-hidden="true">›</span>
          </button>
        </li>
      </ul>

      <p className="b-set-head">Budget</p>
      <ul className="b-set-group">
        <Row icon="🎯" tint={SUN} title="Monthly plan" onClick={p.onPlan} />
        <Row icon="🏷️" tint={BLUE} title="Categories" onClick={p.onCategories} />
        <Row icon="▦" tint={PINK} title="Payment QR codes" value={p.qrCount ? String(p.qrCount) : undefined} onClick={p.onPay} />
        <Row icon="📊" tint={GREEN} title="Spending insights" onClick={p.onInsights} />
      </ul>

      <p className="b-set-head">App</p>
      <ul className="b-set-group">
        <Row
          icon="✨" tint={SUN} title="Animations" value={p.motionLocked ? 'Off on this phone' : undefined}
          onClick={p.onMotion} pressed={p.motionOn} disabled={p.motionLocked}
          end={<span className={`b-switch${p.motionOn ? ' on' : ''}`} aria-hidden="true"><i /></span>}
        />
        <Row icon="🧪" tint={GREEN} title={p.sample ? 'Back to my tracker' : 'Try sample data'} onClick={p.onSample} />
      </ul>

      <p className="b-set-head">Your data</p>
      <ul className="b-set-group">
        <PairRow icon="💾" tint={GREEN} title="Backup" actions={[{ label: 'Save', onClick: p.onBackup }, { label: 'Import', onClick: () => backup.current?.click() }]} />
        <PairRow icon="📄" tint={BLUE} title="Spreadsheet (CSV)" actions={[{ label: 'Export', onClick: p.onCsv }]} />
        <PairRow icon="▦" tint={PINK} title="QR code file" actions={[{ label: 'Send', onClick: p.onSendQr }, { label: 'Import', onClick: () => qrFile.current?.click() }]} />
      </ul>
      <input ref={backup} type="file" accept=".json,application/json" hidden onChange={pick(p.onImport)} />
      <input ref={qrFile} type="file" accept=".json,application/json" hidden onChange={pick(p.onImportQr)} />
      <p className="b-set-foot">🛡 No account, no trackers. Your data stays on this phone and in your own Google Sheet.</p>

      <ul className="b-set-group">
        <li><button className="b-set-row b-set-danger b-tap" onClick={p.onReset}>Reset tracker data</button></li>
      </ul>
    </div>
  );
}
