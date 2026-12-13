import { useRef, type ReactNode } from 'react';
import { qrSettingLabel } from '../lib/qr';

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

function Row({ icon, bg, color, title, sub, onClick, end, pressed, disabled }: { icon: string; bg: string; color: string; title: string; sub: string; onClick: () => void; end?: ReactNode; pressed?: boolean; disabled?: boolean }) {
  return (
    <li>
      <button className="b-row b-tap" onClick={onClick} aria-pressed={pressed} disabled={disabled}>
        <span className="b-icon" style={{ background: bg, color }} aria-hidden="true">{icon}</span>
        <span className="b-row-main">
          <b>{title}</b>
          <small>{sub}</small>
        </span>
        {end ?? <span className="b-chev" aria-hidden="true">›</span>}
      </button>
    </li>
  );
}

const GREEN = ['#eaf1ed', '#0f6e56'] as const;
const BLUE = ['#e4f4ff', '#1d6fa5'] as const;
const SUN = ['#fff4d6', '#8a5a00'] as const;
const PINK = ['#fde8ee', '#b03a5b'] as const;

/** KakiBudget's settings list (shown in the Settings sheet): the same rows as app.js, minus the accent colour and test notifications. */
export function MoreView(p: Props) {
  const backup = useRef<HTMLInputElement>(null);
  const qrFile = useRef<HTMLInputElement>(null);
  const pick = (fn: (f: File) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) fn(f);
  };
  return (
    <div className="b-more-page">
      <section className="b-card">
        <ul className="b-list">
          <Row
            icon="☁️" bg={BLUE[0]} color={BLUE[1]} title="Google Sheets" sub={p.syncLabel} onClick={p.onSync}
            end={<><span className={`b-sync-dot ${p.syncKind}`} aria-hidden="true" /><span className="b-chev" aria-hidden="true">›</span></>}
          />
        </ul>
      </section>

      <section className="b-card">
        <p className="b-eyebrow">THE BIGGER PICTURE</p>
        <ul className="b-list">
          <Row icon="📊" bg={GREEN[0]} color={GREEN[1]} title="Spending insights" sub="Yearly totals, averages & all-time trends" onClick={p.onInsights} />
          <Row icon="▦" bg={PINK[0]} color={PINK[1]} title="Payment QR codes" sub={qrSettingLabel(p.qrCount)} onClick={p.onPay} />
          <Row icon="🎯" bg={SUN[0]} color={SUN[1]} title="Set a monthly plan" sub="A spending limit that feels right for you" onClick={p.onPlan} />
          <Row icon="🏷️" bg={BLUE[0]} color={BLUE[1]} title="Categories" sub="Add or remove the categories you can pick" onClick={p.onCategories} />
          <Row
            icon="✨" bg={SUN[0]} color={SUN[1]} title="App animations" sub={p.motionLabel} onClick={p.onMotion} pressed={p.motionOn} disabled={p.motionLocked}
            end={<span className={`b-switch${p.motionOn ? ' on' : ''}`} aria-hidden="true"><i /></span>}
          />
          <Row icon="🧪" bg={GREEN[0]} color={GREEN[1]} title={p.sample ? 'Back to my tracker' : 'Explore sample data'} sub="A safe playground, separate from your data" onClick={p.onSample} />
        </ul>
      </section>

      <section className="b-card">
        <p className="b-eyebrow">YOUR DATA, YOUR WAY</p>
        <ul className="b-list">
          <Row icon="⬇" bg={GREEN[0]} color={GREEN[1]} title="Download a backup" sub="Expenses, funds & budget settings as JSON" onClick={p.onBackup} />
          <Row icon="⬆" bg={GREEN[0]} color={GREEN[1]} title="Import a backup" sub="Bring your existing KakiBudget data along" onClick={() => backup.current?.click()} />
          <Row icon="📄" bg={BLUE[0]} color={BLUE[1]} title="Export a spreadsheet" sub="All your expenses, in a simple CSV file" onClick={p.onCsv} />
          <Row icon="📤" bg={PINK[0]} color={PINK[1]} title="Send QR codes to another phone" sub="Download your payment QR codes as one file" onClick={p.onSendQr} />
          <Row icon="▦" bg={PINK[0]} color={PINK[1]} title="Import QR codes" sub="Add codes from a KakiBudget QR file" onClick={() => qrFile.current?.click()} />
        </ul>
        <input ref={backup} type="file" accept=".json,application/json" hidden onChange={pick(p.onImport)} />
        <input ref={qrFile} type="file" accept=".json,application/json" hidden onChange={pick(p.onImportQr)} />
      </section>

      <section className="b-card b-privacy">
        <span aria-hidden="true">🛡</span>
        <div>
          <b>Private by default. Always your data.</b>
          <p>No account. No trackers. Data stays in this browser unless you connect your own Google Sheet. Keep a backup before clearing browser data.</p>
        </div>
      </section>

      <button className="b-textbtn b-reset" onClick={p.onReset}>🗑 Reset tracker data</button>
    </div>
  );
}
