Tracks `@playwright/test`, the e2e runner. Last verified against **1.65.2** on 2026-12-02.

## Feature Requests

- **`test.use()` silently swallows unknown option keys** (2026-07-11) — A key that is not a registered fixture option is accepted without error, warning or effect. The failure mode is a suite that goes **permanently green while testing nothing**, and nothing surfaces it: not the runner, not the reporter, and not TypeScript when `e2e/` sits outside `tsconfig.include`, as it does here. **Re-verified 1.65.2:** `test.use({ forcedColours: 'active' })` (British spelling) passes a test asserting forced colours are *off*, with no output. A warning naming the unrecognised key would not be a breaking change. Upstream ignores unknown `use` keys by design (a runner test asserts it); [microsoft/playwright#42679](https://github.com/microsoft/playwright/issues/42679) (closed) mentions the silence in passing, but no issue asks for a warning. [upstream: searched, no dedicated issue 2026-12-02]
  Ownership: upstream · Workaround: partial — every emulation-dependent suite opens with a premise guard asserting `matchMedia(...).matches`. It only works if you remember to write it, which is exactly the property a runtime warning would not have

- **`contextOptions` keys that are also top-level options are silently overridden** (2026-07-16) — `_combinedContextOptions` merges `{ ...contextOptions, ...options }`, so a device preset's top-level `isMobile: true` beats `test.use({ contextOptions: { isMobile: false } })` with no conflict warning. Together with the entry above, `contextOptions` traps in both directions: unknown keys are swallowed, known keys are overridden. It bit `e2e/touch-targets.test.js`, whose coarse-pointer-at-desktop suite believed it had turned mobile emulation off. **Re-verified 1.65.2** (`playwright/lib/index.js`, same merge order). [upstream: searched, none found 2026-12-02]
  Ownership: upstream · Workaround: full — set such keys as top-level options (`test.use({ isMobile: false })`); reserve `contextOptions` for keys with no top-level twin

- **`forced-colors` emulation exposes only one canned palette** (2026-07-11) [minor] — Chromium forces both `color` and `background-color` correctly, but the palette is fixed, while real high-contrast users pick their own (including the Windows 11 contrast themes). Selecting the emulated palette would make forced-colors testing meaningfully complete. [upstream: searched, none found 2026-12-02]
  Ownership: upstream · Workaround: none — the emulated pass is a floor, not a substitute for testing real high-contrast themes

## Bugs

- **List reporter prints the same `✘` for `test.fail()` expected failures as for real failures** (2026-07-16) [minor] — An expected failure renders with the red cross a genuine failure gets; only the summary reveals the run passed. `e2e/drawer.test.js` carries a `test.fail()` focus-trap placeholder, so every local run *looks* like it has a failure, and CLAUDE.md tells readers to trust the summary line, not the glyphs. The HTML reporter already badges expected failures separately. Last checked on 1.61.1. The same ask for UI mode was done in [microsoft/playwright#35582](https://github.com/microsoft/playwright/issues/35582) (closed as completed 2025-04); nothing for the list reporter. [upstream: searched, none found 2026-12-02]
  Severity: minor · Ownership: upstream · Workaround: partial — the CLAUDE.md note, which only helps people who have read it

## Upstream Opportunities

_No entries yet._

## Resolved

- **`reducedMotion` / `forcedColors` / `contrast` were not test options, unlike `colorScheme`** (2026-07-11 → fixed in 1.63.0) — All three are now registered test options (checked against the 1.62.0 and 1.63.0 tarballs). The e2e suites moved from `contextOptions` to `test.use({ forcedColors: 'active' })` etc. on 2026-12-02; the premise guards stay because of the unknown-key entry above.
