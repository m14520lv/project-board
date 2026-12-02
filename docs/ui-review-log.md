# UI review log

Screenshot review loop (SPEC §14.4), run after every milestone with at least 2 passes. Shots are taken with `node scripts/screens.mjs <pass>` against `?demo=1` with the clock fixed at Wed, Dec 2 2026, 9:30, in light and dark at 1440 px and 390 px. They're written to `review/` (gitignored).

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
