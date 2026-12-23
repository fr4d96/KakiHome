# Plan: KakiBudget as a Budget tab in KakiMizu (step 1)

Status: draft, 2026-12-10. Nothing built yet.

## Goal

Rebuild KakiBudget inside KakiMizu as a second tab that does **exactly what it does today**.
No game mechanics and no new reminders yet. Those are step 2 (logging streak, pearls) and step 3 (evening push).

"Done" means: you can stop using `budget.kakihub.my`, use `mizu.kakihub.my` for both water and money, and you lose nothing.

## What has to come across

KakiBudget today: `app.js` (1,292 lines), `style.css` (4,915 lines), `index.html`, `sw.js`, `google-apps-script/Code.gs`, 221 browser checks in `tests/run.mjs`.

| Area | Today | In KakiMizu |
|---|---|---|
| Home | Month total, vs last month, daily average + sparkline, daily/monthly chart, categories, recent, Pay strip | Same |
| Activity | Search, month / all-time filter, sort, tap to edit | Same |
| Add / edit | Expense or refund; exact day, month only (`2026-11`) or year only (`2025`); categories | Same, as a bottom sheet |
| Plan | Optional monthly limit, funds received (all-time) | Same |
| Insights | Yearly and all-time totals | Same, reached from More |
| Google Sheet sync | `list / put / del / putFund / delFund / replace`, offline queue, "N changes waiting", skipped rows, conflict choice on connect | Same, `Code.gs` **unchanged** |
| Backups | JSON backup + import, CSV export, sample data | Same JSON format, so old backups import |
| Payment QR codes | Add / label / edit / delete, save image, share, make a *Food ordering* expense, send/import between phones, `#pay` link | Same; link becomes `#budget/pay` |
| Amount privacy | Eye button hides amounts | Same |
| App animations | On/off, respects reduce-motion | Same |
| Accent colour picker, warm paper cards | Indigo default | Drop; KakiMizu buttons on a green background (D2) |
| Desktop sidebar, keyboard shortcuts (`N`, `P`, `/`) | Wider screens | Drop (D3) |
| Notifications-only `sw.js` + "Test notifications" | For future reminders | Drop: KakiMizu already has push |

## Decisions needed before building

- **D1. How you switch. Decided 2026-12-11:** the KakiMizu home stays exactly as it is. Tapping the **KakiMizu** title (with a small chevron) opens a menu with two rows, KakiMizu and KakiBudget, each with a one-line summary ("1,250 / 2,000 ml", "RM 1,284 this month"). Picking KakiBudget swaps the whole home screen. The title keeps "Kaki" and animates "Mizu" into "Budget". No tab bar, nothing new at the bottom of the screen.
  On the KakiBudget home, Budget's pages (Home, Activity, Plan, More) go in a top row styled like `game-nav`. The big **Add expense** button sits where the sip buttons sit, above the blur zone, following the same rule.
  The app opens on the home you used last (decided 2026-12-11), saved in its own small key, apart from `mizu.v1` and the Budget keys.
- **D2. Look.** Same cream buttons, ink borders and Fredoka as KakiMizu, but KakiBudget gets its own background colour (deep green `#0f6e56` in the mockup) so you always know which home you're on. Drop Budget's accent picker.
- **D3. Desktop. Decided 2026-12-11:** drop the sidebar layout and the keyboard shortcuts (`N`, `P`, `/`). KakiBudget works at phone width on any screen.
- **D4. Sync. Decided 2026-12-11:** the Google Sheet stays the way KakiBudget syncs, and stays the source of truth: same Sheet, same `Code.gs`, same URL and key. KakiMizu becomes one more device on that Sheet, like a second phone. The old site and the new app can both stay connected to it at the same time, and anyone who edits the Sheet directly carries on as before.
  **Update 2026-12-12 (2.2.0):** payment QR codes sync through the Sheet too. `Code.gs` gained `listQr / putQr / delQr` and a `QR codes` tab (pictures split over `image, image2...` cells, 45,000 characters each); every older action answers as before plus a `qr.stamp` field, so the old site keeps working. The updated script is `docs/apps-script/Code.gs`, redeploy steps in `docs/apps-script/README.md`. With the old script deployed, QR codes stay on the device as before.

## How it's built

```
web/src/budget/
├─ BudgetTab.tsx         entry point, loaded lazily
├─ lib/
│  ├─ types.ts           Entry {date, category, description, amount, ...}, Fund, Prefs, QrCode
│  ├─ dates.ts           parse/format YYYY-MM-DD | YYYY-MM | YYYY | DD/MM/YYYY
│  ├─ store.ts           useBudgetStore(): reducer + localStorage, its own keys
│  ├─ totals.ts          month/day/category/year totals, vs last month, daily average
│  ├─ sheet.ts           Apps Script client, offline queue, connect / disconnect / conflict
│  ├─ backup.ts          JSON (same format as KakiBudget), CSV, sample data
│  └─ qr.ts              QR code storage, send/import
└─ components/           HomeView, ActivityView, PlanView, MoreView, InsightsView,
                         EntrySheet, FundSheet, LimitSheet, CategorySheet, SyncSheet,
                         PaySheet, QrFormSheet, QrViewSheet, MonthChart, Sparkline
```

- **Separate from water data.** Its own store, not inside `mizu.v1`. Keep KakiBudget's key names (`house-spending-tracker.v1`, `.sync`, `.queue`, `kakibudget.preferences.v2`, `kakibudget.qr.v1`) so the port is line-for-line easy to compare.
- **Lazy-loaded.** `React.lazy(() => import('./budget/BudgetTab'))`, so the water screen costs no more than in 1.1.7. Charts are plain SVG as today; no chart library.
- **Dialogs become sheets.** All 9 `<dialog>`s become `PanelSheet` bottom sheets with `useSheetDrag`, like the rest of KakiMizu.
- **Sheet sync stays on the phone.** The app posts straight to the Apps Script URL (`text/plain`, `credentials: 'omit'`, as today), which works from any domain. The Rust server and `/api/*` don't change and never see spending data.
- **Service worker.** Budget code is in hashed Vite chunks, which KakiMizu's `sw.js` already caches. Spending works offline like water does. No `CACHE` bump needed.
- **Hidden until ready.** KakiBudget only appears in the title menu after **Settings → Budget (beta)** is turned on, so 1.1.x water releases can carry on while this is built.

## Order of work

1. **Data layer (done 2026-12-11):** `types`, `dates`, `store`, `totals`, `backup` (checked against your real `house-spending-data.json`: 141 entries, 3 funds; read in place, never copied), with tests.
2. **Shell + Home + Add/edit sheet (done 2026-12-11):** the title menu and home swap, Budget's page row, Home, adding and editing.
3. **Activity (done 2026-12-11):** search, filter, sort.
4. **Plan, funds, Insights (done 2026-12-11).** Also: "Set a monthly limit" on Home, category detail pop-up, funds can be edited (the Sheet updates them by id).
5. **Google Sheet sync (built 2026-12-11; tested with a fake Sheet, real-Sheet test still to do):** connect, queue, conflict choice, skipped rows. Test against a copy of the Sheet first.
6. **More (done 2026-12-11):** backups, CSV, sample mode, QR codes, amount privacy, animations.
7. **Parity pass, then release as KakiHome (done 2026-12-11, shipped as 2.0.0):** parity check (see `docs/budget-parity.md`: 89 covered, 21 not applicable, 11 gaps, 8 fixed), beta switch removed, renamed to KakiHome, splash screen, first-run chooser, KakiNotes icon. Not done before release: the test with a copy of the real Sheet.

## Testing

- KakiMizu has no test runner. Add **Vitest** (dev only) for `budget/lib/`: date parsing, Sheet row parsing, queue, totals, backup round-trip. Most of the old 221 checks are logic and move here.
- UI flows: check each step in `/dev/iphone-17?src=/`, scripting the app through `document.getElementById('app').contentWindow`. Make sure the title menu is clear of the Dynamic Island, and Add and the sheets are clear of the home indicator.
- Only on the real phone: bottom blur over the Add button, the number keyboard in the Add sheet, scrolling long Activity lists, heat.
- Sync tests use a mocked `fetch`, as today; they never contact Google.

## Moving your data over (day of release)

Phone storage is per domain, so `mizu.kakihub.my` starts empty.

1. On `budget.kakihub.my`: **More → Download a backup** (this has the limits, QR codes and preferences, which aren't in the Sheet).
2. In KakiMizu: **KakiBudget → More → Google Sheets connection** (switch via the title), paste the same URL and key. Expenses and funds come from the Sheet.
3. **Import a backup** with the file from step 1 to bring the limits and QR codes.
4. `budget.kakihub.my` can stay up as long as you like, since both sync to the same Sheet. When nobody uses it any more, point it to `mizu.kakihub.my`.

## App name: KakiHome (decided 2026-12-11; first called KakiCare, renamed to KakiHome the same day)

**App icon (changed 2026-12-23):** "Roof hat", a pencil sketch of Mizu wearing the house as a hat and holding a coin: water, money and home in one, in the sketch style of KakiNotes and KakiBudget. The sources are `assets/icon.svg` and `assets/icon-maskable.svg` (smaller, so Android can crop it to a circle); the web icons, `apple-touch-icon.png`, `favicon.png` and the Tauri icons are made from them. Icon URLs are at `?v=4`; when the icon changes, raise that number everywhere and bump `CACHE` in `sw.js`. Until then it was the KakiNotes sketch (the foot drawing in a notebook).

The whole app becomes **KakiHome**. Its two homes keep their names in the title menu: **KakiMizu** (water) and **KakiBudget** (money). Mizu stays the mascot.

The rename ships **with release 2.0.0**, when KakiBudget comes out of beta. Before that, an app called KakiHome that only tracks water would be confusing.

**Change (display names only):**
- `web/public/manifest.webmanifest`: `name` → "KakiHome", `short_name` → "KakiHome", new `description` covering water and money.
- `web/index.html`: `<title>`, `apple-mobile-web-app-title`, meta description.
- App-level wording that means the whole app: install prompt and walkthrough (`InstallPrompt.tsx`, `Walkthrough.tsx`, `SettingsSheet.tsx`, the two install/notification messages in `App.tsx`), bug report subject (`BugReportSheet.tsx`), `README.md`, the KakiHub listing.
- `src-tauri/tauri.conf.json`: `productName` and window title.

**Keep as they are:**
- The address `mizu.kakihub.my`. Saved data and reminder subscriptions belong to it; a new domain would start empty.
- The manifest `id: "/"`, the storage keys (`mizu.v1` and the Budget keys) and the backup format (`APP` / `VERSION` in `backup.ts`), so old backups still import. The backup error messages can say KakiCare.
- The Tauri `identifier` `com.kakihub.mizu`. Users never see it, and changing it after an App Store release isn't possible.
- The KakiMizu title on the water home, the push messages ("Mizu is thirsty 💧") and the `/dev/iphone-17` frame.

**On your iPhone:** the icon keeps saying "KakiMizu" until you delete it and add it to the Home Screen again. Same address, so your data and reminders stay. Turn reminders back on after re-adding if they stop.

Before the App Store build: check that "KakiHome" isn't taken there.

## Later (not step 1)

- Tauri: check `fetch` to `script.google.com` from the native shell before the App Store build.
- **Step 2 game layer: shipped in 2.1.0 (2026-12-12), by the month** because entries are logged as `YYYY-MM`, often in one sitting: month run (coin jar + pace marker), 3 monthly quests behind a Quests button in the page row, a streak of months logged, "I've logged everything" per month, a report sheet with category zones and a year star map, and coins in Mizu's shop (one wallet, from `GAME_START` 2026-12). Logic in `budget/lib/game.ts`. Bill "bosses" were tried in a mockup and dropped: real bills don't come every month.
- Step 3 evening reminder: not started.
