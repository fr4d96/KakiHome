/** Wording and small rules for the More page, kept as app.js has them (importJson, resetAll, motionToggle, #pay). */

export type ImportInfo = {
  fileName: string;
  entries: number;
  funds: number;
  /** Expenses plus funds already in the real tracker. */
  existing: number;
  /** A Google Sheet is connected. */
  connected: boolean;
  /** The file says it is sample data. */
  sampleFile: boolean;
};

export const IMPORT_TITLE = 'Bring your story along.';

/** The message in the "Import backup" confirmation. Names what will be replaced, here and in the Sheet. */
export function importMessage(i: ImportInfo): string {
  return `Import ${i.entries} expenses and ${i.funds} funds from "${i.fileName}"?`
    + (i.existing ? '\n\nThis replaces your real tracker data. Download a backup first to keep a copy.' : '\n\nThis will open your real tracker, not the sample playground.')
    + (i.connected ? '\n\nIt also replaces expenses and funds in your connected Google Sheet.' : '')
    + (i.sampleFile ? '\n\nThis file is marked as sample data.' : '');
}

/** The import button is red when it overwrites something (app.js: existing data or a connected Sheet). */
export const importIsDestructive = (i: Pick<ImportInfo, 'existing' | 'connected'>): boolean => i.existing > 0 || i.connected;

export const IMPORT_DONE = 'Your story, right where it belongs. Backup imported.';
export const importFailed = (msg: string): string => 'Could not import: ' + msg;

export const RESET_SAMPLE = { title: 'Reset the sample playground?', message: 'This resets only sample records and sample budgets. Your real data stays untouched.', accept: 'Reset sample' };

/** "Start a fresh page?" Says plainly that a connected Sheet is emptied too. */
export const resetReal = (connected: boolean) => ({
  title: 'Start a fresh page?',
  message: `This deletes all expenses, funds and budget settings stored in this browser.${connected ? ' Expenses and funds will also be deleted from your connected Google Sheet.' : ''}\n\nDownload a backup first. This cannot be undone without one.`,
  accept: 'Delete all data',
});

export const RESET_DONE = 'A fresh page. Your tracker has been reset.';
export const RESET_SAMPLE_DONE = 'Sample playground reset.';

export const backupDoneText = (sample: boolean): string => (sample ? 'Sample backup downloaded. Real data is unchanged.' : 'Your backup is on its way to Downloads.');

/** app.js `useReal` toast. */
export const welcomeBack = (hasEntries: boolean): string => (hasEntries ? 'Welcome back to your own story.' : 'A fresh page, just for you. Add your first expense.');

export const motionLabel = (systemReduced: boolean, reduceMotion: boolean): string =>
  systemReduced ? 'Off to respect your device\'s reduced-motion setting.' : reduceMotion ? 'Off. Everything still works at your pace.' : 'On. Gentle taps, transitions and save moments.';

/** Animations run only when neither the device nor the app setting asks for less motion. */
export const motionOn = (systemReduced: boolean, reduceMotion: boolean): boolean => !systemReduced && !reduceMotion;

/** `#budget/pay` and the old `#pay` (also `#/budget/pay`) open the Pay sheet. */
export const isPayHash = (hash: string): boolean => /^#\/?(budget\/)?pay$/.test(hash);

/**
 * The first open shows the sample only for a brand-new install (app.js `isDemo`): nothing saved, never started,
 * no Sheet connection and nothing waiting to be sent. A saved connection without local data must load the Sheet.
 */
export const startsInSample = (s: { hasData: boolean; started: boolean; blocked: boolean; connected: boolean; queued: number }): boolean =>
  !s.hasData && !s.started && !s.blocked && !s.connected && s.queued === 0;

/** The delete confirmation text; says so when the delete also reaches the connected Sheet (app.js `deleteEntry` / `deleteFund`). */
export const deleteEntryMessage = (what: string, amount: string, connected: boolean): string =>
  `Delete ${what} (${amount})?${connected ? ' This also deletes it from your Google Sheet.' : ''}`;
export const deleteFundMessage = (what: string, amount: string, connected: boolean): string =>
  `Delete ${what} (${amount})?${connected ? ' This also removes it from your Sheet.' : ''}`;

/** The small line under the Add / edit form (app.js `entrySaveNote`). */
export const entrySaveNote = (sample: boolean, connected: boolean): string =>
  sample ? 'Sample mode. Your real data is untouched.' : connected ? 'Saved locally first, then sent to your Sheet.' : 'Connect your Google Sheet to save. Nothing is saved until then.';
