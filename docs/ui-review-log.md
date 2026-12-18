# UI review log

Screenshot review loop (SPEC §14.4), run after every milestone with at least 2 passes. Shots are taken with `node scripts/screens.mjs <pass>` against `?demo=1` with the clock fixed at Wed, Dec 2 2026, 9:30, in light and dark at 1440 px and 390 px. They're written to `review/` (gitignored).

---

## Voice extras: ask, thread replies, dictation, history (2026-12-17, D-190 to D-193)

### Pass 1
States: the Mac panel through `PB_VOICE_SCRIPT` against FakeBridge and FakeBoard: dictating into a focused board field, and the "Typed into" toast; an answer from the board with two refs, and the same question against an older bridge; a thread reply with the quoted original, and the "Replied to" toast; history with entries, empty, and turned off. Light and dark. Panel shots are drawn from the panel's own views (`"capture":"views"`), so nothing else on the screen ends up in them. On the web: the board after `__pbVoice.jump` flashes a row, and after `insertText` in a row being edited. Chromium and WebKit.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Nothing competes with DO TODAY / ADDRESS | The answer card's Copy was a full labeled button in the card header, louder than the answer itself. | A small icon button with a tooltip and a label for VoiceOver. |
| 2 | Gray by default | History's Clear all was a filled button, as loud as Use again. | Plain gray text button; it still asks nothing, since entries live only on this Mac and the list says so. |
| 3 | Clear words | A ref chip read "Send the beta invite listSpring launch ↗", with the item and its card run together. | "Send the beta invite list · Spring launch ↗", with the card in the quieter gray. |

### Pass 2
Re-shot every state. Clean in light and dark. Checked and kept: the thread quote is a gray bar and gray text, so the editable reply stays the ink element; "Reply not found" pairs the orange with the warning icon and the words; the history button sits beside ×, with ⌘Y in its tooltip; nothing animates layout. axe: no serious violations in the e2e accessibility checks (Chromium and WebKit).

### End of session: the demo board
`?demo=1` in light and dark at 1440 and 390, plus Settings (and Settings scrolled), the card menu, a tooltip, and a row hover. The three weakest details, all fixed:
1. Settings' title and × scrolled away with a long sheet (noted at the end of the last session). The head now stays put at the top of the sheet on the sheet's own solid surface, so text scrolling under it doesn't show through.
2. Backup's two buttons wrapped onto two lines of different widths at 380 px. In the Backup row they now share the line, and when they wrap each fills it, with its label centered.
3. A collapsed card's "4 open" line is the only way to open the card again, but it didn't look clickable. A small gray chevron now follows the count.

## Voice: the three sides together (2026-12-17, D-188)

### Pass 1
States: Settings → Voice inside a stand-in for the Mac app, with the cloud key not connected (the bridge's sign-up link, and none), a key the bridge refused, and a model download that ran out of space; the Mac panel through `PB_VOICE_SCRIPT` with a group DM where one name had no Slack match, against a fake bridge and then against a local test bridge (real pairing, transcription, and intent; nothing sent); and the bridge's voice setup page that **Add your key** opens. Light and dark, 1440 and 390, Chromium and WebKit.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Clear words | The model card and the cloud key card showed the bridge's codes as-is ("Couldn't download: disk_space", "invalid_key"). | Plain words for every code: "Not enough free space (about 3 GB). Free some up, then try again.", "The key stopped working. Replace it with a new one." Each with the warning icon. |
| 2 | Clear words | The key's second step read "the Mac app, or the bridge's own page, asks for it…", two subjects in one clause. | "Choose Add your key. The Mac app asks for it and keeps it in your Mac's keychain, never on this website." |
| 3 | Every warning pairs color with a word or icon | In the Mac panel, a name the bridge couldn't match vanished from the To field, so the message would have gone to fewer people than were asked for. | An orange-ringed chip with a warning icon and "No Slack match for {name}", with ×. Send stays disabled until it's resolved. |

### Pass 2
Re-shot every state.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Correct state | Saying "send it" while a name was unmatched did nothing visible; only VoiceOver heard why. | The card shows the reason under the message, with the warning icon, until the name is removed or replaced. |
| 2 | No repeated words | The bridge's key step said "Optional" three times (the lede, the tag, and the body). | The body starts with what the key does. |

Checked and kept: Create account appears only when the bridge sends its address; the cards stay white with only the state words in color; nothing animates layout (the inline reason fades in at 120 ms). Playwright's headless WebKit doesn't draw `backdrop-filter`, so the Settings sheet looks see-through there; Chromium and Safari blur it as designed. axe: no serious violations on Settings → Voice (light and dark, Chromium and WebKit) or on the bridge's voice setup page (16 shots).

### End of session: the demo board
`?demo=1` in light and dark at 1440 and 390, plus Settings, mobile Today, the card menu, and a row hover. No regressions from this work; the header mic stays as quiet as ✨. The three weakest details found, all existing choices left for a decision of their own rather than changed here:
1. In a card, a row's checkbox sits after its pill, so DO TMRW rows' circles start about 6 px left of DO TODAY rows' circles (rows flow left to right by design, D-129; a fixed pill slot would move every row and the rail).
2. Settings' title and × scroll away with a long sheet; Esc and the backdrop still close it.
3. On the demo board, Settings says "Leave demo" in both Sync and Work tracker.

## Voice and card notes (2026-12-17, D-184, D-185)

### Pass 1
States, each with FakeBridge's voice routes and a stand-in for the Mac app: Settings → Voice with the model downloading and a cloud key connected, a card with a voice note and a typed one, the header mic and its browser popover, and the demo board. Light and dark, 1440 and 390, Chromium.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Clear words | The shortcut row's lone **Open** didn't say what it opens. | **Change**, named "Change the shortcut in the Mac app". |
| 2 | No text breaks awkwardly | The mic popover's title left "app" alone on its second line, and its sentence broke "to-" / "dos". | The title is `text-wrap: balance`, and "to‑dos" uses a non-breaking hyphen. |
| 3 | Rhythm | The word limit's 32 px field and 30 px Save sat on different centers. | The row centers its items. |
| 4 | Gray by default | Notes are `--text-2` meta text with a `--text-3` label, date, and mic; the model and key cards are white on the panel with only the state word in color. The mic is the header's gray icon, as quiet as ✨, so DO TODAY / DO TMRW / ADDRESS stay the loudest things on screen. | None needed. |

### Pass 2
Re-shot every state, plus the model not installed, the cloud key not connected, Slack sending off, and the one-time offer.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Lists read as lists | The cloud key's three steps had no numbers: the base styles drop list markers. | The list sets `list-style: decimal`, with `--text-3` tabular markers. |
| 2 | Quiet notices | The offer stretched across the whole window, rail included, with × at the far right, so a one-line offer read like a banner. | It's as wide as its words, with × beside Download; at 390 it wraps under the header like the other notices. |
| 3 | Correct state | In the Mac app the offer only came on the first use, never on a later visit. | It's checked on every load while voice was used and the offer wasn't dismissed (new e2e). |

Checked and kept: the progress bar and words meter scale a full-width fill (`transform`), nothing animates layout, reduced motion keeps only the color fade, and the almost-out meter pairs amber with an icon and "Almost out". axe passes on Settings → Voice in light and dark, on the mic popover, and on a card with notes, in Chromium and WebKit.

### End of session: the demo board
Fresh shots of `?demo=1` in light and dark at 1440 and 390. The demo gains only the gray mic at 1440 (hidden at 390, where the header has no room), and its cards have no notes, so they look as before. The three weakest details were in the new pieces and are fixed above: the unnumbered steps, the full-width offer, and the ambiguous Open.

---

## Mac app: the voice panel (2026-12-16, D-187)

Shots come from the scripted test mode, not `scripts/screens.mjs`: `PB_VOICE_SCRIPT=<script>.json` plays the session in `mac/Tests/voice-script.json` through the real panel with a fake bridge and board, and its `snap` steps write PNGs (light and dark, set by the script's `appearance`). The agent's sandbox blocks `screencapture` and returns empty window images without Screen Recording, so the snaps render the panel's own layer tree with `"surface": "solid"`, the Reduce Transparency surface; Liquid Glass itself can't be captured this way. States: 1 listening (live words, level), 2 refining, 3 two action cards (Slack to Sam Lee, a to-do on Launch checklist due Friday), 4 the sent check, 5 the Undo toast, 6 the to-do added, 7 onboarding; plus a quick transcript, the "Want more accurate text?" nudge, and a failed send.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | The primary action is the most noticeable | Send and Add rendered gray: `.borderedProminent` draws its accent only in a key window, and the panel is non-activating, so it never is. | A `PrimaryButtonStyle` (accent capsule, white semibold, 28 pt) and a matching `SecondaryButtonStyle` (gray capsule) that don't depend on the window's key state. |
| 2 | Clear words | The to-do's date chip showed the bridge's raw `2026-12-18`. | Formatted as "Fri, Dec 18" (`Format.day`, the system's locale). |
| 3 | Rhythm / no wasted space | The date and repeat chips took a row of their own above the buttons, making the to-do card a row taller for one small chip. | The chips sit at the leading end of the button row. Onboarding's title icon became `waveform.circle`, matching the menu bar's voice. |

### Pass 2
Re-shot all seven states in both modes, plus the quick transcript, the nudge, and a failed send.
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Shape consistency | The toast's corners and height didn't match the 22 pt cards above it, so it read as a different family, with hard edges at its ends. | A 44 pt capsule (radius 22) with the same surface and edge as the cards. |
| 2 | Every disabled control says why | Onboarding's Done was disabled with no reason given. | "Allow the microphone to finish." in gray beside the buttons until it's allowed. |
| 3 | Consistency | The Allow buttons were default bordered buttons, unlike every other button in the panel. | `SecondaryButtonStyle`. |

### Pass 3
Re-shot all states in light and dark. The toast matches the cards, Done explains itself, and the Allow buttons match the rest. The faint vertical slivers at a short card's ends come from the layer render's shadow, not the panel (the live window has none). No further issues.

---

## Chat privacy: Pause, Privacy, and What it read (2026-12-16, D-183)

### Pass 1
States, each with FakeBridge: Settings → Assist with chat on and the Privacy panel open (summary, the three switches, the channel checklist with one left out and a private tag, What it read open), the Pause choices, and the paused row with Resume. Light and dark, 1440 and 390, Chromium.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Clear words | What it read said "Channels: 6 messages in 2 conversations" and then "Channels: #eng-web, #launch-team", the same label for a count and a list. | The list reads "Read in #eng-web, #launch-team". |
| 2 | Rhythm / grouping | The open panel's last line ("Counts and names only…") sat 12 px above the Suggestions switch, the same gap as between the panel's own rows, so the panel ran into the next setting. | The panel ends with `--space-3` of its own, and What it read's lines get `--space-2` between groups. |
| 3 | Gray by default | Every new line (summary, hints, status, audit lines, the paused hint) is `--text-3`; the audit heading and "Leave out channels" are `--text-2` semibold labels. Nothing is ink, and the buttons are the existing white ones. | None needed. |

### Pass 2
Re-shot every state.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Unambiguous times | "Last check 9:21 AM" didn't say which day, and the bridge keeps the last run across a day. | "Last check 9m ago", the same words as the row's "Checked Slack 9m ago". |
| 2 | Wrapping at 390 and in the narrow panel | Sync Slack now and Pause share a row and Privacy wraps under them; the panel opens below all three. Nothing clips, and touch targets are 40 px. | None needed. |
| 3 | Paused row | The gray "Paused until you turn it back on." with Resume beside a disabled Sync Slack now reads calm. It's no louder than the other Assist hints, and DO TODAY / DO TMRW / ADDRESS stay the loudest things on screen. | None needed. |

Checked and kept: no colored backgrounds (the checklist is a ringed box on the panel's surface, like the inputs), chevrons turn with `transform` only, nothing animates layout, and under reduced motion the turn is instant. axe passes with the panels open in light and dark in Chromium and WebKit.

### End of session: the demo board
Fresh shots of `?demo=1` in light and dark at 1440 and 390. The demo board is unchanged by this work (Pause and Privacy never show on the demo), so the three weakest details were in the new pieces: the repeated "Channels" label, the panel running into Suggestions, and the dayless "Last check" time. All three are fixed above.

## The Mac app's first open, and Bring your board (2026-12-16, D-182)

### Pass 1
States: the welcome board in a Mac browser and in the Mac app (its user agent), and Settings with the first-open sheet open over it. Light and dark, 1440 and 390, Chromium.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Popovers stay inside the viewport | At 1440 × 900 the sheet ran past the bottom of the window: three drawings stacked under their steps made it about 1,100 px tall, so Got it needed a scroll. | At 600 px and wider each drawing sits beside its step (a two-column grid, the drawing spanning the step's rows), the card widens to 600 px, and the drawings' padding steps down to `--space-2`. The sheet is now about 520 px tall. |
| 2 | No text breaks awkwardly | At 390 the Mac app's welcome line broke as "Bring your board : sign / in to sync.": the phone's 40 px link padding pushed the colon away from the link and split the sentence. | "Bring your board: sign in to sync." is one unbreakable run, and inside a sentence the link's touch padding grows up and down only. |
| 3 | Intentional details | The drawings' app icon at 28 px was a pale smudge. | 32 px (see Pass 3 for the rest). |

### Pass 2
Re-shot every state.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Gray hierarchy | Step text is `--text-2`, the why and the fallback lines `--text-3`; only the title, the bold button names, the highlighted mock button, and Got it are ink. The clay rings are the only color, and each sits beside the bold word it marks. | None needed. |
| 2 | Nothing competes with the plan pills | The welcome's new line is meta size in `--text-3`, a step below Take the tour · Try the demo; Restore is unbolded. | None needed. |
| 3 | Glass only on floating layers | The sheet is a solid card (asked for) on the tour's scrim; nothing behind it changes. | None needed. |

### Pass 3, end of session
Fresh shots of `?demo=1` in light and dark at 1440 and 390: the demo board is unchanged by this work, and nothing on it regressed. The three weakest details of what people see this session, fixed:

| # | Weak detail | Fix |
|---|---|---|
| 1 | The first drawing cut Apple's sentence off mid-word ("may harm you…"), which read as a broken quote. | Three lines and a 232 px dialog: the whole sentence shows. |
| 2 | Step 2's drawing squeezed "“Project Board” was blocked to protect your Mac." beside its button. | The drawing column is 256 px. |
| 3 | The app icon is ivory on white, so in light mode the drawings' icon nearly vanished. | 36 px with a hairline `--ring` edge on its tile. |

---

## Repeating items, copy as text, and quick add on a phone (2026-12-16, D-179, D-180, D-181)

### Pass 1
States (new in `scripts/screens.mjs`): the date picker's repeat view, a repeating row, the card menu, and the quick-add sheet. Light and dark, 1440 and 390, Chromium.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Clear words / icons | The row mark used Lucide's `Repeat`, which at 12 px reads as ⇄ ("swap"), not ↻. | `RotateCw` (↻) on the row and in the picker's Repeat… option. |
| 2 | Hierarchy | "Include done items" in the card menu showed nothing in the icon column while off, so it read as a plain command, not a setting. | An empty box when off and a checked box when on (`Square` / `SquareCheck`, 14 px, like the other menu icons). |
| 3 | Touch targets / rhythm | At 390 the sheet's No date / Today / Tomorrow sat as a short group with empty space beside it. | The group spans the sheet on phones, three equal segments. Its inner radius uses a token (`--r-button` less the track's 2 px), not a hard-coded 6 px. |

### Pass 2
Re-shot every state.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Clipping | Stretching the segments squeezed "No date" onto two lines. | Segments don't wrap, and the group takes its own line on phones. |
| 2 | Nothing competes with the plan pills | The ↻ in `--text-3` after "Dec 11" is quieter than the chip, and the phone header's + disc is white, with no color, and smaller than a pill. | None needed. |
| 3 | Floating layers | The sheet and the repeat view are glass and float. Cards stay solid. | None needed. |

Checked and kept: the picker's repeat view fits the 260 px popover with no scroll; the radio hints ("on Fri", "on the 11th") are gray; the Done button is gray, not ink, since the popover isn't a form you submit by default; the + and the sheet's controls are 40 px on phones; nothing new animates layout, and under reduced motion the sheet only fades.

### End of session: the demo board
Fresh shots of `?demo=1` in light and dark at 1440 and 390, after rebasing on D-171 to D-175. The demo board is unchanged apart from the phone header's + and folder icon, so the weakest details were in the new pieces:

| # | Weak detail | Fix |
|---|---|---|
| 1 | The weekday toggles said "M T W T F S S", so Tuesday and Thursday (and Saturday and Sunday) looked the same. | Two letters, "Mo Tu We Th Fr Sa Su", as the calendar's own header does. Screen readers still hear full names. |
| 2 | On phones the sheet's light glass let the header's + show through right beside ×, like a second control, and the DO TMRW pill showed under the sheet's bottom edge. | Reading glass (`--glass-reading`, D-173): you type into this sheet over a busy board. |
| 3 | The card picker kept the Inbox tray icon after you chose a card. | A chosen card shows its 6 px project dot, as in the rail (a ring when it has no color). The tray is for Inbox only. |

The review script's plain board shot could fire before the demo had rendered (an empty board in dark at 1440), so `screens.mjs` now waits for the first card.

---

## Chat to-dos and Sync now (2026-12-16, D-178)

### Pass 1
States: Settings → Assist with chat on (Checked just now, Checking Slack…, each failure line, the Sync Slack now button busy and idle), an unclear suggestion on a card and in the rail, and the chat ⓘ explainer. Light and dark, 1440 and 390, Chromium and WebKit.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | On an unclear suggestion, "Unclear · “will try it out”" shared the source line, leaving a dangling " ·" after the message link. | The unclear quote takes a gray line of its own under the source line, on cards and in the rail. |
| 2 | Gray by default | Checked status kept the gray ramp; the check icon is gray, not green. | Kept. |

### Pass 2
390 px and dark mode re-shot: the button wraps under the status without clipping, the busy state reads in words, and the live region speaks each step once. No issues.

### End of session: the three weakest details on the demo
| # | Finding | Fix |
|---|---|---|
| 1 | The chat explainer ran to eleven lines at 390 px, and its colored ✅ emoji was the loudest thing in the card. | Shorter copy: "messages you sent or marked with a reaction", no emoji. |
| 2 | The demo's Assist section showed "Needs a Mac…", a requirement on a board that never connects. | Settled by the calm audit (D-175), which removed the line from Assist everywhere. |
| 3 | The unclear row's dangling separator (pass 1, #1). | Its own line. |

---

## Bridge updates (2026-12-16, D-177)

### Pass 1
States, each with FakeBridge: Settings → Work tracker with an update available, while updating, after "Bridge updated", and the manual state (blocked, with the command). Also the header's "too old" banner, plus the demo board. Light and dark, 1440 and 390, Chromium.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Alignment / intentional details | "Update now" used the link button's smaller meta size, so it sat below the line's baseline and read as a separate control. | Inside the line it takes the line's font and steps up only in weight. |
| 2 | No orphans | At 390 the banner's warning icon sat alone on its own row, with the words wrapping under it. The sign-in banner shares the style and had the same problem. | The words keep the icon's row and the button wraps instead. Desktop is unchanged: the words never grow past their own width. |
| 3 | Calm copy | The manual line said "its folder" twice ("…its folder has local changes. Once that's fixed, run this in its folder:"). | "Once that's fixed, run:" |

Checked and kept: the quiet line is gray (`--text-3`), smaller than the Sync now and Disconnect buttons, and nothing on the board changes while an update is available. Only a contract mismatch reaches the header, in amber with a ⚠ and the words for what breaks. The spinner stops under reduced motion. The demo board itself is unchanged by this work.

### Pass 2
All three are fixed in both modes and at both widths. No further issues.

---

## Draft my update, and the end-of-session review (2026-12-16, D-176)

### Pass 1: the draft panel
States: a linked card (fake "Checkout", WT 2062) with the row hovered, then the panel open with a draft, the Short/Normal toggle, the basis line, and the three buttons; light and dark at 1440 and 390, Chromium.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Warnings pair color with a word; nothing competes | The draft field opened with the global clay focus ring, a 2 px warm outline that read as an error and was the loudest thing on the card. | The status field's focus: a `--ring` hairline and the caret. |
| 2 | Calm; one container | The panel had its own ring and padding around the field's fill: a box in a box under the status row. | No panel ring or padding; the field's fill is the only container. |
| 3 | Contrast (axe, dark) | The unselected Short/Normal on a `--hover` track failed contrast in dark mode. | No track: unselected is `--text-3` on the card's white, selected gets the `--surface-2` fill. |

Checked and kept: the ✨ appears only on row hover, like Draft a status; "Use as status" leads by weight and a hairline, not color; the basis line wraps under the field at 390 with the buttons on their own line.

### Pass 2: the draft panel
Re-shot after the fixes. The panel reads as the status being written: gray, flat on the card, one fill, a hairline on focus. DO TODAY and ADDRESS on other cards are still the loudest things on the board, and nothing in the panel has color. (A first re-shoot still showed the clay ring; the build had picked up the CSS before the edit was on disk. The computed style was checked at screenshot time in every configuration: outline none, hairline on.) No further issues.

### Pass 1: end-of-session demo review
States: `?demo=1` board, card hover, collapsed, rail done, card menu, date picker, priority menu, suggestion menu, ⌘K (empty and a query), Capture, Plan my day, Week wrap-up, and meeting keywords; light and dark, 1440 and 390.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | DO TODAY / ADDRESS stay loudest; nothing competes | Like the status history before D-173, ⌘K and the Assist sheets (Capture, Plan my day, Week wrap-up, keywords) sat on the spec's saturated glass, and the Vendor card's DO TODAY pills smeared orange behind their text. | Reading glass for those layers, as for the history. |
| 2 | Intentional details | Week wrap-up's counts ran together as one phrase ("4 done 15 min of meetings 2 overdue carry over"), and the last one wasn't English. | The board's `·` separator between counts (hidden from screen readers), and "2 overdue carry into next week", as the copied text says. |
| 3 | No noise | On a phone, Capture said "⌘↩ to send" and ⌘K listed the "N" and "C" shortcut letters, keys a phone doesn't have (⌘K already hid its esc). | Both hide on touch-only devices (`hover: none` and `pointer: coarse`). |

Checked and kept: the ragged checkbox column on planned rows (logged before; §5.4), the clay ring on a keyboard-opened sheet's first button, the rail's mixed-case "Tomorrow" (§6 spells it out).

### Pass 2: end-of-session demo review
Re-shot ⌘K, Capture, Plan my day, Week wrap-up, keywords, and the board. The sheets' text sits on an even surface over the pills in both modes; the wrap-up reads "4 done · 15 min of meetings · 2 overdue carry into next week"; the phone's Capture ends at Add a photo, and its ⌘K rows end with their labels. No further issues.

---

## Calm audit: notice budget, Settings groups, one Mac app path, welcome board (2026-12-16, D-175)

### Pass 1
States: a new person's welcome board; the first item typed; a returning person's Settings (sync off, top and bottom); the tour from Take the tour; and the demo board. Light and dark, 1440 and 390, Chromium.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | One concern, one warning | In Settings → Backup, an orange "May be cleared by the browser" with a warning icon sat right under Sync's warning sentence, which says the same thing. | The storage line is gray, with a gray detail ("When space runs low, or after weeks without a visit in Safari"). Sync's sentence carries the warning. |
| 2 | Nothing competes with the plan pills | The welcome board's Start button and field: calm, one ink button, and the field's focus ring in the token color. | None needed. |
| 3 | Hierarchy | The "Basics" group label sat close above "Sync" and read as Sync's subtitle. | Logged for pass 2. |

### Pass 2
Re-shot every state after rebasing on D-173 and D-174.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Hierarchy | "Basics" and "Connections" still read like small headings over Sync and Work tracker. | The rail's section-label idiom (pill font, pill tracking, uppercase, `--text-3`) and `--space-3` below it. |
| 2 | Contrast | In dark mode, Appearance's chosen segment was barely lighter than the track. | The chosen chip adds a hairline `--ring` to its shadow. |
| 3 | Clear words | (Noted by D-174's log.) Inside Settings the sync line read "Sync error · open Settings", the header dot's label. | `settingsSyncLine` drops "· open Settings" there; the header dot keeps it. |

Checked and kept: the welcome board at 390 has 40 px (`--touch-min`) controls and doesn't raise the keyboard on load; the tour from the board opens on Sync ("1 of 4") with the Highly recommended tag; "Not backed up" is the only notice after the first item; the Mac app nudge is one link, one gray macOS line, and one gray Dock line.

### End of session: the demo board
Fresh shots of `?demo=1` in light and dark at 1440 and 390. The board and header are unchanged by this work (the visual baselines pass as they are), so the weakest details were in the demo's Settings:

| # | Weak detail | Fix |
|---|---|---|
| 1 | The "Basics" label crowded "Sync". | Pass 2, fix 1. |
| 2 | The chosen Appearance segment was hard to see in dark mode. | Pass 2, fix 2. |
| 3 | On the demo, Connections said "Optional. They run through a small bridge on your Mac." right above two "This is the demo board…" lines. | The group's hint is hidden on the demo. |

---

## Sign in again after a GitHub sign-in ends (2026-12-16, D-174)

### Pass 1
States: Settings → Sync on a signed-in board whose token was revoked on GitHub (the `auth` card with **Sign in again**), then the code card that one click on it opens. FakeBridge and FakeGitHub, light and dark, 1440 and 390, Chromium.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Clear path | Before this change, **Sign in again** after a revoke landed on "GitHub had a problem answering", and Try again repeated it. | It always opens a new code now (D-174); the shot shows the code card after one click. |
| 2 | Color with words | The status line carries the warning icon and "Sync error"; the red sentence says what ended and that changes are safe. | None needed. |

Checked and kept: **Sign in again** is the only primary button on the card, and Sync now, Change, and Sign out stay secondary. No token or code appears anywhere but the one-time code card.

### Pass 2
Re-shot the same states after the fix in both modes and widths: the card wraps cleanly at 390, and the code card's large code and its one primary link are unchanged. No visual changes intended, and none made. Noted for the Settings audit, not changed here: inside Settings the status line still reads "Sync error · open Settings", the header dot's label.

---

## End-of-session review: logged details, Settings, the tour, and the history glass (2026-12-16, D-173)

### Pass 1
States: the demo board, the mobile Today tab, the status history on Spring launch and Mobile app 2.4 (with the Current pill), Settings on the demo (Sync, Work tracker, Assist with an ⓘ open, Backup) and on a real board (Sync's "Highly recommended" card, the Mac app nudge, the requirements line, Backup), the header's Leave demo pill, and every tour stop. Light and dark, 1440 and 390, Chromium and WebKit. WebKit headless still draws `backdrop-filter` as see-through, so glass was judged in Chromium.

The three details logged on 2026-12-11 were all still there on main:

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | The prep suggestion on "Vendor contract renewal" wrapped its time under the title; the same row on "Spring launch" fit on one line. | A suggestion's detail always takes its own line, as in the rail. |
| 2 | Gray hierarchy / intentional details | The rail's 6 px pastel project dot barely registered on ivory in light mode. | A hairline `--dot-edge` (light only); still 6 px. |
| 3 | Alignment | On "Mobile app 2.4" the sent check sat 6 px after the ellipsis ("One… ✓"), reading as part of the text. | The marker group sits `--space-2` further out. |

New findings, the weakest first:

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 4 | DO TODAY / ADDRESS stay loudest; nothing competes | The history popover's `saturate(180%)` glass turned the ADDRESS pills and bars under it into pink smears behind the text, in both modes (logged 2026-12-11). | `reading` popovers: denser `--glass-reading`, blur without saturation. |
| 5 | Calm; color with words | On the demo, Settings → Work tracker showed a red "Disconnected" dot and word plus an inert Connect button, on a board that never connects by design. | The demo shows only the "never connects" hint and Leave demo. |
| 6 | No orphans | The tour's last stop at 390 left "N." alone on its own line; switch hints in the tour left "up." alone. | `text-wrap: pretty` on the tour's text, Settings hints, and switch hints. |

Checked and kept: the Leave demo pill (gray, ringed, smaller than every plan pill), the green Current pill (the only color in the popover, with its word), the gray link pills, the "Highly recommended" tag, the AI ⓘ cards (in the viewport at both widths), the requirements line wrapping in two lines.

### Pass 2
Re-shot every state after the fixes, both engines. The Vendor and Spring launch suggestions now read as the same row; the rail dots register at 1440 without competing with the pills; "On… ✓" has a clear gap; the history popover's text sits on an even gray, with only a faint warm haze where the red pills are, in light and dark; the demo's tracker section ends at Leave demo; "press N." and "pops up." wrap with their words. Nothing else moved, and DO TODAY, DO TMRW, and ADDRESS are still the loudest things on the board. No further issues.

Still open: on a loaded WebKit run (seven specs at once, ten repeats), the Suggestions ⓘ didn't open on hover in 3 of 40 runs, in Settings and in the tour. It passed 100 of 100 alone, on main and on this branch, so it isn't from this change; not diagnosed yet.

**After pushing:** CI caught the 390 px tour test measuring the coach mark mid-glide (bottom at 883 on an 844 px screen). Between stops the old content fades out before the new one is measured, and `data-moving` didn't cover that gap. It now does (D-173 follow-up): a per-frame probe found the false "settled" on every run before and on none in 46 runs after, and `setup.spec.ts` in WebKit passed 240 of 240 again. Nothing on screen changed.

---

## The Mac app (2026-12-15, D-172)

### Pass 1
States: Settings → Use it as a Mac app and the tour's Done stop, sync off, WebKit with a Mac Safari user agent, light and dark at 1440 and 390; plus the board inside the real app on this Mac (WKWebView snapshots: first launch with the tour, the board after creating a project, Settings with the bridge connected).

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | The two option labels didn't match: "Mac app" had no colon, "Dock app, built into Safari:" had one. | Both are plain labels now ("Mac app", "Dock app, built into Safari"); the button and the list under each say what to do. |
| 2 | Clear words | With two kinds of app, the warning "Without sync, the Mac app opens with an empty board" read as if only the download had that problem. | "Without sync, either app opens with an empty board. Turn it on first.", matching the note above it ("Either one keeps its own storage…"). |

Checked and kept: **Get the Mac app** uses the existing secondary button (white, hairline shadow, ink label, gray icon), so it is quieter than the tour's Done and never competes with the plan pills; the macOS step under it is `--text-3` at the meta size, like the other browser's line; the warning keeps its icon with its words. Inside the app the board opens on ivory with no white flash, and the window's title bar takes the page's background.

### Pass 2
Re-shot the same states. The labels read as a pair, the warning covers both apps, and at 390 px the tour's Done stop still shows Back and Done without scrolling. Dark mode has no pure black or white. axe reports no serious violations (`e2e/dock.spec.ts`, both engines). No further issues.

---

## Performance and resource pass (2026-12-16, D-171)

### Pass 1
States: every visual snapshot state (board, dialogs, tour, history, light and dark, 1440 and 390), rendered from the build before and after the change in Chromium.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | No visual change intended | All 16 renders are byte-identical before and after. | None needed. |

### Pass 2
States: the demo board in light and dark at 1440 and 390 (`npm run screens`).

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | No visual change intended | Matches pass 1; the tour and explainer still follow their anchors on scroll and resize. | None needed. |

- Weak details noted for a later polish pass, left unchanged here because this pass must not change visuals: at 390 the status line truncates after a few words; the prep row's always-visible × sits close to its ⋯ button; the floating Board/Today switch covers the last item text while scrolling.

---

## The installer's setup page (2026-12-12, D-170)

### Pass 1
States: the tour's Optional: the bridge stop on a Mac with no bridge answering (the same help shows in Settings → tracker). Chromium and WebKit, light and dark at 1440 and 390.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | With the setup-page sentence added, the help became one five-line block that mixed two readers: someone new (double-click the installer) and someone who already has the bridge (run the command). The second path's lead-in sat far from its command. | Split into two paragraphs: the installer, then "Already have the bridge? …" directly above the command. |

### Pass 2
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | At 1440 the first paragraph ended on a lone "here." | `text-wrap: pretty` on the help paragraphs, as the reach line above already has. |

- After the fix: no orphans in either width; the red "Not found on this Mac" pairs color with words; the gray ramp holds (only the title is ink); axe reports no serious violations in light or dark.

---

## Sign in with GitHub, and the Mac app (2026-12-12, D-168, D-169)

### Pass 1
States: Sync's intro card with sign-in available; the device-code card while waiting; the repo picker; the install step; the signed-in status; Settings → Use it as a Mac app (Safari on a Mac, sync off); and the tour's Done stop with the nudge. WebKit with a Mac user agent, light and dark at 1440 and 390.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | With sync off, the nudge said "Turn on sync first" twice: once in the storage note and again in the warning under it. | The note now says what happens with sync on; the warning alone says what happens without it ("Without sync, the Mac app opens with an empty board. Turn it on first."), with its icon. |
| 2 | Hierarchy | On the tour's Done stop the nudge carried both browsers' steps, so at 390 px it was taller than the stop's own text and pushed Done far down. | The tour shows only this browser's steps; Settings keeps the other browser's line. |
| 3 | Alignment | The waiting dot was centered on the whole two-line "Waiting for GitHub…" text, so at 390 px it floated between the lines. A separate "works for 15 minutes" line sat under it. | The dot centers on the first line (`0.5lh`), and the two gray lines became one sentence. |

Checked and kept: the code is the largest text on the card but sits on a `--surface-2` well, not a pastel, and stays below the DO TODAY / ADDRESS pills in color weight. The primary button is the only ink fill. Dark mode has no pure black or white.

### Pass 2
Re-shot the same states. The nudge reads once, the tour stop fits at 390 px with Back and Done in view, and the dot lines up with "Waiting". The signed-in card's revoke note is a line shorter. No further issues.

### End of session: demo board
`?demo=1` in light and dark at 1440 and 390, plus the mobile Today tab, card hover, card menu, and the sync tooltip. The three weakest details:

| # | Finding | Fix |
|---|---|---|
| 1 | On a phone, the Today tab's section labels, number badges, and "Done today" sat 20 px in from the title and day lines, because the header drops its inset there but the sections kept theirs. | Below 900 px the sections drop their inset too, so everything starts at the title's edge. At 1440 nothing moves. |
| 2 | "Plan my day" sat 2 px under the meetings line, so the link read as part of that sentence. | A `--space-1` gap above it. |
| 3 | The card menu's "No color" swatch was an empty ring that read as a missing color, with no hint on touch where there's no tooltip. | The usual diagonal slash in `--text-4`, replaced by the check once it's picked. |

Checked and kept: the quieter sentence-case "Tomorrow" label (§8), the rail divider's weight (it stays clear in long lists), the row actions' 16 px fade, and the phone header's "Leave demo" in place of the wordmark (D-158).

---

## Keeping the board safe without sync (2026-12-12, D-167)

### Pass 1
States: a real (non-demo) board with sync off and its header notice; Settings → Sync's intro card and its "Sync is off" view; Settings → Backup without a bridge in Chromium (save picker) and WebKit (download); the tour's Sync stop; and the demo board. Light and dark at 1440 and 390.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Hierarchy / intentional details | The "second copy, not a replacement for sync" hint sat between **Keep a backup file…** and Download/Restore, so it read as a caption for the wrong buttons. | The hint opens the section, above the status lines. |
| 2 | Intentional details | Sync's intro card had a one-bullet list ("Nothing is public…") under the paragraph, followed by the new warning: three blocks where two would do. | The sentence joined the paragraph; the warning follows it. |
| 3 | Type scale | In the tour, the warning used the meta size under body-size tour text, so the most important sentence on the stop was the smallest. | `SyncWhy inherit` takes the tour text's size; the icon aligns with its first line. |

Checked and kept: the "Highly recommended" tag (warn text, hairline ring, no fill, sentence case) reads lighter than the filled uppercase DO TODAY / DO TMRW / ADDRESS pills in both modes. The header's "⚠ Not backed up" is meta size, warn text, no fill, and quieter than "New project". At 390 px it's a dot on the gear, and the gear's tooltip says why.

### Pass 2
- The three fixes hold in both engines and modes.
- **Backup section:** the file line's **Keep a backup file…** sat right on top of **Download a backup**, so the status lines and the section's buttons read as one stack of three buttons. The status list now has `--space-2` below it.
- Demo board, light and dark at 1440 and 390: no notice and no badge (the demo hides both). Nothing from this change shows there. The suggestion row's **Add** now sits flush right (D-160).
- No further issues.

---

## Needs a Mac, in one line with the company network (2026-12-12, D-166)

### Pass 1
States: the tour's bridge stop and Settings → Tracker and Assist on a Mac with no bridge, on Windows, and on a Mac at 390 px, light and dark; the demo board in light and dark at 1440 and 390.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | The requirements line left "yet." alone on its last line at 1440 and 390. | The line's words use `text-wrap: pretty`. |
| 2 | Calm copy | Before any bridge answers, "Needs a Mac, and your tracker may need your company network (VPN). Windows isn’t supported yet." ran three lines in the tour. | Now "Needs a Mac, and maybe your company network (VPN). Windows isn’t supported yet.", two lines. |
| 3 | Nothing competes / calm | On Windows the Assist section said "Needs a Mac. Windows isn’t supported yet." four times: once for the section, once under each switch. | The section drops its own line where every switch already says it; on a Mac it keeps it. |

### Pass 2
- The requirements line wraps in two balanced lines in the tour and Settings, light and dark, 1440 and 390, in `--text-3` with the laptop icon on its first line.
- Windows: the tour stop shows only the line, the tracker section has no Connect, and Assist says it once per switch.
- Demo board: unchanged, DO TODAY, DO TOMORROW, and ADDRESS still lead.
- No further issues.

---

## Chat to-dos explainer brought up to D-164 (2026-12-12)

The Chat to-dos ⓘ card, pinned, at three moments of its loop, in light and dark at 1440 and 390 px (Chromium; WebKit headless drew the glass layers see-through in element and page shots alike, Settings included, so it was judged on Chromium).

### Pass 1
| # | Finding | Fix |
|---|---|---|
| 1 | The scene still showed "From chat: Send the deck", the label D-164 replaced. | The row reads like the board now: the to-do, then "From chat thread · before Pricing review, Today 11:00 AM". |
| 2 | Nothing showed that the thread is read for context. | A teammate's question sits above my vague reply, so the to-do's clarity visibly comes from the thread. |
| 3 | The summary and Reads ran to nine lines at 288 px. | Tightened to two sentences and one Reads clause. |

### Pass 2
No new findings: the thread bubble steps down to `--text-3` on `--surface`, mine stays on the right, and nothing in the card competes with the board's pills.

---

## Chat to-dos that say what they are (2026-12-11, D-164)

New states, against the fake bridge with made-up messages: a thread to-do on a card with "From Slack thread in #launch-team · Due tomorrow", "Looks done — Send the pricing deck" with "You said so in Slack" and Mark done, and the rail's to-do with **Add to Calculator** first, in light and dark at 1440 and 390 px (Chromium). Then the demo board (`?demo=1`) at the same sizes for the session-end check.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | When the detail wrapped, the second line started with "· Due tomorrow": the separator sat outside the link's no-wrap span, so the line broke before it. | The link and its "·" share one no-wrap span (`.source`), so a wrap starts the next line with "Due tomorrow". |
| 2 | Hierarchy | A card with both a new chat to-do and a "Looks done" showed only the new one (one suggestion per card), so the stale open item stayed hidden behind it. | Within chat suggestions, "Looks done" goes first: it says what's already true about the board. |
| 3 | Intentional details | "Looks done" used the dashed placeholder checkbox of a row about to be added, though it points at a row already there. | A faint `--text-4` check instead of the dashed box. |

### Pass 2
Re-shot after the three fixes, and again after rebasing onto D-160's link pills, in light and dark at both widths. The detail wraps after "·", "Looks done" leads its card with a quiet check, the rail's guess button reads as the first choice, and nothing in the suggestions competes with DO TODAY, DO TMRW, or ADDRESS. The source link and the check sit well with D-160's flush-right Add. One more finding: at 390 the wrapped detail split "Due" from "tomorrow". The whole "Due tomorrow" / "due Fri" now keeps no-break spaces, as the time already did (unit-tested; local browsers stopped launching before a third re-shoot, so CI's e2e covers the render). axe: zero serious violations in the chat specs.

---

---

## The company network note (2026-12-11, D-163)

New states, Chromium, light and dark at 1440 and 390 px: Settings' tracker section with a bridge that needs the network; Settings → Assist with the network out of reach (AI, Work calendar, and Chat to-dos all on); the tour's install stop before any bridge answers; and the tour's tracker stop with a paired bridge. WebKit wouldn't launch on this machine for the second pass (it aborted at startup); its E2E run is in CI.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Gray hierarchy / grouping | The tracker note sat right under the section's intro as a second gray paragraph of the same size, so it read as more intro, and in the tour it opened the controls before the "Bridge:" line it's about. | Moved under the "Bridge:" line, into the slot the off-network hint takes once a call fails; the two never show together. |
| 2 | Calm, not noisy | Off the network, AI, Work calendar, and Chat to-dos each showed the same two-sentence line ("… It works again once you’re connected."), six lines of identical gray in a row. | One sentence per switch: "Needs your company network: {hint}." |
| 3 | Never competes | The note and the switch lines are `--text-3` at the control size, like every other hint; nothing is ink or colored. | None needed. |

### Pass 2
- Tracker section and the tour's tracker stop: the note reads as part of the connection status, below the green "Connected" line, and the buttons follow it.
- Assist: three two-line hints at 1440 and 390, no orphaned sentence; at 1440 the last word ("VPN.") wraps alone with the fake bridge's hint, which depends on the hint's length. Left as is.
- Install stop: the "may need" note sits last, after Check again, in gray. No issues.

### End-of-session review (demo board, light and dark, 1440 and 390)
The three weakest details found, all in areas other sessions were editing at the same time (suggestion rows and the rail), so they're logged rather than changed here:
1. On "Vendor contract renewal" (1440) the prep suggestion wraps its time ("Today 2:00 PM") under its title, while the same kind of row on "Spring launch" fits on one line; the two read as different components.
2. The rail's project meta under each item ("Spring launch", "Mobile app 2.4") pairs the gray name with a tiny pastel dot that barely registers at 1440 in light mode.
3. On "Mobile app 2.4" (1440) the status row's sent check sits right after the ellipsis ("One… ✓"), so it reads as part of the truncated text.

## Assist explainers and three board details (2026-12-11, D-161, D-162)

New states: each Assist explainer (AI, Work calendar, Chat to-dos, Suggestions) at two moments of its loop and as its reduced-motion still frame, in Settings, plus the Suggestions explainer inside the tour's coach mark, in light and dark at 1440 (hover) and 390 (tap) px (Chromium). Then the demo board for the end-of-session review, plus WebKit close-ups of the rail header.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | No text breaks mid-word | "to-dos" broke at its hyphen in the card's narrow column, and the chat suggestion's "Today 11:00 AM" split across lines. | A non-breaking hyphen in the card's text, and non-breaking spaces in times, as the real suggestion uses. |
| 2 | Intentional details | The AI scene's proposed items were plain gray squares (in dark mode they read as empty boxes), and the done row's ring had no tick. | Both carry a tick, like the real controls. |
| 3 | No layout jump, intentional details | After Add in the chat scene, the new row sat centered in the taller suggestion's space, and it showed only "Send the deck" where the real Add writes the message link too. | The swap cell aligns to the top, and the row shows the link as a gray pill, as the board does since D-160. |
| 4 | Popovers stay inside the viewport | At 390 the card flips above the ⓘ, inside the screen, in Settings and in the tour; at 1440 it sits below and clamps at the right edge. | None. |

### Pass 2
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Nothing repeats | In the tour, each card's first sentence nearly repeated the stop's own sentence right next to it. | The cards now say how each feature works (matching by title words and keywords, proposals with a project and date, promises in messages you sent, what kinds of suggestion there are). The tour keeps saying what each one is. |
| 2 | Hover states don't trap the pointer | The open card covered the next row's ⓘ, so moving down the list got stuck on the card. | While only hovered or focused, the card lets the pointer through; once pinned by a click or tap, it takes presses. |
| 3 | No orphans | "×" ended one line of the Suggestions card's sentence, with "dismisses one." on the next. | A non-breaking space after "×". |
| 4 | Gray hierarchy, DO TODAY stays loudest | The only ink in the cards is the title and the scene's item text. The chat scene's Do today pill is the real pill at 10 px, the one colored thing, as on the board. The glass card reads as a floating layer over Settings and over the tour's solid coach mark, in both modes. | None. |

### End of session: the demo board
The 3 weakest details found, all fixed (D-162):
| # | Finding | Fix |
|---|---|---|
| 1 | The rail's load line ended on a bare "·" before "Plan my day" wrapped. Keeping "· Plan my day" together only moved the dot to the start of the next line. | Plan my day sits on its own line under the load, with no separator. |
| 2 | The rail header read "Wed, Dec 2  7 left": two numbers 8 px apart. | "Wed, Dec 2 · 7 left", with the dot silent to screen readers. Checked in WebKit too. |
| 3 | A suggestion's placeholder was a dashed square among round checkboxes. | A round dashed ring (even conic dashes, the checkbox's stroke width, `--text-4`), still clearly not a real item. |

Re-shot the board in light and dark at 1440 and 390 after the fixes: the pills and the Address bars are still the loudest things, and nothing else moved. The visual baselines were refreshed after rebasing onto D-158 to D-160.

---

## Link pills, card overflow, and the suggestion row (2026-12-11, D-160)

New states: rows with every link kind (Slack, GitHub, Google, Figma, Jira, Confluence, Notion, Zoom, Meet, Loom, Drive, a plain domain), a long Slack thread URL, an unbroken 90-character word, the same row while editing, the pill's tooltip, and the demo board, in light and dark at 1440 and 390 (Chromium and WebKit). Every element in the card's rows was measured inside the card's edges in each of those.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | No text overflows | A long URL in an item ran past the card's right edge (the user's report). | The text grid's column is `minmax(0, 1fr)` and user text breaks anywhere (D-160). Measured inside the card at rest and while editing, both engines, both widths. |
| 2 | Alignment | The suggestion's Add sat 52 px in from the card's edge, where hidden × and ⋯ still took room; "Prep for Pricing review · Today 11:00 AM" wrapped because of it. | × and ⋯ fade in over the end of the words; Add is flush right and the line fits. |
| 3 | Intentional details | Pills: the Confluence mark (two loose strokes) read as nothing at 12 px, the Drive mark was fussy, and the 6 px right padding left a visible gap before a period after a pill. | Redrew both marks as closed shapes; padding 4 / 5 px. |

### Pass 2
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Alignment (390, touch) | The suggestion's 40 px Add, ×, and ⋯ hung about 8 px below the first line of the words. | On phones the action group is offset by half the extra height, so it centers on the first line. |
| 2 | Hit areas (§10) | The mobile spec caught that positioning the text field covered the checkbox's 40 px hit area on every row. | Only rows with links position the field, and on phones the marker column sits above it; a new test covers a link row. |
| 3 | DO TODAY / ADDRESS stay loudest | Pills are gray (`--surface-2`, `--text-2` words, `--text-3` mark), lighter than the plan pills in both modes; a row with pills is no taller than a plain one. | None. |

### Pass 3
Re-shot the demo board in both modes and widths and the link rows after the fixes. No further issues.

---

## The full status in the history popover (2026-12-11, D-159)

New states: the board with no More on truncated statuses, and the history popover with its Current entry, in light and dark at 1440 and 390 px (Chromium; the WebKit baselines checked too).

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | No overlays on text | On a card with no send marker (Website refresh), hovering the row drew two fades over the end of the status: the empty marker group's backdrop and the actions'. The text read "enginee·in." | The marker's group isn't drawn when its marker is empty, so only the actions' single fade remains, as D-151 intended. |
| 2 | Intentional details | "No past updates yet." ran straight on under the current entry with no separator, so it read as part of the current text. | A `--ring` divider above it when the current entry is shown. |
| 3 | Gray by default / words with color | The Current pill is the only color in the popover: `--ok-text` with a light tint, and the word says it. The text stays `--text-2`. At rest the board shows a clean ellipsis with nothing painted over it. | None. |

### Pass 2
Re-shot after both fixes, in light and dark at both widths. A single fade under the archive icon on hover, the divider separates the empty line, and the pill reads in dark mode without glowing. DO TODAY, DO TMRW, and ADDRESS still lead. No further issues.

---

## Leaving the demo (2026-12-11, D-158)

New states: the demo board's header pill at rest and hovered (with its tooltip), in light and dark at 1440, 768, and 390 px, in Chromium and WebKit; ⌘K with "Leave demo"; Settings → Sync on the demo.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Nothing clips at 390 px | With AI on, the demo's header has five icons; "Projects" plus "Demo · Leave demo" ran under the search button. | Below 600 px on the demo the pill takes the wordmark's place (the wordmark stays the `h1`). |
| 2 | Words over jargon | Settings → Sync on the demo said "open the app without ?demo=1". | "It never syncs. Leave the demo to set up sync on your own board." with a Leave demo button. |
| 3 | DO TODAY / ADDRESS stay loudest | At 1440 the pill is `--font-meta`, gray, unfilled, and reads after the wordmark and well under the plan pills. | None. |

### Pass 2
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Nothing clips at 390 px | Still 5 px into the search button's box with both "Demo" and "Leave demo". | Below 600 px only "Leave demo" shows, with its exit icon; the group keeps the "Demo board" name for screen readers. Now well clear in both engines. |
| 2 | Intentional details | Hover: `--hover` fill on the button half only, tooltip "Back to your own board" below it, glass. Dark: the ring reads at rest without a fill. 768 px: "Projects · Demo · Leave demo" with plenty of room. | None. |
| 3 | Snapshots | The 1440 baselines still passed without the pill (faint gray text sits under the color threshold). | Regenerated all 16 on purpose; each differs only inside the pill's box. |

### Pass 3 (tracker section follow-up)
Settings → the tracker section on the demo, light and dark (WebKit): "It never connects. Leave the demo to connect your own board." then the same Leave demo button as Sync, above the dimmed controls. Matches Sync; no issues.

---

## Bridge failure states (2026-12-11, D-157)
Settings → tracker section with the bridge answering `needs_network`, in light and dark at 1440 and 390 (WebKit).

### Pass 1
- The failing line still ended "· Synced just now" (an earlier good sync), which read as healthy next to a red word. It now says "· last synced just now" in any failing state.
- The new message wraps at both widths, and the 7 px dot centered itself between the two lines, away from the state word. It now sits on the first line's center (`align-self: flex-start` plus a half-line offset; static, nothing animates).
- The hint "The bridge is running. Connect to the office VPN, then Sync now." stays `--text-2` hint gray; only the state word is red, so nothing competes with the board.

### Pass 2
Re-shot after both fixes. The dot is level with "Bridge:", the time reads as past, and contrast holds in dark mode. No further issues.

---

## Status field: a white patch over the end of the text while editing (2026-12-11, D-151 follow-up)

Reported in Safari: editing a long status, a card-white rectangle covered the end of the gray field, just left of the caret. States: a status in quick-fix and new-status editing with long text, linked (unsent and sent) and not linked, pointer on the row and away, in light and dark at 1440 and 390, Chromium and WebKit.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | D-151's reveal (the trailing group slides left on a `--surface` backdrop with a fade, and the actions' strip turns opaque) also fired while editing. A focused text field matches `:focus-visible`, so `.row:has(:focus-visible)` revealed it, and so did hover on desktop. The backdrop is the card's color, not the field's `--surface-2` fill, so it showed as a white block over the text in both themes. On a phone only the fade showed, as a smaller patch. The invisible actions strip also took clicks meant for the end of the field. | While the status is being edited, the row carries `data-editing` and every reveal rule (hover, focus, reduced-motion variants) skips it. Nothing there is useful while editing: the marker isn't rendered and the archive icon is hidden. The actions strip lets clicks through. A new E2E test checks, pixel by pixel with the text made transparent, that the field's middle strip is only its own fill in every state above, and that the field's right end gets the click. |
| 2 | Same pattern elsewhere | Checklist item rows use the same `--surface` fade for their hover actions. | No change: the item editor has no fill, so the fade matches the card behind it. |

### Pass 2
Re-shot the demo board's first status in edit mode with extra text typed, pointer on the field, both themes, both widths, both engines: the text scrolls to the caret on the field's own fill, with nothing over it. No issues.

---

## First-run tour and sync setup cards (2026-12-10, D-154 to D-156)

New states: every tour stop with and without a bridge, the Sync stop with its cards open, Settings → Sync on each card, and the demo board, in light and dark at 1440 and 390 (Chromium).

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | With the Sync cards open inside the tour, the tour's step dots sat alone under the cards' own Back and Next, and at 390 the card filled the screen. | While the cards are open, the tour's intro text and its whole footer hide; the cards carry the step count and buttons. |
| 2 | Typography | On the last stop, "press N" broke so the period started the next line. | The key and its period never split. |
| 3 | Tokens only | The ring, arrow, link, and Skip used literal radii. | `--r-popover`, `--r-pill`, `--r-button`; the spotlight's mask uses the ring's radius, so the two edges line up. |

### Pass 2
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Words match state | On the Chat stop with a bridge found but not yet connected, the pre-checked switch said "Needs the bridge on your Mac. Connect it under Work tracker.", which read as a blocker right under "It's on". | In the tour it says "Starts once the bridge is connected under Work tracker." Settings keeps its wording. |
| 2 | DO TODAY / ADDRESS stay loudest | Demo board in both modes and widths: pills, the rail, and the card meta are unchanged by this work. | None. |
| 3 | Floating layers | The backdrop blurs and dims the board; the coach mark is solid white with the popover shadow, and its arrow faces the spotlight at every stop, docked at the bottom at 390. | None. |

### Pass 3
Re-shot the Chat stop after the wording fix. No further issues.

---

## Tooltips under a resting pointer (2026-12-10, D-153)

New state: the send confirm opened by clicking the arrow at rest, so the archive icon slides in under the still pointer. Shot in WebKit, light and dark at 1440 px, plus the demo board (`?demo=1`) in light and dark at 1440 px and 390 px.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Glass only on floating layers, nothing covers what a press opened | Found by CI: 400 ms after the confirm opened, "Archive and write a new status" covered it, glass on glass, and axe failed its contrast. | `Tooltip` opens on a real pointer move onto its trigger, not on a trigger arriving under a resting pointer. Re-shot: only the icon's hover fill shows, and the confirm is uncovered. |

### Pass 2
Re-shot both modes after the fix, and moved the pointer within the archive icon: the tooltip opens after the usual delay. The demo board is unchanged in light and dark at 1440 px and 390 px (the visual snapshots still pass). No further issues.

---

## Safari's popup blocker and the bridge status dot (2026-12-10, D-149, D-152)

New states: Settings' bridge line connected, disconnected, waiting with the Allow window blocked, and not found; setup's Bridge and Features steps; the bridge's Allow page after Allow (its own repo). Shots from a one-off Playwright script against the fake bridge, in WebKit, light and dark at 1440 and 390, plus the demo board at both sizes; the Allow page from a throwaway bridge copy at 460 × 600.

### Pass 1
| # | Finding | Fix |
|---|---|---|
| 1 | Allow page after Allow: Cancel and Allow are disabled but looked exactly as before, so Allow still read as the next step. | Disabled buttons on the bridge's pages fade to 45% with a default cursor. |
| 2 | Blocked Allow window: the one thing to do next, Open the Allow page, was a plain secondary button beside Cancel. | While the window is blocked, that link is the section's primary button (ink fill); otherwise it stays secondary. |
| 3 | The status dot shrank beside a wrapping line at 390 px, and the problem lines used a triangle or a cloud while the rest used a dot. | One 7 px dot (`flex: none`) for every state: green for connected, red for disconnected or unreachable, amber while waiting, with the state word in the dot's color and the rest of the line gray. |

### Pass 2
- Connected ("Bridge: Connected · Synced just now"), Disconnected, and Not found read at a glance in both themes without outweighing the section heading or the buttons; the detail after the word stays gray.
- Dark: the neutral dot (setup's "Running on this Mac") on `--text-4` nearly disappeared. It's back on `--text-3`.
- Demo board at 1440 and 390, light and dark: unchanged (the header dot is gray while synced). No further issues in these states.

### Pass 3 (after rebasing onto D-150 and D-151)
- Settings' tracker section, WebKit, light and dark at 1440 and 390: Connected (green dot, green word, "· Synced just now" gray), Disconnected (red dot and word), and Not found on this Mac (red, with the install hint below). The dot stays 7 px and centered on the first line at 390, and nothing in the section outweighs its heading or the buttons. No new issues.

## Status row: trailing marker and More/Less (2026-12-10, D-151)

New states: a linked card's status at rest, hovered, and keyboard-focused, with the send arrow and with the Sent check; a long status unfolded, at rest and hovered; and the demo board, in light and dark at 1440 and 390 (390 with touch). The linked cards come from a one-off Playwright script against the fake bridge; the demo board from `?demo=1`.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Status stays readable | With a reserved width for the hidden AI and archive icons plus the new "More", a long status showed about 14 characters ("Payment form i…"). | The hidden actions no longer reserve width: on hover the [More][marker] group slides over the end of the text on a `--surface` backdrop. At rest the text gets back about 44 px. |
| 2 | Intentional details | Unfolded, the status wrapped in a narrow column beside "Status · date", 9 lines tall, and the chevron and arrow centered on the whole paragraph. | The first line stays put and the rest runs the full row width (measured indent, the slot reaching under the header and trail); the icon buttons keep the folded row's offsets. Now 4 lines. |
| 3 | 40 px touch targets | At 390 with touch, "More"'s widened hit area covered the archive icon's left edge. | On touch, where nothing overlaps on purpose, the actions stack above the group, so each control keeps its 40 px area. |

### Pass 2
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | On hover the fade under the sliding group was 16 px and ended at "More", so a half-faded letter touched the word ("is d More"), and the focus ring touched it too. | A 24 px edge, fading over its first 60% and then solid, so the text fades out with room before "More" and its ring. |
| 2 | Jump-to flash (§8) | The group's solid backdrop would sit over the butter flash behind the row as a white patch. | The backdrop paints only while the group is revealed, and lingers until it has slid home. |

### Pass 3
Re-shot all states. DO TODAY, DO TMRW, and ADDRESS are still the loudest things on every card: "More" is a 12 px `--text-3` word, the Sent check stays quiet gray, and the overdue triangle is the row's only color. Nothing clips at 390, dark mode has no light patches, and the unfolded text reads as one paragraph. No further issues.

The three weakest details this session were the cramped unfolded column, the abrupt fade into "More", and the overlapping touch hit areas. All three are fixed above.

## Updates deleted in the tracker (2026-12-10, D-150)

New state: a history entry whose update was deleted in the tracker. Shots of the demo board and the Mobile app 2.4 history (the demo now has one deleted post in it), in light and dark at 1440 and 390, plus 2× close-ups of the history popover.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details; nothing reads as a control it isn't | The mark used a trash can, and it sits where the history's send arrow goes, so it read like a button that deletes the entry. | A circle-slash ("no longer there") instead. No hover background, so it stays meta text. |
| 2 | Gray by default; warnings pair color with a word | Checked: the mark and the struck text are `--text-3`, the strike line `--text-4`. No amber or red, since nothing needs doing. The word "Deleted in Work tracker" always shows in the history. | None needed. |

### Pass 2
Re-shot after the icon change. The deleted entry reads as kept history: date, the gray mark on the right, struck text below, and it fits at 390 in both modes. The card face, DO TODAY, DO TMRW, and ADDRESS are unchanged. No further issues.

### End-of-session board review
Fresh demo-board shots in light and dark at 1440 and 390. The three weakest details:
1. The deleted mark's trash can read as a delete button. Fixed in pass 1 (circle-slash).
2. Popover glass over a card with Address rows: `saturate(180%)` (§11) turns the 3 px red bars under the status history into pink smears behind its text. Not changed: it's the spec's material for every floating layer, and the history popover is being reworked in parallel. Candidates: less saturation for text-heavy popovers, or a denser `--glass` there.
3. A card suggestion's **Add** sits about 50 px in from the card edge at rest on desktop, because the hidden × and ⋯ keep their space. Not changed here (the card is being reworked in parallel). Moving the icons left of Add keeps Add still under the cursor; sliding Add on hover would move it away from the pointer.

---

## Reaching the bridge in Safari and Chrome, and its name (2026-12-10, D-148)

New states: first-run Connections and Features (Settings' tracker section) for Safari with no trusted certificate, Chrome with Local network access denied, and Chrome while it asks. The shots come from a one-off Playwright script that serves the preview build from an https origin with the bridge ports refused, in WebKit (Safari user agent) and Chromium (Chrome user agent, permission stubbed), in light and dark at 1440 and 390. Plus the demo board and demo Settings.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Calm and warm; warnings pair color with a word or icon | The blocked states used the red error line. A setup step the user can fix in a minute read like a failure. | The blocked states use the amber `pending` line (warning icon in `--warn-text`, words in `--text-2`). Red stays for real errors. |
| 2 | Copy reads naturally | Safari's steps were three dense paragraphs, and the last ran to three lines at 1440. | Two short paragraphs around the command: "Run this once in the bridge’s folder, and approve the macOS password prompt that trusts its certificate. Then check again." and "Still stuck? Open the bridge’s HTTPS check: a certificate warning means it isn’t trusted yet, and “can’t connect” means the bridge isn’t running." |
| 3 | 4 px rhythm | In Settings (and setup's Features step), the help block sat directly under "Bridge: …" with no gap, unlike the hints. | The status line's follow-on gap also covers the help block (`[data-reach]`). |
| 4 | Intentional details (demo Settings and setup) | Every Assist switch was unstyled: the checkbox, label, and hint ran together as one wrapped line ("AI capture, drafts, and plansAI runs through…"). The auto-post retirement (D-143) deleted `.toggle` and `.toggleHint` from `Tracker.module.css` with its own switch, while Assist still used them. This was live on the hosted site. | Restored both classes, unchanged. The Assist hints also said "Connect it under Tracker"; they now use the tracker's name. |

### Pass 2
Re-shot all states after a rebuild. The amber line with its icon is the only accent; DO TODAY, DO TMRW, and ADDRESS are still the loudest things on the board, and nothing on it changed. The Assist switches line up as checkbox, label, and a `--text-3` hint, with the indented suggestion kinds under them. Safari's steps read as one short instruction, the command, and a one-line fallback. Nothing clips at 390, in light or dark. No further issues.

The three weakest details this session were the unstyled Assist switches (on the demo board's Settings too), the red line for a fixable block, and the dense Safari copy with no gap under the status line. All three are fixed above.

## Chat to-dos (2026-12-10, D-141, D-142)

New states: a chat suggestion on a card (with and without hover), a due-dated one, the rail's unmatched one with Add to…, and Settings → Assist with the Chat to-dos switch. The demo has no bridge, so the shots come from a one-off Playwright script against the fake bridge's chat endpoint, in light and dark at 1440 and 390.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Copy reads naturally | When the detail wrapped, the meeting time split across lines ("…review, Today / 11:00 AM"). | The time joins with non-breaking spaces, so it wraps as one piece. |
| 2 | Intentional details | "Open message" sat 2 px right of the text above it, from the shared `.link` padding. | No padding on the link inside suggestion rows and the rail list, as in the rail's day line. |
| 3 | Copy reads naturally | A to-do with only a date showed a bare "Tue", which read like a time. | "Due Tue", "Due today", "Due tomorrow", and "before {meeting}, due Fri". |
| 4 | Copy reads naturally | The Assist intro still listed only AI and the calendar. | "AI, your work calendar, and chat to-dos run through the bridge on your Mac." |

### Pass 2
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Nothing overlaps or clips at 390 | At 390 the wrapped detail's second line sat on top of "Open message", which hung past the card's bottom edge. The link was its own item in a baseline-aligned wrapping flex row, so it lined up with the detail's first baseline. | The link flows inline inside the detail text (and doesn't break inside itself). |

### Pass 3
Re-shot all states. The detail and link read as one gray line or two, with no overlap at 390. DO TODAY and DO TMRW are still the loudest things on each card; the chat rows are `--text-3` with no fill or color. Hover reveals × and ⋯ only. The disabled switch steps down to `--text-3` with its reason. No further issues.

The demo board's end-of-session pass wasn't run with this change: the feature is off by default and the demo has no bridge, so the board is unchanged (its snapshots pass untouched).

## Word-by-word link search and the confirmed send (2026-12-10, D-140, D-143)

New states: link search results with matched words in bold, the card row's always-visible send arrow, the send confirm, and the "Not sent" failure. The demo is unpaired, so the arrow never shows there; these shots come from a one-off script against the E2E fake bridge, in light and dark at 1440 and 390, plus the demo board at the same sizes.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Copy reads naturally | The confirm showed the item's title as a bare gray line under "Post update to WT #2062?". It read as an orphan subtitle, not as where the post goes. | The line starts with a medium-weight "To": "To Checkout redesign". |
| 2 | Hierarchy | The exact text that will post blended in with the meta lines around it, though it's the thing to check before sending. | It sits behind a 2 px `--ring` rule with 8 px inset, like a quote, and scrolls instead of clamping. |
| 3 | Intentional details (touch) | At 390 px the open or hovered arrow painted a ~40 px square instead of the 22 px pill. `.send:hover` / `[data-open]` used the `background` shorthand, which resets the touch layout's `background-clip: content-box`. This predates the change, but the arrow now shows at rest, so it's easier to see. | Those rules (and the new failed and disabled states) set `background-color` only. |

### Pass 2
Re-shot all states in light and dark at 1440 and 390. The confirm reads title, destination, quoted text, then actions. Cancel has the focus ring. The open arrow is a 22 px pill on touch. "Not sent" is `--warn-text` with its icon in both modes. Bold search words keep the result's ink color. Nothing clips at 390. No further issues.

The demo board itself is unchanged by this work (the arrow needs a paired bridge, and the board snapshots are untouched). Its suggestion rows are being reworked concurrently, so its end-of-session fixes were left to that change.

## Settings → Tracker status-line spacing (2026-12-10)

- Settings → Tracker: the "Bridge: …" status line sat flush on the Connect button (0 px), because it lives in a wrapper div that `.section`'s gap doesn't reach. Now hints and buttons after a status line in a wrapper get `margin-top: var(--space-2)` (8 px in light and dark, 1440 and 390). Sync, Assist, and the setup sheet's Bridge section were already spaced, and they're unchanged.

## Pairing without an opener (2026-12-08, D-135)

New state: Settings → Tracker while waiting for Allow. The demo's Settings is inert, so these shots come from a one-off script against the E2E fake bridge, in light and dark at 1440 and 390.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Copy reads naturally | The status line still said "Bridge: Not connected on this device" while the hint under it said "Waiting for Allow…", so the two contradicted each other. | The status line itself reads "Bridge: Waiting for Allow…" while a pairing is open. |
| 2 | Intentional details | **Open the Allow page** is a link styled as a button, and it kept the browser's underline, unlike every other Settings button (the calendar's Connect link had the same flaw). | `.button` sets `text-decoration: none`. |
| 3 | 4 px rhythm | The waiting hint sat tight between the status line and the buttons, which made the block read as one dense paragraph. | The hint moved below the buttons, where Settings' other notes already sit. |

### Pass 2
Re-shot waiting and connected, light and dark, at 1440 and 390. The status line, buttons, and hint read in that order. The link button matches Sync now and Disconnect. Nothing wraps badly at 390. No further issues.

The usual end-of-session pass on the demo board wasn't run with this change: nothing on the board changed, and the board snapshots are untouched.

## One date per item, verified together with setup (2026-12-08, D-128–D-132)

New script states: `overdue-tip` (the status-line triangle's tooltip) and `address-tip` (the Address pill's overdue count). The `date-picker` state now waits for the lazily loaded picker before typing, so on the dev server the text no longer lands in the row.

### Pass 1
States: board, row hover, card hover, status hover, both new tooltips, date picker, priority menu, tokens, rail done, mobile Today, and the slash menu, in light and dark at 1440 and 390.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Intentional details | The header's ship-date pills ("⏱ 1d", "⚠ 3d") lost their padding, gap, and rounding. When the status pill became an icon, its shared rule with `.pill` was trimmed, so the header pills read as cramped, square-cornered boxes. | `.pill` gets its own padding, 3 px gap, `--r-pill` radius, and nowrap back; the icon-only `.overdue` keeps only the shared baseline rules. |
| 2 | Empty states look intentional | The empty rail still said "Hover any task and tap ☀", and an empty Plan my day said "Plan a few items with the sun". Neither button exists any more. | "Hover any task and tap 📅 and pick Today" (touch: "Tap any task, then 📅…"), and "Give a few items today's date, then come back." SPEC §8 updated (D-132). |
| 3 | Copy reads naturally | In setup's Features step and in Settings, the AI hint said "Connect it in Settings first" (left over from §19 pass 2). | The Assist section says "Connect it under Tracker", where the pairing button is; the capture sheet keeps the Settings wording. |

Checked and fine: the date chip and the plan pills share one baseline (within 0.4 px in Chromium and WebKit, measured), every leading slot sits 8 px before its checkbox, "soon" chips use `--text-2` and later ones `--text-3`, and the triangle's tooltip reads "Overdue. Status last updated 6 workdays ago…" after the tooltip delay. The history popover's missing blur in WebKit snapshots is headless WebKit not compositing `backdrop-filter` (see M2).

### Pass 2
Re-shot board, both tooltips, date picker, mobile Today and row actions, collapsed, setup steps 1–4, and the empty rail, in light and dark at 1440 and 390.
- Header pills have their padding and rounding back in both modes, and "DO TMRW" stays legible in dark.
- The empty rail copy fits in two lines at 1440 and on a phone, with the calendar icon inline.
- Tried and reverted: keeping "· Plan my day" together in the rail's load line. The dot just moved to the start of the second line, which read no better.
- No further issues.

## §19 first-run setup (2026-12-07, D-131)

### Pass 1
States: each of the four setup steps (welcome, your data, connections with no bridge, features), in light and dark at 1440 and 390.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Consistent controls | "Try the demo" is a link styled as a button, and it kept the browser's underline, unlike every other button. | No underline on that link. |
| 2 | Nothing that isn't essential | The data step's intro and the reused Sync section both said "keep it in a private GitHub repo". | The intro now says only that the browser is enough for one device and sync is for more; the Sync section explains the repo. |
| 3 | 4 px rhythm | In the sheet the reused sections (Assist, Tracker) were 12 px apart, tighter than in Settings, so "Tracker" crowded the suggestion kinds. | They sit in a wrapper with the Settings panel's `--space-4` gap. |

### Pass 2
- Welcome: the demo link reads as a quiet button; the primary "Get started" is the only ink-filled control.
- Data, connections, features: section spacing matches Settings; the install command wraps cleanly at 390 px in its `--surface-2` well, with Copy beside it; "Bridge: Not found on this Mac" pairs an icon with the words.
- The plan pills stay the most noticeable elements on the board; the sheet uses gray text except titles and the primary button.
- Leftover, not changed here: the reused AI hint says "Connect it in Settings first", which reads oddly inside setup. It's the Settings copy and is shared on purpose.

## M11: assist (AI, calendar, suggestions)

New script states: capture, plan-day, digest, keywords, suggestion-menu, and settings-assist. The demo seed now has a
calendar, so the board shows meeting lines, the rail's day lines, and prep suggestions. `ONLY=a,b` runs a subset.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Nothing competes with the plan pills | Four cards showed a prep row at once. Quiet one by one, together they read as a second to-do list. | At most two cards show a suggestion, the most pressing first (D-123). |
| 2 | Nothing clips | The rail's load line ("2 h of meetings · 6 h 30 mi…") was cut off at 1440 px. | Shorter words ("2 h meetings") and the line may wrap. |
| 3 | Copy reads naturally | Settings said "Read Synced 5m ago". | It says "Synced 5m ago", like the tracker section. |

### Pass 2
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Alignment on the 4 px rhythm | Plan my day's time column wrapped "9:30 AM–10:00 AM" onto two lines, and on a phone it squeezed the item text until "30 min" wrapped alone. | Ranges name AM/PM once ("9:30–10:00 AM"), and below 900 px the time sits above its item. |
| 2 | Intentional details | With wrapping on, "Plan my day" dropped to its own line under the icon, like a stray link. | It flows inline after the load text, "· Plan my day", and the icon stays top-aligned. |
| 3 | Focus lands somewhere useful | The wrap-up and day-plan sheets opened with focus on ×. | Focus starts on Copy and on Number in this order. |

Also from E2E: at 9:30 and a few seconds, the 9:30–10:00 gap was 29.9 minutes, so a 30-minute item skipped it. Free time now starts at the current five-minute mark (D-120).

### Pass 3
Re-shot board, plan-day, and mobile Today in light and dark at 1440 and 390 after the fixes. No issues.

---

## M10: linked tracker items

New script states: the tracker preview (demo card "Mobile app 2.4", cached only, since the demo has no bridge), the history with an imported entry, and the status row on hover with Sent. The + pill needs a paired bridge, so E2E covers it.

### Pass 1
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Alignment on the 4 px rhythm | In the preview, "Live updates need the bridge on your Mac" was indented about 8 px under "Synced 30m ago". It was reusing the search panel's padded `.note` class. | It's its own paragraph with its own class: flush left, `--space-1` below the synced line. |
| 2 | Disabled things look disabled, and nothing looks broken | On a device without a bridge, Refresh and Change link sat in the preview dimmed forever, like broken controls. | They're hidden there. The note already says why, and Open and Unlink remain. |
| 3 | Nothing competes with the plan pills | "✓ Sent" stayed in the card's status row, taking width from the status text on hover. | After the moment of sending, the row shows only the check. "Sent" stays for screen readers and in history, and the tooltip gives the time. |

Also from the E2E axe checks: the pills' accessible names didn't contain their visible text ("WT 2062" was named "Work tracker #2062…"), and the Imported and Sent spans used `aria-label` without a role. Both fixed (D-116).

### Pass 2
Re-shot in light and dark at 1440 and 390. The preview note is flush and reads as one quiet line in both modes. The unpaired preview offers only working actions. The status row keeps more of its text, and the check sits quietly next to the archive icon. The WT pill sits on the title's baseline, and its amber dot pairs with "At Risk" in the preview. The Imported pill is legible on the glass history in both modes. No further issues.

## Fixes + M6–M9: ⌘K, sync UI, reorder, collapse, archived drawer, mobile, dark, lazy loading

New script states: palette (empty and with a query), collapsed card, card lifted by keyboard, and mobile row actions after a tap. From this pass on, 390 px shots capture the viewport as seen, because a full-page capture paints the fixed Board/Today bar mid-page.

### Pass 1
All 27 states in light and dark at 1440 and 390. The archived-drawer state is skipped because the demo has no archived projects; E2E covers the drawer.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Nothing typed is lost or misapplied | With a cold cache, typing right after clicking Search reached the board before the lazy palette mounted: the "n" made a new project and "ch" became its title. | While the palette or Settings is open or loading, the single-key shortcuts are ignored (D-102). An E2E test holds the palette's chunk and presses N. |
| 2 | Disabled things look disabled | In the demo, Settings → Sync looked fully usable (solid "Turn on sync", full-contrast fields), but the form is inert. | The inert form is dimmed to 50%, like disabled buttons (D-104). |
| 3 | Touch targets (§10) | Hit areas overlapped below 900 px: ⋯ vs. the status archive button, adjacent checkboxes (34 px apart), row actions (24 px, 2 px apart), and the status chevron vs. the first row's badge. | Spacing and pseudo-element hit areas, each with its own 40 px (D-100). Verified by measuring boxes, and by the touch-target test at 390 and 768. |

### Pass 2
| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Disabled things look disabled | "This device" sat outside the dimmed form in the demo: empty, editable, and full contrast. | It's inert and dimmed in the demo too, and shows its default name ("Mac · Chrome") as a placeholder. |
| 2 | No noise on touch | The palette showed an ESC key hint on phones, which have no Esc key. | Hidden on `(hover: none) and (pointer: coarse)`. The hint also moved to the pill radius and tracking tokens instead of hard-coded values. |
| 3 | Dark mode | Board, palette, settings, collapsed, lifted, and mobile states: no pure black or white surfaces, pills hold their hue, and the lifted card's shadow reads in both modes. | None needed. |

### Pass 3
Re-shot after the fixes. Settings in the demo reads as unavailable but legible. The palette on phones is clean. Mobile rows breathe without looking sparse. The lifted card and collapsed summary look right in both modes. No further issues.

## M4–M5: plans, due dates, picker, tokens, hover actions, priorities, Today rail, Settings

### Pass 1
States: board, row hover, date picker, priority menu, tokens while typing, rail drag, Done today, Settings, and mobile Today, in light and dark at 1440 and 390.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Floating layers legible | A row lifted in a rail drag had no background: the next row's text showed through it. Every rail `li` is its own stacking context, so the inner row's `z-index` didn't help. | The lifted row raises its `li` (D-82). |
| 2 | Warnings read calmly | The date picker said "Couldn’t read that date" in red while "fri next…" was still being typed. | The error waits for a 400 ms pause (D-79). |
| 3 | Controls reachable | The hover actions covered the due chip, so a chip couldn't be clicked with a mouse (an E2E test caught it). | The actions open to the left of the chip (D-81). |
| 4 | Contrast | The rail's 11 px project tag fell under 4.5:1 on Tomorrow rows (85% opacity) and on hovered rows. The Settings confirm text was checked mid-fade. | Tomorrow text steps down to `--text-2` without opacity; hover lifts to `--surface` (D-85). |

- **Native-macOS check:** the rail reads like Reminders' Today list: one ink line per item and a quiet gray project tag. ADDRESS is one look everywhere: a solid red pill and the 2 px bar, with no motion. Pills remain the loudest thing on the board.

### Pass 2
- The lifted row is solid with its shadow in both modes, the picker previews quietly, and the chip shows next to the hover actions.
- The `tokens` state in `scripts/screens.mjs` now puts the caret at the end before typing (`End` on macOS doesn't).
- No further issues.

### End of session: 3 weakest details
1. The rail lift painted under the next row. Fixed (pass 1, #1).
2. The picker error flashed while typing. Fixed (pass 1, #2).
3. The due chip was hidden under the hover actions. Fixed (pass 1, #3).

---

## M3: items editor

### Pass 1
States: board, two-row selection, the kind control on hover, the slash menu, and the sink hold right after a check, in light and dark at 1440 and 390. A frame-by-frame probe of the sink also logged every row's y position.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | No layout jump | Checking a planned row dropped its pill at once. "Review the onboarding emails with Sam" un-wrapped from 49 to 28 px, so every row below it snapped up 20 px during the 400 ms hold, before the sink had even started. | During the hold, a just-checked row keeps its pill and fades it out (opacity, `--dur-base`). Its height only changes when the sink starts, inside the layout spring. The sink E2E now fails if any row moves before the hold ends. |
| 2 | Floating layers legible | The ○ • ¶ kind control was see-through: the next row's text painted over it, because every row is its own stacking context. The ○ merged with the bullet behind it and looked like a light bulb. | The hovered or focused row rises (`z-index: 1`). |
| 3 | Selection reads as one block | Selected rows were separate rounded tints with 2 px gaps between them, and indented rows had ragged left edges. | The tint covers the row gap and spans the full row width, and adjacent selected rows square off their shared corners (`:has(+ …)`), so a selection reads as one Notion-style block. |
| 4 | Spec values | The plan pill used `0 5px` padding; §6 says `1px 6px`. | `1px 6px`, with a 1 px offset, so the 18 px pill centers on the 20 px first line next to the checkbox and the text. |

- **Native-macOS check:** rows read like a Notes checklist. The 18 px circle checkbox sits on the first text line, the text is 14 px ink, done text steps down to `--text-3` with a `--text-4` strike, and "Add item" and "Archived · N" are quiet 13 px gray. Plan pills remain the loudest thing on the card, as §1 requires.

### Pass 2

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Floating layers legible | With the stacking fixed, the glass control still let the text right under it show through at 38%. That's too busy for a 22 px button strip over dense text. | The kind control is a solid `--surface` chip with the popover shadow and a 1 px `--ring` (D-72). The larger slash menu keeps the glass. |
| 2 | No stray controls | Right after a click, the kind control appeared under the checked row's marker and hovered over the next row while that row sank. | Done rows don't show the kind control. Their marker is for unchecking. |

- Re-shot after the fixes. The selection is one block, the hold shows no motion, the slash menu sits under the caret with its shortcut hints, and the kind control is crisp in both modes. No further issues.

### End of session (typing speed, D-74): 3 weakest details
The change was render-only and the visual snapshots matched unchanged. Fresh shots of `?demo=1`, light and dark, at 1440 and 390, plus 2× close-ups of cards.

| # | Detail | Finding | Status |
|---|---|---|---|
| 1 | Dark-mode tick | The white tick on the dark `--check` fill (#8fa97b) is 2.6:1, under WCAG 1.4.11's 3:1 for graphics. A dark tick (`--bg`) would be 6.7:1. | Fixed with the user's approval (D-75): `--on-solid` is #1c1b19 in dark mode. |
| 2 | Unchecked checkbox ring | The `--text-4` ring is 2.6:1 on white and 2.4:1 on dark `--surface`, so empty boxes read faint, especially in dark mode. A 3:1 ring would be #8f8e88 in light and #73716c in dark, still lighter than the `--text-3` hover. | Fixed with the user's approval (D-75): a new `--check-ring` token. |
| 3 | Status ellipsis | When truncation lands after a space, the ellipsis floats ("Pricing …"). | Left as is: CSS can't trim the space, and a JS measure on every status isn't worth it before M9's performance pass. |

- **Pass 2:** re-shot Spring launch at 2× in both modes. The dark tick is crisp, empty circles read as controls without competing with the plan pills, and hover still steps up to `--text-3`. No further issues.
- Also reviewed and kept: the ragged checkbox column on planned rows (§5.4 puts the pill before the marker), and the collapsed card's summary without a divider (§5.6).

---

## M2: status row, archive flow, history popover, overdue

### Pass 1
States: board, status-row hover, history popover, writing a new status, just saved, quick fix, plus the M1 states, in light and dark at 1440 and 390. The history popover was also checked in a GPU-backed browser tab, because headless WebKit doesn't composite `backdrop-filter`.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Hover and focus states / no stray controls | While writing a new status, the archive icon stayed visible at 60% next to the input, because the row-hover reveal outranked the hidden state in specificity. | `.row .archive[data-hidden]` comes after the hover rule with equal specificity, so the icon steps aside while writing. |
| 2 | Animations read as intended | The date's "flashes softly once" (§5.3) was invisible: with `--ease-out` over 700 ms, the tint was almost gone within the first 100 ms. | The flash holds for the first 25% and then fades linearly. It's still a paint-only opacity fade on a pseudo-element (`--flash-bg`). |
| 3 | Touch targets / intentional details | At 390 px, the open chevron painted its hover fill over the whole 40 px hit area, a large gray box that the card edge clipped. | The hit area keeps 40 px, but padding plus `background-clip: content-box` keeps the fill at the visible 18 px size. The ⋯ button and archive icon got the same treatment. |

- **Native-macOS check:** the row reads like a Finder or Notes disclosure line. The 12 px chevron is lighter than the "Status" label, the date is 12 / 400 gray, and the status text is 13.5 px `--text-2`, so nothing competes with the title or with item text. The history panel matches a macOS popover: glass, 12 px radius, 12 px text inset, 12 px gray dates over 13 px text, and hairlines between entries.

### Pass 2

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | No layout jump | After saving a new status on an overdue project, the outgoing Overdue pill kept its width during its 160 ms exit. The new text rendered squeezed to the right and then jumped left. | The pill's presence uses Motion's `popLayout`, so a leaving pill stops taking space at once and the new text lands in its final place. |
| 2 | Touch targets | The fill from pass 1 #3 was still full-size, because the hover rules used the `background` shorthand, which resets `background-clip`. | The hover rules set `background-color` only. |

### Pass 3
Re-shot after the fixes. The saved state shows the new text in place with the date tint visible, the compose state has no icon beside the input, and the 390 px chevron fill is the 18 px chip. No further issues.

### End of session (fresh shots, light and dark, 1440 and 390)

| # | Weak detail | Fix |
|---|---|---|
| 1 | The keyboard focus ring on the 18 px chevron (2 px ring at a 2 px offset) overlapped the "S" of "Status". | Icon buttons in the row use `outline-offset: 0`, and the chevron's gap to the label grew from 2 px to 4 px. |
| 2 | A status that fits on one line still popped a tooltip that repeated the same text, which is noise on hover and a duplicate description for screen readers. | The tooltip, and its `aria-describedby`, appear only when the text is actually truncated, measured with a ResizeObserver. `Tooltip` accepts `content={null}` without remounting the trigger. |
| 3 | The ⋯ button's hover fill also covered its whole 40 px hit area on mobile. This was an M1 detail, found while fixing pass 1 #3. | The same content-box clip as the status icons. |

- **Pre-commit run:** the WebKit dark card-menu snapshot failed on 4 of 5 runs. The menu sat up to 0.75 px off, because it was measured while the hovered card was still lifting, and that lift shouldn't run under reduced motion at all. Fixed at the root (D-66). The 8 popover baselines were regenerated, because the hovered card now stays put under reduced motion, and the visual suite passed 16 of 16 on three consecutive runs. Under full-suite load, the keyboard color-change test also ran axe about 195 ms after the menu opened, inside its 180 ms fade on a lagging frame clock. It now waits for the settled menu before scanning, like the other popover scans. The full suite then passed 96 of 96 twice.

---

## M1: cards, last edited, stale pills, demo seed

### Pass 1
States: board, card hover, ⋯ menu, delete confirm, toast, title editing, sync tooltip, and mobile Today, in light and dark at 1440 and 390. The demo seed has 8 projects of varied length, with these cases: stale 1d and 3d, one overdue status, one collapsed card, a 2-line title, truncating status text, and done plus archived items.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | No layout jump | Entering title edit grew the title line from 19.5 px to 20 px, because `scrollHeight` rounds up. That nudged the rest of the card down by half a pixel. | The textarea's height snaps to whole multiples of the computed line height. Pixel diff after the fix: the content is identical once the 1 px hover lift is accounted for. |
| 2 | Long titles truncate gracefully / native-macOS check | "Edited yesterday" plus the stale pill took about 45% of the title row, so the long title clamped after "onboardin…". Repeating "Edited" on every card is also busier than Notes, which shows bare dates. | Labels follow the §5.2 examples exactly: "Edited just now", then "3h ago", "Yesterday", "Mon", "Nov 28". The tooltip reads "Edited Wed, Dec 2, 2026 at 9:18 AM" (D-54). The long title now reaches "onboarding flow,…", and "Hiring: design systems lead" fits on one line. |
| 3 | Touch targets ≥ 40 px (§10) | At 390 px, the ⋯ button was 24 px, the color swatches 24 px, and the menu rows 28 px. | Below 900 px the ⋯ hit area is 40 px (the dots stay small, with negative margins so the title row doesn't grow), swatches are 40 px, and menu rows and confirm buttons are at least 40 px tall. |

- **Native-macOS check:** I can't run a live side-by-side with Reminders or Notes from the test browser, so I compared against their known metrics instead. Titles are semibold (600), like Reminders' list names, not bold. Meta is 12 / 400 in gray, like Notes' list dates. The −0.01em title tracking is close to SF Pro's own optical tracking at 15 px. The ⋯ menu matches a macOS context menu: compact glass, 28 px rows, and the color dots in one grid. Fix #2 above came out of this check.

### Pass 2
Re-shot every state after the fixes.
- **Gray hierarchy:** only titles and item text are ink. Meta, the "Status" label, status text, "4 open", and "Archived · 2" step down the ramp.
- **Warnings:** the 1d (clock icon, orange) and 3d (warning icon, red) pills and the Overdue pill (icon plus word, tint at 60% per D-03) are the only color on the cards apart from the 3 px bars. Nothing competes with the plan pills, which arrive in M4.
- **Text:** no clipping or mid-word breaks. The long status truncates to one line, with the full text in the tooltip.
- **Card hover:** the lift and shadow fade work, and the ⋯ fades in, with no layout jump.
- **Popovers:** the ⋯ menu and delete confirm stay inside the viewport at 390 px and align to the ⋯ button's right edge.
- **Dark mode:** no pure black or white. The pastel bars sit at 80%, and the pills stay legible.
- No further issues.

### End of session: 3 weakest details
Fresh shots of `?demo=1`, light and dark, at 1440 and 390.

| # | Weak detail | Fix |
|---|---|---|
| 1 | In the title row, "11m ago" (12 px) and the stale pill (11 px) were vertically centered on the 15 px title instead of sharing its baseline. The meta sat about 1 px high, and the pill text about 1.5 px high. | The title row and meta use `align-items: baseline`. The ⋯ button (no text) centers on its own. Pills take their baseline from their label rather than their icon. |
| 2 | In the status row, "Status · Nov 24" (12 px), the Overdue pill, and the 13.5 px status text were centered, so the baselines were off by up to 0.5 px. | Baseline-aligned the same way. A new E2E test measures the baselines in both rows (within 0.5 px, Chromium and WebKit). |
| 3 | The collapsed card's "4 open" sat under a hairline divider, which made it look like an empty body section. | No divider. The summary sits 2 px under the status row as a subtitle of the header (§5.6). |

---

## Typography change: system font only (D-52)

### Pass 1
Board, tooltip, and mobile Today, in light and dark at 1440 and 390.
- The wordmark and the rail's "Today" now share 20 / 600 / −0.02em, and the empty-state heading is 15 / 600 in `--text-2`. Controls are 13 / 400.
- The serif's extra ascender height is gone, so the header and rail header feel tighter and more like a macOS toolbar.
- **Native-macOS check:** weights match Reminders' list headers (semibold, not bold), and nothing reads heavier than the titles. No changes needed.
- **Network:** zero font requests on macOS in Chromium and WebKit, asserted in E2E.

### Pass 2
Re-shot after the baselines were regenerated. No issues.

---

## M0: shell (header, empty board, Today rail)

### Pass 1
States: board, sync-dot tooltip (keyboard focus), and the mobile Today tab, in light and dark at 1440 and 390.

| # | Checklist item | Finding | Fix |
|---|---|---|---|
| 1 | Glass only on floating layers | The rail header's glass rendered as a lighter band at rest (white in light, gray in dark), even though nothing was scrolling under it. It read as a boxed panel. | The glass moved to a pseudo-element that fades in (opacity, `--dur-base`) only once the rail scrolls more than 4 px. That's the same pattern as the main header. |
| 2 | Gray hierarchy / intentional details | The "local only" sync indicator was a hollow 8 px ring, which read as a stray letter "o" next to the gear. | It's now a solid `--text-4` dot. "Synced" uses a slightly darker `--text-3`, and amber and red are kept for problems. The tooltip carries the words. |
| 3 | Empty states look intentional | On touch layouts, the empty rail said "Hover any task…", which isn't possible on a phone. | Below 900 px the copy reads "Tap any task, then ☀." |

### Pass 2
- Rail header: flat at rest, so the "Today" title and date sit directly on `--bg`.
- Sync dot: reads as an indicator in both modes.
- Mobile copy: correct.
- Rest of the checklist: the gray ramp is correct (only the wordmark and rail title are ink), the 4 px rhythm holds in the header and rail header, nothing clips at 390 px, and the dark mode has no pure black or white surfaces.
- No further issues.

## 2026-12-17 · Settings index and four-stop walkthrough (D-194)

### Pass 1
Reviewed the demo board and Settings, then a fresh local welcome and walkthrough, in light and dark at 1440×900 and 390×844. Three details changed:

- At 390 px, three links shared one line until the demo link wrapped, leaving an orphaned separator. Quick walkthrough now gets its own line with “4 steps”; the other two links stay together.
- Advanced looked like an indented footnote with a smaller hit target and its arrow on the wrong side. It now matches the 44 px rows and right-hand chevrons and names the controls inside.
- The Assist row listed enabled services even when no bridge was present. It now indicates the missing bridge while keeping local Suggestions visible. The Sync summary says “Off · Local only” so the actual setup button is unambiguous.

### Pass 2
Re-shot both sizes and themes. The index fits on one screen including Advanced and the Mac app offer. The walkthrough points to Today on desktop and the Today tab on mobile, with the whole coach mark in view. The demo’s plan pills remain the main color accents; no board snapshot change was needed.

Also checked the simulated Mac web view at both widths in both themes: the folded Voice row and expanded model card agreed on 1.2 of 3.0 GB, the bar showed 40%, and Pause and Cancel fit side by side. No console or page errors in these captures.

## 2026-12-17 · Mac 1.3 integration (D-195)

- Pass 1: reviewed the merged demo at 1440×900 and 390×844 in both themes, including Settings and expanded Assist. The three native review fixes were a more distinct download button, a shorter suggestion heading and a plus on each selectable name (see `mac/Tests/VoiceReview.md`). Matched the web view to the panel for preparation, verification and pending key checks: no stalled byte bar or premature key prompt.
- Pass 2: repeated both sizes and themes, including the history and date popovers, command palette, collapsed card, desktop hover, Address and rail drag, and phone Today. The plan pills still lead, the folded settings summaries fit beside their chevrons, and the expanded mobile controls scroll within the sheet. No baseline updates. Native pairing and permission prompts remain manual checks; the automated sessions use fakes.
