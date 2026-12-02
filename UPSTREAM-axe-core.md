Tracks `axe-core` (and its `@axe-core/playwright` wrapper), used for the
automated WCAG gate in `e2e/`. Last verified against **4.14.1** on 2026-12-02.

## Feature Requests

_No entries yet._

## Bugs

- **`color-contrast` is unusable under `forced-colors: active`** (2026-07-11) [degraded] — axe has no forced-colors awareness. It reads the foreground from `-webkit-text-fill-color`, which forced-colors mode does **not** update, and the background from `background-color`, which it **does**. So it compares two colours from two different renderings: it claimed `#f4f1eb` on `#ffffff` (1.12:1) for a nav item Chromium was painting `rgb(0,0,159)` on white (~8.6:1). The damage is worse than a false positive: that bogus reading was once the *only* gate on our forced-colors nav fix, so a no-op fix passed green, and an eventual upstream fix would silently disarm a gate built around the bug. Real forced-colors contrast checks have to assert computed system colours (`CanvasText`, `LinkText`, `Highlight`…) directly. **Re-verified 4.14.1:** no forced-colors code anywhere in `axe.js`, and #3978 is still open — its milestone moved from 4.13 to "Axe-core next" (checked 2026-12-02). Related: [dequelabs/axe-core#4608](https://github.com/dequelabs/axe-core/issues/4608) (open; dark-mode backgrounds read as `#ffffff`). [upstream: dequelabs/axe-core#3978, dequelabs/axe-core-npm#1067 — both open; watching only]
  Severity: degraded · Ownership: upstream · Workaround: full — `.disableRules(['color-contrast'])` on forced-colors scans plus direct computed-colour assertions (`e2e/forced-colors.test.js`), with an expiring TODO bound to `axe-core@>=4.15` that forces a re-check

## Upstream Opportunities

_No entries yet._
