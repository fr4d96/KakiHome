import { useEffect, useRef, useState } from 'react';
import { useSheetDrag } from '../lib/useSheetDrag';
import { GULP_SIZES, inUnit, unitLabel, type Settings, type Unit } from '../lib/store';
import { applyBackup, exportBackup, readBackup } from '../lib/backup';
import { isIOS, isStandalone, isTauri, sendTest } from '../lib/reminders';
import { PET_NAME_MAX, cleanPetName, petInfo, petName } from '../lib/pets';
import { PetPicker } from './PetPicker';
import { playSfx } from '../lib/sound';
import { buildLabel } from '../lib/update';
import { SheetTop } from './SheetTop';

type Props = {
  open: boolean;
  settings: Settings;
  onClose: () => void;
  onChange: (patch: Partial<Settings>) => void;
  onToggleRemind: (on: boolean) => Promise<string | null>;
  onReset: () => void;
  onReplayWalkthrough?: () => void;
};

/** Number input that lets you clear and retype; clamps and commits on blur/Enter. */
function NumberDraft({ value, min, max, step, onCommit }: { value: number; min: number; max: number; step: number; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Math.round(Number(draft));
    const v = draft.trim() === '' || !Number.isFinite(n) ? value : Math.max(min, Math.min(max, n));
    setDraft(null);
    if (v !== value) onCommit(v);
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={`Quick size, ${min} to ${max}`}
      data-step={step}
      value={draft ?? String(value)}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

export function SettingsSheet({ open, settings, onClose, onChange, onToggleRemind, onReset, onReplayWalkthrough }: Props) {
  const sheetRef = useRef<HTMLDivElement>(null);
  // Edits go to a local draft; Save applies them in one onChange. Reminders, reset, walkthrough and backups stay immediate.
  const [draft, setDraft] = useState<Settings>(settings);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (open) {
      setDraft(settings);
      setSaved(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the sheet opens
  }, [open]);
  const set = (patch: Partial<Settings>) => {
    setSaved(false);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const patch: Partial<Settings> = {};
  for (const k of Object.keys(draft) as (keyof Settings)[]) {
    if (k === 'remind') continue; // toggled immediately, never drafted
    const v = k === 'petName' ? cleanPetName(draft.petName) : draft[k];
    if (JSON.stringify(v) !== JSON.stringify(settings[k])) (patch as Record<string, unknown>)[k] = v;
  }
  const dirty = Object.keys(patch).length > 0;
  const requestClose = () => {
    if (dirty && !window.confirm('Discard your unsaved changes?')) return;
    onClose();
  };
  const save = () => {
    if (!dirty) return;
    onChange(patch);
    setSaved(true);
    playSfx('tap');
    setTimeout(onClose, 700);
  };
  useSheetDrag(sheetRef, open, requestClose);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needsInstall = !isTauri && isIOS() && !isStandalone();

  const fileRef = useRef<HTMLInputElement>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  const doExport = async () => {
    const r = await exportBackup();
    setBackupMsg(r === 'cancelled' ? null : 'Backup saved 💾 Keep it somewhere safe!');
  };

  const doImport = async (file: File | undefined) => {
    if (!file) return;
    setBackupMsg(null);
    try {
      const b = await readBackup(file);
      const when = b.exportedAt ? b.exportedAt.toLocaleDateString(undefined, { dateStyle: 'medium' }) : 'an unknown date';
      if (!confirm(`Replace your current history with this backup from ${when}? This can't be undone.`)) return;
      applyBackup(b, settings);
      setBackupMsg(`Welcome back! ${petName(settings)} remembers everything 💙`);
    } catch (e) {
      setBackupMsg((e as Error).message);
      playSfx('error');
    }
  };

  const gulps = draft.unit === 'gulps';
  const goalShown = inUnit(draft.goal, draft);
  const clampGoal = (ml: number) => Math.max(500, Math.min(6000, ml));
  // In gulps mode step 5 gulps at a time and snap to whole sips.
  const stepGoal = (dir: 1 | -1) =>
    set({
      goal: gulps
        ? clampGoal((Math.round(draft.goal / draft.gulpMl) + dir * 5) * draft.gulpMl)
        : clampGoal(draft.goal + dir * 100),
    });

  const toggle = async () => {
    setBusy(true);
    setMsg(await onToggleRemind(!settings.remind));
    setBusy(false);
  };

  const test = async () => {
    const ok = await sendTest(settings);
    setMsg(ok ? 'Test sent — check your notifications.' : 'Could not reach the server.');
  };

  return (
    <div className={`sheet-wrap ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="sheet-backdrop" onClick={requestClose} />
      <div className="sheet settings-sheet" ref={sheetRef} role="dialog" aria-label="Settings">
        <SheetTop onClose={requestClose} />
        <h2>Settings</h2>

        <section className="set-group">
          <h3 className="set-title">Your pet</h3>
          <PetPicker value={draft.pet} onChange={(pet) => set({ pet })} />
          <div className="set-card">
            <div className="row">
              <label htmlFor="pet-name">Name</label>
              <input
                id="pet-name"
                className="name-input"
                type="text"
                autoComplete="off"
                autoCapitalize="words"
                enterKeyHint="done"
                maxLength={PET_NAME_MAX}
                placeholder={petInfo(draft.pet).name}
                value={draft.petName}
                onChange={(e) => set({ petName: e.target.value.slice(0, PET_NAME_MAX) })}
                onBlur={(e) => {
                  const v = cleanPetName(e.target.value);
                  if (v !== draft.petName) set({ petName: v });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
              />
            </div>
          </div>
        </section>

        <section className="set-group">
          <h3 className="set-title">Drinking</h3>
          <div className="set-card">
            <div className="row">
              <label>Measure in</label>
              <div className="seg" role="radiogroup" aria-label="Measure in">
                {(['ml', 'gulps'] as Unit[]).map((u) => (
                  <button key={u} role="radio" aria-checked={draft.unit === u} className={draft.unit === u ? 'on' : ''} onClick={() => set({ unit: u })}>
                    {u === 'ml' ? 'ml' : 'Sips'}
                  </button>
                ))}
              </div>
            </div>
            {gulps && (
              <div className="row">
                <label>Sip size</label>
                <select value={draft.gulpMl} onChange={(e) => set({ gulpMl: Number(e.target.value) })}>
                  {GULP_SIZES.map((g) => (
                    <option key={g.ml} value={g.ml}>
                      {g.label} (~{g.ml} ml)
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="row">
              <label>
                Daily goal
                {gulps && <small>≈ {draft.goal.toLocaleString()} ml</small>}
              </label>
              <div className="stepper">
                <button onClick={() => stepGoal(-1)} aria-label="Decrease goal">−</button>
                <strong>
                  {goalShown.toLocaleString()} {unitLabel(goalShown, draft)}
                </strong>
                <button onClick={() => stepGoal(1)} aria-label="Increase goal">+</button>
              </div>
            </div>
            <div className="row">
              <label>
                Quick-add
                <small>in {gulps ? 'sips' : 'ml'}</small>
              </label>
              <div className="cups-edit">
                {gulps
                  ? draft.gulpCups.map((c, i) => (
                      <NumberDraft
                        key={i}
                        value={c}
                        min={1}
                        max={50}
                        step={1}
                        onCommit={(n) => {
                          const gulpCups = [...draft.gulpCups];
                          gulpCups[i] = n;
                          set({ gulpCups });
                        }}
                      />
                    ))
                  : draft.cups.map((c, i) => (
                      <NumberDraft
                        key={i}
                        value={c}
                        min={50}
                        max={1500}
                        step={50}
                        onCommit={(n) => {
                          const cups = [...draft.cups];
                          cups[i] = n;
                          set({ cups });
                        }}
                      />
                    ))}
              </div>
            </div>
          </div>
          {gulps && <p className="set-foot">Not sure how much you drink? Just count your sips. One sip from a glass is roughly {draft.gulpMl} ml.</p>}
        </section>

        <section className="set-group">
          <h3 className="set-title">Reminders</h3>
          <div className="set-card">
            <div className="row">
              <label>Remind me to drink</label>
              <button className={`switch ${settings.remind ? 'on' : ''}`} onClick={toggle} disabled={busy} aria-pressed={settings.remind} aria-label="Reminders">
                <span />
              </button>
            </div>
            {settings.remind && (
              <>
                <div className="row">
                  <label>From</label>
                  <input type="time" value={draft.start} onChange={(e) => set({ start: e.target.value })} />
                </div>
                <div className="row">
                  <label>Until</label>
                  <input type="time" value={draft.end} onChange={(e) => set({ end: e.target.value })} />
                </div>
                <div className="row">
                  <label>Every</label>
                  <select value={draft.interval} onChange={(e) => set({ interval: Number(e.target.value) })}>
                    {[30, 45, 60, 90, 120, 180].map((m) => (
                      <option key={m} value={m}>
                        {m < 60 ? `${m} min` : `${m / 60} hr${m > 60 ? 's' : ''}`}
                      </option>
                    ))}
                  </select>
                </div>
                <button className="row row-btn" onClick={test}>
                  Send a test notification
                </button>
              </>
            )}
          </div>
          {needsInstall && (
            <p className="set-foot">
              📲 On iPhone, reminders only work after you install KakiHome: tap <b>Share</b> → <b>Add to Home Screen</b>, then open it from your Home Screen.
            </p>
          )}
          {msg && <p className="set-foot">{msg}</p>}
        </section>

        <section className="set-group">
          <h3 className="set-title">Sound</h3>
          <div className="set-card">
            <div className="row">
              <label>Sound effects</label>
              <button className={`switch ${draft.sfxEnabled ? 'on' : ''}`} onClick={() => set({ sfxEnabled: !draft.sfxEnabled })} aria-pressed={draft.sfxEnabled} aria-label="Sound effects">
                <span />
              </button>
            </div>
            <div className="row">
              <label>Background music</label>
              <button className={`switch ${draft.musicEnabled ? 'on' : ''}`} onClick={() => set({ musicEnabled: !draft.musicEnabled })} aria-pressed={draft.musicEnabled} aria-label="Background music">
                <span />
              </button>
            </div>
          </div>
        </section>

        <section className="set-group">
          <h3 className="set-title">Backup &amp; data</h3>
          <div className="set-card">
            <button className="row row-btn" onClick={doExport}>Export backup</button>
            <button className="row row-btn" onClick={() => fileRef.current?.click()}>Import backup</button>
            {onReplayWalkthrough && (
              <button className="row row-btn" onClick={onReplayWalkthrough}>
                Replay walkthrough
              </button>
            )}
            <button
              className="row row-btn row-danger"
              onClick={() => {
                if (confirm('Erase all your water history? Your coins and shop items go with it.')) onReset();
              }}
            >
              Reset history
            </button>
          </div>
          <p className="set-foot">{backupMsg ?? 'Your history lives only on this device. Save a backup to move it or keep it safe.'}</p>
        </section>

        <p className="set-foot app-build">{buildLabel}</p>

        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            doImport(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <div className="sheet-footer">
          <button className="primary" onClick={save} disabled={!dirty && !saved}>
            {saved ? 'Saved ✓' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
