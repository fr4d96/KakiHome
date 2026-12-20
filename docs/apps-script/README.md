# KakiBudget Apps Script (Google Sheet sync)

`Code.gs` is the script behind your KakiBudget Google Sheet. KakiHome 2.2.0 added payment **QR codes** to it, KakiHome 2.4.0 adds the **fixed costs** list, and the savings **jars** now sync too.
The old site `budget.kakihub.my` keeps working with it unchanged: every older action answers exactly as before.

Until you update, KakiHome keeps QR codes on the device (as in 2.1.0) and the Pay sheet says
"update the Apps Script in your Google Sheet to keep QR codes there too".

## Update the script (5 minutes, same link and key)

1. Open your KakiBudget Google Sheet on a computer.
2. **Extensions → Apps Script**.
3. In `Code.gs`, select everything (⌘A) and delete it. Paste the whole of `docs/apps-script/Code.gs` from this repo. Press **⌘S**.
4. **Deploy → Manage deployments**. Pick your existing web app deployment, press the **pencil (Edit)**.
5. **Version: New version** (description: "QR codes"), then **Deploy**.
   - Use *Manage deployments → Edit*, **not** *New deployment*: a new deployment gets a new link, and every phone would need reconnecting.
   - Google should not ask for new permissions (the script still only uses this spreadsheet). If it does, review and allow.
6. Open KakiHome → KakiBudget. On the next sync it uploads this phone's QR codes into a new **QR codes** tab; other phones get them on their next sync.

## Check it worked

- The Sheet has a **QR codes** tab with your codes, one row each, the picture spread over `image`, `image2`...
- In KakiHome, the Pay sheet says "Saved on this device and in your Google Sheet".

## The QR codes tab

`id | label | note | updated | image | image2 | ...`. You can rename a code (label, note) or delete its row in the Sheet;
the phones pick that up on their next sync. Don't edit the `image` cells: the picture is one long text split over them.
To undo the update, paste the previous `Code.gs` back and deploy a new version the same way. The tab stays, unused.

## Fixed costs (monthly bills)

The list of fixed costs (rent, internet, ...) used to live on each device. With the updated script it lives in the Sheet too, so a new phone gets it on its first sync. Marking a bill paid already synced: that is an ordinary expense.

To turn it on, paste the new `Code.gs` and **redeploy the script as a new version** (same steps as above: *Manage deployments → Edit → Version: New version → Deploy*, not *New deployment*). Until you do, fixed costs stay on the device and nothing else changes.

On the first sync after that, this device's list is joined with the Sheet's by id (this device's copy wins when both have the same one) and anything only on this device is uploaded. After that the Sheet's list is the one every phone follows.

The **Fixed costs** tab (made when the first one is saved) is `id | name | amount | category | dueDay | varies | updated`. You can edit or delete rows by hand; `varies` is `yes` for a bill whose amount changes each month. Rows that make no sense (no name, a due day outside 1 to 31) are ignored.

## Savings jars

Jars (and every deposit or spending in them) sync to the Sheet too, so every phone shows the same jars. Jar moves are **not** expenses: they never appear in the Expenses tab.

To turn it on, paste the new `Code.gs` and **redeploy as a new version** (*Deploy → Manage deployments → Edit → Version: New version → Deploy*). Until you do, jars stay on each device and nothing else changes.

On the first sync after that, this device's jars are joined with the Sheet's by id (jars by id, moves by move id; this device's copy wins on a clash) and anything only on this device is uploaded. After that the Sheet's jars are the ones every phone follows.

Two tabs are made when the first jar is saved: **Jars** is `id | name | emoji | color | goal | created | updated`, and **Jar moves** is `id | jarId | date | amount | note | updated`, one row per deposit (positive) or spending (negative), so two phones adding to the same jar never overwrite each other. You can edit rows by hand; rows that make no sense are ignored, and moves whose jar is gone are left out.

## Settings and "Sheet-first" (saving needs a connected, up-to-date Sheet)

KakiBudget now saves nothing real until a Google Sheet is connected, and pauses saving while the connected script is older than the app (the app then shows the exact update steps and a **Check again** button). To update, paste the new `Code.gs` and redeploy as a new version (*Manage deployments → Edit → Version: New version → Deploy*, not *New deployment*).

The updated script adds a **Settings** tab (made when the first setting is saved): `key | value | updated`, one row per setting, the value as JSON text. The keys are `defaultBudget` (monthly limit, a number or `null`), `budgets` (limits per month, e.g. `{"2026-12":2500}`; `null` = no limit that month), `savedCategories` (list of names) and `pinnedJar` (a jar id or `null`). The app reads and writes them, so every phone shares the same limits, categories and pinned jar; you can edit the rows by hand (rows that make no sense are ignored). Everything else (hide amounts, reduce motion, quest progress) stays on each device.

New people do not paste the script themselves: they copy a ready-made template Sheet. See [TEMPLATE.md](TEMPLATE.md) for how the owner makes it. A copied Sheet gets its own secret key the first time **KakiBudget → Show secret key** is used; the script remembers which Sheet its key was made for and never shares it with a copy.
