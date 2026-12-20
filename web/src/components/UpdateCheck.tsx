import { useState } from 'react';
import { applyUpdate, buildLabel, currentBuild, fetchRemoteVersion, type RemoteVersion } from '../lib/update';
import { isTauri } from '../lib/reminders';

type State = { kind: 'idle' } | { kind: 'checking' } | { kind: 'latest' } | { kind: 'offline' } | { kind: 'ready'; next: RemoteVersion } | { kind: 'updating' };

/**
 * The foot of Settings: which build this phone runs, and a button that asks the server for a newer one right now, so
 * nobody has to wait for the background check (lib/update). When there is one, the same button loads it.
 * The desktop app ships its files inside the app, so it only shows the build there.
 */
/** One line of screen measurements, so a screenshot of Settings shows how the phone sizes the app. */
function screenLine(): string {
  const probe = (css: string) => {
    const el = document.createElement('div');
    el.style.cssText = `position:fixed;left:0;width:0;visibility:hidden;pointer-events:none;box-sizing:content-box;${css}`;
    document.body.appendChild(el);
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    el.remove();
    return { r, cs };
  };
  const fixed = Math.round(probe('top:0;bottom:0').r.bottom);
  const vh = Math.round(probe('top:0;height:100vh').r.height);
  const ins = probe('top:0;height:0;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)').cs;
  const sat = parseFloat(ins.paddingTop), sab = parseFloat(ins.paddingBottom);
  const vv = window.visualViewport;
  const style = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-status-bar-style"]')?.content ?? '-';
  const sa = matchMedia('(display-mode: standalone)').matches ? 'app' : 'web';
  return `screen ${screen.width}x${screen.height} · win ${innerWidth}x${innerHeight} · vv ${vv ? Math.round(vv.height) : '-'} · doc ${document.documentElement.clientHeight} · fixed ${fixed} · vh ${vh} · insets ${sat}/${sab} · ${style} · ${sa}${document.documentElement.classList.contains('vp-cut') ? ' · cut' : ''}`;
}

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
      <p className="upd-diag">{screenLine()}</p>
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
