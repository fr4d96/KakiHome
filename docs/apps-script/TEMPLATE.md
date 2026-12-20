# Making the template Sheet (the owner does this once)

New KakiBudget users do not paste any code: the app's setup guide sends them to a **template Sheet** that already holds the script, and Google asks them to *Make a copy*. This is how to make that template.

1. Create a new, empty Google Sheet (`sheets.new`). Name it, e.g., "KakiBudget (template)".
2. **Extensions → Apps Script**. Delete what is there, paste the whole of `docs/apps-script/Code.gs`, press **⌘S**.
3. Reload the Sheet. A **KakiBudget** menu appears. Run **KakiBudget → Show secret key** once and allow it when Google asks for permission. This authorises the script, so copies start already authorised for the same kind of access (each person still approves it once for their own copy).
   - Do **not** deploy a web app from the template. Everyone deploys their own copy (step 2 of the in-app guide).
4. **Share → General access → Anyone with the link → Viewer.** (Viewer means people can open and copy it, not change it.)
5. Take the Sheet's link, `https://docs.google.com/spreadsheets/d/<ID>/edit...`, and make the copy link:
   `https://docs.google.com/spreadsheets/d/<ID>/copy`
6. Put that link in `web/src/budget/lib/template.ts`:
   ```ts
   export const SHEET_TEMPLATE_URL = 'https://docs.google.com/spreadsheets/d/<ID>/copy';
   ```
   While it is `''`, the guide tells people to make a blank Sheet and paste the script instead.

## Secret keys of copies

The secret key is a *script property*. When a Sheet is copied, its script may be copied with its properties. To make sure two copies never share the template's key, the script stores the id of the Sheet the key was made for (`SHEET_ID`):

- **Show secret key** in a Sheet whose id differs from the stored one makes a **new** key for that Sheet.
- The web app refuses requests (with "No secret key yet…") in such a Sheet until **Show secret key** has been run there. The template's key is never accepted by a copy.
- Deployments made before this update have no stored id: they keep their key, and the id is stored the next time **Show secret key** is run.

## Updating the template

When `Code.gs` changes, update the template's script (step 2). People who already copied it update their own copy with the steps in the README (*Manage deployments → Edit → Version: New version → Deploy*); the app shows those steps when it sees an old script.
