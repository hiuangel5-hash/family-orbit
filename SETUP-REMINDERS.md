# Push reminders — one-time setup

Reminders are sent by a free GitHub Action that runs every ~5 minutes, checks the calendar and
pushes a notification to every device that turned reminders on. Nothing here costs money.

## 1. Web Push key (VAPID) — Firebase console
1. Open https://console.firebase.google.com → your **family-orbit** project.
2. Click the ⚙️ gear (top left) → **Project settings** → tab **Cloud Messaging**.
3. Scroll to **Web Push certificates** → **Generate key pair**.
4. Copy the long key that appears (starts with `B…`). It is a *public* key, safe to put in the code.
5. In `index.html`, find `var VAPID_KEY = "";` and paste the key between the quotes.

## 2. Service account key — Firebase console
1. Same **Project settings** page → tab **Service accounts**.
2. Click **Generate new private key** → **Generate key**. A `.json` file downloads.
3. Keep that file private. **Never put it in the family-orbit folder or upload it anywhere except step 3.**

## 3. Add it to GitHub as a secret
1. Open https://github.com/hiuangel5-hash/family-orbit → **Settings** → **Secrets and variables** → **Actions**.
2. **New repository secret**. Name: `FIREBASE_SERVICE_ACCOUNT`.
3. Open the downloaded `.json` in Notepad, select all, copy, paste as the **Secret**. Click **Add secret**.
4. You can now delete the downloaded `.json` file.

## 4. Publish
GitHub Desktop → commit all changes ("Add push reminders") → **Push origin**.
Then on GitHub open the **Actions** tab → "Send activity reminders" → **Run workflow** to test.
A green tick means it's working (it logs "0 with a reminder due" when nothing is upcoming).

## 5. On each phone / computer
Open the site → **Enable reminders** → Allow. (Then pick "This device gets reminders for" → a family member, or Everyone.)
- **iPhone / iPad:** Safari → Share → **Add to Home Screen**, open from that icon, then enable reminders (iOS 16.4+).
- **Android / desktop:** works straight in Chrome/Edge/Firefox.

## Good to know
- Reminder timing is within ~5–10 minutes (GitHub's scheduler can be a few minutes late). A reminder that is
  very late is skipped rather than sent after the activity started.
- GitHub pauses scheduled workflows on a repo with **no activity for 60 days**. If reminders stop,
  open the Actions tab and click **Enable workflow** (any commit/push also resets the clock).
- Firestore security: this app uses anonymous sign-in, so anyone with the link can read/write the calendar
  (and the list of device push tokens). Don't share the link publicly.
