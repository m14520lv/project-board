# CLAUDE.md: standing rules for this repo

`SPEC.md` is the source of truth. Re-read the relevant section before touching a feature. Where `docs/decisions.md` records an approved override (e.g. the `--text-3` values), the decision wins.

## Design rules (never break)
- Calm and warm: ivory background, solid white cards, pastels only as accents. Cards never get colored backgrounds.
- **Gray by default.** Ink color is only for titles, item text, and plan pills. Meta, labels, status text, and archive content step down the gray ramp (§11).
- DO TODAY, DO TOMORROW, and ADDRESS must stay the most noticeable elements. Nothing else may compete with them.
- Every warning pairs color with a word or icon.
- One typeface: the Apple system font stack, with self-hosted Inter only as the non-Apple fallback (never downloaded on macOS/iOS). Build hierarchy from weight, size, and tracking using the `--font-*` / `--tracking-*` role tokens (§11.4). Never add a serif or a second family.
- Use glass only on floating layers.
- Never animate layout-triggering properties (`width`, `height`, `top`/`left`/`right`/`bottom`, `margin`, `padding`, `inset`, `font-size`, etc.). Movement and size changes use `transform` and `opacity`, plus Motion `layout` for height and reflow.
  - **Allowed exception, paint-only transitions:** `color`, `background-color`, `border-color`, `fill`, and `stroke-dashoffset`, each at ≤ 700 ms. Use these for text and pill color fades, the checkbox fill and tick draw, and the jump-to background flash. Never `box-shadow`, `filter`, or `backdrop-filter` (fade a pseudo-element's opacity instead).
- Respect `prefers-reduced-motion`: no transforms or springs. Only opacity and paint-only fades of ≤ 120 ms remain.
- Use tokens from §11 and §12. Never hard-code colors, radii, or durations in components.

## Engineering rules
- TypeScript strict. Keep logic pure in `src/logic/**` with full unit coverage.
- Render user text as text only. No `innerHTML` or `dangerouslySetInnerHTML`.
- Never commit, log, or render the GitHub token. Never write user data to this (public) repo. The demo seed is fake data.
- Never remove or weaken tests to make them pass.

## Definition of done (every change)
1. `npm run test` (Vitest) and `npm run e2e` (Playwright, Chromium and WebKit) are green.
2. Visual snapshots are reviewed. Update them only for intentional changes, and say why in the commit message.
3. Do the screenshot review loop from SPEC §14.4: at least 2 passes. Log the fixes in `docs/ui-review-log.md`.
4. axe-core reports zero serious violations, and there are no console errors.
5. Any decision the spec didn't cover goes in `docs/decisions.md`.

## Continuous UI improvement
At the end of every session, take fresh screenshots of the demo board (`?demo=1`) in light and dark mode at 1440 px and 390 px. List the 3 weakest visual details you can find and fix them.
