import { useState } from 'react';
import { applyUpdate, buildLabel, currentBuild, fetchRemoteVersion, type RemoteVersion } from '../lib/update';
import { isTauri } from '../lib/reminders';

type State = { kind: 'idle' } | { kind: 'checking' } | { kind: 'latest' } | { kind: 'offline' } | { kind: 'ready'; next: RemoteVersion } | { kind: 'updating' };

/**
 * The foot of Settings: which build this phone runs, and a button that asks the server for a newer one right now, so
 * nobody has to wait for the background check (lib/update). When there is one, the same button loads it.
 * The desktop app ships its files inside the app, so it only shows the build there.
 */
export function UpdateCheck({ className }: { className: string }) {
  const [state, setState] = useState<State>({ kind: 'idle' });

  const check = async () => {
    setState({ kind: 'checking' });
    const v = await fetchRemoteVersion();
    if (!v) setState({ kind: 'offline' });
    else if (v.build !== currentBuild) setState({ kind: 'ready', next: v });
    else setState({ kind: 'latest' });
  };

  const note = state.kind === 'latest' ? "You're on the latest version."
    : state.kind === 'offline' ? "Couldn't reach KakiHome. Check your connection and try again."
      : state.kind === 'ready' ? `KakiHome ${state.next.version} is ready. Your data stays as it is.`
        : null;

  return (
    <div className={`upd ${className}`}>
      <p className="upd-build">{buildLabel}</p>
      {!isTauri && (
        <>
          {state.kind === 'ready' || state.kind === 'updating' ? (
            <button type="button" className="upd-btn upd-go" disabled={state.kind === 'updating'}
              onClick={() => { setState({ kind: 'updating' }); void applyUpdate(); }}>
              {state.kind === 'updating' ? 'Updating…' : 'Update now'}
            </button>
          ) : (
            <button type="button" className="upd-btn" disabled={state.kind === 'checking'} onClick={() => void check()}>
              {state.kind === 'checking' ? 'Checking…' : 'Check for updates'}
            </button>
          )}
          <p className="upd-note" role="status" aria-live="polite">{note}</p>
        </>
      )}
    </div>
  );
}
