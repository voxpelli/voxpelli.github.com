# Testing

This suite is meant to be read, not just run. It is small on purpose: each test guards a specific way this site can break, and the tests are ranked by how hard that breakage is to undo. Line coverage is not a goal.

## Principles

1. **Rank by damage and permanence, not coverage.** A changed Atom `<id>` re-floods every subscriber, and it can't be recalled. A misaligned card can be fixed tomorrow, so it gets fewer tests.
2. **Pin public contracts to recorded values, not shapes.** Feed identities and URLs are compared against ledgers captured from production.
3. **Every test must be able to go red.** A test earns its place by failing on a realistic bug. `npm run test:mutations` proves it (see [Mutation gate](#mutation-gate)).
4. **Guard the premise, then assert the effect.** Before an assertion means anything, check that the media emulation applied, the fixture exists, or the page has the element.
5. **Test the output, not the source text.** Write-time rules belong in lint (e.g. `tools/eslint-no-unsafe-url-interpolation.js`). Results belong in scans of the built site.
6. **Test each thing once, at the cheapest faithful level.**
   - Static HTML is checked by node:test over `public/`.
   - Playwright is only for what needs a browser: JS, CSS media queries, the service worker, focus.
7. **Skips are loud.** Use `test.skip(condition, reason)`, never an early `return` that passes having checked nothing.

## What runs where

`npm test` runs `npm run check`, then a production build (`npm run prod-build`), then the node tests. It also runs on pre-push and in CI.

`npm run check` covers:
- ESLint, including the URL-interpolation rule;
- `tsc` for Node and for the browser;
- type coverage of at least 95%;
- knip.

### Node tests: `test/*.spec.js`

Most of these read the production build in `public/`.

| File | Guards |
|---|---|
| `contracts.spec.js` | The irreversible things: feed identities against `contracts/feed-identities.json`, every Jekyll-era URL against `contracts/url-inventory.txt`, the id scheme and timestamp shape for every entry, legacy files, redirects, robots.txt, the sitemap, drafts staying out, the service-worker version |
| `content-integrity.spec.js` | Walks the build: links and assets resolve, feeds are well-formed and escaped once, microformats and webmentions are present, `lang`, code-block focus, no `javascript:` URLs, the service worker caches the bundles the build emits |
| `units.spec.js` | Source functions called with inputs no post contains yet: excerpts, dates and timezones, tag collisions and NFC, invalid dates, `safePostUrl`/`safeHref`/`escapeXml` |
| `hostile-input.spec.js` | XSS through the real renderers: hostile `javascript:` frontmatter in every card, footer, redirect and layout |
| `design-tokens.spec.js` | WCAG contrast of the token pairs in both themes, the two dark-mode blocks staying in sync, the closed radius scale, unblurred shadows |
| `build.spec.js` | DomStack integration in a temp directory: watch fingerprints, render failures surfacing, a production build cleaning draft output |
| `drafts-build.spec.js` | A drafts build in a temp directory, because every TIL and release is still a draft: topic pages, post-nav, badges |

### Browser tests: `e2e/*.test.js` (Playwright)

These run against `public/` served on port 3456.

| File | Guards |
|---|---|
| `accessibility.test.js` | axe scans of key pages in light, dark and system themes |
| `forced-colors.test.js`, `prefers-contrast.test.js` | Rendering under those media features, with premise guards |
| `theme-toggle.test.js`, `storage-blocked.test.js` | The theme toggle, with no flash of the wrong theme and no crash when storage is blocked |
| `offline.test.js` | The service-worker offline fallback |
| `drawer.test.js` | The mobile nav drawer: open and close, keyboard, scroll lock, resize |
| `sidebar.test.js`, `layout-breakpoint.test.js`, `mobile-overflow.test.js` | Layout invariants: the sidebar never scrolls, the breakpoints, no horizontal overflow at 375px |
| `card-links.test.js`, `hover-capability.test.js`, `touch-targets.test.js` | Pointer behaviour: card hit areas, hover-only affordances, 44px targets |
| `webmention-form.test.js` | A visible focus ring on the webmention form |

`npm run test:e2e` runs both projects, desktop chromium and Pixel 5 mobile, and CI gates on it. The mobile project went from 12 failures to 0 in the 2026-12 restructure and has been gated since, so it can't drift back to red. Its 3 skips are loud and hover-only.

## Running

```sh
npm test            # check + production build + node tests
npm run test:e2e    # chromium + mobile, as CI runs it (needs a prior prod-build)
npm run test:e2e -- --project=chromium   # desktop only, a quicker local loop
npm run test:mutations [-- M31-drawer-escape …]   # mutation gate, local only, slow
```

- **`npm test` stops a running `npm run dev`.** It builds with `npm run prod-build`, which passes DomStack's `--replace-watch`: instead of handing off to the watcher (which would leave the dev output, with unhashed assets, in `public/`) it stops the watcher and builds fresh. Restart dev afterwards.
- **`npm run build` never stops dev,** so it is safe to run after every change. While dev runs, it hands off to the watcher, and `public/` holds dev output: run `npm run prod-build` before `npm run test:e2e` or `npm run test:build`.
- **No Playwright browser download?** Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium`.

## Contract ledgers

The two files in `test/contracts/` were captured from the live Jekyll site before the cutover. They are **append-only**:
- Never regenerate them from the build; that would bless whatever the build broke.
- When a change is intended (a post gains `updated:`, or a URL is deliberately dropped), hand-edit the ledger in the same commit, so the change shows up as a reviewed diff.

## Mutation gate

`test/mutations.json` lists realistic bugs. Each entry is an exact `from` → `to` replacement in one source file, plus the suites expected to catch it. `npm run test:mutations` applies each bug, builds, runs those suites, and restores the file. It exits non-zero if any bug survives.

- **Before deleting, merging or moving tests,** run it. The killed set must not shrink. Every phase of the 2026-12 suite restructure was gated this way.
- **Adding a test for a bug:**
  1. Write the test and watch it fail against the bug.
  2. Fix the bug.
  3. Add the reverted fix as a mutation entry and confirm the harness kills it.
  4. Put the test in the file named after the risk it guards.
- If a refactor changes a `from` string, the harness reports that it no longer matches exactly once. Update the entry in the same commit.

## Emulation rules (Playwright)

- **Unknown `test.use()` keys are silently dropped.** Guard every emulated suite with a `matchMedia(...).matches` test. Then check that each assertion would fail with its fix removed: the guard proves the emulation ran, not that the assertion checks anything.
- **Compare rgb with rgb.** A computed `rgb(…)` compared with a hex token never matches, in any mode.
- **Under `forced-colors: active`, disable axe's `color-contrast` rule** and assert the computed system colours directly. axe 4.14 has no forced-colours awareness (dequelabs/axe-core#3978).
- **`e2e/` is not type-checked.** Keep e2e changes small.
- **Playwright prints `✘` for `test.fail()` but counts it as passed.** Read the summary line. There is one: the drawer has no focus trap yet.

## Deliberately not tested

- **Pixel-exact layout and visual snapshots.** The homepage changes with every post, so a snapshot would churn and get re-approved unread.
- **The wording of prose.** It is human-written and outside test scope.
- **Third-party embeds and services.** Only their absence or presence is checked.
- **Line coverage.**

## Known weak spots

These are left as they are; strengthen or delete them when you are next in the file.
- **Existence-only checks in `content-integrity.spec.js`:** reading-time badges on the homepage, the 404 page exists, the offline page renders, the links page has bookmarks, the Superfeedr hub link.
- **Content-dependent fences.** "Bilingual localized heading pattern is alive in output" only passes while a post of each language has a reply. "TIL feed is the SWARM-12 superset" carries a TODO (review 2027-01-16): it fails once ten newer TIL or release posts push every link out of the feed. Move both to fixture renders in `units.spec.js` before then.
- **CI runs e2e with `retries: 2`,** which can hide a flaky test. Before relying on a new e2e test, run it locally with `--repeat-each=5`.
