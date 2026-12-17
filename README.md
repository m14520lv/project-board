# Project board

A calm, local-first board for personal projects: one card per project, a checklist on each card, a status line, and a
**Today** rail that collects what to do today, tomorrow, and what needs attention.

Live app: **https://m14520lv.github.io/project-board/** · Demo with fake data: [`?demo=1`](https://m14520lv.github.io/project-board/?demo=1)

- Everything is saved on your device first (IndexedDB), so it works offline and never waits on the network.
- Sync is optional. When you turn it on, the board is kept in a **private** GitHub repo you own, and every device you
  connect stays in step. Nothing is stored in this public repo, and there is no server, analytics, or third-party script.
- The demo board (`?demo=1`) is generated fake data. It lives in memory only and never syncs.

## Use it yourself

The first time you open the app on a new browser, a short setup asks where your data lives (this browser only, or
your own private GitHub repo), checks for the optional bridge, and lets you pick features. **Skip** is fine; it's
always in **Settings → Run setup again**. Your token and the bridge pairing stay on each device. Nothing is shared
with the owner of the site.

- **Use the hosted link (no fork):** open the live app above. Your board is yours: it's saved in your browser, and
  sync goes to a data repo you own with a token only you hold.
- **The bridge (optional) needs a Mac.** Windows isn't supported yet. Linked tracker items, AI, the work calendar, and
  chat to-dos run through a small helper on your Mac; whoever shares it with you also has its installer, which you
  double-click. On an iPhone or iPad, connect from your Mac, and the device shows the last synced data.
- **Fork it:** fork this repo, then **Settings → Pages → Source: GitHub Actions**. The workflow builds for
  `https://<you>.github.io/<repo name>/`, whatever you named the fork. If you use the bridge, add your fork's origin
  once: `npm run bridge:install -- --origin https://<you>.github.io` (the setup screen shows this command with the
  right origin).

## Get the Mac app

Project Board can open in its own window with a Dock icon, in two ways:

- **The Mac app** is a small download (about 200 KB) with its own menu bar and ⌘ shortcuts. It runs on Safari's
  engine and opens this same site, so sync and the bridge work just as they do in Safari. Apple silicon and Intel, macOS
  13 or later.
- **The Dock app** is built into the browser: in Safari, **File → Add to Dock…**; in Chrome or Edge, **Install**.
  Nothing to download.

To install the Mac app:

1. Download **[Project-Board-mac.zip](https://github.com/m14520lv/project-board/releases/latest/download/Project-Board-mac.zip)**
   (also **Get the Mac app** in **Settings → Use it as a Mac app**, which shows these steps). Safari unzips it into a
   **Project Board** folder in Downloads, with **Read me first.txt** beside the app.
2. Drag **Project Board** into **Applications** and double-click it.

The app isn't signed by Apple yet, so macOS asks once:

1. When macOS says **"Project Board" Not Opened**, click **Done** (not Move to Trash).
2. Open **System Settings → Privacy & Security**, scroll down to **Security**, and click **Open Anyway** next to
   "Project Board". Enter your Mac password if it asks. The button stays for about an hour after step 1.
3. Open **Project Board** again and click **Open Anyway** to confirm. From then on it opens normally.

On macOS 14 and earlier, Control-click the app in Applications, choose **Open**, then click **Open**.

Either app keeps its own storage, separate from your browser. Turn on sync first, then, on the app's welcome board,
click **Bring your board** and sign in to sync with the same repository, and your board comes along. Links to other
sites open in your default browser; **File → Open in Browser** (⇧⌘O) opens the board itself there.

A fork builds its own: `npm run mac:build` with `PB_APP_URL=https://<you>.github.io/<repo>/` (and `PB_REPO=<you>/<repo>`),
or push a `mac-v<version>` tag matching `mac/VERSION`, and the **Mac app** workflow attaches the zip to that release.

## Turn on sync (once, about 5 minutes)

You need a GitHub account. The app talks only to `api.github.com`, and only after you save a token in Settings.

The easy way: open **Settings → Sync** (or the first-run tour's Sync stop) and click **Set up sync**. Five short cards
open GitHub's pages with the name and permission already filled in, take the repo's link and the token, and test both
before turning sync on. The steps below are the same thing by hand.

Already syncing, and opening the board on a new Mac, a new browser, or in the Mac app? Its welcome board has
**Bring your board**: it goes straight to signing in with the repository you already have (or **Restore from a backup
file…**).

### 1. Create the private data repo

1. Go to <https://github.com/new>.
2. **Repository name:** `project-board-data`. **Visibility: Private.**
3. Tick **Add a README** (any file works; it just makes the repo non-empty), then **Create repository**.
4. In the new repo, choose **Add file → Create new file**, name it `data.json`, type `{}` as its only content, and
   **Commit changes**. (If you skip this, the app creates the file on first sync.)

### 2. Create a fine-grained token that can only touch that repo

1. Open <https://github.com/settings/personal-access-tokens/new>
   (GitHub → your avatar → **Settings → Developer settings → Personal access tokens → Fine-grained tokens →
   Generate new token**).
2. **Token name:** `project-board sync`.
3. **Expiration:** *Custom* → one year from today (the longest GitHub allows). Put a reminder in your calendar.
4. **Resource owner:** your own account.
5. **Repository access:** *Only select repositories* → pick **`project-board-data`** and nothing else.
6. **Permissions → Repository permissions → Contents: Read and write.** Leave everything else at *No access*.
   (GitHub adds *Metadata: Read-only* automatically; that's expected.)
7. **Generate token**, then copy it. It starts with `github_pat_`. GitHub shows it only once.

Keep the token to yourself: don't paste it into chat, email, an issue, or a file in any repo. Its only home is the app's
Settings on your own devices.

### 3. Paste it into the app

1. Open the app (not the demo) and click the **gear** in the top right to open **Settings**.
2. Under **Sync**, click **Set up sync**, then paste the repo's link (or `owner/name`) and, on the last card, the token.
3. Click **Test & turn on sync**. If something's off (wrong repo, token not given this repo, Contents not *Read and
   write*, expired token), it says so in plain words with the fix, and saves nothing. A public repo works but gets a
   warning. The dot next to the gear turns gray with “Synced just now” when it's done.

The token field is cleared after saving and from then on shows only `••••` plus its last four characters. The token is
stored in this browser's `localStorage` and sent only in the `Authorization` header to `api.github.com`.

**If this device and GitHub both already have a board**, the app stops before writing anything and asks you to pick, with
the number of projects and items on each side:

- **Merge both:** keep everything from both. Where the same thing changed on both, the newer edit wins.
- **Keep this device:** GitHub's board is replaced by this one.
- **Keep GitHub:** this device's board is replaced by GitHub's.
- **Cancel and turn sync off:** nothing changes on either side.

### 4. Each additional device

Repeat step 3 on every device (you can reuse the same token, or make one per device). Optionally rename the device
under **Settings → Sync → This device**; the name appears in commit messages and History.

### Day to day

- **The dot** next to the gear: gray = synced, pulsing = syncing, amber = changes waiting (offline, or GitHub asked us
  to slow down; it retries by itself), red = needs you. Click it to open Settings → Sync with the reason.
- **Offline:** keep working. Changes queue on the device and push when you're back online, even after a reload.
- **History:** Settings → History → **Show versions** lists the last 50 versions. Open one for a read-only look and
  **Restore this version** to make it current on every device (you can undo right after).
- **Export / Import JSON** under Settings → Data work with or without sync.

### When the token expires or is revoked

The dot turns red and Settings says GitHub didn't accept the token. Your changes are safe on the device. Make a new
token (step 2), click **Paste a new token** in Settings → Sync, paste, and **Test & turn on sync**. Everything waiting
syncs right away.

**Turn off** in Settings → Sync removes the token from that device and turns sync off; the board stays.

## Using the board

| | |
|---|---|
| New project | **N**, or the **New project** button |
| Search, jump, and commands | **⌘K** (Ctrl+K), or click **Search** in the header |
| Undo / redo | **⌘Z** / **⇧⌘Z** |
| New item / indent / outdent | **Enter** / **Tab** / **⇧Tab** |
| Plan an item | type `!today` (`!t`) or `!tomorrow` (`!tm`) in the item text; `!1`–`!9` also sets a priority |
| Set a due date | type `@fri`, `@dec 12`, `@in 3 days`, `@eow`, or `@next week`, or press **⌥D** for the picker |
| Move an item | **⌃⌘↑ / ⌃⌘↓** (Ctrl+Shift+↑/↓); in the Today rail, drag the row |
| Reorder cards | drag the **⋮⋮** grip at the top of a card, or focus it and press **Space**, the arrow keys, **Space** |
| Collapse, archive, delete | the card's **⋯** menu; archived projects are in the drawer at the end of the board |

On screens narrower than 900 px the board is one column with **Board** and **Today** tabs at the bottom; tap a row to
show its actions and long-press for more.

## Work tracker (optional)

A card can link to an item in a work tracker: a **WT 2062** pill with its status, a preview, the item's updates in the
status history, and a send arrow that posts your own statuses back. The app talks to the tracker only through a small
**bridge** running on your Mac. The bridge is a separate project, not part of this repo. It uses the tracker's own
command-line tool, so your tracker sign-in never reaches the browser. Links, cached previews, and imported updates
live in your board, so they sync through your data repo to every device. Only the Mac with the bridge refreshes them
or posts.

### 1. Install the bridge (once per Mac)

In the bridge's folder:

```sh
npm run bridge:install    # starts it now and at every login, on 127.0.0.1:47321 (http) and :47322 (https)
npm run bridge:status     # running? signed in? certificate trusted?
```

Install also makes a certificate for `127.0.0.1` on your Mac and asks macOS to trust it: approve the password prompt.
Safari needs it to reach the bridge from the hosted (https) site; it blocks plain http to your own Mac from https pages.
In Chrome, allow **Local network access** when the site asks.

If you use a fork of this app on a different URL, add its origin once:
`npm run bridge:install -- --origin https://your-name.github.io`.

### 2. Sign in to the tracker's CLI

Run the tracker CLI's sign-in command in Terminal. If you forget, the app shows a banner with the exact command and a
Copy button.

### 3. Connect this browser

In **Settings**, the tracker section (the bridge gives it its name) has **Connect**. It opens the bridge's Allow page, as a popup or a new tab. Click **Allow**, and the app connects on its own; you can close that tab. If no page appeared, use **Open the Allow page** in Settings. Do this once in each browser
on that Mac. Then hover a card and click **+ WT** to link it: search by name, or paste `#2062` or the item's link.

- **Posting a status:** on a linked card, the arrow next to your status opens a confirm with the item and the exact
  text; only **Post update** sends it. Nothing posts on its own.
- **Disconnect** in Settings revokes this browser. `npm run bridge:uninstall` removes the bridge.
- **Other devices** (a phone, another computer) show the cached previews and history, and say "Live updates need the
  bridge on your Mac".

## Assist: AI and your work calendar (optional)

If your bridge offers them, the same bridge also runs AI prompts and reads your work calendar. Nothing changes the
board until you approve it, and every change can be undone.

- **Capture** (✨ in the header, or press C): type, paste a list or a screenshot, or add a photo. You get proposed items
  to check off one by one, each with its project, plan, and due date. **Meeting notes** turns notes into action items.
- **Draft a status:** ✨ on a card's status row writes a draft into the field. Enter saves it.
- **⌘K:** type a request of three words or more, like "move the pricing copy to tomorrow". You see every change
  before **Apply**.
- **Plan my day** (under the rail's date): today's items laid out between your meetings. **Number in this order**
  sets their priorities.
- **Week wrap-up** (⌘K): what got done this week, by project, with an optional AI recap and Copy.
- **Meetings:** cards show their next matched meeting, and the rail shows what's up next and how full the day is.
  Meetings match cards by the words in their titles. Add keywords with **Meeting keywords…** in a card's ⋯ menu.
- **Suggestions:** a faint row at the end of a card (at most two cards at a time), like "Prep for Pricing review ·
  Add". Dismiss one with ×. Its ⋯ menu mutes them all for an hour or for today, or turns off that kind.
  **Settings → Assist** has a switch for AI, the calendar, suggestions, and each kind.

Only meeting titles and times reach the app, never attendee names, descriptions, or links. They sync with your board
so your other devices can show them.

## Development

Requires Node 20+.

```sh
npm install
npm run dev          # http://localhost:5173
npm run test         # Vitest, 100% coverage on src/logic
npm run e2e          # Playwright on Chromium and WebKit (builds and serves the app with its CSP)
npm run e2e:update   # refresh visual snapshots (only for intentional changes)
npm run screens -- 1 # screenshot review pass, see docs/ui-review-log.md
npm run build
npm run mac:build    # the Mac app, with the Command Line Tools (xcode-select --install): mac/build/
npm run mac:test     # checks the build; PB_SMOKE_URL=<a served build> also launches it there
```

Sync is tested end to end against an in-memory fake of the GitHub API (`e2e/github.ts`); the tests never use a real
token or repo. Product decisions and spec clarifications are in [`docs/decisions.md`](docs/decisions.md); the spec
is [`SPEC.md`](SPEC.md).
