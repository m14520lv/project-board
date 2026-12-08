# Decisions

Choices the spec didn't cover, or where two parts of the spec (or `SPEC.md` and `CLAUDE.md`) disagree. Each entry names the spec section it touches. Newest entries go at the bottom. Any of these can be changed later.

---

## Contradictions resolved

### D-01 · Hard-coded pill colors vs. "never hard-code colors" (§6, §7, §8 vs. CLAUDE.md)
The spec gives literal hex values for the pills, the priority badge, the Address bar, and the jump-to flash. **Decision:** all of them become named tokens in the token stylesheet (`--pill-today-bg`, `--pill-today-text`, `--pill-tomorrow-*`, `--pill-address-*`, `--badge-hi-*`, `--flash-bg`), using the spec's exact values. Components only reference tokens.
- Dark values the spec omits: the priority 1–3 badge reuses the dark DO TODAY pair, and the flash uses the dark DO TOMORROW background.

### D-02 · Non-transform animations named in the spec (§5.4, §8, §12 vs. "animate only transform and opacity")
*Approved by the user, 2026-12-02.* The rule exists to ban **layout-triggering** properties. Small paint-only transitions are allowed, and `CLAUDE.md` now states the exception precisely: `color`, `background-color`, `border-color`, `fill`, and `stroke-dashoffset`, each ≤ 700 ms, and never `box-shadow`, `filter`, or `backdrop-filter`. **Decision:** the spec'd designs are built as written:
- **Checkbox fill:** a `background-color` (or SVG `fill`) fade to `--check` (140 ms), with the press to scale .9.
- **Tick:** drawn with `stroke-dashoffset` (180 ms, 60 ms delay).
- **Done text:** a `color` fade to `--text-3` and a strikethrough in `--text-4` (200 ms).
- **Flash:** a `background-color` fade from `--flash-bg` to transparent (700 ms).
- Under `prefers-reduced-motion`, these paint fades shorten to ≤ 120 ms.

### D-03 · Overdue pill "at about 60% opacity" vs. 4.5:1 contrast (§5.3 vs. §13)
Putting the whole pill at 60% opacity drops the text to about 2.4:1. **Decision:** the 60% applies to the pill's background tint only. The text and icon stay at full `--warn-text`.

### D-04 · `--text-4` on real text vs. "decorative only" (§5.3, §5.4 vs. §11.1, §13)
The spec puts `--text-4` (about 2.6:1) on the "▸ Archived · N" toggle and shows archived rows at 55% opacity. Both would fail axe's contrast check (a serious violation).
- **Archived toggle:** uses `--text-3`, the lowest legible step, at 12 px. It still reads as very muted.
- **Archived rows:** the text uses `--text-3`. The 55% opacity applies only to the non-text parts (checkbox and markers).
- **Placeholders** ("Add a status…", "What's the latest?"): rendered as real `placeholder` text, which axe exempts, so `--text-4` stays on those as spec'd.
- **Tomorrow section (85% opacity, §8):** the opacity applies to the pill and checkbox. Item text stays `--text`, and the project tag stays `--text-3` at full opacity.

### D-05 · `--text-3` on `--surface-2` fails 4.5:1 (§11.1). This overrides the §11 token values.
`#73726E` on `#F5F4EE` measures 4.37:1. In dark mode, `#8F8D86` on `#2E2D2A` measures 4.15:1. *Approved by the user, 2026-12-02:* darken `--text-3` just enough to pass on all three surfaces in both modes, rather than promoting meta text to `--text-2`. That keeps the gray ramp's four steps distinct. I used the lightest value that passes everywhere with a small (~0.1–0.2) safety margin:

| Mode | Old `--text-3` | **New `--text-3`** | on `--bg` | on `--surface` | on `--surface-2` |
|---|---|---|---|---|---|
| Light | `#73726E` | **`#6E6D69`** | 4.92 | 5.18 | 4.70 |
| Dark | `#8F8D86` | **`#97958E`** | 5.74 | 5.18 | 4.59 |

- The suggested `#6B6A66` also passes (4.91 on `--surface-2`), but it sits closer to `--text-2`. `#6E6D69` keeps a clearer step.
- Ratios are WCAG 2.x relative luminance. They're re-checked by axe in E2E.

### D-06 · `StatusEntry` has no `updatedAt` or `deletedAt`, but merge needs one on every entity (§2.2 vs. §3)
**Decision:** `StatusEntry` gets `updatedAt: ISOTime` and an optional `deletedAt`. This is the initial schema, so `schemaVersion` stays `1`. `Settings` gets a single `updatedAt`, and the whole settings object merges as one entity (newer wins).

### D-07 · `deviceName` inside synced `Settings` (§3)
If it synced, every device would overwrite every other device's name. **Decision:** `deviceName` is stored per device in `localStorage` and never written to `data.json`. The default is derived from the platform and browser, e.g. "Mac · Chrome".

### D-08 · "Merge by entity id, newer `updatedAt` wins" vs. nested entities (§2.2)
If an item edit bumped the project's `updatedAt`, last-writer-wins at the project level would drop another device's item edits. **Decision:** merge is hierarchical.
- **Project fields** (title, color, order, collapsed, archivedAt) merge by `project.updatedAt`. Item and status edits do not bump it.
- **`lastTouchedAt`** takes the later of the two values.
- **Items** merge by their own id and `updatedAt`, and so do **status entries**.
- **Status after merge:** `status.current` is the newest entry without `archivedAt`. Every other entry goes into `history`, newest first.
- **Tombstones:** a tombstone wins whenever its `deletedAt` is newer than the other side's `updatedAt`.
- **"Three-way conflict retry" (§14.1):** read as "conflict handled with up to 3 retries and backoff". The merge is two-way per entity, with no stored base snapshot.

### D-09 · Restore and Import vs. "newer `updatedAt` wins" (§2.2)
A restored older version has older timestamps, so another device's next merge would quietly undo the restore. **Decision:** Restore and Import JSON rewrite every entity with `updatedAt = now`, and they tombstone any entity that exists now but is missing from the restored version. That way the restore wins on every device.

### D-10 · CSP meta vs. the Vite dev server (§2.3)
`script-src 'self'` blocks Vite's inline React-refresh preamble, and the HMR websocket isn't covered by `connect-src`. **Decision:** the CSP `<meta>` is injected only into production builds. E2E tests run against the production build (`vite preview`), so the CSP is exercised on every test run. GitHub Pages can't send headers, so `frame-ancestors` isn't available. This is accepted.

### D-11 · Priority scope: "only while effectively Today" (§3) vs. "Today or Address" (§7)
**Decision:** follow §7. Priorities are dense 1..n across every open Today **and** Address item in non-archived projects.

---

## Ambiguities: defaults chosen

### Dates and plans
- **D-12 · Due date on a non-workday (§5.5, §6).** For plan derivation, a weekend or holiday due date counts as due on the last workday on or before it. For example, a Saturday due date shows DO TODAY on Friday and DO TOMORROW on Thursday. The chip still shows the real date ("Sat"). The item becomes overdue or ADDRESS only once the real date has passed.
- **D-13 · "2d overdue" units (§5.5).** Counted in workdays, to match the rest of the workday math. Something due Friday and seen on Monday reads "1d overdue".
- **D-14 · "DO MON" generalization (§6).** Whenever the next workday isn't the calendar tomorrow (because of a weekend or holiday), the pill reads `DO <WEEKDAY>`, e.g. "DO MON", or "DO FRI" before a Thursday holiday.
- **D-15 · `@next week` and `@eow` (§5.4).** `@next week` means next Monday. `@eow` means the last workday of the current week, or of next week if today is already that day. A token only counts when it starts a word, so `bob@example.com` stays plain text.
- **D-16 · Auto-archive cutoff (§5.4).** A done item is archived when more than 7 calendar days separate its `doneAt` local date from today. Something done on Dec 1 is still visible on Dec 8 and archived on Dec 9.
- **D-17 · Quick-fixing a status in place (§5.3).** This counts as a touch (it updates `lastTouchedAt`), but it keeps the entry's date. It doesn't reset the overdue clock, because only "archive + new status" counts as a weekly update.
- **D-18 · "No status" warning start (§5.3).** Measured from `project.createdAt`.

### Priorities and the rail
- **D-19 · Priorities are stored raw and displayed dense.** Stored numbers can drift when an item stops being Today on its own (for example, a due date moves). The displayed number is always the dense rank (1..n), and stale numbers are cleared the next time that item is written.
- **D-20 · Address in the rail.** Address items share the one priority sequence with Today and sort the same way: numbered first, then stable order. Dragging an Address item into the Today zone re-plans it to today. Setting a priority on an Address item keeps it Address.
- **D-21 · Rail count "N left".** Counts open Address and Today items. Tomorrow items aren't counted.
- **D-22 · Archived projects.** Their items leave the rail and the priority sequence, and their stale and overdue pills are hidden. Collapsed projects still feed the rail.
- **D-23 · Project with no color.** The rail dot is a `--text-4` ring.

### Checking and undo
- **D-24 · Uncheck vs. Undo (§5.4).** Checking never changes `order`, so a plain uncheck returns the row to its old spot. It doesn't restore the cleared plan or priority. A due-driven plan comes back by itself because the due date is kept. **Undo** from the toast or ⌘Z restores everything, including plan and priority.
- **D-25 · Undo stack scope.** Per device and in memory, 50 steps. Commands store before and after snapshots of each entity, so an undo never clobbers changes that arrived from another device in the meantime.
- **D-26 · Item order.** Fractional `order` values (midpoint between neighbors) keep inserts on two devices from colliding. Ties break by id, and the values are renormalized when gaps get tiny.

### Editor
- **D-27 · Editable surface.** Item rows use an auto-growing `<textarea>` with a mirrored highlight layer behind it, which is what shows the inline token highlights. This keeps everything plain text. The card title uses the same component (single line, wraps up to 2 lines) instead of raw `contenteditable`. That's safer and behaves the same on Chromium and WebKit.
- **D-28 · "Last used kind" (§5.4).** Global, saved per device, and defaults to `check`.
- **D-29 · Backspace on a `text` row (§5.4).** A text row has no marker to remove, so the first press at its start merges it with the row above. Indent is kept when a marker is removed.
- **D-30 · Multi-line paste.** Leading `- `, `* `, `• `, `[] `, and `[ ] ` markers are stripped from each pasted line. Each line becomes a row of the current kind.
- **D-31 · Shortcuts off Mac.** ⌘ maps to Ctrl. ⌃⌘↑/↓ maps to Ctrl+Shift+↑/↓. The **N** shortcut and the ⌥ shortcuts only fire when focus is outside any text field (⌥ shortcuts: inside an item row). **Known risk:** Safari reserves ⇧⌘L for its sidebar and may not let the page override it. *Approved by the user, 2026-12-02:* **⌥L** (matched by `event.code === 'KeyL'`) is an always-working alias for the check ↔ bullet toggle on every platform. It's listed next to ⇧⌘L in menus and tooltips.
- **D-32 · Blurring an empty new project title.** The card stays, with an "Untitled" placeholder. Only Esc on an empty title removes it, as spec'd. Nothing is ever deleted without an explicit action.

### Layout and UI
- **D-33 · Masonry.** Native CSS masonry is used only if stable Chrome and stable Safari both support it at build time. Until that's verified, the board uses the JS shortest-column layout: cards go into the shortest column in data order, the DOM and tab order follow data order, and positions animate with Motion `layout`.
- **D-34 · Board alignment.** Columns are 300–380 px with a 16 px gap and are left-aligned with the header wordmark. Below 900 px, cards are full width (up to 640 px, centered).
- **D-35 · Header at 390 px.** The search pill shrinks to an icon button and "+ New project" shrinks to a "+" icon. Both keep their accessible labels.
- **D-36 · Primary button fill.** The solid `--accent` fill is used only for primary buttons inside dialogs, such as Save in Settings. The header's "+ New project" is a quiet ghost button, so nothing competes with the plan pills.
- **D-37 · Settings surface.** Settings opens as a right-side slide-over panel (glass, because it floats) with General, Sync, and History tabs. It's addressable by hash (`#settings/sync`, `#settings/history`), so clicking the error dot can deep-link into it.
- **D-38 · Tooltips.** A small custom tooltip (glass, 400 ms delay) that also shows on keyboard focus and is linked with `aria-describedby`.
- **D-39 · Theme.** `settings.theme` syncs across devices. `auto` follows `prefers-color-scheme`, and `light`/`dark` set `data-theme` on `<html>`. Dark shadows use low-alpha black, which is allowed because "no pure black" applies to surfaces and text.
- **D-40 · Fonts.** ~~`@fontsource-variable/source-serif-4`, self-hosted.~~ Superseded by D-52.

### Sync, data, and repo
- **D-41 · First-run init (§2.1).** A remote `data.json` of `{}` (or a 404) counts as uninitialized, and the app writes a fresh `BoardData`. A remote file that's non-empty but fails Zod validation is **never** overwritten. The app shows the error state and offers Export and Restore from history.
- **D-42 · Demo mode (`?demo=1`).** The seed is fake data, generated in code relative to "now" so it always shows Today, Tomorrow, Address, stale, and overdue states. Demo mode uses a separate in-memory store: it never syncs, never reads the token, and never touches the real IndexedDB data. Visual tests pin the clock with `page.clock`.
- **D-43 · "N changes waiting".** The number of local commands since the last successful push.
- **D-44 · CI scope.** *Approved by the user, 2026-12-02.* The Pages workflow runs typecheck, Vitest (with coverage thresholds), build, and then the **Playwright E2E suite on Chromium**, including axe and console-error checks but without visual snapshots. **Deploy depends on that job passing.** Visual snapshots and WebKit run locally before each milestone commit, because the screenshot baselines are platform-specific (macOS). Snapshot specs are tagged `@visual` and skipped in CI with `--grep-invert @visual`.
- **D-45 · Pre-commit secret check (§2.3).** A tracked `.githooks/pre-commit` script, enabled through `core.hooksPath` by the npm `prepare` script. It fails if any staged content contains `github_pat_` or `ghp_`.
- **D-46 · Base path.** Production builds use `base: '/project-board/'` for Pages. The dev server uses `/`.
- **D-47 · Data policy pending review (§2.1 policy note).** *User, 2026-12-02:* don't block on it. M0–M5 are local-only (IndexedDB). M6 builds GitHub sync as spec'd, but it stays **off until the user turns it on** in Settings → Sync and enters a token themselves. With sync off, the app makes no requests to `api.github.com`. The private data repo may be created empty (with `data.json` = `{}`), but no real data is written until the user confirms.
- **D-48 · Sync dot while sync is off.** A solid `--text-4` dot with the tooltip "Saved on this device · Sync is off". "Synced" uses `--text-3`. Amber and red are reserved for "waiting" and "error".
- **D-49 · Rail count at zero.** The "N left" count is hidden when nothing is left, so the empty rail header shows just the title and date.
- **D-50 · Touch copy.** Below 900 px, any instruction that says "hover" is rephrased as "tap", e.g. "Tap any task, then ☀."
- **D-51 · Portable lockfile.** *Revised by the user, 2026-12-02:* local installs always use the machine's configured npm registry. Nothing in the repo or in scripts overrides it.
  - **Lockfile:** `package-lock.json` only contains canonical `https://registry.npmjs.org/` URLs.
  - **Local installs:** npm's default `replace-registry-host=npmjs` maps those URLs to the configured registry. Verified with an empty cache: every tarball came from the configured registry, and none came from npmjs directly.
  - **Normalizing:** `scripts/normalize-lockfile.mjs` runs on `postinstall`, and as `npm run lock:fix` after `npm install <pkg>`, which skips root lifecycle scripts. It rewrites a `resolved` URL only when it's on the configured registry's host **and** ends in the standard `<name>/-/<name>-<version>.tgz` path for that entry. That way the tarball and its `integrity` hash are identical. Anything else fails loudly. The registry is read from `npm config` at runtime, so no host is hard-coded.
  - **Guards:** the pre-commit hook rejects a staged lockfile with any non-npmjs `resolved` URL, and CI keeps its own grep guard before `npm ci`.

### Typography
- **D-52 · One family, Apple-native type (§11.4).** *User, 2026-12-02.* The serif is dropped entirely, and the board should read like Apple's own apps.
  - **Stack:** `-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter", system-ui, "Segoe UI", sans-serif`.
  - **Inter fallback:** Inter (variable, latin and latin-ext) is self-hosted through `@font-face` rules named `"Inter"` in `src/styles/fonts.css`. Browsers only fetch a web font that's actually used for rendering, so on macOS and iOS, where the system font matches first, it's never requested. E2E asserts zero font requests on macOS (Chromium and WebKit), and same-origin Inter requests elsewhere (Linux CI).
  - **Role tokens:** `--font-wordmark`, `--font-rail-title`, `--font-title`, `--font-heading`, `--font-body`, `--font-status`, `--font-control`, `--font-meta`, `--font-pill`, and `--font-badge` are `font` shorthands, paired with `--tracking-*` tokens. Values are in SPEC §11.4.
  - **Controls:** buttons and search use 13 / 400, like macOS toolbar buttons. The mobile segmented control uses 500 for both states, so the selected label doesn't change width.
  - **`.tabular`:** the utility is `:root .tabular`, so it beats module classes whose `font` shorthand resets `font-variant-numeric`.
  - **Visual baselines:** intentionally regenerated for this change.

### M1: cards and local data
- **D-53 · Read-only status and items in M1.** The demo seed has to show truncating status text, an overdue status, and items, so M1 renders them read-only. The status row shows the label, date, Overdue pill, and text (full text in a tooltip). Items show their marker, indent, done styling, and the "Archived · N" count. The status editor arrives in M2 and the items editor in M3. "No items yet" uses `--text-3`, because it's real text rather than a `placeholder` (D-04). *M2:* the status row is editable and "No status yet" became the "Add a status…" input (D-65). *M3:* items are editable (D-70), and an empty card shows the "Add item" line instead of "No items yet".
- **D-54 · Last-edited label.** It follows the §5.2 examples exactly: "Edited just now", then "12m ago", "3h ago", "Yesterday", a weekday within 6 days ("Mon"), then "Nov 28", adding the year when it differs. The tooltip carries the verb: "Edited Wed, Dec 2, 2026 at 9:18 AM". A future timestamp from clock skew reads "Edited just now". The first draft prefixed every label with "Edited", but the review loop showed it crowded long titles (see `ui-review-log.md`, M1 pass 1).
- **D-55 · Unreadable local data.** If the saved board fails validation, the app keeps the raw value under `board-backup-<timestamp>` in the same IndexedDB store, starts with an empty board, and shows a toast. If IndexedDB itself is unavailable, the board runs in memory, and a toast says changes will be lost on reload. A failed save shows one toast until a save succeeds again. Nothing is ever silently discarded.
- **D-56 · ⋯ menu contents in M1.** Color (9 swatches plus None, in a 5 × 2 grid of `menuitemradio`s) and "Delete project…", which asks for confirmation in the same popover and then shows an Undo toast. Collapse and Archive join the menu with M7, where their animations are spec'd. Color changes don't count as a touch (§5.2).
- **D-57 · Toast Undo targets its own step.** Every commit returns its undo step. A toast's Undo reverts that exact step: it pops the stack if the step is still on top, and otherwise applies the inverse as a new step, so later edits survive. ⌘Z / ⇧⌘Z (Ctrl off Mac) act on the board only when focus is outside a text field. Inside one, the browser's native text undo runs. *M3:* item rows are the exception. There, ⌘Z / ⇧⌘Z run the board's undo with typing groups (D-68).
- **D-58 · Draft project.** A project created with N or "+ New project" stays a draft until its title is first committed. Esc on an empty draft removes it and drops its creation step, so ⌘Z can't bring back an empty card. Enter or blur commits it; a blurred empty title becomes "Untitled" (D-32).
- **D-59 · Masonry animation.** The layout (D-33) is a pure function in `src/logic/masonry.ts`. Cards are absolutely positioned and Motion animates `x`/`y` with the §12 layout spring. Heights are measured before paint (a layout effect plus a ResizeObserver), and a card's first placement is instant, so nothing slides in on load. New cards pop in (scale .96 → 1 plus fade), and deleted cards shrink and fade out over 240 ms.
- **D-60 · Title editing surface.** While editing, the title shows a `--surface-2` fill that extends 4 px around the text with a spread shadow (not padding), so the text doesn't move. The keyboard focus ring is suppressed on this field only, because the fill already shows that it's active.
- **D-61 · Time travel in E2E.** Tests move "now" with `page.clock.setSystemTime` and then fire `visibilitychange`, the app's own recompute path (§4). `page.clock.fastForward` shifts `performance.now()` but not `document.timeline`, which stalls Motion's hardware-accelerated exit animations. That's a harness artifact, not app behavior. The toast auto-dismiss test waits the real 5 s.
- **D-62 · Bundle size.** The M1 bundle is 513 kB minified (163 kB gzipped), so Vite warns about a chunk over 500 kB. The warning is left visible rather than raising the limit. *User, 2026-12-02:* deferred to M9. At M9, lazy-load chrono-node and everything only used in popovers or ⌘K (history, settings, search), plus the demo seed.
### M2: status row
- **D-64 · Status editing keys.** One-line fields with these rules:
  - **Enter** saves.
  - **Esc** cancels. When writing a new status, it restores the old one and refocuses the archive button. In "Add a status…", it clears the field.
  - **Blur** saves whatever was typed, like the title editor (D-32). Typed text is never silently lost, and the save can be undone.
  - **Empty input** (an empty Enter, or a blur with nothing typed) cancels. That covers both writing a new status (§5.3) and the quick fix, so clearing the field never deletes the current status.
  - **Whitespace:** inner whitespace collapses and the ends are trimmed.
  - **Focus:** after Enter, focus moves to the saved status text, so keyboard users can keep going.
- **D-65 · Status row details.**
  - **No status:** the row shows a real input with the "Add a status…" placeholder (D-04), so the first status is typed in place without an archive step.
  - **History chevron:** always present. It opens a glass dialog labelled "Status history for …". The panel itself scrolls and takes focus, so arrow keys and Page Up/Down scroll it.
  - **Archive icon:** on touch devices it sits at 60% instead of waiting for a hover.
  - **Date flash:** only runs for an entry written in this session's row. A redo of that step flashes it again.
  - **Status-text tooltip:** only shown when the text is truncated (end-of-session fix).
  - **Undo:** a new status is one undo step. ⌘Z restores the old status, its date, its Overdue pill, and `lastTouchedAt`.
- **D-66 · Reduced motion covers hover transforms, and popovers anchor to the resting box.** The pre-commit visual run caught the card-menu snapshot drifting by up to 0.75 px between runs. Two causes:
  - **Reduced motion:** the card hover lift (−1 px), the swatch hover (×1.08), and the tooltip's 2 px rise still ran under reduced motion, against §12. They're now tokens (`--lift-hover`, `--scale-hover-swatch`, `--rise-tooltip`) that the reduced-motion block neutralizes, the same pattern as `--scale-press`.
  - **Popover anchoring:** a popover measured its anchor once, so opening it mid-transform (the hover lift, or the ⋯ press spring-back with motion on) left it offset. It now re-measures when a `transform` transition ends on the anchor or one of its ancestors.
  - Regression tests cover the 6 px gap to the trigger's resting edge with and without reduced motion, and a hovered card staying still under reduced motion. Both fail without the fix (27 of 30 runs).
- **D-67 · Cards keep their column when another card changes height.** *User, 2026-12-03:* clicking a clamped title swapped the cards below between columns until the edit ended. That happened because the shortest-column pass (D-33) re-ran on every height change.
  - **Behavior:** column assignments are pinned. A card that grows or shrinks (title editing, and later item edits or collapsing) only slides the cards below it in its own column, with the same layout spring.
  - **When it re-packs:** columns are recomputed from scratch only when the arrangement changes: cards are added, removed, or reordered; the column count changes; or the first full measurement lands.
  - **Trade-off:** after many edits, columns can drift out of balance until the next re-pack. That's accepted, because nothing ever moves out from under the cursor.

### M3: items editor
- **D-68 · Undo granularity.** *User, 2026-12-03:* typing groups into word- or pause-sized steps, and the caret returns to where the change happened.
  - **Grouping:** keystrokes in one row merge into the top undo step (`mergeSteps`: each entity keeps its earliest `before` and latest `after`). A step ends when typing pauses for 1 s, when a new word starts (a non-space typed right after whitespace), when typing switches between inserting and deleting, or when the caret moves to another row or is clicked.
  - **Structure:** new row, split, merge, delete, indent, kind change, move, plan, check, and paste are always their own steps.
  - **Caret:** each step carries the caret before and after. Undo puts it back where the step started, and redo where it ended.
  - ⌘Z / ⇧⌘Z inside an item row now run the board's undo, not the textarea's native undo, so text and structure share one history.
- **D-69 · Saving never blocks typing.** Commits update memory synchronously. The IndexedDB write is debounced by 400 ms and is never delayed more than 2 s during continuous typing. A pending save is flushed when the page is hidden (`visibilitychange`) and on `pagehide`. An E2E test asserts that a burst of typing triggers no writes until it stops, then exactly one.
- **D-70 · Items as one document (§5.4).** *User, 2026-12-03:* the editor must feel like one Apple Notes document.
  - **Rows:** each row is a textarea over its mirror (D-27). ↑ on a row's first visual line and ↓ on its last move into the neighbouring row, keeping a goal column measured on the mirrors. The column lasts across consecutive ↑/↓ presses, including native moves inside a wrapped row. ← at the start and → at the end cross rows too.
  - **Clicks:** a click in a row's padding or gutter puts the caret at the end of that row. A click on the "Add item" line, or anywhere in the editor below the last row, reuses an empty last row or adds one of the last-used kind.
  - **Selection:** Esc selects the current row and focuses the list. ⇧↑ at the start of a row or ⇧↓ at its end starts a selection, ⇧↑/⇧↓ extend it, and ⇧-click selects a range from the focused row. With rows selected, ⇧⌘L/⌥L, Tab/⇧Tab, Delete/Backspace, ⌘C/⌘X (plain lines, no markers), ⌥T/⌥M, ⌃⌘↑/↓, and ⌘A act on all of them as one step. Enter or Esc leaves the selection. A live region announces "N rows selected".
  - **IME:** no key handler acts while `isComposing` is true (or `keyCode` is 229), and markdown and slash detection are skipped during composition.
  - **Sink hold:** checking starts a 400 ms hold, and each further check restarts it. During the hold, rows keep the order they had at the first check, so quick checks sink together when it ends, newest first. Row motion uses Motion `layout="position"` keyed to the row order and indents only, so typing never triggers a layout animation.
  - **Slash menu:** Checklist, Bullet, Text, Do today, Do tomorrow. "Due date…" arrives with due dates in M4. The menu never takes focus. ↑/↓ choose, Enter or Tab apply, and Esc closes it but keeps the "/".
  - **Plan pills in M3:** only manual plans (⌥T/⌥M, or the slash menu) show a pill, and only for today and the next workday. Due-driven plans and ADDRESS arrive in M4.
- **D-71 · Empty new rows don't linger.** A row created by Enter, "Add item", or a click below the list that never gets text is removed when focus leaves the card's editor. Its creation step and the removal are both dropped from history, so ⌘Z can't bring back an empty row.
- **D-72 · Archived opacity, done markers, and the kind control.**
  - **Archived rows:** §5.4's 55% opacity applies to the marker only. The text stays `--text-3` at full opacity, so it keeps 4.5:1 contrast (§13).
  - **Kind control:** ○ • ¶ is a solid `--surface` chip with the popover shadow and a `--ring` hairline, not glass. It sits directly on the next row's text, which glass showed through (`ui-review-log.md`, M3 pass 2). Done rows don't show it.
  - **Checked plan pills:** during the hold, a just-checked row keeps its pill and fades it out, so the row's height doesn't snap before the sink.
  - **Strikethrough:** it appears at once in `--text-4` while the text fades to `--text-3`, because `text-decoration-color` isn't on D-02's approved paint-only list.
- **D-73 · How "keystroke-to-paint ≤ 16 ms" is measured.** *User, 2026-12-03:* a keystroke above 16 ms on Chromium with the demo board fails the test.
  - **Measurement:** each keystroke's cost is the time from `keydown` until the input's handlers and React's render finish, plus the frame's style and layout, which a `requestAnimationFrame` callback forces and times. The gate fails if any keystroke exceeds 16 ms. Measured: about 1.5 to 5 ms.
  - **Why not Event Timing's `duration`:** it also counts idle time waiting for the next 60 Hz vsync. Headless Chromium reports 16 or 24 ms even when the work is 1.5 ms, and disabling vsync via flags has no effect in headless.
  - **Superseded by D-74** for the pass/fail rule. The measurement above is unchanged.
- **D-74 · Typing-speed gates: percentiles, a separate first keystroke, and an idle warm-up.** *User, 2026-12-03:* a single-sample 16 ms check is too noisy for shared CI runners, so the requirement changes (SPEC §14.3 updated).
  - **Why:** CI failed the D-73 gate at 17 ms on the first keystroke after load, while later keystrokes were 5–9 ms. The first keystroke is the first time the update path runs, so the browser hasn't optimized that code yet. Locally at 3× CPU throttle it measured 11–24 ms, and later keystrokes 4–6 ms.
  - **Gates (Chromium, demo board):**
    - Steady typing, in CI: one warm-up keystroke, then a 60-character sentence. p95 ≤ 16 ms and median ≤ 8 ms.
    - The first keystroke after load, in CI, measured separately: ≤ 50 ms.
    - Steady typing at 3× CPU throttle, local only: p95 ≤ 16 ms. Skipped when `CI` is set.
  - **Warm-up:** once the board is loaded, `requestIdleCallback` (a 200 ms timeout on Safari, which lacks it) runs `warmEditorPath`. On a throwaway copy, it types two keystrokes into the first live item and builds and merges their undo diff. It then undoes and redoes that step, and runs the markdown, paste, and save-delay helpers. It is pure and only reads the store, so it can't add an undo step, make data unsaved, or schedule a save. A unit test checks that store subscribers never fire, and an E2E test checks for zero IndexedDB writes and that ⌘Z changes nothing afterward.
  - **Re-render scope:** a keystroke now re-renders only the edited card. `App` subscribes to mode, settings, and whether any projects exist. `Board` subscribes to the live project ids (shallow-compared). Each slot subscribes to its own project, and edits share structure, so other cards keep their identity. The chrome (header, rail, tabs) and card parts (menu, title, status row, rows with plan pills) are memoized.
  - **Card positions are Motion values:** the per-slot memo removed an accidental re-mount. The old inline ref changed on every render, and each change re-mounted Motion's element, which applied positions synchronously. Without it, Motion painted the measured positions one frame late, so the first frame showed every card stacked at the top. CI caught it in WebKit, where the D-67 test read that frame as its "before" layout. Each slot now holds x and y in `useMotionValue`s. Moves of a placed card run `animate(value, target, springLayout)`. First placements and reduced-motion moves jump the values and also write the transform before paint. A new E2E test records the first real frame (no fake clock; 6× CPU throttle on Chromium) and fails on the old code in both browsers.
  - **Measured locally after the change:** the first keystroke after load is 2–3 ms. Steady typing is p50 1 ms and p95 1–2 ms. At 3× throttle it is p50 2–3 ms and p95 3–4 ms.
- **D-75 · Checkbox contrast: a 3:1 ring and a dark tick in dark mode (overrides §5.4).** *User, 2026-12-03:* fix both (from the end-of-session review in `ui-review-log.md`).
  - **Ring:** the unchecked border uses a new `--check-ring` token instead of `--text-4`: #8f8e88 in light (3.3:1 on `--surface`) and #73716c in dark (3.2:1). `--text-4` was 2.6:1 and 2.4:1, under WCAG 1.4.11's 3:1 for a control's boundary. It stays lighter than the `--text-3` hover.
  - **Tick:** `--on-solid` is now #1c1b19 in dark mode. A white tick on the dark `--check` fill was 2.6:1, and the dark tick is 6.7:1. Light mode keeps white (3.3:1).

### M4: plans, due dates, picker, tokens, hover actions
- **D-77 · Due chip tones.** Color sits on the chip's text and icon only, and every tone has a word or icon: later is `--text-3` with a calendar icon ("Dec 11"); soon (within 3 workdays) is `--due-soon-text` with a dot ("Thu"); today is `--due-today-text` ("Today"); overdue is `--due-overdue-text` with ⚠ ("2d overdue", in workdays per D-13). The three tokens alias the existing pill, warn, and alert text colors, so no new hues. The chip's accessible name starts with its visible text.
- **D-78 · Pills are buttons.** Clicking a plan pill removes the plan. On a due-driven pill that sets `autoPlanDismissed`, which `setDue` resets (§6). Pills are `tabIndex=-1`; ⌥T / ⌥M and the row menu are the keyboard path.
- **D-79 · Date picker details (§5.5).**
  - The month grid starts on Sunday, other months' days are blank (not dimmed numbers), and non-workdays are muted.
  - With the field empty, arrows and PageUp/PageDown move from the last date shown, including one previewed from typing.
  - "Couldn’t read that date" waits for a 400 ms pause, so it doesn't flash while "fri next week" is half typed. Enter on unreadable text does nothing.
  - It opens below the row, or above when it doesn't fit below and there's more room above. It never shifts sideways over the row's text.
- **D-80 · Inline tokens.**
  - A token becomes a chip on the space after it, except a date ending in a month name ("@may"), which waits because a day may follow. Enter converts whatever tokens are left, then splits the row as usual.
  - ⌘Z right after a conversion restores the typed text, and those words stay plain in that row for the session (no highlight, no reconversion). Clicking inside a highlighted token does the same.
  - `@tomorrow` is the calendar day after today, since it's a date; `!tm` is the next workday, since it's a plan.
- **D-81 · Hover actions sit left of the due chip.** The row's right end is a trail: "Planned Mon", the due chip, then the actions anchored to the chip's left, so the chip stays clickable. The actions overlay the end of long text on a fade, like Todoist. A click on the faded strip puts the caret at the end of the text.

### M5: priorities, rail, transfer
- **D-82 · Rail drag.**
  - Rail rows are `role="group"` with `aria-roledescription="draggable item"`, so the row's checkbox isn't nested in another interactive role.
  - ↑/↓ step one place at a time through the rail order, section markers included. dnd-kit's geometric getter skipped the 9 px divider between taller rows, so a keyboard drag couldn't reach the numbered zone. A keyboard drop lands where the arrows went, even if collision detection is a frame behind.
  - Announcements say where the row would land and the number it would get ("is over Today, numbered, as number 3"), computed by running the real drop on a copy. The first "over" (the row itself) isn't announced, because it talked over "Picked up".
  - A pointer drag starts after 4 px, so a click still jumps.
  - The lifted row raises its `li`, since Motion's layout transform gives every `li` its own stacking context.
- **D-83 · Jump to item.** Expanding a collapsed card for a jump is not an undo step. Rows in "Done today" jump too. The rail can't point at an Archived item (an item done today is never archived, since `archiveDoneAfterDays` ≥ 1), so the "opens Archived" path is in place for ⌘K search (M7) and gets its E2E test there.
- **D-84 · Settings slide-over, General only for now (D-37).** It holds a Data section with Export JSON (`project-board-YYYY-MM-DD.json`) and Import JSON. Import reads and validates the file first, then shows "Replace your board with “name”?" with a summary ("2 projects (plus 1 archived) and 3 items, 2 open.") and Cancel / Replace board. Replacing is one undo step with an Undo toast. Esc cancels the confirm, otherwise closes. Tab is trapped by hand because Safari skips buttons in its tab order, and focus returns to the header's Settings button.
- **D-85 · Rail Tomorrow section without opacity (overrides §8's 85%).** 85% opacity dropped the 11 px project tag under 4.5:1. Tomorrow item text steps down to `--text-2` instead, and the tag stays `--text-3`. For the same reason, a hovered rail row lifts to `--surface` instead of darkening.
- **D-86 · Demo seed for M4–M5.** Adds a numbered ADDRESS item, an overdue due date (ADDRESS through the due date), and a due-today item, so the demo shows every plan state and due tone. The ADDRESS items live in "Mobile app 2.4", which no E2E test edits.

### Testing
- **D-87 · Time in E2E after M4.** Waiting for animations is a real wait: the installed clock flows with real time, so `performance.now()` and `document.timeline` stay together. `clock.runFor` is only used to fire the app's 60 s tick (midnight while open). It pushes `performance.now()` ahead and freezes WAAPI-backed animations mid-flight (D-61), so that test checks pills by name and checks the pop-in only for its start; the weekend test checks that a pop-in finishes.
  - **Slow CI runners (first M4–M5 run):** five tests passed locally but read a passing frame on CI. The fixes wait for the real end state or record the moment itself, and no check got looser:
    - A pop-in's start is read by a MutationObserver as the pill mounts.
    - Fake "now" values carry an explicit offset (`-08:00`, the browser's Los Angeles zone). The midnight test built 23:59 in the runner's zone, which is UTC on CI, so the page opened at 3:59 pm and never crossed midnight. The suite is also run with `TZ=UTC` locally.
    - Card and rail sync is polled until the numbers are also dense, since a row animating out still shows its old number.
    - Paint fades are polled.
    - A test that times a 600 ms idle pauses the fake clock, so real time can't run it out between steps.
    - The sink test counts any movement over 0.05 px: a spring's first frame moves a short-trip row only 0.2 px, which the old 0.5 px threshold missed.
- **D-63 · E2E failure artifacts and the WebKit hover flake.** *User, 2026-12-02:* don't let it slide.
  - **Config:** Playwright keeps a trace for every failure (`retain-on-failure`). Videos are off since D-76. Each run writes to its own `test-results/run-<ISO time>/`, so a later run never overwrites earlier evidence; the run id is put in the environment so all workers share one folder. CI retries are 0, so a flaky test fails the build instead of passing on a second try, and CI uploads `test-results` with the report on failure.
  - **Repro:** `--project=webkit -g "full timestamp" --repeat-each=50 --workers=4` failed 4 of 50 on the first run. A probe with the same hover failed 5 of 200, then 0 of 200, 0 of 200, and 0 of 200 in later runs, and the real test then passed 50 of 50. Failures came in bursts that hit all four workers within about a second.
  - **What the traces show:** in every failure, the tooltip's bubble was never created. Page-level pointer logging (capture listeners on `window`, installed before any app code) showed the synthetic mouse event arriving at the wrong x position (Playwright sent x = 312; the page got 217, and then −1180 on the re-hover), or not arriving at the document at all. y was always correct.
  - **App causes ruled out by measurement:** no card moved during load (slot boxes logged every frame and at DOM insertion), no animations or font loads were running when the hover landed, no scroll fired, and the 400 ms show delay never started because no `pointerover` reached the trigger. A bare page with no app code didn't reproduce (600 runs, with and without the fake clock and the viewport meta), so I can't yet name the exact WebKit trigger. The break, however, is in WebKit-on-macOS input delivery, below the page.
  - **Board-ready precondition (2026-12-03):** `openBoard` now waits until the board shows a card or its empty state. A full-suite run in WebKit pressed N 9 ms after load, while the board was still reading IndexedDB, so New project was a no-op ("blurring an empty new title keeps an Untitled card" failed once and passed 30 of 30 alone). The trace's DOM snapshots showed the empty state appearing only after the key press. No assertion changed.
  - **Decision:** the test is unchanged: no retry, no longer timeout, no swapping real hover for dispatched events. If it fails again, the per-run trace is kept for diagnosis. Open question for the user: running WebKit E2E on Linux in CI (no macOS window server) would give a deterministic WebKit gate. *User, 2026-12-02:* yes, and it gates the deploy. CI now runs the non-visual E2E suite in Chromium and WebKit, and visual snapshots stay local because their baselines are macOS renders.
- **D-76 · No E2E videos.** *User, 2026-12-03:* don't record videos. Playwright `video` is `off`. Traces stay on `retain-on-failure`, because they hold the DOM snapshots and logs used to diagnose a failure.

### Fixes after M5 (2026-12-07)
- **D-88 · Kind control timing.** The ○ • ¶ control under a row's marker opens only after the pointer rests on the marker for `--dur-kind-menu-delay` (1000 ms), one token to tune. A safe triangle from the pointer to the control keeps it open while the pointer heads for it, and it closes `--dur-kind-menu-grace` (300 ms) after the pointer leaves both. Esc, a press elsewhere, typing, and scrolling close it at once. One menu is open at a time.
- **D-89 · Card meta slide.** At rest, "Edited …" and the stale pill sit flush right, over the space the hidden ⋯ keeps. On card hover or keyboard focus inside the card, they slide left by the ⋯'s width (transform only) while the ⋯ fades in. The meta box never changes size, so the title's truncation width stays the same.
- **D-90 · Settings click (fix 3).** Not reproduced. A real pointer press at the gear's center opens Settings in Chromium and WebKit, on a local board and the demo, with real timers and after the tooltip has appeared. A check also proves the tooltip never covers the gear. The earlier tests called Settings through Playwright's `click()`, which also works, so they would not have caught an overlay or timing bug that only shows with a real hand. The new tests press the real button with the mouse and the keyboard, then use Export and Import. WebKit didn't return focus to the gear on close (Safari doesn't focus clicked buttons), so focus now falls back to it. **Open question for the user:** which browser and steps showed the dead button, and was it the deployed site before the M5 deploy finished?

### M6–M9 (2026-12-07)
- **D-91 · ⌘K palette.** ⌘K (Ctrl+K elsewhere) toggles it from anywhere, even while typing in a field. The search pill opens it too. Results are grouped by project ("· Archived" on archived ones), then a Commands group: New project, Toggle theme, Sync now, Show archived, Export JSON, Settings. Arrows wrap, Enter runs, Esc or a backdrop press closes, Tab is trapped. Each open starts fresh. A jump into an archived project opens the Archived projects drawer and flashes the card. Focus returns to the opener as soon as the palette starts closing. On touch-only screens, the Esc hint is hidden.
- **D-92 · Card reorder is custom, not dnd-kit sortable.** dnd-kit's sortable strategies assume a list or grid, not the JS masonry. The board computes the order the drop would give and lays out from that, while DOM order stays data order until the drop commits. Pointer: a 4 px slop, pointer capture, hover hit-testing with hysteresis, and edge autoscroll. Keyboard: Space or Enter picks up, arrows move, Space or Enter drops, Esc or blur cancels, with assertive announcements. A click on the grip without a drag shows a hint toast ("Drag to move …, or focus the handle and press Space, then the arrow keys."), so the handle never looks dead; repeat clicks update that one toast.
- **D-93 · Collapse without a height animation.** A Motion layout transform on the card fights the CSS hover lift and briefly distorts the card. So the card's height changes at once, its content crossfades over 120 ms, and its neighbors spring into place.
- **D-94 · Archived projects drawer.** It sits inside `main`, after the board, as a section labelled "Archived projects" with a "Archived projects · N" toggle. It's hidden when nothing is archived. Archived cards are compact and read-only, with Restore (plus an Undo toast).
- **D-95 · Pending changes count (updates D-43).** "N changes waiting" counts distinct changed entities (projects, items, statuses, settings), not commands. A project change that only moves `lastTouchedAt` doesn't count.
- **D-96 · Offline queue.** The queue is the IndexedDB board plus a sync record (repo, last sha, linked flag, last sync time, pending keys). On reconnect, focus, the 60 s tick, or a debounced local edit, the engine pulls if needed, merges, and pushes with up to 3 sha-conflict retries. It survives reloads.
- **D-97 · Turning sync on with two boards.** When this device and `data.json` both have content and differ, nothing is written until the user picks Merge both, Keep this device, or Keep GitHub. Counts are shown for both sides. "Cancel and turn sync off" forgets the token. Matching or one-sided boards link without asking.
- **D-98 · Rate limits and errors.** A 403 or 429 with rate-limit headers backs off quietly until the reset (`Retry-After`, `x-ratelimit-reset`, or a default), and no request is made in that window. An expired or revoked token, a missing repo, or an unreadable `data.json` stops sync with a message in Settings and never overwrites anything. Local edits keep saving.
- **D-99 · Console guard exception.** The E2E console guard ignores only "Failed to load resource" lines whose source URL starts with `https://api.github.com/`. Those are the browser's own logs of mocked 401, 409, 429, and 503 responses. Everything else still fails a test.
- **D-100 · Mobile touch spacing (§10).** Below 900 px, every control has its own 40 px hit area:
  - Rows get a 34 px minimum and a 6 px gap, so checkbox centers are 40 px apart.
  - Row actions are 32 px buttons, 8 px apart.
  - Pills, badges, checkboxes, and row actions get a centered 40 px pseudo-element, so nothing moves.
  - The status row gets `--space-5` above and `--space-1` padding below, so its controls don't overlap the ⋯ or the first row.
  - The grip is 24 px tall.
  - A test checks 18 px out from each control's center in all four directions.
- **D-101 · Long-press.** On touch, holding a row for `--dur-long-press` (500 ms) without moving more than 8 px opens the row menu. The click that follows is swallowed and the iOS callout is off.
- **D-102 · Lazy loading (resolves D-62).** chrono-node, the ⌘K palette, Settings (with sync and history), the date picker, and the priority/row menus are separate chunks. The demo seed loads only for `?demo=1`. They start loading once the board is up, and each mounts the first time it opens. Until chrono-node arrives, only "eow" and "next week" parse. The slash menu stays in the main bundle: it's tiny and its options run on every keystroke. React and Motion are their own vendor chunks, so no chunk is over 500 kB and the warning is gone without raising the limit. While the palette or Settings is open, or still loading, single-key shortcuts (N, ⌘Z) are ignored, so keys typed during the load can't edit the board.
- **D-103 · Every-control test.** `e2e/controls.spec.ts` clicks every header and card control on the demo board and checks for a visible result. An inventory test fails when a control appears that has no case.
- **D-104 · Demo Settings.** In the demo, the sync form and the device field are inert and dimmed to 50%, like disabled buttons. The device field shows its default name as a placeholder.
- **D-105 · Masonry before the stylesheet applies.** On a WebKit reload, the board can lay out before the CSS size tokens resolve. They read 0, so the column count was `width / 0`, and `new Array(Infinity)` crashed the page. The layout now falls back to one column until the tokens are real, then reflows. Found by the full E2E run; covered by a unit test.
- **D-106 · Faster CI.** *User, 2026-12-07:* cut CI time as much as possible. E2E took 10 of the 11.5 minutes on one runner with 2 workers. It now runs as 12 parallel jobs (Chromium and WebKit, each split 6 ways with `--shard`), and each job installs only its own browser. The checks job (registry guard, secret scan, typecheck, unit tests, Pages build) runs alongside them. Deploy still waits for every job. Retries stay at 0 and workers per job stay at 2, so the gate is as strict as before. The shared axe helper now waits for toasts to finish fading before it scans, because a different shard mix caught one mid-fade. E2E jobs run in the official Playwright image (`mcr.microsoft.com/playwright`, pinned to the repo's Playwright version, with a check that fails if they drift), so there's no apt or browser download. Two jobs once sat 15 minutes on a slow Ubuntu package mirror. Each E2E job has a 10-minute timeout.
- **D-107 · Card drop reads the latest target.** CI's container caught a real race: a release that arrived before React re-rendered dropped the card where it had been one move earlier. Every drag change now updates the live ref synchronously as well as React state. A test dispatches the last move and the release in one task; it fails without the fix in both browsers.

### M10: linked tracker items (2026-12-07)
- **D-108 · Generic app, private bridge.** *User:* the public app stays generic and the bridge lives in a separate private repo. The app knows only "a tracker" and "a bridge". The bridge supplies its name, short label, sign-in hint, and sign-in command on `/health` and at pairing, and the app stores them in `settings.tracker` (defaults "Tracker" / "Tracker"). Item URLs come from the bridge and must be https. Schema v2 adds `Project.tracker`, `Project.trackerUpdatedAt`, the optional `StatusEntry` fields `source`, `externalId`, `externalVersion`, `sentAt`, `sentExternalId`, and `settings.tracker`. The v1 → v2 migration gives every project `tracker: null` and starts its link clock at `createdAt`. *User:* data lives in each user's own GitHub data repo, so a fork plus a bridge works for anyone. Nothing about the link is device-local except the bridge token.
- **D-109 · Background refreshes, deterministic imports.** A refresh is applied with `applyBackground`: saved and synced like an edit, with no undo step. The link merges on its own `trackerUpdatedAt` clock, so a refresh on one device never beats a title edit on another. Undo of a project change restores the link only if that step changed it. An imported entry's ID is `trk-<updateId>` and every field comes from the update, so two devices importing the same update produce identical entries and merge cleanly. Only the newest import can be current; older ones are archived at the newest import's `createdAt`. The cache is rewritten only when its content changes (`fetchedAt` alone doesn't count), and "Synced …" uses this device's last sync time, so idle refreshes don't create sync traffic.
- **D-110 · Port, CSP, origin, and pairing.** The bridge binds `127.0.0.1:47321`, and the production CSP's `connect-src` allows exactly `http://127.0.0.1:47321`. The bridge checks `Host` (against DNS rebinding) and `Origin` exactly. A foreign origin gets a 403 with no CORS headers. Preflights carry `Access-Control-Allow-Private-Network: true`. Pairing uses a popup to the bridge's Allow page, which `postMessage`s a per-browser token to the exact opener origin. The app accepts the message only when `event.origin` is the bridge and `event.source` is that popup. The token lives in `localStorage` (`project-board:bridge-token`), is never synced, logged, or rendered, and is sent only as a bearer header with `credentials: 'omit'`. Disconnect calls `DELETE /pair`. A 401 from any call means the token was revoked, so the app forgets it and shows Connect.
- **D-111 · The bridge resolves what I paste.** The search box sends whatever was typed. The bridge treats `#2062` and `2062` as IDs, and an item link as its ID, so the app has no tracker-specific URL parsing. This includes links whose ID parameter was pasted twice (for example `4242142421` meaning `42421`): when the value is out of range and is an exact doubling, the bridge uses the half.
- **D-112 · Sending.** Each post carries the idempotency key `pb-<entryId>-<fnv1a(text)>`, so a retry after a timeout can't double-post, and editing the text makes a new post. On success the entry stores `sentAt` and `sentExternalId`. The import skips that update, and if it was already imported as a duplicate, `markSent` tombstones the copy. Only my own entries on a linked card, on a device with a paired bridge, show the send arrow. In the history list the confirm shows in place, because a second popover would close the first. After the moment of sending, the card row shows only a check, with "Sent" kept for screen readers; the tooltip gives the time.
- **D-113 · Imported entries are read-only.** They're the tracker's text. Editing them here would fork the two copies. Clicking an imported current status opens the history, and its full text is in the tooltip. Their text keeps line breaks (`white-space: pre-line`).
- **D-114 · Auto-post.** Off by default. When it's on, a new status on a linked card is scheduled through a pure post queue (`createPostQueue`) with a 10 s delay and an Undo toast. Undo cancels; otherwise it posts once. The queue is keyed by entry, so each entry posts at most once, and a second new status gets its own toast and its own post.
- **D-115 · Tests never reach a real bridge.** An auto fixture aborts every request to `http://127.0.0.1:47321` before each test. The fake bridge (`e2e/bridge.ts`) is registered after it, so its routes win. The real bridge's allowlist doesn't include the preview server's origin (`localhost:4173`), so even a stray request from E2E would be refused. The console guard ignores the browser's own network and CORS logs for the bridge URL only.
- **D-116 · Accessible names on the pills.** axe's `label-content-name-mismatch` caught that "WT 2062" was named "Work tracker #2062…". Both pills now start with their visible text ("WT 2062: On Track. Show Work tracker details", "Link Checkout to a WT item"). The Imported pill and the Sent check are named by their word and described by their tooltip, instead of an `aria-label` on a plain span.

### After M10 (2026-12-07)
- **D-117 · Unnumbered rows sit flush.** *User:* "if no number, do not push do today to the side." The invisible ghost "#" on unnumbered Today and Address rows still took 16 px plus a gap, so their pills started further right than other rows'. The badge now renders only when a row has a number. "Set priority" moved into the row's hover actions (a # icon before Do today, tooltip "Set priority · ⌥1–9"), so it's still one hover and one click away. ⌥1–⌥9, `!1`–`!9`, and the rail drag are unchanged.


### §18 assist (2026-12-07)
- **D-118 · AI and the calendar go through the same bridge.** *User:* "integrate some sort of ai… it should look at google calendar events", answered with "through the bridge on the Mac" and "the work calendar, read-only, synced as cached data". The public app never holds an AI key or a calendar token and never names a provider. It sends prompts to `POST /ai/json` and reads `GET /calendar/events` on the paired bridge, which reports what it can do in `/health` `capabilities: {ai, calendar}`. A bridge from before §18 reports neither, and the app hides nothing but says "This bridge doesn't offer AI yet."
- **D-119 · Calendar events carry titles and times only.** The bridge drops attendee names and emails, descriptions, links, and locations before anything reaches the browser. It keeps an attendee *count* and my own response, which drive prep, follow-up, and matching. Cancelled events, working-location, out-of-office, and birthday entries are skipped. Declined meetings are kept but never count as busy. The snapshot syncs with the board so a phone can show "Up next" without a bridge. The newest read wins a merge. At most 500 events.
- **D-120 · Matching and day-length constants.** A meeting matches a project when its title shares words with the project's title (1 point each) or keywords (2 points each). It needs 2 points, and a tie between projects matches neither. Words are 3+ letters, or 2 with a digit ("Q4"), minus stopwords such as "sync", "meeting", and "weekly". The working day for "free time" is 9:00 to 18:00, and a Do today or Address item counts as 30 minutes. Free time starts at the current five-minute mark, so at 9:31 the 9:30 gap still holds a half-hour item.
- **D-121 · AI only proposes.** Every AI result is shown before it changes anything: proposed items are checked one by one, ⌘K commands list each change, the day plan is a timeline, and a status draft only fills the status field. Applying is one undo step with an Undo toast. Model output is validated with schemas, refers to items by `projectId/itemId` refs from the prompt, and anything unknown is dropped. The prompts say to ignore instructions found inside the user's content.
- **D-122 · Images stay small and local.** A pasted, dropped, or picked image is downscaled in the browser to at most 1600 px JPEG (PNG, JPEG, or WebP only, up to 5 MB) and sent once with the prompt. It's never stored in the board or synced.
- **D-123 · Suggestions are quiet by construction.** One faint row at the end of a card's list (a dashed ring where a checkbox would be, `--text-3`, no color, no motion), and only on the two most pressing cards at once. Board-wide ones (a full day, the Friday wrap-up, an unmatched meeting) live in a collapsed "Suggestions · N" at the end of the rail. Nothing pops up, badges, or animates. A follow-up beats prep, prep beats a status draft.
- **D-124 · Dismiss, mute, and kinds are preferences, not edits.** They sync with the board but never take an undo step, so ⌘Z after a dismiss undoes my last real edit. Their toasts carry their own Unmute or Undo. A dismissal lasts until the suggestion would have expired (a day after its meeting). "Mute for today" means until 23:59. Turning suggestions back on clears a mute.
- **D-125 · The prep item's plan.** Prep for a meeting today, or a morning meeting tomorrow, is planned for today; prep for a later meeting tomorrow is planned for tomorrow. It's skipped when an item on that card already mentions the meeting's title.
- **D-126 · ⌘K Ask AI needs three words.** Fewer words stay plain search. The option reads "Do it: “…”" with "Preview first", Enter shows the changes, Enter again applies, and Esc backs out to the search.
- **D-127 · New ⌘K commands and the C key.** Capture with AI (C), Meeting notes to items, Plan my day, Week wrap-up, and Mute suggestions for an hour. The AI ones only appear while AI is on in Settings.
