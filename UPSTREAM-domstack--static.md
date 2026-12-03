Tracks `@domstack/static` (bcomnes/domstack), the static site generator, and
its `@domstack/sync` watch/serve layer. Last verified against **12.4.1**
(`@domstack/sync` 0.1.1) on 2026-12-03.

## Feature Requests

- **A prefix-preserving `--copy` mode** (2026-07-16, narrowed 2026-12-03) — `--copy images` copies the *contents* of `images/` into the destination (`images/2015-03-15/x.gif` → `public/2015-03-15/x.gif`). On a migration that silently 404'd every historical `/images/` and `/media/` URL while the build stayed green. **12.4.1 documents the behaviour** in the assets docs ("the top-level directory name is **not** preserved"), which was half the ask; an opt-in prefix-preserving form (e.g. `--copy images:images`) is still not offered. [upstream: searched, none found 2026-12-02]
  Ownership: shared · Workaround: full — double-nest (`images/images/`, `images/badges/`); the `legacy/` copy root relies on the flattening; smoke fences walk every built page for dead `/images/` + `/media/` URLs

- **Expose the URLs of assets a bundle emits, so a layout can preload them** (2026-12-03) — Fonts are now self-hosted (`@fontsource` imported from `global.css`). esbuild's `file` loader emits them with content hashes (`newsreader-latin-400-normal-IALEXUIR.woff2`), but DomStack's output map only keys entry points (page and global CSS/JS, layouts, workers). A layout therefore can't write `<link rel="preload" as="font" href=…>` for the body font, and the preload the Bunny-hosted version had was dropped. Ask: pass emitted, non-entry outputs (or the metafile) to layouts, e.g. alongside `styles` and `scripts`. [upstream: searched, none found 2026-12-03]
  Ownership: shared · Workaround: partial — no preload; `font-display: swap` shows fallback text a little longer on first load

## Bugs

- **Every `--copy` directory's basename is also ignored at any depth in `src/`** (2026-12-02) [minor, latent] — [bcomnes/domstack#366](https://github.com/bcomnes/domstack/issues/366) (open; unchanged in 12.4.1). With `--copy images --copy media --copy legacy`, a future `src/**/images/`, `src/**/media/` or `src/**/legacy/` directory would be silently skipped. **Not hit today:** `src/` has no such directory. Watching only.
  Severity: minor · Ownership: upstream · Workaround: full — don't name a `src/` directory after a copy root

- **js-beautify 2's own dependency ranges pull advisories in** (2026-12-03) [minor] — 12.4.1 replaced `pretty` with `js-beautify@^2.0.3` (our ask — see Resolved), but js-beautify 2.0.3 pins `glob ^13.0.6` (GHSA-qxr8-q827-836c, fixed in 14.0.6) and its `editorconfig@3.0.2` pins a `minimatch` in GHSA-g3hv-75wg-m249 / GHSA-c859-jr93-m5j4 range. `npm audit` then suggests "fixing" by downgrading DomStack to 12.4.0. Not a DomStack bug — an upstream js-beautify/editorconfig one — but DomStack consumers inherit it. Build-time only.
  Severity: minor · Ownership: upstream (js-beautify, editorconfig) · Workaround: full — scoped `overrides` in package.json (`js-beautify` → `glob ^14.0.7`, `editorconfig` → `minimatch ^11.0.10`); built output byte-identical, audit 0. Drop the overrides once js-beautify ships with fixed ranges

## Upstream Opportunities

- **`queryPages`: let the tie-break follow `order`, or accept a comparator** (2026-12-03) — `sortBy` ties always break on `sourceId` *ascending*, even with `order: 'desc'`. A newest-first listing of two posts with the same date therefore comes out in the opposite order to Jekyll's (date, then path, reversed). This site has one such pair (`2016/01/2015-in-review` and `2016/01/my-2015-in-freelance`, both 2016-01-03T10:00Z), and their order is in the live feeds. Ask: apply `order` to the `sourceId` tie-break too, or take a `compare (a, b)` option for multi-key sorts. [upstream: searched, none found 2026-12-03]
  Ownership: shared · Workaround: full — `src/lib/posts.js` uses `queryPages` for selection only and sorts with its own date-then-path comparator; `test/units.spec.js` pins the order (mutation M39)

- **Generated pages (`*.pages.js`) for tag pages, TIL topic pages and redirect stubs** (2026-12-03) — Since #253, a `*.pages.js` module can return page definitions (vars + children) that DomStack renders through the normal layout pipeline, with `page.url`, styles and scripts. `src/tags.template.js` and `src/til/topics.template.js` instead call `rootLayout()` by hand with site vars they assemble themselves (`getSiteVars`). Layouts keep a `vars.pageUrl` fallback only for these template-made pages. `src/redirects.template.js` hand-writes its stubs. Adopting generated pages would delete that plumbing and the fallback. Guard rails: the built tag, topic and redirect pages must stay byte-identical (diff `public/` before and after), and the tag paths are in `test/contracts/url-inventory.txt`. Missed when #253 was recorded as docs-only; spotted while checking the docs after bcomnes' `--replace-watch` pointer on PR #32.
  Source: src/tags.template.js, src/til/topics.template.js, src/redirects.template.js, the `vars.pageUrl` fallback in both layouts · Ownership: us

- **Native service worker and manifest hooks could replace our `sw.js` plumbing** (2026-12-03) — DomStack 12 builds one `service-worker.{js,ts}` from `src/` to a stable `/service-worker.js`, through the project's esbuild settings. Its manifest hooks provide a version (`DOMSTACK_MANIFEST_VERSION`) and a list of build outputs. That could replace the `sed` substitution of `__BUILD_VERSION__` in `package.json` and the regex in `sw.js` that scrapes the homepage HTML for hashed bundles to precache. Constraint: `/sw.js` is live (HTTP 200 today), is in `test/contracts/url-inventory.txt`, and existing visitors' registrations point at it, so `/sw.js` would have to stay as a shim that hands over to the new worker. Follow-up, not urgent.
  Source: sw.js, package.json `build` script · Ownership: us

## Resolved

The 2026 proposal batch (drafts `domstack-issues/01–15`, trackers #227–#239, PRs #240–#253, index #248) is fully settled. The drafts were deleted on 2026-12-02 once every item had shipped, been declined or been adopted; read them at `git show d095a7d:domstack-issues/<file>`. Local beads that referenced this batch — `2vy`, `6pz`, `ung` (release-gated adoption tasks, all now adopted or moot) and `bpz` (the declined single-file `--copy`) — can be closed against this table.

| Draft | Ask | Outcome | Site today |
|---|---|---|---|
| 01 | Public `PageData`/`PageInfo` types | Fixed, #241 | Uses `@domstack/static/types.js` |
| 02, 07 | `vars` getter docs and resilience | Fixed, #242/#243 (cached, shallow-frozen vars) | Enrichment lives in returned data |
| 03, 05, 06 | Rendering, template return types, layout composition docs | Fixed, #244–#246 | — |
| 04 | Default CSS asset loaders | Fixed, #249 | No `esbuild.settings.js` needed |
| 08 | Programmatic API for tests | Fixed, #251 (`testBuild()`) | Tests use `DomStack` directly |
| 09 | Global data in templates | Fixed with a different API, #240 → v12 `dataDeps`/`data` | Feeds, tags, topics subscribe via `dataDeps` |
| 10 | `--copy` for single files | **Declined**, #252 / #236 | `sw.js` stays a `sed` step in `package.json` |
| 11 | Native redirects | #253 shipped **generated pages** (`*.pages.js`), which cover redirects and more — not just docs (corrected 2026-12-03) | Not adopted yet — see Opportunities; `src/redirects.template.js` still hand-writes the stubs |
| 12 | `pageUrl` in layouts | Fixed, #250 (`PageInfo.url`) | Layouts prefer `page.url`; `vars.pageUrl` fallback only for template-made pages |
| 14 | async-htm-to-string as a template option | Docs only, #247 (v12 default is `fragtml`) | Manual imports, permanently |
| 15 | v11 `.d.ts` broken under `skipLibCheck: false` | Fixed in 12.0.1, #300 — regressed via `@domstack/sync` 0.1.0, fixed again in 0.1.1 (row below) | `skipLibCheck: true` |
| — | highlight.js output lacks theme CSS | Fixed in v12 defaults | Site keeps its own AA palette |
| — | One-shot builds leave stale output | Fixed in 12.4.0 (default `clean`) | `npm run clean &&` dropped from builds |
| — | `--copy` flattening undocumented | Documented in 12.4.1 (assets docs) | Prefix-preserving mode still open above |
| — | Build refuses hand-off to a watcher with identical `--copy` flags | Fixed in 12.4.1 (`112741d`, delegates when output options match) — verified: `npm run build` during `npm run dev` hands off | `public/` then holds dev output (unhashed assets). `npm run build` keeps the hand-off, so running it after every change never kills dev; `npm run prod-build` adds `--replace-watch`, which stops the watcher and builds fresh, and `npm test`, CI and the mutation gate use it (both suggested by bcomnes on PR #32). Verified 2026-12-03 |
| — | Public `fingerprint` (no `exports` map) | Fixed in 12.4.1: `import { fingerprint } from '@domstack/static'` (`561ae35`) | Test uses the public export; still no `exports` map, so deep imports keep working |
| — | Stale template outputs in watch mode | Fixed upstream in 12.4.1 (`f0c6e97`); not re-tested here | Restarting dev after removing a tag should no longer be needed |
| — | Stale `pretty@2` dependency | Fixed in 12.4.1: `js-beautify@^2.0.3` directly (`5c46c38`); built HTML byte-identical | See the js-beautify advisory bug above |
| — | HTML frontmatter not stripped | **Declined, documented** in 12.4.1: "html pages do not support YAML frontmatter" (editor/highlighter support) | `page.vars.js` beside `page.html`, permanently |
| — | `@domstack/sync` `.d.ts` imports `ws` without `@types/ws` | Fixed in `@domstack/sync` 0.1.1, required by 12.4.1 (`c9adf60`); a `skipLibCheck: false` consumer passes | `skipLibCheck` removed entirely (the last offender, eslint-plugin-package-json, is overridden to 1.14) |
| — | Shared post-collection helper | Shipped in 12.4.1 as `queryPages` (`0585676`) | Adopted 2026-12-03 for selection in `src/lib/posts.js`; sorting stays ours (see Opportunities); built site byte-identical |

## Trend Reviews

### Review — 2026-12-03 (v12.4.1)

- **12.4.1 landed seven of our open asks in one release** (commits 2026-12-02): watcher hand-off with matching flags, `pretty` → `js-beautify`, stale watch outputs, `--copy` docs, `fingerprint` export, HTML-frontmatter rationale, `queryPages`, and clean `@domstack/sync` declarations.
- **Adopted:** the upgrade (built site byte-identical), the public `fingerprint` import, the narrowed `skipLibCheck` note, scoped `overrides` for js-beautify's advisories.
- **Still open:** prefix-preserving `--copy`, #366. Confirmed from a clone of bcomnes/domstack: 13 commits in `v12.4.0..v12.4.1`, nothing unreleased on main, nothing touching #366.
- **Next review trigger:** the next `@domstack/static` or `@domstack/sync` release.

### Review — 2026-12-02 (v12.4.0)

- Adopted 12.4's default destination clean in place of the site's own `rm -rf public`. Filed the asks that 12.4.1 then resolved (above). Durable lesson from the pruned 2026 reviews: *watch the npm release, not the PR merges.*
