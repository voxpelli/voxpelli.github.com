# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build Commands

- `npm run dev` — `domstack --watch`: rebuild on change plus a dev server with live reload (`@domstack/sync`). Since DomStack 12.4.1, `npm run build` while dev runs **hands off to the watcher** (same `--copy` flags) instead of building: `public/` then holds the *dev* output (unhashed assets), so smoke tests fail. Stop dev before `npm run build` / `npm test`, or pass `--replace-watch` to stop it for you
- `npm run build` — clean production build to `public/` (DomStack ≥12.4 empties the destination itself; `sw.js` versioning and `404.html` run after it)
- `npm test` — full pipeline: `check` + build + node tests (also runs on pre-push via husky)
- `npm run check` — every `check:*` in parallel: lint, tsc, tsc-browser, type-coverage, knip (no build)
- `npm run check:lint` — ESLint only
- `npm run check:tsc` — TypeScript type checking only
- `npm run test:build` — node tests only (requires prior build): `node --test 'test/**/*.spec.js'`
- `npm run test:mutations` — the mutation gate (`test/mutations.json`): applies each realistic bug, builds, and fails if any survives. Local only, ~7 minutes. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` where Playwright's browser download is unavailable
- `npm run test:e2e` — the CI-gated Playwright run: desktop chromium ONLY (requires prior build)
- `npm run e2e` — both Playwright projects: chromium + Pixel 5 mobile. The mobile project has been green since the 2026-12 suite restructure (3 loud `test.skip`s for hover-only checks) but is NOT run in CI, so check it locally when touching layout, the drawer or the theme toggle
- `npm run build-drafts` / `npm run dev-drafts` — production build / watch mode including `.draft.*` pages
- `npm run check:knip` — dead-code + unused-dep detection (runs in `check`)

**Tooling dep rule:** if a config file names a tool (e.g. `knip.json` references `knip`), that tool IS a `devDependencies` entry. Don't rely on `npx`-auto-install — it masks the dependency and `npm ci` won't reproduce the toolchain. Add config → add dep.

**Commit staging rule:** stage wave commits by explicit path, not `git add -A`. The repo root routinely accumulates untracked research notes and audit screenshots that aren't covered by `.gitignore` patterns. `-A` has swept a research artifact into a wave commit before — recovery via stash + `reset --soft HEAD~N` + recommit + stash-pop worked, but never-shipped beats recovered. Name the files at commit time.

**npm script naming rule:** reserve `:` for genuine sub-tasks that can be glob-matched by `npm-run-all2` (e.g. `run-p check:*` runs `check:lint`, `check:tsc`, `check:knip` concurrently). Use flat kebab-case for flag variants of a single command (`build-drafts` not `build:drafts`). Tell: would `run-p foo:*` ever make sense? If no, use kebab.

**Bead filing rule:** every `bd create` call should include `--acceptance="..."` (and `--description="..."`) up front. `bd lint` flags task/bug/feature issues missing `## Acceptance Criteria`; backfilling via `bd update` is more friction than getting it right at creation. Applies to manual single-bead filings AND batch heredoc'd scripts. Tell: did you pass `--acceptance`? If not, the bead is incomplete — fix it now while context is fresh.

## Code Style

- ESM only (`"type": "module"`), JSDoc types, neostandard style via `@voxpelli/eslint-config`
- TypeScript checks JS via `tsc --noEmit` (never compiles) — `tsconfig.json` extends `@voxpelli/tsconfig/node24.json`, `tsconfig.browser.json` extends its `browser.json` preset (lib capped at ES2022). Optional JSDoc params are typed `T|undefined` so the code already compiles clean on TypeScript 7
- Type coverage enforced at 95%+ with `--strict`
- Node.js `^24.15.0 || >=26` (latest-LTS-only floor — this is an app, not a library; Node 20's test runner had no glob support and silently ran zero tests. The `.15` floor comes from npm-run-all2 9)
- `n/no-sync` rule disabled (sync file reads acceptable in this SSG context)
- `src/global.client.js` checked by separate `tsconfig.browser.json` (DOM lib, no Node types)

## Content Policy (notbyai.fyi)

This site carries the [notbyai.fyi](https://notbyai.fyi/) "Written by Human, Not by AI" badge in the sidebar footer. That is a commitment, not just a graphic.

- **AI does not draft prose for publication.** No blog posts, TIL entries, about-page copy, microcopy, or feed metadata strings written by an agent should ship to production.
- **AI may write**: code, tests, JSDoc, CSS, build scripts, template logic, regex patterns, commit messages, PR descriptions, and explicitly-marked placeholder content.
- **Placeholder content must be marked and excluded from prod.** If an agent must produce prose-shaped output during development (e.g. to prove a page-shape or build pipeline works):
  1. Name the file `page.draft.md` (DomStack's filename-based draft convention excludes it from `npm run build`).
  2. Add a prominent in-body disclaimer block at the top naming it as an AI-generated placeholder.
  3. Add `ai-placeholder` to the `tags` frontmatter array.
  4. Human author rewrites before the file ships, at which point the disclaimer, tag, and `.draft.` filename are all removed together.
- **PESOS re-imports** (lifting human-authored content from elsewhere into this site) are ambiguous: the body is human, but titles, framing, tags, and citation footers are often AI-assembled. Treat them as placeholders under the same rules above until a human review pass lands.
- **`AI-INELIGIBLE` beads flag.** Issues that require human authorship (prose microcopy, design-intent decisions, content strategy) must carry the flag as the leading line of the description: `AI-INELIGIBLE: <one-line reason>`. Wave planners filter on this flag to keep human-decision items out of autonomous execution. Reasons like `AI-INELIGIBLE: human microcopy` or `AI-INELIGIBLE-UNTIL-HUMAN-DRAFTS: implementation trivial after human copy lands` are both valid — the prefix is what the planner matches on.

## URL Safety

- **URL interpolation into `href` attributes**: always pass frontmatter URL values through `safePostUrl(url)` from `src/lib/safe-url.js` when using the `html` tagged template, or `safeHref(url)` for raw string concatenation. `encodeURI` alone is not safe — it does not encode `:`, so `javascript:` schemes pass through.

## Architecture

DomStack (`@domstack/static` v12) static site generator with convention-based file routing.

### DomStack File Conventions

- **Layouts**: `src/*.layout.js` — receive `{ children, page, vars, scripts, styles }`, return HTML string. `page.url` provides the page's URL path (`vars.pageUrl` is the fallback for pages created by templates).
- **Pages**: `src/**/page.{js,md,html}` — JS pages export default function returning HTML via `async-htm-to-string`
- **Templates**: `src/*.template.js` — non-HTML output (feeds, sitemap, robots.txt). Return string or `[{ content, outputName }]` array
- **Variables**: `global.vars.js` (site-wide) < `page.vars.js` (per-page) < frontmatter (highest priority)
- **Global data**: `src/global.data.js` — receives all pages, returns aggregated collections (`allPosts`, `blogPosts`, `recentPosts`, `postsByYear`, etc.)
- **Settings overrides**: `src/markdown-it.settings.js` (DomStack also supports `esbuild.settings.js`; none is needed here)

### DomStack Gotchas

- **Global data subscriptions**: `global.data.js` is the only hook that receives source `pages`. Pages, layouts, and templates declare `dataDeps` and receive those values in a separate `data` argument; they are not merged into `vars`
- **`PageData.vars` is read-only**: It is a cached, shallow-frozen cascade of global, layout, page, and builder vars. Do not mutate it; use global-data return values for shared post enrichment
- **Code blocks render as bare `<pre><code class="hljs">`**: `markdown-it-highlightjs` does NOT wrap in `.highlight` — CSS targeting `.highlight` won't match built output
- **Drafts are filename-based, not frontmatter**: `page.draft.md` / `page.draft.html` / `page.draft.js` excludes from default build; `npm run build-drafts` includes them. Frontmatter `draft: true` has zero effect. Source: `@domstack/static/lib/identify-pages.js:29-30`
- **`--copy images` flattens the top-level directory**: `images/foo.png` → `public/foo.png` (not `public/images/foo.png`). Anything you want at `public/<subdir>/` should be named `<subdir>/` at the top of your copied tree, e.g. `images/badges/x.svg` → `public/badges/x.svg`

### Rendering Pipeline

`root.layout.js` wraps all pages. `article.layout.js` extends root for blog posts (adds webmention forms, microformat markup). Both use `async-htm-to-string` for HTML generation — `html` tagged templates for safe rendering, `rawHtml()` only for pre-escaped content (XSS risk).

### Shared Components

`src/lib/` contains render helpers used by pages and templates:
- `render-post.js` — smart dispatcher for blog summaries vs full content vs likes. Defines `PostVars` typedef (`PostVarsBase & Record<string, unknown>`) used by all render functions
- `render-post-content.js`, `render-post-footer.js`, `render-post-like.js` — post rendering
- `components/post-header.js`, `components/post-metadata.js`, `components/post-media.js` — post components
- `render-rss-entry.js` — Atom feed entry XML
- `escape.js` — XML escaping for feeds
- `utils.js` — domain/name extraction, string helpers

### Content Structure

- Blog posts: `src/YYYY/MM/slug/page.md` with YAML frontmatter (`date`, `title`, `lang`, `category`, `tags`)
- Social posts: `src/social/YYYY/MM/ID/page.md`
- Link posts: `src/links/YYYY/MM/slug/page.md`
- Static assets: `images/` and `media/` copied via `--copy` flag (not in `src/`)
- `legacy/` — Jekyll-era files that production still serves (Search Console token, `/css/`, `/js/`, `/demo/`), copied byte-exact via `--copy legacy`. Never edit them; delete one only once its URL is known to be dead
- `UPSTREAM-*.md` — one ledger per upstream (dependency, tool or service) of open asks, bugs and workarounds, each stamped with the version it was last verified against. Re-verify an entry before acting on it, move fixed items to the file's Resolved section, and prune history once nothing depends on it

### Testing

**Read `TESTING.md` first** — the philosophy (rank by permanence, every test must be able to go red), what each file guards, the mutation gate (`npm run test:mutations`, run it before deleting, merging or moving tests), and what is deliberately not tested.

**Public contracts — `test/contracts.spec.js`.** The irreversible things: feed identities (every entry `<id>`/`<updated>`, feed `<id>`/`<title>`) pinned to a ledger captured from the live Jekyll feeds *before* cutover (`test/contracts/feed-identities.json`), every URL the Jekyll site served (`test/contracts/url-inventory.txt`), and the service-worker version being substituted. Both ledgers are **append-only**: never regenerate them from the build (that would bless whatever the build broke). A legitimate change — a post gaining `updated:`, a URL deliberately dropped — is a hand edit in the same commit, so it is a reviewed diff.

Node tests (`node:test`) live in `test/`, one file per risk: `contracts.spec.js` (above), `content-integrity.spec.js` (walks the production build in `public/`: links, assets, feeds, microformats, webmentions, escaping), `units.spec.js` (source functions with edge-case and hostile input), `hostile-input.spec.js` (XSS through the real renderers), `design-tokens.spec.js` (contrast, dark-mode sync, radius/shadow fences), `build.spec.js` and `drafts-build.spec.js` (temp-directory DomStack builds). Shared constants live in `test/helpers/`.

The built-output tests require a clean production build, NOT a dev build. The regex `/global-[A-Z0-9]+\.css/i` expects hashed asset names which `npm run dev` does not produce. DomStack's default clean removes everything in `public/` first, including stale draft and hashed outputs. Watch mode does not clean.

E2E tests in `e2e/*.test.js` use Playwright (`@playwright/test`). They run against the built site served on port 3456. Two projects: chromium desktop + Pixel 5 mobile. `@axe-core/playwright` available for accessibility testing. Run separately from `npm test` — CI gates on `npm run test:e2e` (chromium only); `npm run e2e` adds the mobile project (green, not gated — see Build Commands above).

**Mobile overflow testing**: Never trust visual inspection alone. Use `document.body.scrollWidth > document.documentElement.clientWidth` to detect horizontal overflow programmatically. Test at 375px viewport width against articles with code blocks, YouTube iframes, and the archive page.

**Playwright media emulation: guard every premise.** Since `@playwright/test` 1.63, `reducedMotion`, `forcedColors` and `contrast` are real test options (`test.use({ forcedColors: 'active' })`); before that they only worked via `contextOptions` and a bare `test.use()` key was **silently dropped** — this suite once went green having emulated nothing. Unknown `test.use()` keys are still swallowed without a warning, so a typo fails the same way. Guard every emulated suite with a `matchMedia(...).matches` test — **and make sure each remaining assertion would actually fail if its fix were removed.** A guard proves you emulated something; it does not prove you checked it. (`e2e/forced-colors.test.js` once had 6 assertions that passed with the emulation off.) Two traps when writing those assertions: compare rgb with rgb (a computed `"rgb(44, 42, 40)"` vs a raw `"#2c2a28"` token is a string mismatch that passes in every mode), and remember forced-colors reverts `background-color` to a *background* system colour — `background-color: currentColor` on a masked glyph becomes Canvas-on-Canvas, i.e. invisible.

**axe-core (4.14.1) has no forced-colors awareness.** Under `forced-colors: active` it reads an *unforced* foreground against a *forced* background, so its contrast numbers there describe a rendering that does not exist (it invented a 1.12:1 "failure" on colours the browser never painted). `.disableRules(['color-contrast'])` for those scans and assert the computed system colours directly. Chromium's emulation itself is accurate — it forces both properties correctly. Upstream: `dequelabs/axe-core#3978`.

**`e2e/` is NOT type-checked** — `tsconfig.json` covers `src/`, `tools/`, `test/` only, so unknown `test.use()` keys and other type errors in e2e never surface. `npm run check` does not validate e2e code.

**Playwright prints `✘` for `test.fail()` expected-failures but counts them as passed** — read the summary line, not the glyphs. `e2e/drawer.test.js` has one (the drawer has no focus trap yet).

## Deployment (GitHub Pages — decided 2026-12-03)

- **The site will be served by GitHub Pages**, deployed by `gh-pages.yml` (`actions/deploy-pages`) on push to `master`, after the `build` and `e2e` jobs pass. Pages source must be **"GitHub Actions"**; the custom domain lives in **Settings → Pages** (no `CNAME` file with artifact deploys).
- **Until the DNS cutover**, voxpelli.com is still the Netlify-served Jekyll build from 2019 (Netlify does not build `master`). Merging does not change the live site; the first `master` deploy lands on `*.github.io` and its post-deploy domain check fails until the custom domain is set. That red run is expected, not an outage.
- **Cutover (owner):** verify the domain (TXT `_github-pages-challenge-voxpelli`, keep it), set source + custom domain, point the apex A/AAAA records at GitHub's Pages IPs, then Enforce HTTPS. Full steps and rollback: the PR #32 description. The site sends HSTS, so do the DNS flip at a quiet hour; rollback is restoring the Netlify A record `104.198.14.52`.
- **After cutover:** the deploy job fails loudly if `page_url` is not `https://voxpelli.com`, so a lost domain setting cannot ship silently.
- A push to `master` is a production deploy. Never push without an explicit go-ahead.

## Design Context

**Brand personality**: Thoughtful, Technical, Warm.

**"Sovereign Warmth" theme** (current foundation, open to evolution):
- Palette: warm parchment canvas (`#f4f1eb`), deep ink (`#2c2a28`), falu red accent (`#8c2121`), cloudberry orange (`#d97714`), stone borders. **Cloudberry is a display accent only** — small text must use `--color-cloudberry-text` (`#984200`), which is the AA-safe variant; the raw accent is 2.6:1 and fails WCAG AA. Enforced by `test/design-tokens.spec.js`
- Typography: Newsreader (serif, headings/article body), Public Sans (sans, UI), JetBrains Mono (mono, metadata/nav/code). Fluid `clamp()` sizing
- Layout: Two-column sidebar (340px) + content area on desktop, stacked mobile. **The sidebar must NEVER scroll** — it's a landmark, not a scroll region. It is sticky only above a `min-height: 860px` guard (its content is 781–833px); below that it goes static and scrolls with the page, so its footer stays reachable. If content outgrows the guard, trim it or raise the guard — never add `overflow-y: auto`. `e2e/sidebar.test.js` fails loudly if the content stops fitting
- Mobile: hamburger menu via `<button aria-expanded>` + `.js/.no-js` class toggle (NOT `<details>/<summary>` — accessibility issues). Nav drawer is a fixed overlay with z-index stacking managed via `:has()` on `.sidebar`
- Dark mode: Full support via CSS custom properties + `<theme-toggle>` web component. Text targets ~10:1 contrast (not symmetric 12:1) — bright-on-dark reads louder. Sidebar uses warm falu-red accent border in dark mode
- Theme semantics: JS writes `[data-theme="dark"]` or `[data-theme="light"]` for explicit choices, but OMITS the attribute when mode is `'system'` — CSS `@media (prefers-color-scheme: dark) :root:not([data-theme])` handles OS flips natively. Don't regress to always-writing `data-theme` or you'll break live OS auto-switch.

**Design principles**:
1. **Content sovereignty** — design serves readability, never competes. Article text: serif, 65ch max-width
2. **Warm technical** — engineering precision (mono metadata, grid background, structured borders) with warmth (parchment tones, serif type, organic colors)
3. **IndieWeb native** — microformats (h-card, h-entry, h-feed) are structural. Webmentions and feeds are first-class. (Micropub was removed — the endpoint is no longer hosted; see `f09ef14`)
4. **Progressive layers** — works without JS, without custom fonts, in dark mode. Each layer enhances without breaking lower layers
5. **Restrained motion** — subtle transforms and opacity transitions only. Respect `prefers-reduced-motion`. The universal `* { transition-duration: 0.01ms !important; scroll-behavior: auto !important }` block in `global.css` is load-bearing for ~10 motion sources BUT cannot reach `@view-transition { navigation: auto }` (navigation rule, not CSS property — gate with `@media (prefers-reduced-motion: no-preference)`) or Shadow DOM `<style>` blocks (isolated from outer `@media` — `<theme-toggle>` has its own inner `@media (prefers-reduced-motion: reduce)` rule in `TOGGLE_STYLES`). Any new motion in those contexts needs local gating.

**Full design context** lives in two root files (both read by the `impeccable` skill before any design work):
- `PRODUCT.md` — strategy: register (`brand`), users, purpose, brand personality, **anti-references**, design principles, accessibility bar (WCAG 2.1 AA enforced; article text aims at AAA).
- `DESIGN.md` — the visual system: tokens, the "Field Notebook" north star, and the named rules (**The Displacement Rule** — shadows are hard offsets, never blurred; **The Two Cloudberries Rule**; **The Earned Warmth Rule**; **The 65ch Rule**). Machine-readable extensions in `.impeccable/design.json`.
