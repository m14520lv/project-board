# UI review log

Screenshot review loop (SPEC §14.4), run after every milestone with at least 2 passes. Shots are taken with `node scripts/screens.mjs <pass>` against `?demo=1` with the clock fixed at Wed, Dec 2 2026, 9:30, in light and dark at 1440 px and 390 px. They're written to `review/` (gitignored).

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
