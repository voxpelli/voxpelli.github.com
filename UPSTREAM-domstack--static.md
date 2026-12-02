Tracks `@domstack/static` (bcomnes/domstack), the static site generator, and
its `@domstack/sync` watch/serve layer. Last verified against **12.4.0**
(`@domstack/sync` 0.1.0) on 2026-12-02.

## Feature Requests

- **`--copy <dir>` silently drops the top-level directory — wants a prefix-preserving mode or a loud docs warning** (2026-07-16) — `--copy images` becomes the glob `images/**` handed to cpx2 (`lib/build-copy/index.js`), so files land relative to the glob base: `images/2015-03-15/iosbug.gif` → `public/2015-03-15/iosbug.gif`, never `public/images/…`. On a migration that is destructive at a distance: every historical `/images/` and `/media/` URL on this site 404'd in the built output while the build stayed green. Given the #252 rejection rationale ("set up the copy dir and whatever structure you want in it"), the flattening is presumably by design, so the ask is an opt-in prefix-preserving form (e.g. `--copy images:images`) or a prominent docs warning that `--copy` copies *contents*. The v12 [assets docs](https://github.com/bcomnes/domstack/blob/v12.0.0/docs/assets/README.md#--copy-directories) illustrate destination-relative output but carry no warning. **Re-verified 12.4.0:** `lib/build-copy/` is byte-identical to 12.0.1. [upstream: searched, none found 2026-12-02]
  Ownership: shared · Workaround: full — double-nest (`images/images/`, `images/badges/`), and the flattening is now *relied on* by the `legacy/` copy root; smoke fences walk every built page for dead `/images/` + `/media/` URLs

- **`domstack build` refuses to hand off to a watcher that already has identical `--copy` flags** (2026-12-02) — 12.2 added build → watcher hand-off, but `lib/cli/watch-build.js` refuses whenever *any* output flag is supplied (`outputFlags = ['copy', 'drafts', …]`), without comparing it to the options the watcher itself was started with. A site whose `build` and `dev` scripts both pass `--copy images --copy media` can therefore never hand off: `npm run build` while `npm run dev` runs always errors with "use --replace-watch". Ask: record the watcher's output options in its session entry and delegate when the build's options match. (Before 12.4 this was worse here — the script's `rm -rf public` ran *before* DomStack refused, wiping the watcher's output; dropping that for 12.4's built-in clean fixed our half.) [upstream: searched, none found 2026-12-02]
  Context: the hand-off landed in #355/#356/#358 ("static asset copying remains independent"); the open #351 ("Guard watch builds from build builds") is the closest thread — comment there or file new.
  Ownership: upstream · Workaround: partial — stop `npm run dev` before `npm run build`, or opt into `--replace-watch`, which silently ends the dev server

- **A supported way to reach `fingerprint` — or an `exports` map that names it** (2026-12-02) — `test/domstack-migration.spec.js` imports `@domstack/static/lib/build-pages/global-data/fingerprint.js` to prove post collections fingerprint stably (the watch-mode regression class from the 2026-11-13 review). It resolves only because the package ships **no `exports` map** (still true in 12.4.0). Adding one — which a package this size eventually should — would break the import without warning. Ask: export `fingerprint` (or a `testBuild()`-level stability assertion) from a public entry, or list the path in the future `exports` map. [upstream: searched, none found 2026-12-02]
  Ownership: upstream · Workaround: full today, fragile — the deep import carries a comment pointing here

- **Generated-page ownership in watch mode** (2026-11-13) — template-owned outputs (tag and topic pages) that stop being generated stay behind in a reused watch output directory, because nothing owns their removal. 12.4's default clean fixes this for one-shot builds only; watch mode deliberately does not clean. A per-template output manifest that watch can diff would close it. Last checked on 12.0.1, not re-run on 12.4.0. [upstream: searched, none found 2026-12-02]
  Ownership: upstream · Workaround: partial — restart `npm run dev` after removing a tag/topic; production builds are clean

## Bugs

- **`@domstack/sync` 0.1.0 publishes declarations that import `ws` without depending on `@types/ws`** (2026-12-02) [minor] — `lib/sockets.d.ts` does `import { WebSocketServer, WebSocket } from 'ws'`, but `@types/ws` sits in `devDependencies`. Any consumer of `@domstack/static@12.4.0` with `skipLibCheck: false` gets `TS7016: Could not find a declaration file for module 'ws'` from a type-only `import { DomStack } from '@domstack/static'`. This regressed the public-entry declaration fix of 12.0.1 (PR #300), which had passed exactly that check. Fix: move `@types/ws` to `dependencies` (the pattern for types re-exposed in a public `.d.ts`). **Re-verified on 0.1.1 (published 2026-12-02): still present.** [upstream: bcomnes/domstack-sync — searched, none found 2026-12-02]
  Repro (fresh dir, `npm i @domstack/static@12.4.0 typescript @types/node`), then `npx tsc -p .`:
  ```js
  // a.js
  import { DomStack } from '@domstack/static';
  export const x = DomStack;
  ```
  ```json
  { "compilerOptions": { "checkJs": true, "noEmit": true, "module": "nodenext", "skipLibCheck": false, "types": ["node"] }, "include": ["a.js"] }
  ```
  → `node_modules/@domstack/sync/lib/sockets.d.ts(2,…): error TS7016: Could not find a declaration file for module 'ws'`.
  Severity: minor · Ownership: upstream · Workaround: full — this repo already runs `skipLibCheck: true` (see `tsconfig.json`)

- **Every `--copy` directory's basename is also ignored at any depth in `src/`** (2026-12-02) [minor, latent] — [bcomnes/domstack#366](https://github.com/bcomnes/domstack/issues/366) (open). With `--copy images --copy media --copy legacy`, a future `src/**/images/`, `src/**/media/` or `src/**/legacy/` directory would be silently skipped — a post's page or co-located assets would just not build. **Not hit today:** `src/` has no such directory (checked 2026-12-02). Watching only.
  Severity: minor · Ownership: upstream · Workaround: full — don't name a `src/` directory after a copy root

- **Stale `pretty@2.0.0` dependency drags in an old js-beautify and a deprecated glob** (2026-12-02) [minor] — `lib/build-pages/page/page-data.js` imports `pretty` (last published 2022), which pins `js-beautify ^1.6.12`. That keeps `glob@10` (npm-deprecated) and an old `editorconfig` in every consumer's tree, and is exactly where `npm audit fix` had to *downgrade* (js-beautify 1.15.4 → 1.14.8) to clear the advisories on this repo. Built HTML was byte-identical either way, so the dependency is pure liability. Ask: call `js-beautify` directly at a current version, or drop pretty-printing behind an option. [upstream: searched, none found 2026-12-02]
  Severity: minor · Ownership: upstream · Workaround: full — `npm audit fix` clears it today; the downgrade is invisible in output

- **HTML builder does not strip YAML frontmatter** (2026-03-24) [degraded] — `page.html` files render their frontmatter as literal text; only the Markdown source preparation parses it. The docs describe adjacent `page.vars.js` files instead, so whether HTML frontmatter is meant to be supported is unclear — a one-line docs statement either way would settle it. **Re-verified 12.4.0.** [upstream: searched, none found 2026-12-02]
  Severity: degraded · Ownership: upstream · Workaround: full — `page.vars.js` beside `page.html` (about, colophon)

## Upstream Opportunities

- **Shared post-collection helper** (2026-03-24) — `src/lib/posts.js` filters and sorts posts for both `global.data.js` and the templates. v12's `dataDeps` removed the need to re-derive collections in templates, but a small built-in collection/query helper (by directory, by var, sorted by date) would still remove boilerplate every blog on DomStack writes.
  Source: src/lib/posts.js · Merge readiness: proof-of-concept · Ownership: us · [upstream: searched, none found 2026-12-02]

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
| 11 | Native redirects | Docs only, #253 | `src/redirects.template.js` |
| 12 | `pageUrl` in layouts | Fixed, #250 (`PageInfo.url`) | Layouts prefer `page.url`; `vars.pageUrl` fallback only for template-made pages |
| 14 | async-htm-to-string as a template option | Docs only, #247 (v12 default is `fragtml`) | Manual imports, permanently |
| 15 | v11 `.d.ts` broken under `skipLibCheck: false` | Fixed in 12.0.1, #300 — then regressed via `@domstack/sync`, see Bugs | `skipLibCheck: true` |
| — | highlight.js output lacks theme CSS | Fixed in v12 defaults | Site keeps its own AA palette |
| — | One-shot builds leave stale output | Fixed in 12.4.0 (default `clean`) | `npm run clean &&` dropped from builds |

## Trend Reviews

### Review — 2026-12-02 (v12.4.0)

- **Adopted:** 12.4's default destination clean replaces the site's own `rm -rf public`. Verified with a stale-file probe; the post-build `sw.js`/`404.html` steps still run after DomStack.
- **New in 12.1–12.4 and relevant here:** watcher hand-off (`domstack build` → running `--watch`), `domstack sessions`, `--replace-watch`, `--port`. The hand-off is unusable for this site because of the `--copy` refusal above.
- **New friction filed above:** the `@domstack/sync` `ws` typings regression, the stale `pretty` dependency, the `--copy` hand-off refusal, and the private `fingerprint` path.
- **Re-confirmed unchanged:** `--copy` flattening, HTML frontmatter, no `exports` map.
- **Pruned:** the 2026-04-19 and 2026-07-11 reviews and the adoption checklist. Their one durable lesson: *watch the npm release, not the PR merges.* Eleven PRs had merged for months while the published release still predated all of them.
- **Next review trigger:** the next `@domstack/static` or `@domstack/sync` release.
