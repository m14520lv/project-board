# Project Board: Build Spec (v1)

A personal, desktop-first board for tracking work projects. Project cards are laid out in a masonry grid. Each card has a title, an automatic "last edited" tracker, a one-line status with history, and an Apple-Notes-style list of notes and checklist items. A narrow **Today** rail on the right gathers everything planned for today and tomorrow.

The visual language is warm and calm, close to Claude's palette: pastel accents and Notion-level restraint, with Apple-grade motion. **Anything that isn't essential is gray.**

---

## 0. How to use this spec

- This file is the source of truth. `CLAUDE.md` contains the standing rules the build agent follows on every session.
- Build in the milestone order in §15. After each milestone, run the full test suite and the **screenshot review loop** in §14.4. Don't start the next milestone while anything is red.
- Wherever this spec says *(default)*, it is a reasonable choice that can be changed later. Don't stop to ask about those.

---

## 1. Architecture

| Concern | Choice | Why |
|---|---|---|
| App hosting | **GitHub Pages**, from a **public** repo `project-board` | Free and stable. Holds only code, never data. |
| Data storage | `data.json` in a **separate private repo** `project-board-data` | Every save is a commit, so the full version history means nothing is ever lost. No database needed. |
| Sync transport | GitHub REST **Contents API** (`GET`/`PUT /repos/{owner}/{repo}/contents/data.json`) called from the browser | Works on any device. No server. |
| Auth | **Fine-grained personal access token**, scoped to the data repo only, with *Contents: Read & write* | Least privilege. Entered once per device. |
| Local cache | **IndexedDB** (via `idb-keyval`) | Instant load, works offline, survives reloads. |
| Framework | **Vite + React 19 + TypeScript (strict)** | Has the most mature animation and drag-and-drop ecosystem. |
| Animation | **Motion** (`motion/react`, formerly Framer Motion) | Spring physics plus automatic FLIP layout animations for reorders. |
| Drag and drop | **dnd-kit** (`@dnd-kit/core`, `@dnd-kit/sortable`) | Accessible, keyboard-draggable, works with Motion. |
| State | **Zustand** with an undo/redo command stack | Small, and makes undo easy. |
| Validation | **Zod** schema for `data.json`, with versioned migrations | Bad data never gets rendered. |
| Dates | **date-fns**, plus **chrono-node** for natural-language dates | "fri", "next week", "in 3 days". |
| Fonts | One family: the Apple system font, with **Inter** (variable, self-hosted via `@fontsource-variable/inter`) as the fallback for non-Apple devices only | Feels like Apple's own apps. No runtime CDN, so the CSP can stay strict. |
| Deploy | GitHub Actions workflow: build, then `actions/deploy-pages` | Every push to `main` deploys. |
| Tests | **Vitest** (unit), **Playwright** (E2E + visual + clock control), **@axe-core/playwright** (a11y) | See §14. |

Masonry layout: use native CSS masonry (`display: grid-lanes` / `grid-template-rows: masonry`) behind `@supports` **only if** Chrome and Safari stable both support it at build time. Otherwise use a small JS shortest-column layout: a `ResizeObserver` watches each card, items keep their left-to-right reading order, and position changes animate with Motion `layout`.

---

## 2. Data and sync

### 2.1 Repos and setup (user does this once)
1. Create a public repo `project-board` for the app code and enable Pages (source: GitHub Actions).
2. Create a private repo `project-board-data` and commit `data.json` as `{}`. The app initializes it on first run.
3. Create a fine-grained PAT with the data repo only and *Contents: Read and write*. Use a one-year expiry.
4. Open the app, go to **Settings → Sync**, and follow the setup cards (§2.4). Repeat on each device.

With a bridge whose owner registered a GitHub App (§2.6), steps 2–4 become **Sign in with GitHub**: no token to make or paste.

> **Policy note:** data must only live in the private data repo. The app must never store data in the public repo.

### 2.2 Sync algorithm (local-first)
- **Every edit** is written to IndexedDB immediately and marks the state `dirty`.
- **Push**: debounced, firing 1.5 s after the last edit, and forced after at most 10 s of continuous editing. It sends a `PUT` with the last known `sha`. The commit message is `sync: <deviceName> <ISO time>`.
- **Pull** runs on app load, on window focus, every 60 s while the tab is visible, and before every push if the last pull is more than 30 s old.
- **Conflict** (409/422 because the sha doesn't match): fetch the remote, **merge by entity id**, and retry, up to 3 times with backoff.
  - Every entity (project, item, status entry) carries `updatedAt`. On a merge, the newer `updatedAt` wins per entity.
  - Deletions are **tombstones** (`deletedAt`), so a deleted thing is never brought back by another device. Purge tombstones older than 30 days.
- **Offline**: the queue persists in IndexedDB and flushes when the browser comes back online.
- **Encoding**: base64 with correct UTF-8 handling (`TextEncoder`). Never use `btoa` on raw strings.
- **Sync indicator** (header, 8 px dot plus a tooltip):

  | State | Dot | Tooltip |
  |---|---|---|
  | Synced | gray | "Synced 2m ago" |
  | Syncing | pulsing gray | — |
  | Unsynced or offline | amber | "N changes waiting" |
  | Error | red | Click opens Settings with the error message (never the token) |

- **Version history**: **Settings → History** lists the last 50 commits that touched `data.json` (via `GET /commits?path=data.json`). You can preview any version read-only and click **Restore**, which writes that version as a new commit. **Download a backup** and **Restore from backup file…** (Settings → Backup, §2.5) are always available.

### 2.3 Security rules
- The token lives only in `localStorage` on the device. It is never in the repo, never logged, and never shown again after saving (display it as `••••abcd`). **Turn off** removes it. A §2.6 sign-in's tokens live in the same place (the access token in the same key, the refresh token beside it) under the same rules, and are never shown at all, not even masked.
- CSP meta: `default-src 'self'; connect-src 'self' https://api.github.com; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'`.
- Render user text **only** as text. No `dangerouslySetInnerHTML` and no `innerHTML`. There are no third-party scripts and no analytics.
- `.gitignore` covers `.env*`, `*.local`, and Playwright artifacts. Add a pre-commit check that fails if a `github_pat_` string is staged.

### 2.4 Setup cards (D-156)
Settings → Sync, and the §19 tour's Sync stop, set sync up in short cards with plain words and "Step n of 5" (no raw owner / repository / token form):
1. **What sync does:** a private GitHub repo you own; any device set up with it shows the same board. A **Highly recommended** tag and the warning "Without it, your board lives only in this browser and can be lost if browser data is cleared." (§2.5). **Set up sync** or **Not now** ("Sync is off", the same tag and warning, a primary **Set up sync**, and **Remind me in a week** while the header notice shows).
2. **Create a private repository:** **Open GitHub** opens `https://github.com/new?name=project-board-data&visibility=private` (only GitHub's documented `name`, `visibility`, `owner` parameters) in a new tab, with a small picture of what the page should say. Then paste the repo's link, `owner/name`, or its SSH remote into **Your repository**; `parseRepoInput` (pure, `src/logic/syncSetup.ts`) reads it, the hint echoes "Owner … · Name …", and anything else says what to paste.
3. **Make a token:** **Open the token page** opens `https://github.com/settings/personal-access-tokens/new` with only GitHub's documented template parameters (`name` ≤ 40, `description`, `target_name` = the owner, `expires_in=366`, `contents=write`). Plain steps: Only select repositories → this repo, Contents: Read and write, copy it once; and where to find tokens later.
4. **Paste the token** in a password field (never shown again; stays on this device, sent only to GitHub) → **Test & turn on sync**: reads the repo and its `data.json` with that token before saving anything. Failures say what's wrong and the fix: token not accepted (mistyped, expired, deleted), repo not found with this token (wrong name, or the token wasn't given it), no Contents access, rate limited, offline, unreadable `data.json`. Nothing is saved on a failure.
5. **Sync is on:** the status line ("Synced just now"), the repo and `••••abcd`, a warning (icon + words) when the repo is public, and how to add another device.

Once set up, Sync shows a compact status card: the status line, the repo (linked) and `••••abcd`, **Sync now**, **Change** (from step 2; keeps the saved token unless a new one is pasted; **Cancel** goes back), and **Turn off**. A token error offers **Paste a new token**; a missing repo, **Fix the repository**. Sync's behavior and security (§2.2, §2.3) are unchanged.

### 2.5 Keeping the board safe without sync (D-167)
Without sync the board lives only in this browser's IndexedDB: one browser on one device, gone when site data is cleared or in a private window, and Safari may evict it after about 7 days without a visit. So sync is **highly recommended**, calmly, and a backup file can sit beside it (never instead of it).
- **Highly recommended:** a tag (shield icon + "Highly recommended", `--warn-text`, a hairline ring, no fill, the meta size, sentence case) and one sentence with a warning icon, `SYNC_WHY`: "Without it, your board lives only in this browser and can be lost if browser data is cleared." On §2.4's first card, Settings → Sync while off, and the tour's Sync stop (§19.2).
- **The header notice:** on a local board with real content (a titled project, or any item or status with text) and no sync token, a quiet button beside the sync dot: warning icon + "Not backed up" in `--warn-text` at the meta size, no fill, opening Settings → Sync; tooltip "Your board lives only in this browser. Set up sync to keep it safe." While a backup file is kept and its last write worked it reads "Not synced". Under 600 px the header has no room for words: a 7 px `--warn-text` dot sits on the Settings button instead, and that button's tooltip reads "Settings · Not backed up". Never in the demo. **Remind me in a week** (Settings → Sync) and **Download a backup** each hide it for 7 days (`localStorage`, per device); then it comes back, which is the periodic reminder. It's the first proactive notice in §9.1's budget, so nothing else of its kind shows beside it.
- **The browser's promise:** `navigator.storage.persist()` is asked once a page, after the first real edit and when the tour ends. Settings → Backup shows "Browser storage: Kept" (check icon, `--ok-text`), "May be cleared by the browser", or "Not reported" when the browser has no Storage API. "May be cleared" is gray, with a gray detail line: "When space runs low, or after weeks without a visit in Safari.", or with sync on, "Sync keeps the board on GitHub, so nothing is lost if it is." It carries no warning of its own, because Sync's `SYNC_WHY` sentence right above already says it (D-175).
- **The backup file:** written 15 s after the last change, at most every 60 s while editing, only when it changed (an FNV-1a fingerprint of the JSON, kept per target in `localStorage`), and when the tab hides. Never an empty board, so a browser whose data was cleared can't write over the copy that would bring it back. Never in the demo. The file is `exportJSON(board)`, the same as a download.
  - **With the bridge** (`/health` `capabilities.backup: 'ready'`, any browser, Safari too): `PUT /backup` with the board, `GET /backup/status` → `{savedAt}` only, `POST /backup/reveal` (Finder, `open -R` through `execFile`). The bridge writes `~/Documents/Project Board/board-backup.json` atomically (temp file + rename, `0600`, folder `0700`) plus one dated copy per day it changed, the newest 7 kept; it checks `schemaVersion`/`projects`/`settings` and 5 MB, the token, and the exact Origin, and never logs the contents. Page-hide sends use `keepalive` up to 60 KB. Settings: "Backup file: saved 2m ago · **Show in Finder**", and "macOS blocked the Documents folder" with where to allow it. A bridge without the capability gets no backup requests.
  - **Without it, in Chromium:** **Keep a backup file…** (`showSaveFilePicker`, suggested `board-backup.json`), its handle stored in IndexedDB. After a restart the browser asks before writing again: "Backup file: needs your OK to keep saving" with **Allow saving** (`requestPermission`, from the click). **Change file…** and **Stop**.
  - **Elsewhere** (Safari, Firefox without the bridge): "Backup file: download one now and then", and **Download a backup**.
- **Restore:** **Restore from backup file…** is §2.2's import: the file is parsed and validated (schema and migrations) before anything changes, a confirm names the file and what's in it, and **Replace board** is one undo step.

### 2.6 Sign in with GitHub (D-168)
When the bridge on this Mac reports `capabilities.github: 'ready'` (its owner registered a GitHub App once; the bridge README has the steps), the first card's primary button is **Sign in with GitHub**, with **Use a token instead** beside it for §2.4's cards. Everywhere else (no bridge, an older bridge, an iPhone) §2.4 is unchanged.
1. **Pairing first** if this browser isn't paired: the click opens the Allow window (§17.5), and sign-in continues once it's allowed.
2. **The code:** the bridge starts GitHub's device flow and the card shows the one-time code large (`--font-code`), with **Copy** and a primary **Copy code and open GitHub** link to `https://github.com/login/device` (always that URL, whatever the bridge says). "Waiting for GitHub. This continues on its own; the code works for 15 minutes." with a softly breathing dot (opacity only; still under reduced motion). The app asks the bridge every interval and at once on window focus; the bridge never asks GitHub faster than GitHub allows.
3. **The repository:** with the token, the app lists the repositories the GitHub App may use (`GET /user/installations`, then each installation's repositories). The picker's first option is **Create my private board repo** (`login/` + a name, prefilled `project-board-data`, or `-2`… if taken), then **Or use an existing repository**: board-like names first, then the most recently pushed, each labeled **Private** (lock) or, with a warning icon, "Public: anyone could read your board". A repository with the default name is preselected; from Bring your board (§19.1), an existing repository always is. **Create & turn on sync** makes it with `POST /user/repos` (private, empty, no issues/projects/wiki); **Turn on sync** uses the chosen one. Either way the app tests it exactly like §2.4 step 4 and saves only if that works.
4. **Installed nowhere yet:** "Let Project Board use your board repository": create one on GitHub (link), **Install on GitHub** (the app's install page, from the bridge's `appSlug`), choose Only select repositories. The step checks again on focus and with **Check again**.
5. **Problems** say what happened and what to do, each with **Use a token instead**: cancelled on GitHub, code expired (**Get a new code**), sign-in not set up on this bridge (no retry), bridge unreachable, browser not allowed, GitHub error, name taken, creation refused, bad name.

Once on, the status card shows **GitHub: Signed in as {login}** in place of the masked token, **Change** reuses the sign-in (straight to the repository list), and **Sign out of GitHub** replaces **Turn off**, with a note linking GitHub's Applications page to revoke access everywhere.
- **Tokens:** a GitHub App user token (8 hours) and its refresh token (6 months). Shortly before expiry (10 min) and once after a 401, the app has the bridge refresh them (`POST /github/refresh`; no client secret anywhere), inside a cross-tab lock, since GitHub retires a refresh token once used. A bridge that doesn't answer (or is busy, or GitHub hiccups) is the quiet `renew` state: the dot stays amber, "Sign-in needs the bridge to renew", and sync resumes when it answers. A refresh that can't work on its own is the `auth` error: "Your GitHub sign-in ended. Sign in again to keep syncing." with **Sign in again** (D-174). That covers a refresh token GitHub refuses (revoked, or already used), one past its 6 months, a bridge that no longer knows this browser (reinstalled), a bridge with sign-in turned off, and GitHub refusing the bridge's app; also a non-expiring token (an app with expiry off) that GitHub rejects. **Sign in again** always asks for a new code, never reusing the dead sign-in, and pairs first if needed. Changes made meanwhile wait on this device.
- **What the GitHub App can do:** Contents read/write and Metadata read on the repositories it's installed on, plus (optional) Repository creation for the Create button. No account permissions.

---

## 3. Data model

```ts
type ISODate = string;      // 'YYYY-MM-DD' (local calendar date)
type ISOTime = string;      // full ISO timestamp

interface BoardData {
  schemaVersion: 1;
  projects: Project[];
  settings: Settings;
}

interface Project {
  id: string; title: string;
  color: PastelKey | null;            // drives the header bar + rail dot
  order: number;                      // board position
  collapsed: boolean;
  archivedAt: ISOTime | null;
  lastTouchedAt: ISOTime;             // see §5.2
  status: { current: StatusEntry | null; history: StatusEntry[] }; // history newest-first
  items: Item[];
  notes: Note[];                      // schema v6: short notes under the items (§5.8)
  createdAt: ISOTime; updatedAt: ISOTime; deletedAt?: ISOTime;
}

interface Note { id: string; text: string; source: 'voice' | 'manual'; createdAt: ISOTime; updatedAt: ISOTime; deletedAt?: ISOTime }

interface StatusEntry { id: string; text: string; createdAt: ISOTime; archivedAt?: ISOTime }

interface Item {
  id: string;
  kind: 'check' | 'bullet' | 'text';
  text: string;
  indent: 0 | 1 | 2;
  order: number;
  done: boolean; doneAt: ISOTime | null;      // check only
  due: ISODate | null;                        // check only, optional: the one date, the day it gets done (§6)
  plannedFor: ISODate | null;                 // retired in schema v4: always null (D-128)
  autoPlanDismissed: boolean;                 // retired in schema v4: always false (D-128)
  priority: number | null;                    // 1..n, only while effectively "Today"
  repeat: Repeat | null;                      // check only, schema v5: how it comes back once done (§5.7)
  createdAt: ISOTime; updatedAt: ISOTime; deletedAt?: ISOTime;
}

type Repeat =                                 // weekdays 0 = Sunday … 6 = Saturday
  | { every: 'workday' }
  | { every: 'week'; days: number[] }         // one or more weekdays
  | { every: '2weeks' }                       // every 14 days from the item's date
  | { every: 'month'; day: number };          // 1..31; a short month uses its last day

interface Settings {
  workdays: number[];          // default [1,2,3,4,5] (Mon–Fri)
  holidays: ISODate[];         // default []
  theme: 'auto' | 'light' | 'dark';           // default 'auto'
  showColorBars: boolean;                      // default true
  staleDays: { warn: 1; alert: 2 };            // workdays, card "last edited"
  statusDays: { warn: 5; alert: 10 };          // workdays, status overdue
  archiveDoneAfterDays: 7;                     // calendar days
  deviceName: string;
}

type PastelKey = 'clay'|'peach'|'butter'|'sage'|'mint'|'sky'|'lavender'|'rose'|'stone';
```

Only `check` items can have `due`, `priority`, or `repeat`. If one of those is applied to a bullet or text item, convert it to `check` automatically, with a smooth morph from the marker to the circle.

---

## 4. Workday math (pure functions, fully unit-tested)

- `isWorkday(date)`: the weekday is in `settings.workdays` and the date is not in `holidays`.
- `workdaysSince(t)` counts the workdays in the range **(date(t), today]**, so it excludes the touch day and includes today.
  - Touched Mon, today is Tue → 1. Touched Fri, today is Sat → 0. Touched Fri, today is Mon → 1.
- `nextWorkday(today)`: the next workday after today.
- `workdaysUntil(due)`: the number of workdays in (today, due].
- Recompute the derived state **every 60 s** and on `visibilitychange`, so the warnings update at midnight without a reload.

---

## 5. Card anatomy

```
┌────────────────────────────────────────────────┐  ← 3px pastel bar (optional)
│ Project title (semibold)     Edited 3h ago [1d] │  ⋯ on hover
│ ⌄ Status  Nov 28 ⚠  One-line status…   More  ➤ │
│ ───────────────────────────────────────────── │
│ ① [DO TODAY] ○ Ship the review doc             │
│   [DO TMRW] ○ Draft Q1 plan                    │
│   📅 Dec 12 ○ Book the venue                    │
│   • Loose note bullet                          │
│   ○ Unplanned task                             │
│   ◉ ~~Completed task~~ (gray, at bottom)       │
│ + Add item                                     │
│ ▸ Archived · 6   (very muted)                  │
└────────────────────────────────────────────────┘
```

### 5.1 Card shell
- Width 300–380 px, 16 px gap, 16 px radius (`corner-shape: squircle` where supported). Padding is `14px 16px 10px`.
- Background `--surface`, with a 1 px hairline ring rather than a heavy border.
- **No colored card backgrounds.** Color appears only in the optional 3 px top bar, which can be turned off in Settings. This keeps the Do Today and Do Tomorrow pills the loudest color on the board.
- On hover the card lifts `translateY(-1px)` and its shadow fades in. Implement the shadow on a pseudo-element and animate its opacity (200 ms) instead of animating `box-shadow`.
- The `⋯` menu fades in on hover. It contains: Color (9 swatches plus None), Collapse, Archive project, and Delete (with a confirm step and undo).

### 5.2 Title row
- The title is editable in place (contenteditable, single line, wraps up to 2 lines). It uses `--font-title` (15/1.3, weight 600, letter-spacing −0.01em) in `--text`.
- **Last edited** is right-aligned, 12 px, `--text-3`, e.g. "Edited just now", "3h ago", "Yesterday", "Mon". The tooltip shows the full timestamp.
  - `lastTouchedAt` updates on any **content** edit inside the card: title, status, and item text, kind, check, due, plan, or priority.
  - It does **not** update on collapse, color, or card reordering.
- **Stale pill** next to the timestamp. The pill text is always visible, never color alone:
  - `workdaysSince ≥ 1`: soft orange, label "1d" with a small clock icon.
  - `workdaysSince ≥ 2`: red, label "Nd" with a warning icon.
  - Tooltip: "No edits for N workdays."
  - When the user edits the card, the pill animates out (scale .9 plus fade, 160 ms).

### 5.3 Status row
- Layout, left to right:
  - **Chevron** (12 px, `--text-3`): click opens the history popover.
  - **"Status"** label: 12 px, weight 500, `--text-2`.
  - **Date**: 12 px, `--text-3`, e.g. "Nov 28".
  - **Overdue icon**, when it applies (D-130).
  - **Status text**: 13.5 px, `--text-2` (gray on purpose), one line with an ellipsis. The full text shows in the tooltip while it's cut off.
  - **The full status** (D-159): the row never unfolds and has no More button. The whole text is the status button's accessible name, its tooltip while it's cut off, and the history popover's first entry, marked Current. Clicking the text itself still quick-fixes it (D-17).
  - **Trailing cluster** (D-151), at the far right: [send arrow, Sent check, or Not sent] then [AI draft][archive]. At rest only the marker shows, flush right; on a card with no marker, nothing shows there, and the marker's group (with its backdrop fade) isn't drawn at all. On row hover (after the 80 ms reveal delay), keyboard focus anywhere in the row, an open send confirm, or a running draft, the first group slides left by the actions' width (`transform`, the layout spring sampled as `--ease-spring` / `--dur-spring`) over the end of the text, on a `--surface` backdrop with a 16 px fade, and the AI and archive icons fade in where it was (opacity, 120 ms). The text never reflows: its width doesn't change. Reduced motion: no slide; the group reappears in place with a 120 ms fade. Touch (no hover): everything sits side by side and always shows. Tab order follows the visual order: marker, AI, archive.
  - **Archive icon** (`archive-box`, 14 px): 60% inside the revealed actions, 100% on its own hover or focus.
- Overdue rules:
  - `workdaysSince(status.createdAt) ≥ 5`: a ⚠ triangle alone in `--warn-text`, named "Overdue" for screen readers. Its tooltip opens after the usual tooltip delay and reads "Overdue. Status last updated N workdays ago. Weekly updates are due every 5 workdays." (D-130)
  - `≥ 10`: the same triangle in `--alert-text`, with "2+ weeks" in the tooltip.
  - No status yet: show the placeholder "Add a status…" in `--text-4`. There's no warning until the project is 5 workdays old.
- **Archive and new-status flow**:
  1. Click the archive icon. The current text slides up 6 px and fades toward the chevron (200 ms), which hints that it went into history.
  2. An inline input appears in its place with the placeholder "What's the latest?" in `--text-3`. Typed text is also `--text-2`, so it stays understated.
  3. **Enter** saves: the entry gets a new date, it counts as a touch, and the date flashes softly once. **Esc** cancels and restores the old status. An empty Enter also cancels.
  4. Clicking the status text directly allows a quick fix in place, which edits the current entry without archiving it.
- **History popover**: anchored under the chevron, 320 px wide, max height 280 px with scrolling, glass material. Its first entry is the current status in full (D-159): its date, a green **Current** pill (`--font-badge`, `--ok-text` on a 12% `--ok` tint with a 35% `--ok` ring; the word carries the meaning), and the text as it was last typed, wrapping and keeping an import's line breaks; the list item has `aria-current`. With no current status that entry is left out. Past entries follow, newest first (date 12 px `--text-3`, text 13 px `--text-2`). With no past entries it ends with "No past updates yet.", under a divider when the current entry is above it. It opens with scale .96→1 plus fade at 180 ms and closes in 120 ms. It closes on Esc or an outside click.

### 5.4 Items list (Apple Notes model)
Each row has, from left to right: a drag handle (visible on hover, in the left gutter), the priority badge, the plan pill **or** the date chip (never both, D-129), the marker (circle checkbox / bullet dot / none), the text, and the hover actions.

**Creating and switching kinds (no markdown required)**
- The **+ Add item** row at the bottom (13 px, `--text-3`) creates a row of the **last used kind**.
- **Kind toggle**: hovering a row's marker shows a tiny 3-way segmented control (○ • ¶) right below it. **⇧⌘L** toggles check ↔ bullet, as in Apple Notes.
- Typing `/` on an empty row opens a small slash menu (Notion-style) with: Checklist, Bullet, Text, Do today, Do tomorrow, Due date…
- Markdown shortcuts still work silently for power use (`[] `, `- `). They're never needed.

**Keyboard (inside a row)**

| Key | Action |
|---|---|
| Enter | New row of the same kind below |
| Enter on an empty check/bullet row | Convert to `text` and exit the list (Apple Notes) |
| ⇧Enter | Soft line break |
| Backspace at the start of a non-empty row | Remove the marker (becomes `text`); a second press merges with the row above |
| Backspace on an empty row | Delete the row, focus the end of the previous row |
| Tab / ⇧Tab | Indent / outdent (max 2) |
| ⌃⌘↑ / ⌃⌘↓ | Move the row up / down (animated) |
| ⌥D | Open the due-date picker |
| ⌥1–⌥9 / ⌥0 | Set / clear the priority |
| ⌘Z / ⇧⌘Z | Global undo / redo (50 steps) |
| Paste of several lines | One row per line, in the current kind |

**Hover actions** (right edge of the row; fade in after an 80 ms delay over 120 ms, opacity only; hidden while typing)
- 📅 **Calendar**: opens the date picker. It's the only planning control, since the date is the plan (D-128).
- Right-clicking a row opens a context menu with the date, the priority, and delete.

**Inline tokens** (highlighted while typing like Todoist, turned into chips when the row commits or on space after the token; clicking the highlight before commit leaves the text as plain words)
- `!today` / `!t` → Do Today (sets the date to today).
- `!tomorrow` / `!tm` → Do Tomorrow (sets the date to the next workday).
- `!1`–`!9` → Do Today with that priority.
- `@<date>` → the date, parsed by chrono-node with forward dates only, e.g. `@fri`, `@dec 12`, `@next week`, `@in 3 days`, `@eow`.

**Links** (D-160)
- An `http(s)` URL in item text shows, while the row isn't being edited, as a compact gray pill: the destination's mark (12 px, `--text-3`) and a short label (`--font-meta`, weight 500, `--text-2` on `--surface-2`, `--r-pill`). Labels come from the public domain and path (`src/logic/links.ts`): "Slack thread" / "Slack message" / "Slack channel" / "Slack", "GitHub PR #123" / "GitHub issue #45" / "GitHub", "Doc", "Sheet", "Slides", "Form", "Drive", "Meet", "Figma", "Jira ABC-123" / "Jira", "Confluence", "Zoom meeting", "Notion", "Loom video"; anything else shows a link icon and the bare domain. Marks are bundled single-color SVGs; nothing is fetched, so a URL never reaches a third party.
- The pill opens the link in a new tab (`rel="noopener noreferrer"`); only `http:` and `https:` ever become an `href`. Its tooltip is the full URL, and its accessible name is the label plus "link" ("Slack thread link"). Trailing punctuation and an unbalanced closing bracket stay text.
- A " · " right before a pill isn't shown (the pill already separates). Clicking the words edits the raw text, full URLs included, with the caret where the click landed; leaving the row shows the pills again. The checkbox's name and other plain-text places (rail drag announcements, Plan my day) use the labels instead of the URL.
- The same pills show in the card's Archived rows and suggestion text; in the Today rail they're shown but not clickable, since the row itself jumps to the card.
- User text never overflows its card: long unbroken words and URLs wrap anywhere.

**Checking items**
- The checkbox is an 18 px circle with a 1.5 px `--check-ring` border (3:1 on the card, D-75). On hover the border becomes `--text-3`.
- When checked:
  1. The circle presses to scale .9.
  2. It fills with sage `--check` (140 ms) and an `--on-solid` tick (white in light mode, near-black in dark, D-75) draws via `stroke-dashoffset` (180 ms, 60 ms delay).
  3. The text fades to `--text-3` with a strikethrough in `--text-4` (200 ms).
  4. After a **400 ms pause**, so you see the check land, the row **slides to the bottom** with a FLIP/Motion `layout` animation (360 ms, spring).
- Checking clears `priority`, renumbers the remaining priorities, and hides the pill or date chip. The date stays, so unchecking brings the plan back.
- An **undo toast** appears ("Completed · Undo", glass, bottom center, 5 s).
- Unchecking restores the row to its previous position.
- **Completed order**: done items sit below every open item, sorted by `doneAt`, newest first.
- **Auto-archive**: done items with `doneAt` older than 7 days move to the **Archived** section (this is derived and nothing is deleted).
  - The section is a collapsed row "▸ Archived · N" (12 px, `--text-4`).
  - Expanded, it shows its rows at 55% opacity.
  - Unchecking an archived item brings it back.

### 5.5 Dates
- An item has at most one date, and it's the day the item gets done (D-128). Dates are optional; most items won't have one. The date picks the plan (§6), and the leading slot before the marker shows exactly one thing (D-129):

| Date | Leading slot |
|---|---|
| Before today | **ADDRESS** pill. Its tooltip and accessible name carry the count, e.g. "Address, 2 days overdue" |
| Today | **DO TODAY** pill |
| The next workday | **DO TMRW** pill (**DO MON** when the next workday isn't tomorrow) |
| Later, ≤ 3 workdays away | date chip: calendar icon and "Fri", `--text-2` |
| Later, > 3 workdays away | date chip: calendar icon and "Dec 12", `--text-3` |

- The date chip has the pill's height and place but no fill and only gray-ramp text, so it never competes with a plan pill. Clicking the pill or the chip opens the picker. Nothing trails the row text.

- **Picker popover** (glass):
  - Quick options: Today, Tomorrow (next workday), Next Monday, In a week, Clear.
  - A natural-language input ("Type a date…") with a live preview.
  - A compact month calendar where weekends and holidays are dimmed.
  - **Repeat…** below the quick options, with the current rule as its hint ("Every workday", or "Never"). It opens the repeat view in the same popover (§5.7).

### 5.6 Collapsed card
A collapsed card shows only the title row, the status row, and a summary line ("5 open · 2 today · 1 due soon", 12 px `--text-3`). Height animates with Motion `layout` (260 ms).

### 5.7 Repeating items (D-179)
- A check item can repeat: **every workday** (the board's workdays, skipping holidays, §4), **every week** on one or more weekdays, **every 2 weeks** (from its date), or **every month** on a day (the 31st falls on a short month's last day).
- **Setting it.** The date picker's **Repeat…** opens a view with Back, a radio list (Never, Every workday, Every week, Every 2 weeks, Every month, each with its "on …" hint), weekday toggles for Every week (Monday first; full day names for screen readers; the last one can't be turned off), a live line ("Repeats every week on Mon, Thu"), and **Done**. Choosing a rule moves the date to the rule's first day on or after it (or today, when there was no date). **Never** keeps the date. Clearing the date stops the repeat. Turning the item into a bullet or text drops it.
- **On the row.** An open repeating item shows a small ↻ after its pill or chip: `--text-3`, no fill, 12 px, with a tooltip and an accessible name ("Repeats every workday"). It never outranks the plan pills. A done occurrence shows none.
- **Checking it off.** The checked occurrence stays done, so Done today, the archive, and history stay true. A new open occurrence appears right after it, with the same text, indent, and rule, dated the first rule day after both its date and the day it got done (finishing a late one doesn't spawn another late one). Its id is `{series}~{date}`, so two devices that check the same occurrence offline make the same next one.
- **Unchecking it.** If the next occurrence is untouched, it's removed. If it was already edited or done, it stays and the reopened row stops repeating, so there's only ever one live series.
- **Sync (§2.2).** Newest-wins per item, plus one rule: when one copy of an occurrence is done and the other is open, and the series already has a newer open occurrence, the done copy wins (keeping any newer text), so an edit on another device can't reopen a finished occurrence.
- Copies (§9.3) say "repeats every …" after the date.

### 5.8 Notes (D-184)
- A card can hold short plain-text **notes**: things to remember that aren't to-dos ("Legal wants the FAQ first"). Each is one line of up to 2,000 characters (spaces and line breaks collapse), with where it came from (`voice` or `manual`) and when.
- **Where.** Under the items and any suggestion, in an expanded card only, after a hairline: a gray "Notes" label (`--font-meta`, `--text-3`), then the notes newest first in `--font-meta` `--text-2`, each with its short date (`--text-3`, tabular, the full time in a tooltip) and, for a voice note, a 11 px mic in `--text-3` (screen readers hear "Said by voice:"). Three show; the rest fold behind "N more notes" / "Show fewer". A card without notes shows nothing, so it looks exactly as before. Notes are never ink, never pills, and never compete with the plan pills.
- **Adding.** Voice adds them (§20). The card's ⋯ menu has **Add note**, which expands a collapsed card and opens a one-line field under the label: Return saves, Esc or an empty field drops it, leaving the field saves.
- **Removing.** A hover-revealed × on each note (always shown without a hover pointer; 40 px hit area on touch) removes it, with a toast and Undo.
- **Data.** `Project.notes` (schema v6; older boards migrate with `[]`). Adding or removing a note is a content edit (it touches the card, §5.2) and one undo step. Sync merges notes per id, newest `updatedAt` wins, and a removed note is a tombstone like items, purged with them. Copies (§9.3) leave notes out.

---

## 6. Plan states: Today, Tomorrow, Address

`effectivePlan(item)` is derived from the item's one date (`due`) and never stored (D-128):

1. If the item is done, or has no date → `none`.
2. Date before today → **address** (it was carried over unfinished).
3. Date today → **today**.
4. Date on the next workday → **tomorrow**.
5. Anything later → `none`; the row shows the date chip instead (§5.5).

A date on a non-workday counts as the last workday before it (D-12). Tomorrow items become Today automatically at midnight with no stored changes. On Friday, "tomorrow" means Monday, and the pill reads **DO MON** instead of DO TMRW. The rail heading spells it out: "Tomorrow", or "Mon".

Planning always writes the date: Do Today sets it to today, Do Tomorrow to the next workday (slash menu, `!t`/`!tm`, rail drags, AI ops, suggestions). Unplanning clears it. The date picker is the only planning control on the row (D-128).

**Pill styles** follow the user's existing Notion style: uppercase, 11 px, weight 600, letter-spacing .03em, 5 px radius, `padding: 1px 6px`, placed **before** the item text.

| Plan | Label | Light (bg / text) | Dark (bg / text) |
|---|---|---|---|
| today | DO TODAY | `#FDE9D6` / `#8A4A0F` | `rgba(217,119,87,.20)` / `#F4B896` |
| tomorrow | DO TMRW | `#FDF4D2` / `#6B5410` | `rgba(235,213,138,.14)` / `#E8D18A` |
| address | ADDRESS | `#C9372C` / `#FFFFFF` (solid) | `#C9372C` / `#FFFFFF` |

Address rows also get a 2 px `#C9372C` bar on the left edge of the row. They're the only solid-filled element in the whole app, on purpose.

When a pill appears, it scales from .8 to 1 with a small spring bounce (`bounce: .2`, about 220 ms).

---

## 7. Priority numbers

- The badge is a 16 px circle with a 10 px number (weight 600, tabular numerals), placed before the plan pill.
  - Priorities 1–3: `#FDE9D6` fill, `#8A4A0F` text.
  - 4 and up: hairline outline, `--text-2` text.
- Priorities are dense (1..n) across **everything currently Today or Address, across all projects**.
- There are two ways to set one, and both stay in sync:
  1. **Click the badge** to open a 1–9 picker plus Clear. An unnumbered Today or Address row offers the same picker from a **#** button in its hover actions; it reserves no space at the start of the row, so its pill sits flush (D-117).
     - Picking a number that's already taken inserts the item there and shifts the others down.
     - Setting a priority on a non-Today item also makes it Do Today.
  2. **Drag in the Today rail** (§8).
- When an item stops being Today (checked, its date cleared, or its date moved to Tomorrow or later), its priority clears and the rest renumber. Numbers animate as they change (crossfade, 150 ms).

---

## 8. Today rail (right column)

- **Width**: 300 px (260 px between 900 and 1279 px wide). It's sticky and scrolls on its own. The header area is glass.
- **Header**:
  - "Today" in `--font-rail-title` (20 px, weight 600, −0.02em).
  - The date "Wed, Dec 2" in 12 px `--text-3`.
  - A count, e.g. "4 left", in `--text-3`, after a "·" that screen readers skip: "Wed, Dec 2 · 4 left" (D-162).
- **Sections**, top to bottom:
  1. **Address**: shown only if there are any. The label is red, 11 px uppercase.
  2. **Today**: numbered items first, sorted by priority, then a hairline, then the unnumbered items.
     - Unnumbered items use a **stable** order (board order, then item order) rather than a random shuffle, so nothing jumps around between renders.
  3. **Tomorrow**: quieter, at 85% opacity with a smaller 12 px label.
  4. **Done today · N**: collapsed by default and muted. It's a small reward.
- **Row**: priority badge, checkbox, text (13.5 px, wraps up to 2 lines), and beneath the text a project tag (a 6 px dot in the project color plus the project name, 11 px `--text-3`).
  - Checking an item here behaves exactly as in the card, and both views animate.
- **Drag to reorder** (dnd-kit sortable):
  - Dropping an item into the numbered zone gives it that number and renumbers the rest.
  - Dropping it below the divider clears its number.
  - Dragging a Tomorrow item into Today re-plans it to today, and the reverse also works.
  - While dragging, the item lifts (scale 1.02 plus a shadow) and the drop gap animates open.
- **Click a row** to smooth-scroll the board to that card and briefly flash the item (soft `#FDF4D2` background, fading out over 700 ms).
- **Empty state**: "Nothing planned yet. Hover any task and tap 📅 and pick Today." (the calendar icon; "Tap any task, then 📅…" on touch) in `--text-3`, with a small line illustration (D-128).

---

## 9. Board-level features

- **Header** (56 px, sticky, turns glass after you scroll 8 px):
  - Left: the "Projects" wordmark in `--font-wordmark` (20 px, weight 600, −0.02em).
  - Center: the search pill "Search ⌘K".
  - Right: "+ New project" (**N**), the sync dot, and a settings gear. Under 900 px, a quick-add **+** comes last (§10.1).
- **New project**: a card animates in at the start of the board (scale .96→1 plus fade) with the title focused. Pressing Esc on an empty title removes it.
- **Reordering cards**: a grip "⋮⋮" appears at the top center of the card header on hover; drag it to reorder.
  - The other cards reflow with Motion `layout`.
  - Keyboard alternative: focus the grip, then Space, arrow keys, and Space again.
- **Archive project**: the card shrinks and fades (240 ms) into a muted **"Archived projects · N"** drawer at the end of the board. The drawer opens to a grid of compact, read-only cards with **Restore** buttons.
- **⌘K palette**:
  - A centered glass panel, 560 px wide.
  - It fuzzy-searches project titles, statuses, and items, with results grouped by project. Enter jumps to the result and highlights it.
  - Commands: New project, Toggle theme, Sync now, Show archived, Export JSON, New item… (§10.1), Settings. Copy board / Today as Markdown / text (§9.3) show once you type, so the empty list stays short.
- **Undo** (⌘Z) works for every destructive action, including deletions and archiving.

### 9.1 Notice budget (D-175)
- **One proactive notice at a time.** A proactive notice is one the app shows without being asked. Data safety comes first. In order:
  1. The header's **Not backed up** / **Not synced** (§2.5), with the phone's dot on the gear.
  2. The bridge's "too old for this version" banner (§17.7, D-177): until it's updated, signing in fixes nothing.
  3. The tracker's sign-in banner (§17.5).
  4. Voice's one-time "Want more accurate voice text?" line (§20.4), after voice was used without the accurate model.

  Only the first one that applies shows (`pickNotice`, `src/logic/notices.ts`). The rest wait their turn; they're never dropped, and the same state is always in Settings. A new kind joins this list at its place in the order instead of showing alongside.
- **Not counted:** state you chose and can see is on (the demo pill, the sync dot), replies to something you just did (toasts, a failed post), and per-feature lines under a switch, which say why that switch can't work.
- **On demand:** Settings, the ⓘ explainers, the tour (opt-in, §19.1), and the Mac app (§19.6). None of them ever opens by itself.
- **Requirements where you act.** The "Needs a Mac…" line (§17.5) sits just above Connect, on the tour's install stop, or, on a device without a bridge, under the switches it disables. It's said once for all of Connections, never once per section, and never on the demo.

### 9.2 Settings groups (D-175)
- The panel has two labeled groups, then a fold:
  - **Basics:** Sync, Backup, Appearance (Auto / Light / Dark, a segmented radio group; the same choice as ⌘K's Toggle theme), and Use it as a Mac app.
  - **Connections:** "Optional. They run through a small bridge on your Mac." (not on the demo), then the tracker section, Assist (AI, Work calendar, Chat to-dos, Suggestions), and Voice (§20.3).
  - **Advanced**, a disclosure button (`aria-expanded`, a chevron that turns, no layout animation): History and Setup (Quick walkthrough and Run setup again). It's open from the start when Settings was opened for History. On the demo it shows only when there is something in it.
- Each Basics and Connections category starts folded with a status summary. A direct jump opens the target and moves focus to it. Folding a section removes its controls from keyboard navigation without losing work in progress. Embedded tour controls remain expanded (D-194).
- A group label is small, tracked, uppercase, and gray (the rail's section-label idiom), with `role="group"` named by it. It is not a heading, so the sections keep their `h3`s and every `data-settings-section` target, and the tour's spotlights find them as before.

### 9.3 Copy as Markdown or text (D-180)
- **Where.** A card's ⋯ menu: **Copy as Markdown**, **Copy as text**, and **Include done items** (a checkbox item, remembered on this device, off by default). ⌘K: **Copy board as Markdown / text** and **Copy Today as Markdown / text**.
- **What.** A card: its title, its current status with the date, its open items in board order with their plan ("Today, #1", "Address, 2 days overdue", "Tomorrow", "due Fri", "repeats every workday"), indents, bullets and notes, and, when asked, its done items (not ones already archived). The board: a dated heading, then every live card in board order. Today: the rail's Address, Today (numbered first), and Tomorrow sections with each item's card, and, when asked, Done today.
- **Markdown** uses `#`/`##` headings, `- [ ]` / `- [x]` tasks, and `- ` bullets, and escapes a note line that would otherwise turn into a heading or list. **Text** is for chat: `○` open, `✓` done, `•` bullets, no markup.
- **How.** The Clipboard API inside the click, then a toast ("Copied as Markdown"). When the browser refuses (no permission, an http page), the same text downloads as `project-board-{name}-{date}.md` (or `.txt`) and the toast says so. The formatter is pure (`src/logic/exportText.ts`).

---

## 10. Responsive

| Width | Layout |
|---|---|
| ≥ 1280 | Masonry board plus a 300 px rail |
| 900–1279 | Masonry board plus a 260 px rail |
| < 900 | One-column cards. A bottom segmented control switches **Board / Today** (glass). Hover actions become a **tap on the row**, which shows the action bar. Long-press opens the context menu. Touch targets are ≥ 40 px. |

### 10.1 Quick add on a phone (D-181)
- **The +.** Under 900 px the header ends with a **+** ("New item"): a 32 px white disc with the card shadow and an ink plus, in a 40 px target. It's the one filled control in the phone header, quieter than the plan pills. New project becomes a folder-plus icon there. On wider screens there's no +; ⌘K's **New item…** opens the same sheet.
- **The sheet.** A reading-glass sheet (D-173) anchored to the top (under the safe area), so the iPhone keyboard never covers it. It's titled "New item" and has: one field ("What needs doing?", 16 px so iOS doesn't zoom, focused within the tap so the keyboard opens), a native card picker (**Inbox** first, then cards by last edit; a chosen card shows its project dot), **No date / Today / Tomorrow** (the next workday's name when that isn't tomorrow), and **Add**. Enter adds. Esc, ×, or a tap outside closes it, and focus goes back. Inline tokens work as in rows (`@fri`, `!1`). It opens on the card it last saved into.
- **Saving.** One undo step, then a toast "Added to {card}" with Undo. It saves like any edit and syncs through GitHub when sync is on; no bridge is needed. **Inbox** is an ordinary card named "Inbox", made on first use with the fixed id `inbox`, so two phones that make it offline end up with one card.
- **Home screen.** The manifest's `shortcuts` has **New item** (`./?add=1`), and the same link works from an iPhone home-screen bookmark. `?add=1` opens the sheet once the board loads and is then removed from the address. iOS doesn't support the Web Share Target API, so there's no share-sheet entry.

---

## 11. Design tokens

**Principle:** ink is reserved for the things you act on: titles, item text, and pills. Everything else (timestamps, labels, status text, counts, archived items) steps down the gray ramp. Color is never the only signal, so every warning also has a word or an icon.

### 11.1 Color (light)
```css
--bg:#FAF9F5;            /* ivory page (Anthropic) */
--surface:#FFFFFF;       /* cards */
--surface-2:#F5F4EE;     /* inputs, hover fills, popover rows */
--ring:rgba(31,30,29,.08);
--text:#1F1E1D;          /* ink */
--text-2:#5E5D59;        /* status text, labels */
--text-3:#73726E;        /* timestamps, meta (≥4.5:1 on ivory) */
--text-4:#A3A29C;        /* decorative only: placeholders, archive, borders */
--hover:rgba(31,30,29,.05);
--accent:#D97757;        /* clay: focus ring, primary button fill */
--check:#7A9566;         /* sage checkbox fill */
--warn-text:#9A4F12;  --warn-bg:#FBE6D2;  /* soft orange */
--alert-text:#9B2C24; --alert-bg:#FCE4E2; /* red */
--ok:#5B8F48; --ok-text:#3D6B30;          /* connected: status dot, its word (D-152) */
--glass:rgba(255,255,255,.62);
```

### 11.2 Color (dark, used automatically via `prefers-color-scheme`)
```css
--bg:#1C1B19; --surface:#252421; --surface-2:#2E2D2A; --ring:rgba(255,255,255,.07);
--text:#ECEAE3; --text-2:#B9B7AF; --text-3:#8F8D86; --text-4:#5F5E59;
--hover:rgba(255,255,255,.05); --accent:#E08A6D; --check:#8FA97B;
--warn-text:#F0B07F; --warn-bg:rgba(240,176,127,.14);
--alert-text:#F29B93; --alert-bg:rgba(242,155,147,.14);
--ok:#86B872; --ok-text:#9CC98A;
--glass:rgba(37,36,33,.66);
```

### 11.3 Project pastels (top bar and rail dot only)
`clay #E8A58C` · `peach #F2C38B` · `butter #EBD58A` · `sage #A9C49A` · `mint #9FD0C1` · `sky #9EC3E0` · `lavender #B9A8DD` · `rose #E7A9BE` · `stone #C8C4B8`. In dark mode, show them at 80% opacity.

### 11.4 Type
- **One family everywhere**, so the board reads like Apple's own apps (Notes, Reminders, Settings): `-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter", system-ui, "Segoe UI", sans-serif`.
  - Inter (variable) is self-hosted as the fallback for non-Apple devices only. It must never download on macOS or iOS.
- **Hierarchy comes from weight, size, and tracking**, never a second typeface. Each role is a token (`--font-*`, plus `--tracking-*`) in one place:

| Role | Token | Size / weight / tracking |
|---|---|---|
| Wordmark "Projects" | `--font-wordmark` | 20 / 600 / −0.02em |
| Rail header "Today" | `--font-rail-title` | 20 / 600 / −0.02em |
| Card title | `--font-title` | 15 / 600 / −0.01em, line-height 1.3 |
| Empty-state heading | `--font-heading` | 15 / 600, in `--text-2` |
| Body and item text | `--font-body` | 14 / 400, line-height 1.45 |
| Status text | `--font-status` | 13.5 / 400 |
| Controls (buttons, search) | `--font-control` | 13 / 400 |
| Meta | `--font-meta` | 12 / 400, line-height 1.35 |
| Pills | `--font-pill` | 11 / 600, uppercase, +0.03em |
| Badges | `--font-badge` | 10 / 600 |
| One-time GitHub code (§2.6) | `--font-code` | 26 / 600 / +0.08em, line-height 1.15 |

- Use `font-variant-numeric: tabular-nums` for dates, counts, and badges.
- Turn on `-webkit-font-smoothing: antialiased` and `text-rendering: optimizeLegibility`.

### 11.5 Shape, space, and material
- **4 px spacing grid.** Rows are 28 px minimum, with 2 px between rows.
- **Radii**: card 16, popover 12, button 8, pill 5, badge and checkbox 50%. Inner radius = outer radius − padding, so corners stay concentric.
- **Shadows** (light):
  - Card at rest: `0 0 0 1px var(--ring), 0 1px 2px rgba(31,30,29,.04)`.
  - Card hover (fades in on a pseudo-element): `0 8px 24px -8px rgba(31,30,29,.12)`.
  - Popover: `0 12px 32px -8px rgba(31,30,29,.18), 0 0 0 1px var(--ring)`.
- **Glass** (floating layers only: header, popovers, palette, toasts, rail header):
  - `background: var(--glass); backdrop-filter: blur(20px) saturate(180%);`
  - `box-shadow: inset 0 1px 0 rgba(255,255,255,.6)` in light mode only.
  - **Reading glass** (D-173, D-176): layers you read over the board (the status history, ⌘K, and the Assist sheets: Capture, Plan my day, Week wrap-up, meeting keywords) use `--glass-reading` with `--glass-blur-reading` (blur, no saturation), so the plan pills under them don't smear behind the text.
  - **Cards stay solid.**
- **Focus**: `outline: 2px solid color-mix(in srgb, var(--accent) 55%, transparent); outline-offset: 2px`. Show it only for keyboard focus (`:focus-visible`).

---

## 12. Motion

| Token | Value |
|---|---|
| `--ease-out` | `cubic-bezier(.16,1,.3,1)` |
| `--ease-ios` | `cubic-bezier(.32,.72,0,1)` |
| `--dur-fast / base / slow` | 120 / 200 / 360 ms |
| Motion spring (layout) | `{ type:'spring', stiffness: 520, damping: 42, mass: 1 }` |
| Motion spring (pop-in) | `{ type:'spring', duration: .28, bounce: .2 }` |
| CSS spring | `--ease-spring` over `--dur-spring` (260 ms): the layout spring sampled as `linear()`, for CSS-only movement (D-151) |
| Waiting pulse | `--dur-pulse` (1600 ms): the §2.6 "Waiting for GitHub" dot's opacity breathing; none under reduced motion |

| Interaction | Spec |
|---|---|
| Hover reveal (actions, ⋯, grip) | opacity, 120 ms, 80 ms delay |
| Card hover | translateY −1 px plus shadow opacity, 200 ms `--ease-out` |
| Press (buttons, checkbox) | scale .97 (checkbox .9), 90 ms |
| Popover open / close | opacity plus scale .96→1 plus y 4→0 over 180 ms `--ease-out`; close in 120 ms. Transform origin is the anchor. |
| Check → sink | see §5.4. Layout spring, 400 ms hold before the move |
| Reorder (drag, ⌃⌘↑↓, priority) | Motion `layout` spring; no other element may jump |
| Collapse / expand | height via `layout`, 260 ms `--ease-ios`, content fades 120 ms |
| Pill appear / disappear | pop-in spring / scale .9 plus fade 160 ms |
| Toast | slides up 12 px plus fade, 240 ms; auto-dismiss 5 s; pauses on hover |
| Item flash (jump-to) | background `#FDF4D2` → transparent, 700 ms |

- Animate **only `transform` and `opacity`**, except where height is handled by Motion `layout`.
- **`prefers-reduced-motion`**: remove every transform and spring. Reorders become instant and only opacity fades of 120 ms or less remain.
- Use `will-change` only while an animation is running.

---

## 13. Accessibility
- The checkbox is a `<button role="checkbox" aria-checked>`. Pills and badges have `aria-label`s, e.g. "Do today, priority 1". Tooltips are linked with `aria-describedby`.
- A tooltip opens on keyboard focus or when the mouse moves onto its trigger, after the tooltip delay. A trigger that slides or appears under a resting pointer waits for a real move, and a press keeps its own tooltip off what it opened (D-153).
- The whole app is usable by keyboard, with logical tab order and focus traps in popovers and the palette.
- Contrast: all text pairs listed above are ≥ 4.5:1. `--text-4` is decorative only.
- Live region announces "Completed", "Synced", and undo prompts.

---

## 14. Testing and the UI quality loop

### 14.1 Unit (Vitest), 100% coverage on `src/logic/**`
- `workdaysSince`, `workdaysUntil`, and `nextWorkday` across weekends, holidays, Friday→Monday, month and year boundaries, and DST.
- Thresholds for staleness (1 and 2 workdays) and status overdue (5 and 10).
- `effectivePlan` for every branch in §6 (from the date alone), including the Friday "DO MON" label, and the v4 migration that folds `plannedFor` into `due` (D-128).
- Priority insert, shift, clear, and renumber.
- The archive cutoff (7 days) and the sort order of completed items.
- Token parsing: `!today`, `!tm`, `!3`, and `@fri` / `@next week` / `@dec 12` with a mocked "now".
- Merge: concurrent edits, tombstones, and three-way conflict retry.
- Zod schema plus migrations, which must reject malformed `data.json` without crashing.

### 14.2 E2E (Playwright, Chromium + WebKit; use `page.clock` to control time)
1. Create a project, rename it, and check that "Edited just now" appears.
2. Advance the clock 1 workday and see the orange pill; advance 2 and see red; make an edit and see the pill disappear.
3. Status: add one, archive it, add a new one, open history and see the old entry. Then +5 workdays shows Overdue (with the tooltip text), and +10 shows red.
4. Editor keys: Enter, Enter on an empty row, Backspace ×2, Tab/⇧Tab, ⇧⌘L, ⌃⌘↑, and pasting several lines.
5. Check an item: it ends at the bottom, grayed out, and the undo toast works. After +8 days it's in Archived, and unchecking restores it.
6. Do Today via the date picker and `!today`. Do Tomorrow via the date picker and `!tm`. A date past the next workday drops the pill and shows the date chip in its slot. Each one appears in the correct rail section.
7. Midnight rollover: Tomorrow becomes Today, and an unfinished Today becomes **ADDRESS**. On Friday the pill reads "DO MON".
8. Due dates: due today auto-plans Today, due tomorrow auto-plans Tomorrow, overdue becomes ADDRESS, and dismissing the pill sticks.
9. Priority: set it with the badge picker in a card, drag in the rail, and check that both views agree. Checking an item renumbers the rest.
10. Rail click scrolls to the card and flashes the item.
11. ⌘K search, then jump. Collapse and expand. Archive and restore a project. Drag-reorder cards (pointer and keyboard).
12. Sync with the GitHub API mocked via `page.route`: first-run init, push, pull, 409 conflict merge, offline queue then reconnect, and error state. Assert the token never appears in the DOM, console, or network bodies other than the `Authorization` header.
13. Dark mode and a mobile viewport (390×844): tab switching, and tapping a row shows the actions.
14. Repeat (§5.7): set a weekly rule with two days from the picker, see ↻ and its name, check it off and see the next date, uncheck and see one open row again; Never keeps the date.
15. Copy (§9.3), with the clipboard stubbed: a card as Markdown, then as text with done items; ⌘K board and Today; a refused clipboard downloads the file.
16. Quick add (§10.1) at 390×844 with an iPhone user agent: the header + into a new Inbox for today with Undo; a chosen card for tomorrow, remembered next time; the `?add=1` shortcut in standalone mode on a real board, surviving a reload.

### 14.3 Visual regression and quality gates
- `toHaveScreenshot` on the seeded demo board (`?demo=1`, fixed clock) in light and dark × 1440 px and 390 px, plus states: hover row, history popover, date picker, ⌘K, rail drag in progress, Address row, and a collapsed card.
- axe-core: **zero** serious or critical violations.
- Resources (D-171, D-186): the first load stays within `npm run budget` (JS ≤ 244 kB gzipped), a hidden tab runs no timers or frames, a still page draws no frames, and the heavy board (30 cards × 40 items) types and opens things without long tasks (`e2e/perf.spec.ts`).
- Performance: with 20 projects × 40 items, no long task over 50 ms during check, sink, or drag (Playwright trace), and no layout shift outside animated elements.
- Typing speed (Chromium, demo board; keystroke-to-paint as measured in D-73):
  - **Steady typing:** after one warm-up keystroke, type a 60-character sentence. p95 ≤ 16 ms and median ≤ 8 ms, in CI.
  - **First keystroke after load:** ≤ 50 ms, measured separately.
  - **Warm-up:** after first render, a `requestIdleCallback` runs the editor's update path once (edit, undo step, save scheduler, lazy init) so a real first keystroke is cheap. It never creates an undo entry, never marks data dirty, and never triggers a save.
  - **Local regression gate:** steady typing at 3× CPU throttle, p95 ≤ 16 ms. Local only, because shared CI runners are too noisy for it.
- Zero console errors or warnings in every test.

### 14.4 Screenshot review loop (run after every milestone, at least 2 passes)
Take screenshots of every state in §14.3 and critique each one against this checklist. Fix what you find, then re-shoot.
- [ ] Everything aligns to the 4 px grid, and baselines line up across a row (pill, checkbox, text, chip).
- [ ] The gray hierarchy is correct: only titles, item text, and pills are high-contrast.
- [ ] Do Today, Do Tomorrow, and Address are clearly the most noticeable color on the board, and nothing else competes.
- [ ] No text overflows, clips, or breaks mid-word. Long titles and status text truncate gracefully.
- [ ] Hover and focus states exist for every interactive element, with no layout jump on hover.
- [ ] Popovers stay inside the viewport and flip when near an edge.
- [ ] Dark mode has no pure black or white and no illegible pill.
- [ ] Empty states look intentional: no projects, no items, no status, and an empty rail.
- [ ] Animations feel smooth in a recorded trace, with no double-animations or flicker.
- [ ] At a glance, the board reads like a native macOS app. Compare it side by side with Apple Reminders and Notes, and fix anything that feels off: weights too heavy, tracking too loose, or sizes too big.

Record what was fixed in `docs/ui-review-log.md`.

---

## 15. Milestones

| # | Deliverable |
|---|---|
| M0 | Scaffold, tokens, fonts, CSP, Actions deploy to Pages, and the empty board shell with header and rail |
| M1 | Data model, Zod, IndexedDB persistence, undo stack, cards with title, last edited, and stale pills, plus the demo seed |
| M2 | Status row, archive flow, history popover, and overdue logic |
| M3 | Items editor (kinds, keyboard, paste, slash menu), checking with sink animation, completed and archived sections |
| M4 | Due dates and picker, `effectivePlan`, Today / Tomorrow / Address pills, inline tokens, hover actions |
| M5 | Today rail, priorities (badge and drag), jump-to-item |
| M6 | GitHub sync, settings, sync dot, version history and restore, export / import |
| M7 | Card drag reorder, collapse, project archive drawer, ⌘K |
| M8 | Responsive / mobile, full dark-mode pass, reduced motion |
| M9 | Full test suite green, two screenshot-review passes, performance pass, README with setup steps §2.1 |
| M10 | Linked tracker items (§17): pill, search, preview, imported and sent statuses, confirmed posting, bridge client, Settings |
| M11 | Assist (§18): AI capture, meeting notes, status drafts, ⌘K commands, Plan my day, week wrap-up, the work calendar, and quiet suggestions |

---

## 16. Defaults chosen (change any later)
- The workweek is Mon–Fri with no preset holidays (add them in Settings).
- "Haven't updated in 1 work day" is measured with `workdaysSince` as defined in §4.
- Done items archive after 7 **calendar** days.
- Unnumbered Today items use a stable order instead of a literal random shuffle, so the list never jumps.
- On Fridays, "tomorrow" means the next workday and the pill reads **DO MON**.
- Bullets and text rows can't have plans or dates. Applying one converts the row to a checkbox.
- An unfinished item from a previous day becomes **ADDRESS**: a solid red pill, a row bar, and a place at the top of the rail.

---

## 17. Linked tracker items

A project can link to one item in an external work tracker. The card previews it, its updates flow into the status history, and my own statuses can be posted back. The app is generic: it never names a tracker. A small **bridge** on my Mac does the talking. It runs the tracker's own CLI, holds the tracker sign-in inside that CLI, and tells the app its name, short label, and sign-in command when it pairs (D-108). The bridge lives in its own private repo. This public repo has only the client and a fake bridge for tests.

### 17.1 Link pill and search
- An unlinked card shows a **+ {label}** pill after the title (11 px, `--text-3`, hairline outline). It appears on card hover or focus, and always on touch. It only appears on a device with a paired bridge.
- Clicking it opens a search popover. Typing searches by name with a 150 ms debounce. The search is word by word (D-140): every word has to be in the name, in any order, ignoring case, accents, and punctuation, and a plural or -ing form finds its stem ("glow filter" finds "Glow/PBR Store Filters"). The bridge ranks the results; the popover bolds the words it matched. Pasting `#2062`, `2062`, or an item link works too, because the bridge resolves all three (D-111). Each result shows `#id`, name, a status dot with its word, and the DRI (when the bridge already knows the name).
- Each keystroke cancels the search before it. While the next one runs, the last results stay up (the list is `aria-busy`) and the note says "Searching…" at once.
- Arrows move, and Enter or a click links. Enter before results arrive links the first match when it lands. Esc cancels. The popover says "Searching…", "No matches. Every word has to be in the name.", or "The bridge isn't running on this Mac." as needed.
- Linking imports right away (§17.3).

### 17.2 Linked pill and preview
- A linked card shows **{label} 2062** with a 6 px status dot. On Track is sage, At Risk is amber, Off Track is red, and anything else is gray. The word is always in the accessible name and the preview, never just the color.
- The preview popover shows:
  - the name, then the status (dot and word), the DRI, and the ship date: amber with "· soon" within 5 workdays, red with "· past" once passed;
  - the latest update, clamped to 3 lines with Show more;
  - "Synced 3m ago";
  - the actions Open in {name} ↗, Refresh, Change link, and Unlink (with an Undo toast).
- With no paired bridge on this device, the preview shows the cached copy with "Live updates need the bridge on your Mac" on its own line, and offers only Open and Unlink. With a paired bridge that isn't answering, it says "Bridge not reachable."

### 17.3 Imported and sent statuses
- Each tracker update becomes a status entry with `source: 'tracker'`, `externalId`, and `externalVersion`. Its ID is `trk-<updateId>`, and every field comes from the update, so all devices produce the same entry and sync converges.
- Entries are de-duplicated by ID and sorted with local ones by `createdAt`. An edited update replaces its entry's text.
- The newest entry overall is the current status. If an import is newer than my own status, it becomes current and the overdue clock (§5.3) restarts from it. Importing never counts as a touch, so "last edited" doesn't move.
- Imported entries show an **Imported** pill (10 px, `--text-3` on `--surface-2`) whose tooltip reads "Imported from {name} #2062". They're read-only: clicking an imported current status opens the history.
- My own entries on a linked card get a send arrow (paper plane, 14 px). On the card row it always shows for an unsent current status, as do the Sent check and Not sent, flush at the far right until a hover reveals the actions (§5.3, D-151); in the history list it's revealed on hover like the archive icon. It only shows on a device paired with a bridge, and works only while the bridge is connected; otherwise it stays, `aria-disabled`, with its tooltip saying why (checking, sign-in needed, or not reachable). Posting is §17.4.
- Sending is idempotent. The post carries an idempotency key, `pb-<entryId>-<hash of text>`, so a retry never double-posts. `sentAt` and `sentExternalId` are stored on the entry, and the import skips the update with that ID, so my own post never comes back as a duplicate.
- **Deleted in the tracker (D-150):** when a refresh's update list is complete and an imported or sent entry's update is no longer on its item, the entry stays in the history with `externalDeletedAt`, its text struck through in `--text-3`, and a circle-slash with "Deleted in {name}" where the arrow or Sent check would be (icon only on the card row, the word in its accessible name and tooltip). An import also leaves the current slot. If the update comes back, the mark clears. Only a complete list that has the item's latest update can mark, never a partial, failed, or older-bridge one, and only entries of the linked item (`externalItemId`) known for 5 minutes before the read. Deleted updates don't count for "Last posted" or "Already posted". No toast.

### 17.4 Posting always asks first (D-143)
- Nothing posts on its own: auto-post is gone. Saving a status never posts.
- The arrow opens a confirm (a popover; in place inside the history list): "Post update to {label} #2062?", the linked item's title, and the exact text that will post, in full (it scrolls rather than clamps), as text. If that same text (ignoring spacing) already went to the item, from this card, as an import, or as its latest update, a warning line with an icon says "Already posted: this exact text went to {label} #2062 on {time}." Otherwise it shows "Last posted from this card {time}" when there is one.
- **Cancel** has focus, so Enter or Esc backs out (Esc in the history list closes only the confirm). Only **Post update** calls the bridge.
- Then a spinner (no second post can start), a "Posted to {label} #2062" toast, and **Sent**. After that the card row shows a quiet check (the word stays for screen readers and in history), whose tooltip says when it was posted.
- A failed post shows "Not sent" with a warning icon in `--warn-text` where the arrow was, and a toast says why. Trying again opens the confirm again; nothing retries by itself.

### 17.5 Bridge, sync, and Settings
- **Where it listens:** `http://127.0.0.1:47321` (D-110) and `https://127.0.0.1:47322` (D-148), on loopback only. The HTTPS port uses a self-signed certificate that `bridge:install` makes on that Mac (valid only for `127.0.0.1` and `localhost`, with no CA) and asks macOS to trust. The production CSP's `connect-src` allows exactly those two origins. The app asks both at once and uses HTTPS whenever it answers, else http. Every other call, and the Allow page, then use that origin until a check fails.
- **When the browser can't reach it (D-148):** a blocked request and a bridge that isn't running look the same to the page, so the app says what the browser is known to do instead of always saying "not found":
  - **Safari (WebKit) on an https page** blocks `http://127.0.0.1` as mixed content and reaches only the HTTPS port, which works once the certificate is trusted. The app shows "Bridge: Safari can’t reach it yet", the install command, the macOS password approval to expect, and a link to `https://127.0.0.1:47322/health` to tell an untrusted certificate (a warning) from a stopped bridge (can't connect).
  - **Chromium on a non-loopback page** needs Local network access. If it's denied: "Bridge: Blocked by your browser", with where to allow it. If the prompt hasn't been answered: "Bridge: Waiting for your browser’s permission", and the app checks again by itself once the permission changes.
  - **Otherwise** (http pages, Firefox, or the permission granted): "Bridge: Not found on this Mac", with the install command.
  - Every one of these has a warning or offline icon. The header dot's tooltip says "{name}: browser can’t reach the bridge" instead of "bridge not running", and so does a failed post's toast.
- **Its name:** the first `/health` answer, before any pairing, stores the bridge's name and label in `settings.tracker`, so the Settings heading, Connect button, pills, previews, tooltips, and toasts all use it from then on. "Tracker" is the fallback only until some bridge has answered.
- **Who it answers:** every response checks the `Origin` header exactly against the bridge's allowlist. A foreign origin gets a 403 with no CORS headers, so its page can read nothing. Preflights answer with the Private Network Access header.
- **Pairing (D-135, D-149):** Settings → Connect opens the bridge's Allow page (a popup, or a plain tab in browsers that open it that way) with `?origin=`, `&challenge=`, the SHA-256 of a one-time 32-byte verifier that never leaves the app, and `&return=`, the app's own origin and path. The window opens synchronously inside the click, before anything is awaited, because Safari blocks a window opened later: the next verifier and challenge are made whenever a bridge check answers while unpaired, and if they aren't ready yet the click opens a blank window that goes to the Allow page once they are. Allow records consent for that challenge and exact origin; the page never sees a token and needs no `window.opener`. The app claims the token with `POST /pair/claim {verifier}` every 1.5 s, at once on window focus or when the tab shows again, and when the page nudges it by `postMessage`. A claim answers `waiting`, `cancelled`, `expired`, or `paired` with the token, works once, only from the origin the page was opened for, and only for 5 minutes from when the page loaded. The bridge knows a challenge only once its page has loaded, so the app counts `expired` only after a claim has answered `waiting`; until then the user may still be opening a blocked window. While waiting, the status line reads "Bridge: Waiting for Allow…", with **Open the Allow page** (a plain link, for when nothing appeared) and **Cancel**, then the hint "Click Allow on the bridge’s page, in a popup or a new tab. This connects on its own; then you can close that page.", or, when the browser blocked the window, "Your browser blocked the Allow window. Open the Allow page, click Allow, and come back. This connects on its own." After Allow the bridge page says "Connected.", tries to close itself (with or without an opener), and shows **Return to Project Board**, which links to `return` only when its origin is exactly the allowed origin (origin + path; anything else goes to that origin's root). Another tab of the app that stores a token connects this one too (`storage` event), and a Disconnect anywhere disconnects every tab. A timeout says "Not connected: the Allow page timed out. Click Connect to try again." A bridge from before claims (404 on `/pair/claim`) still posts the token to the opener, accepted only from the bridge origin and the window the app opened. The token is stored in this browser's `localStorage`, is never synced or shown, and goes only in the `Authorization` header.
- **In the Mac app (D-169):** a Dock app (Safari's Add to Dock) opens other sites in the default browser, so a blank window could never be pointed at the Allow page later. There, Connect opens the Allow page only once its address is known, and otherwise leaves it to **Open the Allow page**; the hint reads "The Allow page opens in your browser. Click Allow there, then come back to this window. This connects on its own." Claiming needs no opener, so pairing works the same.
- **Revoking:** Disconnect revokes the token on the bridge (`DELETE /pair`) and forgets it. A token revoked on the bridge's own page turns into "unpaired" at the next sync.
- **Endpoints:** `GET /health` (name, label, sign-in command, network hint, `network`, state, capabilities; with §2.6 on, `capabilities.github` and `github: {clientId, appSlug}`, both public), `PUT /backup`, `GET /backup/status`, and `POST /backup/reveal` (§2.5), `POST /github/device`, `POST /github/device/poll` (`{flow}`; the tokens, once, to the browser that started it), `POST /github/device/cancel`, `POST /github/refresh` (`{refreshToken}`) (§2.6), `GET /items/search?q=`, `GET /items/:id`, `GET /items/:id/tldrs` (`{tldrs, ids, complete}`: every update id the item has, read through the CLI's pages, and whether the list reached its end, D-150), `POST /items/:id/tldrs` (`{text, key}`), `POST /assist/status-draft` (§18.6, D-176; never posts).
- **When it refreshes:** on load, on window focus (at most every 30 s), when the tab shows again after 10 min hidden, and every 10 min while the page is visible; also from the preview's Refresh and Settings' Sync now. Up to 3 items refresh at a time. Failures back off at 1, 2, 4… minutes, capped at 30. An update posted in the tracker itself arrives on the next refresh of a device with a paired bridge, and other devices get it through board sync.
- **Background writes:** refreshes are background changes. They're saved and synced like edits but never add an undo step. The link merges on its own `trackerUpdatedAt` clock (D-109).
- **Sign-in:** when the tracker CLI needs a sign-in the bridge can't do itself (and §2.5's header notice isn't showing, §9.1), the app shows a banner under the header, "{hint}: run `{command}`", with Copy. The header sync dot's tooltip adds "{name}: sign-in needed", and Settings says the same.
- **When a call fails (D-157):** a bridge that answers is never called unresponsive. Each failure says what it is, retries with the usual backoff, and keeps this device's token:
  - **Off the tracker's network** (`503 needs_network`, e.g. a VPN that's off): "Bridge: Can’t reach {name} from this network", then the hint "The bridge is running. {networkHint}, then Sync now." `networkHint` comes from `/health`; an older bridge gets "Check your VPN or network connection". Tooltip: "{name}: not reachable from this network".
  - **Slow** (`504 timeout` from the bridge, or no answer within the app's own timeout: 15 s for reads, 60 s for the paged update list, 30 s for posts): "Bridge: {name} is slow to answer. Retrying soon." Tooltip: "{name}: slow to answer". Only `/health` timing out counts as the bridge not running.
  - **Anything else** (5xx, 429): "Bridge: {name} returned an error. Retrying soon." Tooltip: "{name}: last sync failed".
  - In these states the time after the word reads "· last synced 3m ago", and the preview says why it shows saved data.
- **The company network, up front (D-163):** `/health`'s `network: {needs, reachable}` lists the features that only work on the company network (`tracker`, `ai`, `calendar`, `chat`) and whether the bridge's last call reached it (`null` before any call). An older bridge without it that sends a `networkHint` counts as needing it for the tracker. The app never names a network: its words are "company network (VPN)", and a specific name only ever comes from `networkHint`.
  - Up front, it's part of the one requirements line below (D-166): "Needs a Mac on your company network: {networkHint as a clause}. Windows isn’t supported yet." ("… company network (VPN). …" without a hint) in the tracker section, just above Connect (Settings and the tour's tracker stop), when `needs` lists the tracker, AI, calendar, or chat. It's said once for all of Connections (D-175); Assist doesn't repeat it. That part steps aside while the tracker's state line says "Can’t reach {name} from this network", whose own hint already says what to do.
  - Before any bridge has answered (the tour's install stop, an unpaired tracker section), the line says "Needs a Mac, and maybe your company network (VPN). Windows isn’t supported yet."
  - **Per feature:** while the network is out of reach, AI, Work calendar, and Chat to-dos (each only if `needs` lists it) say under their switch, in the same gray as every switch hint, one line: "Needs your company network: {hint}." in place of "Synced …" or the default line; sign-in and connect states still come first. Out of reach means `/health` said `reachable: false`, the tracker is in `needs_network`, or a calendar, chat, or AI call answered `503 needs_network` since the last `/health` that said otherwise; any of those calls getting through clears it. A failed AI action says "Can’t reach the AI from this network. {networkHint}, then try again."
- **Needs a Mac (D-166):** the bridge is a macOS login item. Wherever it's introduced (the tour's bridge stops, and the tracker section just above Connect while unpaired or while the network part applies, D-175), one gray line with a laptop icon says what it needs: "Needs a Mac. Windows isn’t supported yet.", with the company network folded in as above when the bridge needs it. The device comes from `navigator.userAgentData.platform` when the browser has it, else the user agent, with touch telling an iPad that calls itself a Mac (`src/logic/platform.ts`); a device it can't tell counts as a Mac. On Windows, Linux, ChromeOS, and Android the line reads "Needs a Mac. Windows isn’t supported yet." whatever the network, and stands in for the bridge's state line, steps, and Connect button; the AI, calendar, and chat switches show it as their hint instead of the Assist section repeating it, disabled unless already on (so a switch a Mac turned on can still be turned off). On an iPhone or iPad it reads "Connect from your Mac; this device shows the last synced data." instead. None of these devices ever asks for a bridge (`probeBridge` returns at once), so Chromium never prompts them for local network access. Not on the demo, whose tracker section and switches say the demo's own line.
- **Devices without a bridge:** they make no bridge requests at all and show cached data.
- **The Settings section** is titled with the bridge's name. It shows the state and the last sync, plus Sync now and Connect or Disconnect. In the demo it's inert.
- **Status dot (D-152):** the bridge and sync lines in Settings, and the tour's bridge stop, start with a 7 px dot: green (`--ok`) with the state word in `--ok-text` when connected ("Bridge: Connected · Synced just now", the detail in gray); red (`--alert-text`), with the word in red, for every bridge state that isn't connected or on its way ("Disconnected", "Not running on this Mac", the reach reasons, sign-in, off the tracker's network, slow, an error); amber while checking or waiting. The rest of the line stays gray at the control size, with no background. Setup's "Running on this Mac" is gray. The header dot turns red when a paired bridge stops answering.

### 17.6 Data model and tests
- **Schema v2 (migration from v1):**
  - `Project.tracker`: `{id, orgId, url (https only), cached: {name, status, statusLabel, dri, shipDate, latestUpdate, fetchedAt}}` or null;
  - `Project.trackerUpdatedAt`;
  - on `StatusEntry`, optional `source`, `externalId`, `externalVersion`, `sentAt`, and `sentExternalId`;
  - later, without a schema bump (D-150): optional `externalItemId` (the item an imported or sent entry belongs to) and `externalDeletedAt` (its update is gone from that item);
  - `settings.tracker`: `{name, label, autoPost}`. `autoPost` is retired (D-143): it reads as `false` from any board and is still written, so older app versions keep parsing it.
- **The cache** is written only when its content changes, so refreshes don't churn sync. "Synced …" uses this device's last sync time.
- **Unit tests** (100%) cover reading bridge payloads, import, de-duplication, edits, supersede, deletions (complete reads only, the grace window, earlier links, unmarking), sending, own-post recognition, the last post time, and repeat-text detection, ship-date tone, backoff, merge, and undo.
- **E2E tests** run against a fake bridge served through Playwright routes on the real bridge URL. They cover linking by search, by number, and by link, plus Esc; the preview; import, including updates posted in the tracker later and deleted ones (an incomplete list marks nothing, a complete one marks, a returning one unmarks); send through the confirm (Cancel, Esc, Post update, a repeat warning, a failed post, a disconnected bridge), and that an old board with auto-post on never posts by itself; needs sign-in; bridge offline; a device with no bridge; Origin rejection; and pairing (with and without an opener, the in-app Allow link, a blocked window still connecting through it, the window opening inside the click under a Safari-like popup rule, the way back only to the app's origin, a token from another tab, a single-use claim, a claim from another origin, expiry, Cancel on either side, and an older opener-only bridge), Disconnect, bridge-side revoke, and the status dot's colors and words in light and dark.
- **Company network (D-163)** (`e2e/network.spec.ts`, both engines): the requirements line with the bridge's hint in the tracker section and the tour tracker stop, in gray, light and dark; no network in it for a bridge that needs none; the install stop's "may need" line before any bridge answers; AI, calendar, and chat saying it under their switches when `/health` says unreachable and their calls answer `needs_network`, clearing on the next good sync, and an older bridge's `needs_network` answers alone being enough; axe. Unit (100%): `src/logic/network.ts`, `src/logic/platform.ts`.
- **Reach (D-148)** (`e2e/reach.spec.ts`): the built app is served from an https origin through a route. With the user agent and the Local network access permission set per spec, in both engines, it covers Safari with an untrusted or missing certificate vs. a trusted one (connects and pairs over HTTPS), Chromium denied, asking (then allowed, which checks again), and granted with nothing running, a paired Safari that can't reach the bridge, and the bridge's name kept from before pairing.
- **Isolation:** a fixture aborts every request to both bridge ports, so no test can reach a real bridge on the machine running it. The bridge's own tests (in its repo) use a fake CLI on `PATH` and never call the real tracker.

### 17.7 Bridge updates (D-177)
- **What `/health` says:** `version` (semver), `commit`, `contract`, `updateCommand`, `updater: true` when the bridge has `POST /update`, and `update: {available, latest: {version, commit}, blocked, running: {step}, last: {outcome, finishedAt}}`. The bridge checks its own source for a newer version in the background, at most every 6 hours; `/health` never waits for it. A bridge without these fields is contract 1 with no updater, and its command is the generic `git pull --ff-only && npm run bridge:install`, run in its folder.
- **Settings, one quiet line:** when the paired bridge says an update is available, the tracker section adds one gray line under its buttons: "Bridge update available · **Update now**". Nothing while it's up to date, unpaired, or in the demo. It never gets a background, a color, or a header notice of its own.
  - **Update now** calls `POST /update`. The bridge updates itself in the background, restarts, and goes back to the previous version if the new one doesn't come up. The line follows `/health` every 1.5 s: "Updating the bridge: {step}…" with a turning icon (no turning under reduced motion), through a stretch of no answer while it restarts, until the bridge says how it ended or a new commit answers.
  - **Then:** "Bridge updated to 1.2.0 (abc1234)." with a check; or, with a warning icon, "The update didn’t start, so the bridge went back to the version it had. It’s running as before."; "The bridge couldn’t update. To see why, run this in its folder:" with the command; "Tried a few times already. Try again in a few minutes." (429); "The bridge hasn’t come back yet. Check again in a minute, or run this in its folder:" after 3 minutes. A 409 `busy` (another tab or the nightly run) is followed the same way, never started twice.
  - **A bridge that can't update itself:** with `blocked` (local changes, another branch, commits of its own, not a git checkout), the line says why and gives the command with Copy, and no button. A bridge with an update but no updater, or one that answers `POST /update` with 404, gets "Run this in its folder:" and the command.
  - The run belongs to this page: a reload starts from the plain line, and Disconnect resets it.
- **The header, only when something breaks:** the app lists what it needs from the bridge by contract (`BRIDGE_NEEDS`, each with what stops working below it). When the paired bridge's contract is below one, a banner under the header like the sign-in one (§17.5) says "The bridge on this Mac is too old for this version of Project Board: {what breaks}.", with **Update now** (or "Run `{command}` in its folder." and Copy). It's one kind in the notice budget (§9.1), so it waits while Not backed up holds the slot. Every bridge so far meets this app's needs, so it doesn't show yet. A plain "update available" never reaches the header.
- **Tests:** unit (100%) `src/logic/bridgeUpdate.ts`: reading the fields and older bridges, the contract gap, the run's next state (restart, steps, outcomes, earlier outcomes ignored, new commit, timeout), and every line's words. E2E (`e2e/bridgeUpdate.spec.ts`, both engines) with the fake bridge's `POST /update` (`e2e/updateBridge.ts`): the quiet line in light and dark (gray, no background, axe), Update now through the restart to "Bridge updated", rollback, failure, busy, 429, 404, blocked, no updater and the generic command, up to date and an older bridge (nothing), and the too-old banner with Update now or the command.

---

## 18. Assist: AI, the work calendar, and quiet suggestions

The bridge (§17) can also run AI prompts and read my work calendar (D-118). Everything here is gray and quiet. It never competes with DO TODAY, DO TMRW, or ADDRESS, and nothing changes the board until I approve it (D-121).

### 18.1 Bridge capabilities
- `GET /health` adds `capabilities: {ai, calendar, chat}`, each `off`, `ready`, `needs_login`, or (calendar, chat) `needs_connect`. A missing key reads as `off`.
- Off the company network, `/ai/json`, `/calendar/events`, and `/chat/commitments` answer `503 {error: 'needs_network', hint}` like the tracker's routes (§17.5, D-163). Capability states don't change for it.
- `POST /ai/json` takes `{system, user, image?}` and answers `{json}`. Images are PNG, JPEG, or WebP up to 5 MB (D-122). Rate limit 20 a minute.
- `GET /calendar/events?days=7` answers `{events, fetchedAt}` with titles and times only (D-119). `409 needs_connect` carries the https page that grants access, shown as **Connect calendar** in Settings. Rate limit 30 a minute.
- The calendar is read with each /health answer and on **Read now**. The snapshot syncs, so other devices show it too.
- `GET /chat/commitments?since=&v=1` is §18.9's chat to-dos.
- `POST /assist/status-draft` is §18.6's Draft my update (D-176). `/health` says `statusDraft: true` at the top level whenever the bridge has an AI model; an older bridge leaves it out. Rate limit 10 a minute, bodies up to 32 KB, `needs_network` like `/ai/json`.

### 18.2 Meetings on cards and the rail
- Meetings match projects by title words and keywords (D-120). **Meeting keywords…** in the card's ⋯ menu edits them and lists what matches now.
- A card shows its next matched meeting through the next workday as one meta line under the status: calendar icon, "Pricing review · Today 11:00 AM". It steps aside when the card's prep suggestion names the same meeting.
- Under the rail's date: "Up next: Standup in 30 min" (or "now, until 10:15 AM"), then the day's load, "2 h meetings · 6 h 30 min free", with **Plan my day** on its own line under it (D-162). When the open items need more than the free time, it reads **Full day** in the warning color with "· 1 h free for 7 items".

### 18.3 Plan my day
- A sheet that lays today's open Do today and Address items into the free time between meetings, Address first, then numbered, then unnumbered. Meetings sit in the timeline as gray rows. What doesn't fit is listed under "Doesn't fit today".
- ↑/↓ move items. **Refine with AI** reorders and re-estimates (15, 30, 45, 60, 90, or 120 minutes). **Number in this order** sets priorities 1..n in one undo step.

### 18.4 Suggestions
- **Where:** at most one row at the end of a card's list, on at most two cards at once, plus "Suggestions · N" collapsed at the end of the rail (D-123). A round dashed ring stands where a checkbox would be (D-162). The row has the suggestion's words, a quiet action (Add, Capture, Draft, Move, Open, or Choose) flush at the right, × to dismiss, and ⋯ with **Mute suggestions for 1 hour**, **Mute for today**, **Don't suggest this kind**, and **Suggestion settings…** (D-124). Where there's hover, × and ⋯ take no room: they fade in just left of the action, over the end of the words on a solid fade, like a row's hover actions; touch shows them inline (D-160).
- **Kinds:**
  - *Prep:* a matched meeting with 2+ people, 15+ minutes away, adds "Prep for {title}" (D-125).
  - *Follow-up:* in the 3 hours after a matched meeting with 2+ people. With AI it opens meeting notes for that meeting; without, it adds "Follow-ups from {title}".
  - *Status draft:* AI on, the status is overdue, and something was done since it.
  - *Full day:* before 18:00, when the open items run 30+ minutes past the free time. Move pushes the last unnumbered ones to tomorrow.
  - *Friday wrap-up:* on the last workday of the week from 14:00, if anything got done.
  - *Match:* an unmatched, one-off meeting with 3+ people asks "Which project is {title} for?".
  - *Chat to-dos:* a commitment from my own chat messages (§18.9). It beats prep on the same card and loses to a follow-up.
- **Settings → Assist** has a master switch with the mute state and Unmute, and a switch per kind.

### 18.5 Capture
- **Capture with AI** (header ✨, C, or ⌘K): a sheet with Items and Meeting notes modes, a text box that takes typing, pasting, and dropped images, and **Add a photo or screenshot**. ⌘↩ sends.
- The answer is a list of proposed items, each with a checkbox, editable text, a project, a plan tag (none, Do today, Do tomorrow), and a due date. An item without a project can't be added until one is chosen. **Add N items** adds the checked ones in one undo step.
- Meeting notes mode takes a project (or the follow-up's) and extracts only action items.

### 18.6 Drafts and ⌘K commands
- **Draft a status:** a ✨ next to the archive icon on the status row, revealed on hover. The draft fills the new-status field; Enter saves it like typing, Esc drops it.
- **Draft my update (D-176):** on a linked card, when AI is ready and the bridge says `statusDraft`, the same ✨ ("Draft my update for {name}", tooltip "Draft my update with AI") and a "Draft" suggestion open an inline draft under the status row instead. Unlinked cards and older bridges keep Draft a status.
  - **What it reads** (`src/logic/statusDraft.ts`): the card's title; the items checked off since the linked item's last update (the newest posted `sentAt` or imported `createdAt` that isn't deleted), or the last 14 days if it has none, newest first, up to 25; up to 12 open items by due date, then priority, with their dates; the last update's text; and, with Chat to-dos on, the ids (never the text) of up to 10 resolved chat to-dos tied to this card (by a permalink in its items, a done match, or the card it was proposed for) resolved since then. Links are stripped from item text. The bridge looks the chat ids up in its own memory.
  - **What it answers:** one plain paragraph in my voice, no fluff, nothing invented: **Short** (one or two sentences) or **Normal** (two to four). Statuses are one line, so bullets come back joined as sentences.
  - **The panel:** gray, straight on the card's white. A ✨ "Draft update" head with a Short/Normal toggle (remembered per device), the draft in an editable field like the status field, a gray basis line ("From 3 items done and 1 done in chat since Dec 1", "Nothing checked off since Dec 1; from what’s next"), and **Discard**, **Regenerate**, and **Use as status**. While it drafts, the field is read-only and says "Drafting…". Enter or Use as status saves it as the new status, archiving the old one like typing; Esc or Discard drops it. A failure is a toast, and the panel closes if nothing arrived.
  - **Never posts:** using the draft only saves the status. Posting is still the send arrow and the D-143 confirm.
- **⌘K:** a query of 3+ words offers "Do it: “…”" (D-126). The answer is previewed as one line per change ("Do tomorrow: …", "Due Fri: …", "Check off: …", "Priority 1: …", "Add to …: …") and applied as one undo step. New commands are listed in D-127.

### 18.7 Week wrap-up
- A sheet titled "Week of Nov 30": the count done, meeting time, overdue carry-over, each project's done items, and the statuses due. **Write a recap** adds a short AI summary. **Copy** puts the plain-text wrap-up on the clipboard.

### 18.8 Data model and tests
- **Schema v3 (migration from v2):** `Project.keywords` (up to 12); `settings.ai`, `settings.calendar`, and `settings.suggestions: {enabled, off[], mutedUntil, dismissed{key: until}}`; the board-level `calendar: {events[], fetchedAt}` or null. Later, without a version bump: `settings.chat` (default false) and the `chat` kind; `off[]` drops kinds a client doesn't know (D-141).
- **Unit tests** (100%): matching, free time and load, every suggestion rule, mute and dismiss, the capture, status, command, day-plan, and digest prompts and parsers, Draft my update's selection (the last update, what's done since, what's next, chat ids, limits) and answer parsing, and keyword editing.
- **E2E tests** run against the fake bridge with scripted AI answers: capture approval, errors, prep Add with Undo, dismiss across a reload, mute and Unmute, kinds and the master switch, the two-card cap, matching a meeting, the card and rail meeting lines, needs_connect, Plan my day, status drafts, Draft my update (`e2e/draft.spec.ts`: the exact request, editing, Regenerate, Short/Normal, Discard and Esc, chat ids, a failure, the suggestion, the 14-day fallback, the fallback to Draft a status, and that Use as status never posts while the send arrow still asks first), ⌘K preview, apply, and Esc, the wrap-up, keywords, and AI off. The bridge's own tests use a fake sign-in tool and fake HTTP services and never reach real ones.

### 18.9 Chat to-dos
Opt-in to-dos from my own chat messages (D-141, D-142). The bridge reads the chat service with my own sign-in, keeps no message text, and hands the app proposed to-dos; the app only ever proposes them. The app's code and copy say "chat"; the bridge decides which service that is.

- **What counts:** a commitment in a message I sent, in any wording, short ones included ("I'll send the deck before the review", "will do", "on it", "leave it with me", "lemme check", "will try it out"), or any message I marked with the agreed reaction emojis. The bridge reads every matching message of the last 14 days, page by page, and resolves "it" from the thread, the channel, and its topic (D-178).
- **Settings → Assist → Chat to-dos**, off by default, synced like the other switches. The §19 tour shows it pre-switched on; finishing the tour (Done, Skip, or Esc) after its stop showed with it on turns it on (D-155). Its hint shows why it can't run: the demo board, a device that isn't a Mac (§17.5's line), no paired bridge ("Needs the bridge on your Mac. Connect it under {name}.", the tracker section's title), checking, bridge not running (or "This browser can’t reach the bridge." when the browser blocks it, D-148), or a bridge without chat ("This bridge doesn't offer chat to-dos yet. Update it, then reconnect."); then the switch is disabled unless it's already on, so it can always be turned off. When on, it shows "Needs chat access, one time." with **Connect chat**, the sign-in note, or when the bridge last checked, "Checked {service} 4m ago" (from `fetchedAt`; "Synced 3m ago" from a bridge that names no service). The suggestion kind is "To-dos from chat".
- **Sync {service} now** (D-178), under the switch in Settings only (never in the tour or on the demo board), shown when the switch is on, chat is `ready`, and `/health` says `chatRefresh: true`. It calls `POST /chat/refresh`, asks again every 3 s while the bridge says `running` (up to 5 asks), then reads at once. While it runs the button is disabled and the hint says "Checking {service}…"; then "Checked just now · 2 new" (or "· nothing new") for 10 minutes, after which the quiet "Checked {service} … ago" returns. Errors say why in words: "{service} asked to wait a moment. It checks again on its own." (rate limit), "Couldn’t reach the bridge on your Mac.", "Still checking {service}. New to-dos show up when it’s done.", "Couldn’t check {service} just now. It checks again on its own."; off the company network it shows the same line as the rest of Assist (D-163); `needs_connect` and `needs_login` show as for a read. A 404 hides the button (a bridge that lost the route). All of it is gray hint text with a visually hidden live region that announces each step once.
- **Privacy: leaving things out, pausing, and what it read** (D-183), in Settings only (never in the tour or on the demo board), shown when the switch is on, the bridge is reachable, and `/health` says `chatPrivacy: true`. An older bridge shows none of it.
  - **Pause** sits beside Sync now and opens three choices: For 1 hour, Until tomorrow (8:00 on the bridge's Mac), and Until I turn it back on. While paused, the switch's hint says "Paused until 10:30 AM.", "Paused until tomorrow, 8:00 AM.", or "Paused until you turn it back on." in gray, **Resume** replaces Pause, and Sync now is disabled. The bridge doesn't poll, and `POST /chat/refresh` answers `409 paused`; to-dos already found stay. A pause set on the Mac (`npm run bridge:chat -- pause 1h`) shows with the next /health. A pause is a calm state on its row, never a banner, so the notice budget (D-175) is unchanged.
  - **Privacy** opens an inline panel under the buttons: a gray summary ("Reads all your conversations." or "Leaves out DMs and 2 channels."), switches for **Leave out DMs**, **Leave out group DMs**, and **Leave out private channels** (a channel whose privacy the bridge can't tell counts as private), and **Leave out channels**, a searchable checklist of the channels my recent messages are in (names only, from the bridge; the search matches the start of any word). Each change saves at once through the bridge, which drops the to-dos from what's now left out before it answers; the app reads again, so they go from cards and the rail. A gray status line says "Saved." or "Saved. 2 to-dos from there removed.", or why it failed, and the change is undone.
  - **What it read** (in the panel, on demand): the last check's time ("Last check 4m ago") and outcome, one gray line per conversation type it read ("Channels: 6 messages in 2 conversations", "DMs: …"), what it left out, how many messages went to the AI and how many context reads it made, and the names of the channels read. Never message text.
  - **Where it lives:** the bridge's own config on the Mac is the one source of truth, holding channel ids only. The app keeps its copy in memory while Settings is open; it's never saved, synced, or logged, so channel names never reach the board, storage, or GitHub.
- **When it reads:** only when the switch is on, the bridge is paired, and `/health` says `capabilities.chat` isn't `off`: with each /health answer (load, focus at most every 30 s, every 10 min while visible), and at once when the switch turns on. Errors back off 1, 2, 4… minutes, capped at 30. A 404 means the bridge has no chat after all.
- **Where commitments live:** in memory on the device that read them. They're never saved or synced; only my answers are (dismissals, kinds off).
- **The suggestion:** the to-do itself ("Try the new pricing calculator and tell Ana whether discounts apply"; the bridge makes it self-contained, and the app drops vague ones like "Try it out" with the same quality gate, `src/logic/chatQuality.ts`: a verb and one specific word is enough, "Call Sam"). A commitment the bridge couldn't name even with the channel's context comes marked `vague` with my own words: a gray line of its own under the source line says "Unclear · “will try it out”" (the quote clipped to 90 characters), and **Add** still inserts the to-do text, never the quote. Under it, a gray line: where it came from as a link, "From {service} message" or "From {service} thread in #channel" (the service name comes from the bridge's v2 answer, else "chat"; the https permalink opens in a new tab, `rel="noopener noreferrer"`, its tooltip the bridge's one-sentence context, else the quote), then " · " and "before {meeting}, Today 11:00 AM", "before {meeting}, due Fri", "Due tomorrow", "Due Jan 15", or nothing (the time never splits across lines). Then **Add**, ×, and ⋯. Everything is plain text.
- **Which card:** the card the meeting matches (the synced calendar event by `eventId`, else `eventTitle`), else the card the to-do's own words and `topics` match, using the §18.2 matching, else a clear winner of a word ranking over card titles, keywords, and live items against the to-do's text, topics, context, and channel name (score ≥ 5 and 2 ahead, D-164). With no match it waits in the rail's Suggestions: when the ranking has a likeliest card (score ≥ 2, no tie), **Add to {card}** comes first, and **Add to…** lists the others.
- **Done in chat:** a v2 commitment with `status: 'resolved'` (a later message of mine said it's done) is never offered to add, so a suggestion I hadn't added yet disappears on the next read. If the to-do is already an open checkbox on a card (the item holding its permalink, else one clearly alike: Dice ≥ 0.6 on stemmed words, two shared, a unique best), that card shows "Looks done — {item}" with the link "You said so in {service}" to the done message, **Mark done**, and ×. Mark done checks the item off and records `chatdone:{id}` in one undo step; nothing is ever checked off without the click.
- **Add** inserts one checkbox row, "{text} · {permalink}" (shown as the words and a link pill, §5.4), dated the meeting's day, else `due`, never before today, so it shows as Do today or Do tmrw under the single date (§6), or as a date chip further out. The row and the dismissal are one undo step, so Undo brings the suggestion back. Nothing is ever added without the click.
- **Never twice:** × and Add record `chat:{id}` in the synced dismissals until `sentAt` + 15 days. The app asks for 14 days and drops anything older, so a dismissed id can't come back; a live item that already holds the permalink also hides it.

**Contract v2, backward-compatible with v1** (the bridge implements it; the app validates every field and drops what doesn't parse):

- `GET /health` → `capabilities.chat`: `off` | `ready` | `needs_login` | `needs_connect`; `chatRefresh: true` when the bridge has `POST /chat/refresh`; `chatPrivacy: true` when it has the privacy routes below, and to a paired app `chatPause` (`{until: ISO time | null}`, or null when not paused).
- Privacy (D-183), bearer token, exact Origin, JSON bodies; all `404` while chat is off:
  - `GET /chat/privacy` → `{readable, excludeDms, excludeGroupDms, excludePrivate, channels: [{id, name | null}], pause}`. `readable: false` means the bridge's own settings don't parse, and it reads nothing.
  - `PUT /chat/privacy` with `{excludeDms, excludeGroupDms, excludePrivate, channels: [id]}` (channel ids `C…`/`G…`, at most 200) → the same, plus `dropped`. At most 30 a minute with the other privacy calls.
  - `POST /chat/pause` with `{for: '1h' | 'tomorrow' | 'indefinite' | 'resume'}` → `{pause}`.
  - `GET /chat/channels` → `{channels: [{id, name, private: boolean | null, excluded}], paused}`, at most 6 a minute.
  - `GET /chat/audit` → `{run: {startedAt, finishedAt, outcome, read: {channel, private, dm, group: {conversations, messages}}, channels: [name], leftOut: {conversations, messages}, toModel, contextReads} | null, paused}`.

- `POST /chat/refresh` with `{}`, bearer token, exact Origin, JSON only, at most 6 a minute: runs a check now or joins the one running, waits up to 45 s, and answers `{accepted, running, startedAt, finishedAt, outcome, added, fetchedAt}`. `accepted: false` means a check finished under 30 s ago, and the answer is that check's. `outcome` is `ok` or the error kind; `added` counts new open to-dos. Errors as for reads.
- `GET /chat/commitments?since={ISO time}&v=2`, bearer token, exact-Origin CORS as in §17.5. It answers from the bridge's own cache; the bridge polls the chat service itself (every 10–15 min, with jitter) and never per app request.
- `200` → `{version: 2, fetchedAt: ISO time, serviceName, commitments: Commitment[]}`; a bridge from before v2 answers `400 bad_request` to `v=2`, and the app asks again with `v=1` (and keeps asking v1 until the bridge reconnects), reading `{version: 1, fetchedAt, commitments}`. Any other version is ignored. `serviceName` (string up to 40, optional or null) is the product name for the source label.
- `Commitment`:
  - `id` (string, 1–100, required): stable across reads, for example a hash of the channel id and message timestamp.
  - `text` (string, 1–200 after collapsing whitespace, required): the proposed to-do.
  - `permalink` (https URL up to 2000, required).
  - `sentAt` (ISO time with offset, required): from the message timestamp. Outside the last 14 days, or more than a day ahead, it's dropped.
  - `source` (`sent` | `reacted`, required).
  - `due` (`YYYY-MM-DD`, optional or null): any date.
  - `eventId` (string up to 200), `eventTitle` (string up to 200), `eventStart` (ISO time), each optional or null: the meeting it's due before. `eventId` is the `/calendar/events` id.
  - `channelName` (string up to 80, no "#", optional or null): null for direct messages.
  - `askedBy` (string up to 40, optional or null): the first name of who asked.
  - `sourceSnippet` (string up to 280, optional or null): only if the bridge has it at hand.
  - v2 only, each optional (a bad value becomes null on its own): `status` (`open` | `resolved`, absent means open), `resolvedPermalink` (https URL), `resolvedAt` (ISO time), `context` (string up to 280: one sentence on what it refers to, held in the bridge's memory only), `topics` (up to 5 strings up to 40: product or project names), `inThread` (boolean), `vague` (boolean, absent means false: a real commitment the bridge couldn't name; always open, always with `sourceSnippet`, confidence at most 0.5).
  - `confidence` (0–1, optional or null): a `sent` commitment under 0.6 is dropped unless it's `vague`; absent means sure; `reacted` ones are always kept.
  - Text that fails the quality gate is dropped, except a `vague` one that's open, has its quote, and isn't small talk, a question, or done wording. At most 50 open and 50 resolved are kept, newest first; a repeated `id` keeps the first.
- Errors: `401 unpaired`, `404 not_found` (no chat), `409 {error: 'needs_connect', connectUrl: https}`, `503 needs_login`, `503 needs_network` (the bridge's last poll couldn't reach the company network; the app keeps what it has, D-163), `429 rate_limited`.
- A dismiss endpoint isn't part of the contract: dismissals live in the synced board.

**Tests:** unit (100%) cover parsing and validation, v1 and v2, the quality gate, de-duplication, the window and confidence, card and date resolution, the card ranking and guess, matching done ones to items, Mark done, the suggestion text, ranking, dismissal, kinds off, the added-link check, and Add. E2E (`e2e/chat.spec.ts`, the fake endpoint in `e2e/chatBridge.ts`) cover off by default with no reads, turning it on, a bridge without chat, Add into the matched card with Do today and Undo, a due date, dismiss across a reload, the source link, turning the kind off, the rail's Add to…, a thread to-do with its source label and **Add to {card}** first, a resolved to-do disappearing, "Looks done" with Mark done and Undo, the v1 fallback, needs_connect, an unclear to-do with its quote and Add taking the to-do, **Sync {service} now** (checking then checked with the count and gray text, asking again while running, a rate limit and an error in words, off the network, an older bridge without the button, a 404 hiding it, none on the demo), and axe. `e2e/chatPrivacy.spec.ts` (the fake routes in `e2e/chatBridge.ts`) covers leaving out DMs and a channel with ids-only bodies and the dropped suggestions going at once, the search, channel names never in localStorage or IndexedDB, letting a channel back in, a failed save undone in words, Pause and Resume with Sync now disabled and no refresh asked, For 1 hour's time, a pause set on the Mac after a reload, a 409 paused from Sync now, What it read, an older bridge and the demo with none of it, gray text, and axe in light and dark; `src/logic/chatPrivacy.ts` is unit-tested at 100%.

### 18.10 Explainers (D-161)
Each Assist switch (AI, Work calendar, Chat to-dos, Suggestions) has a small gray ⓘ beside its label, outside the `<label>`, so the switch's name doesn't change. It's a 20 px round button (`--text-3`, hover fill; 40 px hit area on touch) named "About {switch}".

- **Opens** on a real mouse move onto it after `--dur-tooltip-delay` (as D-153), or on a click, tap, Enter, or Space; keyboard focus alone doesn't open it. A press pins it; a second press, Esc, a press elsewhere, or focus leaving closes it. A hovered card lets the pointer through, so it never covers the next row's ⓘ, and closes `--dur-explainer-grace` after the pointer leaves the ⓘ. Esc closes only the card, never Settings or the tour behind it. The state machine and placement are pure (`src/logic/explain.ts`).
- **The card** floats on glass (z above the tour's coach mark), 288 px wide, centered on the ⓘ, below it unless only above has room, always inside the viewport, and it follows the ⓘ while open. It opens and closes like a popover. It holds the switch's name, a scene, one or two sentences on how the feature works, and **Reads** / **Never** lines, all gray except the title.
- **Scenes** are small copies of real board pieces on an ivory patch, looping once every `--dur-explainer-loop` (9 s), moving only `transform` and `opacity`. They're mounted only while the card is open and pause while the page is hidden. With reduced motion there's no loop: each piece rests on the scene's still frame, and the words are unchanged.
  - *AI:* a pasted note, ✨, two proposed to-dos with checks (one dated Fri), **Add 2 items** pressed, then "Added · Undo".
  - *Work calendar:* a card, then "Up next: Pricing review in 30 min", the card's meeting line, and "2 h meetings · 6 h 30 min free".
  - *Chat to-dos:* a teammate's "Can someone share the pricing deck?" and my reply "I'll send it before the review" (the thread is what makes it clear, D-164); my reply drops into the card as "Send the pricing deck" over the gray line "From chat thread · before Pricing review, Today 11:00 AM" (the app's generic label; a real bridge names its service) with **Add**, which becomes a Do today row with the message's link pill (D-160). The still frame stops before Add. The copy covers the range of promise wording ("I’ll send the deck" to "will try it out"), unclear ones shown with my words, the context reads, done ones going away or asking to be marked done, reading every message of 14 days I sent or marked with a reaction, the 10–15 minute cadence and syncing now, that message text is never kept on disk, and (in **Reads** and **Never**) that it doesn't read while paused or read the DMs and channels left out under Privacy (D-183).
  - *Suggestions:* a card with a done and an open row, then "Prep for Pricing review" with **Add**, which becomes a row. The still frame stops before Add.
  - *Voice* (on Settings → Voice's Accurate final pass, §20.3): a spoken "🎙 Note for pricing: legal wants the FAQ first" drops into a card as a proposed note with **Add**, which becomes a gray note line with the mic. The still frame stops before Add.
- **Assistive tech:** the card is a picture (`aria-hidden`); the ⓘ's description (`aria-describedby`) carries the same sentences and the Reads and Never lines. All text is plain text.
- **In the tour** (§19.2) the AI, calendar, suggestions, and chat stops show the same switches with their ⓘ, inside the coach mark's focus trap.
- **Tests:** unit (100%) for the state machine and placement; E2E (`e2e/explainers.spec.ts`) for hover on each, pass-through and pinning, keyboard (Tab stays quiet, Enter and Space, Esc, Tab away), tap at 390 px inside the viewport, reduced motion's still frame for each, the tour, and axe (each still frame scanned in full; with the loop running, the scene itself is left out, since its text is caught mid-fade).

## 19. First-run setup and forks

Anyone can use the app, from the hosted link or their own fork, with their own data and connections (D-131). A short setup on first run points them at the choices; nothing in it is new behavior.

### 19.1 When it shows (D-175)
- **Nothing opens by itself.** On a local board that has no live projects, `settings.setupDone` false, no setup done on this device, no sync token saved, and no bridge paired, the empty board is the **welcome**:
  - "Welcome to your board" and "One card per project, with a checklist on each. Name your first project to start."
  - A field, "Name your first project" (placeholder "e.g. Spring launch"), with **Start →**. The field is focused on load only with a fine pointer, so a phone's keyboard doesn't jump up.
  - Below it: **Quick walkthrough** · 4 steps, then **Take the tour** · **Try the demo**.
  - A step lower, quieter (meta size, `--text-3`), for someone whose board already lives in their sync repository (D-182): "Already use Project Board? **Bring your board**: sign in to sync." Inside the Mac app (its `ProjectBoardMac/` user-agent token, D-172) the lead says why it's empty: "This app keeps its own copy. **Bring your board**: sign in to sync." Under it, smaller and unbolded, **Restore from a backup file…**. It's part of the welcome itself, not a notice, so §9.1's budget is unaffected.
  - **Bring your board** opens Settings → Sync for a repository that exists. With the bridge's sign-in (§2.6), the first card is "Sign in to bring your board" with **Sign in with GitHub** (pairing opens inside that click, D-149), **Use a token instead**, and **Not now**; the repository picker then preselects an existing repository (the default name, else the first board-like or most recently pushed one) instead of Create. Without it, the token cards start at the repository step worded for one that exists ("Your board’s repository": paste its link; no Open GitHub to create one), then the token and the test as usual. Until the person moves past that first card, it follows the bridge's sign-in as Settings finds it. **Restore from a backup file…** opens the file picker from the click and hands the file to Settings → Backup, which validates it and asks before replacing, as §2.5's Restore does.
- **Enter** (or Start) creates the project, as one undo step, and opens its first checklist row with the caret in it. So the first item takes no clicks: type a name, press Enter, type the item. An empty Start keeps focus in the field.
- The welcome stays for the rest of the visit, also after the tour; later the empty board is the usual "No projects yet". Existing users never see it, and it never shows in `?demo=1`.
- **Settings → Advanced → Setup → Run setup again** opens the tour any time (not on the demo).
- **Quick walkthrough** (D-194) is also offered inline just after starting the first project, without taking focus from the checklist. Four read-only spotlights cover Today and Address, Quick add, AI and Mac voice, and Sync and Backup. The same keyboard navigation, Skip and Done as the setup tour; no connection probe or changes to setup choices. Replay in Settings → Advanced.

### 19.2 The tour (D-154)
- A guided tour over the real board, lazy-loaded in its own chunk. The board stays in view behind a blurred, lightly dimmed backdrop (a floating layer; only its opacity animates, never the blur). A spotlight opens over the place each choice lives, and **one** coach mark, a solid white card with a pointer arrow, glides between them on the layout spring; its arrow turns to face the target. It follows the target on resize, scroll, and board changes, and always stays inside the viewport. Under 600 px it's a full-width card docked at the bottom, pointing up (or just above a low target, pointing down). With no target it's centered without an arrow.
- **Stops**, each one or two plain sentences and the very Settings control it's about, so state lives in one place: **Welcome** (what the board is, **Try the demo**; only from Run setup again, since the welcome board already says it) → **Sync** (where **Take the tour** starts) (the **Highly recommended** tag and why, §2.5, then §2.4's cards, over the header's sync dot) → **Connect {name}** (the tracker section; `{name}` is the board's tracker name, which the bridge supplies) → **AI** (over ✨ or the gear) → **Work calendar** (over Today) → **Suggestions** → **Chat to-dos** (pre-switched on) → **Done** (over the gear). With no bridge answering, one **Optional: the bridge** stop stands in for the tracker, AI, calendar, and chat stops, with the §17.5 requirements line (the Mac and the company network, D-163, D-166) above the reach states, "double-click the installer from whoever shared the bridge with you. It opens a setup page that walks you through each step and brings you back here" (D-170), and, for a bridge already on this Mac, `npm run bridge:install -- --origin <this page's origin>` with **Copy** and **Check again**. On a device that isn't a Mac it shows only the requirements line. When the bridge starts answering, it gives way to the tracker stop. Chat shows only when the bridge offers it.
- "n of N" and dots, **Back**, **Next** (**Start** on the Welcome stop, **Done** last), and **Skip tour** (not on the last stop). ←/→ move (not while typing in a field); Esc skips. While §2.4's cards are open in the Sync stop, they carry their own Back and Next and the tour's step aside.
- `role="dialog"`, `aria-modal`, labelled by the stop's title; a polite live region says "Step n of N: title". Focus starts on the primary button, Tab stays in the card, and focus goes back where it was when the tour ends. Nothing behind it takes a click.
- **Reduced motion:** the card jumps between stops; only crossfades of ≤ 120 ms remain.
- **Done**, **Skip tour**, and Esc all finish setup, and ask the browser to keep the data (§2.5).

### 19.3 What persists where
- `settings.setupDone` and every feature choice are board settings: they sync, so a second device on the same data repo skips setup. Finishing is a preference, not an edit, so it takes no undo step.
- This device also remembers it finished setup (`localStorage` `project-board:setup-done`), so an undo or an older client that resets the synced flag can't bring it back.
- The GitHub token and the bridge pairing stay per device, as in §2.3 and §17.5. Setup never renders, logs, or syncs them.

### 19.4 Forks
- `vite.config.ts` reads the production `base` from `BASE_PATH`, defaulting to `/project-board/`. The Pages build in the deploy workflow sets `BASE_PATH=/<repo name>/`, so a fork under any name works once Pages is set to GitHub Actions. E2E keeps the default base.
- The README's "Use it yourself" covers both paths: the hosted link (no fork) or a fork with Pages.

### 19.5 Leaving the demo (D-158)
- On the demo board the header shows a quiet pill beside the wordmark: **Demo board** (gray label) and **Leave demo** (a button with an exit icon, tooltip "Back to your own board"). It's gray, hairline-ringed, no fill, and smaller than the plan pills, so it never competes with them; it stays in the sticky header while the board scrolls. Below 900 px the label reads **Demo**; below 600 px the pill takes the wordmark's place (the wordmark stays the page's `h1` for screen readers) and shows only **Leave demo**.
- **Leave demo** also appears in ⌘K (only on the demo board) and under the demo hints in Settings → Sync and the tracker section, which no longer ask anyone to edit the address.
- Leaving loads the same page without `demo=1` (`location.replace`, so Back doesn't return to the demo), keeping a fork's base path, any other query, and the hash. Nothing from the demo is kept. Your own board opens as it was; a visitor who never finished setup lands on the welcome board (§19.1).

### 19.6 Use it as a Mac app (D-169)
- The hosted page installs as its own window in the Dock: Safari's **File → Add to Dock…** or Chrome and Edge's **Install**. `public/manifest.webmanifest` (name "Project Board", short name "Projects", `display: standalone`, relative `id`/`start_url`/`scope` so a fork's `BASE_PATH` just works, `--bg` as background and theme color) with `icons/` (one calm card on ivory: `icon.svg`, the source, rendered by `npm run icons` to 192/512 PNGs, maskable 192/512, and a 180 px `apple-touch-icon.png`). `index.html` adds the manifest, the touch icon, `application-name`, and the `apple-mobile-web-app-*` tags; the light and dark `theme-color` metas color the title bar.
- **No service worker.** Neither Safari's Add to Dock nor Chrome's install needs one, and a cache could serve a stale app or, worse, cache GitHub or bridge answers. The app already works offline from IndexedDB once loaded.
- **The nudge:** "Use it as a Mac app", in Settings (Basics, after Appearance, with **Don’t show again**) and on the tour's **Done** stop (with a close button). It shows only on a Mac, only in a browser tab (not when `display-mode: standalone` or `window-controls-overlay` matches, or `navigator.standalone`), never on the demo, and never after it's dismissed (`localStorage` `project-board:dock-nudge-dismissed`, per device). **One recommended path (D-175):** "Its own window, Dock icon, and menus, in a small download.", **Get the Mac app** (below), and the gray macOS line. Then one gray line for the Dock app, for this browser: "Or, without a download: in Safari, choose File → Add to Dock…", "… in Chrome or Edge, click the install icon at the right of the address bar.", or, in Firefox, "… open this page in Safari and choose File → Add to Dock…". With sync on, a note: "Either app keeps its own storage. Sign in to sync there and your board comes along." With sync off, with a warning icon: "Turn on sync first: either app keeps its own storage, so without sync it opens with an empty board."
- Links to other sites open in a new tab (`target="_blank"`, `noopener`), which a Dock app hands to the default browser.
- **The Mac app (D-172):** "Project Board.app", a native window around the hosted site, built from `mac/` (Swift sources in `mac/Sources/`, WKWebView, no Xcode project) by `npm run mac:build` into a universal, ad-hoc signed bundle and `Project-Board-mac.zip`. It loads `PBStartURL` from its Info.plist (the hosted site; a fork builds with `PB_APP_URL`), keeps the site's own origin, and uses the default persistent website data store under its bundle id (`io.github.<owner>.<repo>`), so its storage is its own, like the Dock app's. Its user agent is Safari's plus `ProjectBoardMac/<version>`: the page treats it as Safari (D-148's reach rules, Download a backup) and names the device "Mac · Mac app".
  - **Window:** one window that remembers its size and place (`setFrameAutosaveName`), opening on `--bg` (light or dark, from the system) and shown at the first finished load, so it never flashes white; after that the transparent title bar takes the page's own background (`underPageBackgroundColor`), so a board forced to light or dark gets a matching title bar. Closing it keeps the app in the Dock; clicking the Dock icon brings it back. **Quit** hides the window, sends the page `pagehide` (the board and backup flush there, §2.5) and quits within 2 s.
  - **Menus:** Project Board (About, **Settings…** ⌘, which clicks the header's Settings button, Hide, Quit), File (**Open in Browser** ⇧⌘O, Close), Edit (Undo/Redo, sent to the page first, so the board's ⌘Z still works; Cut, Copy, Paste, Select All), View (Reload ⌘R, Actual Size ⌘0, Zoom In ⌘+/⌘=, Zoom Out ⌘−, remembered; Full Screen ⌃⌘F), Window, Help (the README's "Get the Mac app").
  - **Links:** the app's own pages (same origin, under the start path) stay in the window; every other site, `target="_blank"` or not, opens in the default browser. The bridge's Allow page (any loopback address) opens in a small window of the app sharing the page's process, with `window.opener` intact, as a browser popup would; `window.close()` and the page's "Return to Project Board" close it. Claiming (D-135) connects either way.
  - **Files:** downloads (Download a backup) ask where to save in a sheet, defaulting to Downloads, so macOS asks no folder permission; `<input type="file">` (Restore from backup file…, capture images) gets an open panel; `alert`/`confirm` get sheets. No File System Access, as in Safari, so the backup file without a bridge is Download a backup.
  - **Offline:** with no network at launch it tries the web cache once, then shows "Can't reach Project Board" with **try again**. A crashed web process reloads.
  - **Lean:** one web view, no helper processes beyond WebKit's own, no timers or background work of its own while idle (voice adds only the shortcut's event handlers); WebKit throttles the page while the window is hidden or minimized, as Safari does. About 500 KB unzipped.
  - **Distribution:** no Developer ID, so it's ad-hoc signed and macOS asks once (README: Open Anyway in Privacy & Security; Control-click → Open on macOS 14 and earlier). The `Mac app` workflow builds and smoke-tests it on every push and attaches the zip to the GitHub Release of a `mac-v<version>` tag matching `mac/VERSION`.
- **Voice in the Mac app (D-187).** Hold a shortcut anywhere on the Mac, speak, and get a transcript plus action cards (a Slack message, a to-do, a note, a status draft) that do nothing until you press Send or Add. The Mac app does the capture, the live words, and the panel; the bridge (§18) does the accurate pass, the cloud engines, intent, and Slack. Sources are split by job in `mac/Sources/`: `HotKey`, `AudioCapture`, `Engines`, `BridgeClient`, `LoginItem`, `Settings`, `VoiceController`, `TestMode`, `VoicePanel/` (SwiftUI), and `Logic/` (pure, unit-tested: the word diff, settling to the final text, the shortcut's state machine, the silence detector, the live session with engine fallback, and the bridge's JSON).
  - **Shortcut:** default **Right Option** (⌥), hold to talk; a quick tap (under 0.35 s) latches and listening stops after 1.5 s of quiet, 8 s with nothing heard, or 5 min. **Tap once** mode is the same latch for every press. Presets (Right Option, Right Command, ⌃⌥Space, ⌥Space, F5) or a recorded combination in Voice Settings. Another key pressed within 0.35 s of a single-modifier shortcut (⌥E, say) means typing, not talking, and cancels quietly. A single modifier key needs Accessibility, which macOS asks for once; until it's granted ⌃⌥Space works too (a Carbon hotkey needs no permission), and the app re-installs when the permission changes. **Esc** cancels; it is a hotkey only while the panel is on screen, so it never steals Esc from other apps otherwise. Pressing the shortcut while cards wait listens for a spoken command, the same phrases as §20.1: "send it", "cancel" or "discard", "change to Sam" (who it goes to), or "make it …" (the text).
  - **Login and menu bar:** "Open at login" (`SMAppService.mainApp`, on by default in onboarding, also in the menu and Voice Settings). A login launch, or `PB_MENUBAR=1`, starts as a menu bar icon only (`mic`, `mic.fill` while recording): no window, no Dock icon, and **the board isn't loaded** until something needs it. The menu: **Start Voice** (the shortcut as its subtitle), **Open Board**, **Voice Settings…**, **Open at Login**, **Quit Project Board**. Opening the board shows the Dock icon; closing its window hides it again.
  - **The panel:** a borderless, non-activating floating panel on every Space, 540 pt wide, near the top center of the screen with the mouse, so typing elsewhere is never interrupted until you click into it. Cards in a `GlassEffectContainer` with Liquid Glass (`glassEffect(.regular)`) on macOS 26; `.regularMaterial` before that; a solid surface with Reduce Transparency. States: **Listening** (red dot plus the word, an esc keycap, the live words with new ones fading in and changed ones cross-fading, a level glow on the edge), **Refining…** (a shimmer over the words while the accurate pass runs), then **Transcript** (or **Quick transcript** with a line saying why) with corrected words cross-fading in place, and action cards staggered 40 ms apart. Each card: kind icon and title, the target card name, an editable message, recipients as chips with a people search (Slack), date and repeat chips (to-dos), and Send/Add (accent) and Discard. Sending shows a check, then a toast "Sent to Sam Lee" with **Undo** for the bridge's undo window; failures stay on the card in words with Copy text and Open Slack. The panel closes itself once every card is done. Motion is a spring (0.35 s, damping 0.85) on transforms, opacity, and SwiftUI's own layout animation; Reduce Motion keeps only fades of 0.12 s.
  - **Engines:** live words come from Apple's `SpeechAnalyzer`/`SpeechTranscriber` on macOS 26 (with the board's card names, people, and terms as context), `SFSpeechRecognizer` with on-device recognition before that (never Apple's servers), or the bridge's cloud live engine when the bridge reports it usable. Any engine failure switches once to the next and replays the clip so no words are lost. On stop, the clip goes to the bridge's accurate engine when it's installed (15 s limit); otherwise the live text stands. The footer names the engine with the bridge's own labels (`/voice/status.labels`), the cloud quota, and, once, "Want more accurate text?" with Download. Audio is 16 kHz mono, kept in memory for the session only, and never written to disk.
  - **The bridge:** `BridgeClient` talks to `http://127.0.0.1:47321` as a native client: no `Origin` header, a token from its own pairing (Voice Settings → **Connect** opens the bridge's Allow page in a small window, `/pair?client=mac&challenge=…`, then claims with the verifier), kept in the Keychain (`<bundle id>.bridge`), and cleared on a 401. The cloud key is typed into a secure field in Voice Settings and sent once to `/voice/speechify/key`; the app never stores, logs, or shows it.
  - **The board:** the page sees `window.projectBoardMac = { version, voice: true }` (frozen, before its own scripts) and posts `pbVoice` messages to the app (§20.1): `open` starts voice as the shortcut would, `settings` and `add-speechify-key` open Voice Settings, `download-model` starts the accurate model's download, and `prefs` sets the live engine and the accurate pass on this Mac. The app reads cards and applies to-dos and notes through `window.__pbVoice` (§20.1), loading the board first if a menu bar launch hadn't; Slack messages it sends itself.
  - **Permissions:** onboarding asks for the microphone and speech recognition (the Info.plist's usage strings say why) and, for a single-key shortcut, Accessibility; Done waits for the microphone and says so. Voice Settings has the shortcut, the live engine, the accurate pass (its model's download state), the cloud key, voice commands, Open at login, and the bridge connection.
  - **Cost (measured, Apple silicon, board open, idle 60 s after 25 s):** the app process 0.67% CPU and 26 MB footprint, against 0.73% and 24 MB for 1.0.1; with WebKit's processes about 1.8% and 229 MB, as before. A menu bar launch: 0.01% CPU and 19 MB, with no WebKit at all. Nothing polls while idle; the 0.1 s ticker and the audio engine exist only while recording.
- **The download (D-172; D-175 makes it the one recommended path above):** **Get the Mac app** is a button-styled link with a download icon to `https://github.com/<owner>/<repo>/releases/latest/download/Project-Board-mac.zip`, from the page's `<owner>.github.io/<repo>/`, else the upstream repo), then, in `--text-3`, "macOS asks once, since it isn’t signed by Apple yet: open it, then click Open Anyway in System Settings → Privacy & Security." Neither app shows the nudge (the Mac app's user agent token).
- **The first-open sheet (D-182).** The click starts the download (the link opens it in a tab of its own, so the board stays) and opens a small sheet over Settings or the tour: a modal `<dialog>` (top layer, everything behind inert), a solid `--surface` card on `--scrim`, opacity plus scale .96→1 and y 4→0 in, a fade out; reduced motion keeps only the fades. "Open the Mac app the first time"; "Your download has started. Move **Project Board** from Downloads into Applications, then double-click it."; the one-line why, "The app isn’t signed by Apple yet, so macOS asks once." (also its accessible description). Three numbered steps, each with a drawing in plain HTML and CSS (the app's own icon, never Apple's artwork or screenshots), the button to click ringed in `--accent` with its word in ink:
  1. "When macOS says “Not Opened”, click **Done**, not Move to Trash." Drawing: “Project Board” Not Opened, Move to Trash, **Done**.
  2. "Open System Settings → Privacy & Security, scroll down to Security, and click **Open Anyway** next to Project Board. Enter your Mac password if it asks." **Open Privacy & Security** links `x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension` (no `target`; the browser asks before opening System Settings), and the gray line under it always gives the path: "If nothing opens, choose Apple menu → System Settings, then Privacy & Security." Drawing: Security, “Project Board” was blocked to protect your Mac, **Open Anyway**.
  3. "Open Project Board again and click **Open Anyway** to confirm. From then on it opens like any other app." Drawing: Open “Project Board”?, Done, **Open Anyway**.

  Then, gray, "On macOS 14 or earlier: Control-click Project Board in Applications, choose Open, then click Open.", **Download again**, and **Got it**. Esc, ×, Got it, or the scrim close it; Tab stays inside; keys never reach Settings, the tour, or the board behind it; focus goes back to **Get the Mac app**. At 600 px and wider each drawing sits beside its step so the sheet fits a 900 px window.
- **The same steps everywhere else (D-182):** the README's "Get the Mac app", the release notes (`mac/release-notes.md`, used by the workflow for a new tag), and **Read me first.txt** in the zip: `Project-Board-mac.zip` holds a **Project Board** folder with the app and that file, whose help link follows `PB_REPO`.

### 19.7 Tests
- **Unit** (100%): the notice order (`src/logic/notices.ts`), the demo flag and the exit address (`src/logic/demo.ts`), the device and what it says about the bridge (`src/logic/platform.ts`), the show rule, the stops for each availability and where the tour lands when they change, moves, the tour's chat choice, `completeSetup`, the install command, the flag's default for boards saved before it existed, the coach mark's placement (every side, the docked card, clamping) and spotlight, and §2.4's parser, URLs, and messages.
- **E2E** (`e2e/setup.spec.ts`): a first run landing on the welcome board with the field focused and no tour; a first item typed with no clicks (name, Enter, item) and saved; an empty Start; Take the tour starting at Sync with focus back on it at the end; a run without a bridge through every stop, arrow keys, and Done surviving a reload by the synced flag alone; a bridge offering chat with every stop and Chat to-dos pre-on and applied at the end; switching it off; Skip persisting, Run setup again, focus trap and restore; the demo never showing it; Try the demo; an existing board never seeing it; the Sync stop's cards; following the target on resize; reduced motion; and 390 px. `e2e/sync.spec.ts` covers §2.4's cards: links, parsing, every error, the public warning, Change, and reduced motion. `e2e/reach.spec.ts` covers the §17.5 reach states on an https origin. `e2e/platform.spec.ts` covers the needs-a-Mac line: Windows (no install steps, no Connect, the switches, gray, no bridge request), a switch a Mac turned on, an iPhone at 390 px, and a Mac with the installer pointer, with axe. `e2e/tracker.spec.ts` covers §9.1's order: the sign-in banner waits while Not backed up shows, then appears once it's snoozed. `e2e/backup.spec.ts` covers §2.5: the header notice (Remind me in a week across a reload and its return a week later, the demo, the phone dot), the tour's tag and the persist request at its end, the storage line (kept, may be cleared in gray with the Safari detail, not reported), the bridge's file (debounce, unchanged boards skipped, page hide, Show in Finder, macOS refusing Documents, a bridge without backups) through `e2e/backupBridge.ts`, a mocked save picker (write, change, the permission prompt, Stop), Download a backup, restore with validation and confirm, and axe in light and dark. `e2e/demo.spec.ts` covers §19.5: the pill only on the demo, leaving with the saved board byte-for-byte untouched by demo edits, Back not reopening the demo, the rest of the address kept, Try the demo then Leave demo landing on the welcome board, ⌘K, Settings → Sync and the tracker section, gray tokens and axe in light and dark, and 390 px. Every other spec starts past setup through the `setupSeen` fixture option. `e2e/signin.spec.ts` covers §2.6 against FakeBridge's device flow (`e2e/githubBridge.ts`) and FakeGitHub's account endpoints: the code card, create and pick, the install step, cancel and setup problems, pairing first, sign out, renewing, and the token cards without the capability. `e2e/dock.spec.ts` covers §19.6: the manifest and icons, the nudge's visibility (Mac tab, emulated standalone, the Mac app's user agent, demo, dismissed) in Settings and the tour, the one path (the Mac app link, the macOS step and the single Dock line in gray, per browser, inside Basics), and the standalone Allow hint. `e2e/platform.spec.ts` also checks that a Mac says the requirements line once, above Connect. `mac/test-build.sh` (`npm run mac:test`, the macOS CI job) builds the app and checks the bundle, Info.plist, both architectures, the ad-hoc signature (also after unzipping), the zip's size, a fork's URL and bundle id, rejected URLs, and, with `PB_SMOKE_URL`, launches it on a served build until the board renders. `src/logic/dockApp.ts` (the Mac app token, the download address, the Privacy & Security address) is at 100%. `e2e/dock.spec.ts` also covers the first-open sheet: the download request, the three steps and drawings, the Settings link and its fallback line, the why as the description, a solid card and gray words, Esc closing only the sheet with focus back on the link, Tab kept inside, Got it and the scrim, reduced motion, and axe in light and dark. `e2e/bring.spec.ts` covers Bring your board: the token cards at an existing repository through to the remote board on screen, Back and Not now, the bridge's sign-in card with pairing and an existing repository preselected, Restore from a backup file (confirm, and a bad file), the browser and Mac app wording, gray tone, 390 px, and axe. `mac/test-build.sh` checks Read me first.txt in the zip (each step, the why, the help link, a fork's link). `mac/test-unit.sh` (the macOS CI job, D-187) runs the voice logic's unit tests: the word diff and settling to the final text, the shortcut state machine (hold, quick-tap latch, tap mode, silence, nothing heard, the limit, Esc), the silence detector, spoken commands, the bridge's JSON (status, actions, people, send results), and the live session's engine fallback with fake engines. `mac/test-build.sh` also checks the microphone and speech usage strings, `window.projectBoardMac` in the smoke run and the board handing the app `window.__pbVoice`, a menu bar launch (no window, the status menu), and the scripted voice session `mac/Tests/voice-script.json` played through the real panel with a fake bridge and board (`PB_VOICE_SCRIPT`), which also takes the panel screenshots for the review log.

---

## 20. Voice (D-185)
Voice lives in the **Project Board Mac app** (§19.6): hold a shortcut, say what to add or send, and confirm what it proposes. The app records and transcribes; the private bridge turns the words into actions (`POST /voice/intent`) and sends chat messages; the page applies what belongs on the board. Provider names are never in this repo: the page shows the bridge's `labels` and otherwise says "cloud live" and "accurate".

### 20.1 The Mac app and the page
- The app says it's there with `window.projectBoardMac = { version, voice: true }` and listens on `window.webkit.messageHandlers.pbVoice.postMessage({type})`, where `type` is `open` (the voice panel), `settings` (its voice settings), `download-model`, `add-speechify-key`, or `prefs` (with `{prefs}`, §20.3).
- Only then, once the board is up, the page sets `window.__pbVoice` (frozen): `cards()` → `[{id, title}]` (live, non-archived cards in board order, for the intent request); `apply(action)` → `{ok, cardId?, cardTitle?}`; `prefs()` → `{live, accurate}`. It also offers `snapshot()` and `jump(ref)` for spoken questions (§20.6) and `focusedField()` and `insertText(text)` for dictation (§20.7). Actions are validated (`src/logic/voice.ts`, zod); anything else answers `{ok: false}`.
  - **todo** `{cardId|null, text, due?, repeat?}`: one check item at the end of the card (or the Inbox, D-181, when the id is null or no longer a live card), dated through the date rules (never before today) and repeating through §5.7.
  - **note** `{cardId|null, text}`: a voice note (§5.8) on the card, or the Inbox.
  - **status_draft** `{cardId}`: shows the card's status row and opens its AI draft (D-176) when AI is ready; it never saves or posts anything.
  - **slack_message**: not the board's. The app sends it after its own confirm (or offers Copy and open Slack), so the page answers `{ok: false}` and never calls `/slack/send`.
- Each todo and note is **one undo step** with a toast ("Added to Pricing launch" / "Note added to Pricing launch") and Undo, and the board jumps to it (to the title of a collapsed card).
- **Card matching** for a spoken card name reuses the chat ranking (D-164) with a lower bar (2 points, 2 ahead of the next), so a name said once is enough; a tie goes to the Inbox, never a guess.
- **Spoken commands** while confirming ("send it", "send", "cancel", "discard", "change to <name>", "make it <text>"), word counts, and the quota line are pure helpers in `src/logic/voice.ts` the app can share.

### 20.2 The header mic
- A 32 px gray icon button (the header's `.iconButton`, `--text-3`) named "Voice", after ✨, only on a Mac (D-166) and hidden under 600 px. It's as quiet as the other header icons, so DO TODAY, DO TOMORROW, and ADDRESS stay the loudest things on screen.
- In the Mac app with voice it posts `{type: 'open'}`. In a browser (or an older app) it opens a small popover: "Voice works in the Project Board Mac app" (or "Voice needs the latest Mac app"), one gray sentence, and **Get the Mac app** (the release page, §19.6).

### 20.3 Settings → Voice
In Connections, after Assist; `data-settings-section="voice"`. It reads `GET /voice/status` only while Settings is open: every 1.5 s while the model downloads, every 15 s otherwise.
- **Not in the Mac app** (a browser, the demo, another device): one gray line on what voice needs. In a Mac browser it points to Basics' **Use it as a Mac app** (one download path, D-175), or links the release page itself when that offer was dismissed. An older Mac app gets "Voice needs the latest Project Board Mac app." with **Get the latest Mac app**. No bridge request.
- **Unpaired:** "Voice runs through the bridge on your Mac. Connect it under {tracker}."
- **A bridge from before voice** (contract below 3 or 404): "Update the bridge to use voice." with Update now (§17.7) or its command. Hold voice polling during updates and restarts and discard stale replies. Show board pairing, offline, and status errors separately. Native voice pairing is independent and managed through Open Mac voice settings.
- **Compact status** (D-194): show model download needed, progress, pause, ready/shared, unsupported or failure while folded. The model card comes first. Advanced voice holds the cloud key and word budget controls.
- **Shortcut:** "Set in the Mac app" with **Change** (`settings`).
- **Live text while you speak:** a radio pair, **On this Mac** (Apple's on-device speech, the default) or **{labels.speechify} cloud live**, which is disabled until a key is connected and falls back to On this Mac when it's removed.
- **Accurate final pass** (on by default), with the Voice ⓘ (§18.10). Both choices are device-only (`localStorage`); each change is posted to the app as `prefs`.
- **The accurate model card** (`{labels.accurate} model`): Not installed with "Download (about 3 GB)" (`POST /voice/model/download`); "Downloading… 1.2 of 3.0 GB" with a bar (a full-width fill scaled with `transform`, never `width`; `role="progressbar"`), **Pause** (`POST /voice/model/pause`) and **Cancel** (`DELETE /voice/model`); Paused with **Resume**; **Ready** (green dot and word) or "Ready · Using {labels.sharedSource}’s copy" (no Remove: it isn't ours); **Remove** after a confirm; a plain-words error (for example "Not enough free space (about 3 GB). Free some up, then try again."; the bridge's code is never shown) with a warning icon and **Try again**; and "Needs an Apple Silicon Mac" with an info icon.
- **The cloud live card** (`{labels.speechify} cloud live`). *Not connected:* optional, "each person uses their own key", three numbered steps, **Create account** (the provider's sign-up page, from `labels.signupUrl`; https only, and hidden when the bridge sends none, so the public repo never hard-codes a provider's address) and **Add your key**, which asks the app (`add-speechify-key`) or, without it, opens the bridge's voice setup page (`GET /setup?step=speechify`). A key the bridge refused or a lost key is told in words, never as a code. *Connected:* "Connected · Key •••• {last4}", a words meter ("412,300 of 500,000 words left", `role="meter"`; at 90% used it turns `--warn-text` with a warning icon and "Almost out"), "Resets Jan 1 · 3 h 12 min this month · $4.10" from the bridge's report, **Monthly word limit** (1,000–100,000,000, `PUT /voice/speechify/limit`), **Replace key**, and **Remove** after a confirm (`DELETE /voice/speechify/key`). **The website never has a field for a key**, and never shows more than the last 4 characters.
- **Slack:** whether the bridge can send ("messages go out from the Mac app after you confirm each one") or not ("voice offers Copy and open Slack instead").
- **Open at login:** a gray note that the Mac app sets it.

### 20.4 The one-time offer
After voice was used on this device (the app's first `cards()` or `apply` sets a flag) and the bridge says the accurate model is `not_installed`, a quiet line under the header, last in the notice budget (§9.1): "Want more accurate voice text? The accurate model runs on your Mac." with **Download (about 3 GB)** and × ("Don’t offer the accurate model again"). A hairline, no fill, gray: an offer, not a warning. One status read per page, never on the demo or unpaired; Download or × ends it for good on this device.

### 20.5 Tests
- **Unit** (100%): action validation (`type` or `kind`, bad ones dropped, at most 10), card matching, applying todos and notes (Inbox, dates, repeat), spoken commands, word counts, the quota line, the status reader and its fallbacks (a malformed `last4` is dropped), the model and quota lines, the limit parser, prefs, the offer rule, notes and their merge, undo, and the v5 → v6 migration.
- **E2E** (`e2e/voice.spec.ts`, against `e2e/voiceBridge.ts`): a browser's explanation with no inputs; download with progress, pause, resume, ready, remove after a confirm, and cancel; shared, error with Try again, and unsupported; cloud live not connected (steps, Create account from the bridge's label and hidden without one, Add your key to the app or the bridge's `/setup?step=speechify` page, a key problem in words, no key field) and connected (last 4, words left, the limit with a bad value, the engine choice posted to the app, Replace and Remove); Slack sending off; an old bridge; unpaired; axe in light and dark; `__pbVoice` only with a voice-capable app, a note and a to-do each with Undo, the Inbox, and a chat message answered `{ok: false}` with no `/slack/` request; the header mic's popover and its message to the app, and no mic on Windows; typed notes, Esc, Undo, the voice mic, and the fold; and the offer (once, ×, Download, never with the model).

### 20.6 Asking the board (D-190)
- A spoken question ("What's due today?", "Did I promise Sam anything?") gets a short answer in the voice panel, from the board alone. The Mac app sends clear questions straight to `POST /voice/ask` (bridge contract 4); anything else goes to intent as before, which can answer `{type: 'question'}` to send it there instead.
- **The snapshot** is built by `__pbVoice.snapshot()` for that one request and never kept, logged, or synced: `{today, cards: [{id, title, status?, notes?, items: [{id, text, due?, plan?}]}], chat: [{text, askedBy?, due?, channel?}]}`. Live cards in board order (at most 150); open items in card order (60 a card) with their due date and plan (`today`, `tomorrow`, `overdue` for Address); the current status unless deleted or archived; the newest 5 notes; open chat to-dos with who asked. Ids that aren't plain (`[A-Za-z0-9_.:-]`, 1–80) are left out; every line is cut to 300 characters. Pure helper: `boardSnapshot` in `src/logic/voiceAsk.ts`.
- **The answer** is plain text (at most 600 characters, markdown stripped by the bridge) and up to 5 refs to cards and items that were in the snapshot. The panel shows it as text only in a "From your board" card with Copy and a link per ref (its words, the card's title, an arrow); a link calls `__pbVoice.jump(ref)` (`askJump`: an item, or a card's title; `{ok: false}` for anything no longer live) and brings the board forward. Chat to-dos are never links. There's no spoken read-back.
- An older bridge answers 404: "Asking about your board needs a newer bridge. Update it from Project Board's Settings.", with Copy for the question.

### 20.7 Dictating into a board field (D-192)
- In the Mac app, with a board text field focused when the shortcut goes down, the words are typed into that field instead of becoming actions: no intent request. The panel says "Dictating into {field}" while you speak, runs the accurate pass as usual, types the final text at the caret, and confirms "Typed into {field}" (green check and words). If the field lost focus, it says so, with Copy.
- `__pbVoice.focusedField()` → `{kind, label}` or null. Board fields carry `data-voice-field`: `item`, `title` (card title), `status`, `note`, `draft` (update draft), `search` (⌘K), `quickadd`; any other plain text field is `text` with its own label. Passwords, read-only and disabled fields, and any marked `data-voice-field="off"` are null. Labels name the card: "Item on Launch checklist". Pure helper: `boardField`.
- `__pbVoice.insertText(text)` types through the browser's own editing command (`insertText`), so React's change handler runs and the field's own undo works as for typing; a fallback uses the element's value setter and an input event. Spacing joins the words to what's around the caret, and a field's `maxLength` is respected (`dictationInsert`). Never `innerHTML`.
- The app only asks when the board window is in front with its web view focused; it never loads the board for this. The cloud live engine gets the field's type (`form` for items, titles, and Quick add; `document` for status and drafts; `comment` for notes; `search`; `unknown`) and label.

### 20.8 Replies in a thread (D-191)
- "Reply to Sam's last message: …" With `supports: ['thread']` in the intent request, the bridge finds Sam's newest message the person can see and answers a `slack_message` with `thread: {channel, ts, preview, from}`, addressed to that conversation. The panel shows "Reply in thread": who wrote it and where, the first words of the original (at most 160 characters, shown, never kept), then the reply, editable; the conversation can't be changed. Send, "send it", and the 10 s Undo work as for any message; `POST /slack/send` gets `thread_ts`. Nothing sends without that confirm.
- No message from that person: `replyNotFound`, and the card says "Couldn't find a message from {name} to reply to. This sends as a new message." with a warning icon, addressed to that person.
- An app that doesn't send `supports: ['thread']` (1.1.0) gets a plain message to the person, never a reply it would post at the top of a channel.

### 20.9 Transcript history on this Mac (D-193)
- The Mac app keeps the last 20 final transcripts (actions, questions, and dictation) **on this Mac only**: `~/Library/Application Support/{bundle id}/Voice/history.json`, the file 0600 and its folder 0700 from the moment they exist, excluded from backups, never synced, never sent to the bridge beyond the request it was spoken for, and never in this repo. Saying the same thing again moves it to the top.
- **Where:** the panel (⌘Y while the panel is up, or its clock button) and Voice Settings → History. Each entry has Copy, Use again (runs it again as if just said: actions or an answer, never a dictation), and Delete; Clear all empties it. "Keep my last 20 transcripts on this Mac" (on by default) turns it off and deletes the file.
- **Tests:** unit tests for the list and the file (permissions, backup flag, no temp files left, empty deletes it); the scripted session checks the file's mode, its count, and that clearing removes it, and that no transcript reaches the log.

---

### 20.10 Voice recovery and review (1.3, D-195)

- Native voice checks bridge health independently of website pairing. A missing or rejected pairing, offline bridge, old contract, ongoing update and failed status read have different recovery paths. Check status after pairing or updating; never resubmit a waiting transcript until **Retry**. Contract 3 supports intent; questions need 4.
- While visible, refresh downloads and pending key checks every 1.5 s. Settings checks other states every 15 s. During `runtime` and `verify` show preparation and verification, not stalled byte counts. During transfer show available byte progress. Never ask for a key just because its check is pending.
- A Slack draft can start empty. Ambiguous and approximate matches are suggestions, not recipients. Show distinguishing handles when supplied. Require nonblank text, resolved recipients and explicit confirmation for both spoken and clicked sends.
- Start the 30-second timer only for idle results. Interaction renews it; editing, pairing, active operations and Undo take priority. No automatic timeout with VoiceOver. Simple greetings work locally without a board snapshot. For unsupported requests, only predefined category counts enter the local feature request list. Voice Settings can copy the counts or clear them.
- Test with the fake bridge in `mac/Tests/voice-recovery.json`, Swift logic checks and `e2e/voice.spec.ts`. Never use a real account for a smoke test.

---

## Appendix A: Kickoff prompt (paste into the build tool)

> Read `SPEC.md` and `CLAUDE.md` fully before writing code. Build the app exactly as specified, milestone by milestone (§15). After each milestone: run unit and E2E tests, then do the §14.4 screenshot review loop (at least 2 passes), fix every issue, log the fixes in `docs/ui-review-log.md`, and commit with a message like `M3: items editor`. Don't move on while any test or check fails. If the spec is silent on something, choose the option most consistent with §11–§12 (calm, gray by default, Apple-smooth) and note it in `docs/decisions.md` rather than asking. Never commit tokens or real data. Start with M0 and create the GitHub repo `project-board` with Pages enabled via GitHub Actions.
