import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ConnectCheck, Remote, SheetConfig, SheetSync } from '../lib/sheet';
import type { Confirm } from './ConfirmSheet';

export type Choice = Extract<ConnectCheck, { kind: 'choice' }>;

/**
 * The connect form shared by "Your Google Sheet" and the setup guide: link + key, check the Sheet, choose a copy when
 * both sides have data (KakiBudget's `syncDialog`). `onConnected` runs once the connection is saved.
 */
export function useConnect(o: { open: boolean; sync: SheetSync; blocked: boolean; ask: (c: Confirm) => void; onConnected: () => void }) {
  const { open, sync, blocked, ask, onConnected } = o;
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const attempt = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    attempt.current++; // closing (or opening) cancels any connection check still on its way
    if (!open) return;
    setUrl(sync.connection?.url ?? '');
    setKey(sync.connection?.key ?? '');
    setMsg('');
    setChoice(null);
    setBusy(false);
  }, [open, sync]);

  const edited = () => { attempt.current++; setChoice(null); setBusy(false); };

  const finish = (conf: SheetConfig, keep: 'sheet' | 'browser', remote?: Remote) => {
    const problem = sync.finishConnect(conf, keep, remote);
    if (problem) { setMsg(problem); return; }
    setChoice(null);
    onConnected();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (blocked || busy) return;
    const mine = ++attempt.current;
    setMsg('Checking your connection...');
    setBusy(true);
    setChoice(null);
    const check = await sync.inspect({ url, key });
    if (mine !== attempt.current || !openRef.current) return;
    setBusy(false);
    if (check.kind === 'error') setMsg(check.message);
    else if (check.kind === 'choice') { setMsg(''); setChoice(check); }
    else finish(check.conf, check.keep, check.remote);
  };

  const useSheet = () => {
    if (!choice) return;
    const c = choice;
    ask({
      title: 'Use the Sheet copy?',
      message: "This replaces this browser's expenses and funds with the Google Sheet copy.",
      accept: 'Use Sheet data',
      onAccept: () => finish(c.conf, 'sheet', c.remote),
    });
  };
  const useDevice = () => {
    if (!choice) return;
    const c = choice;
    ask({
      title: 'Use this browser copy?',
      message: 'This replaces all expenses and funds in your Google Sheet with the copy on this device.',
      accept: 'Replace Sheet data',
      onAccept: () => finish(c.conf, 'browser'),
    });
  };

  return {
    url, key, msg, busy, choice,
    setUrl: (v: string) => { setUrl(v); edited(); },
    setKey: (v: string) => { setKey(v); edited(); },
    setMsg, submit, useSheet, useDevice,
  };
}
