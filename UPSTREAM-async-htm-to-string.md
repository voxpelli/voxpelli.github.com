Tracks `async-htm-to-string` (voxpelli's own), the `html` tagged template the
layouts and components render with. Last verified against **5.0.2** on 2026-12-02.
Everything here is self-serve: no third party to wait on.

## Feature Requests

- **Per-attribute sanitization hook** (2026-04-19) — Let consumers register validators keyed on attribute name (`href`, `src`, `action`, `formaction`) that run before interpolation. The default `html` template attribute-escapes `<>` but does not block `javascript:` / `data:` / `vbscript:` schemes (`encodeURI` passes `:` through), so this project has to remember `safePostUrl(url)` at every `href=${...}` site. Registering `{ href: safePostUrl, src: safeSrcUrl }` once would make href interpolation safe by default. (Searched 2026-12-02: no existing issue.)
  Ownership: us · Workaround: full — per-site `safePostUrl()` wrapping, plus the XSS tests in `test/units.spec.js`, `test/hostile-input.spec.js` and `test/content-integrity.spec.js` · Local bead: `voxpelli.github.com-dor` (quantify href interpolation exposure)

- **Pins `@voxpelli/typed-utils` to `^4`, duplicating it for v5 consumers** (2026-07-11) — This repo depends on typed-utils 5.0.0 directly, so the tree carries 4.3.0 nested under `async-htm-to-string@5.0.2` as well. Inert for a build-time SSG (no typed-utils value crosses the package boundary), but it blocks a clean dedupe and costs real bytes for bundled or runtime consumers. Widening to `^4 || ^5`, or bumping to `^5`, dedupes it for free. **Re-verified 2026-12-02:** 5.0.2 is still the latest and still declares `^4.0.0`. The fix is already open as Renovate's [voxpelli/async-htm-to-string#132](https://github.com/voxpelli/async-htm-to-string/pull/132) (since 2026-06-29) — merge and release.
  Ownership: us (upstream is our own package) · Workaround: full — the duplicate installs cleanly and is never exercised

## Bugs

- **Whitespace that contains a line break is dropped between text and an interpolation** (2026-03-24, narrowed 2026-12-02) [minor] — Re-tested on 5.0.2: `html\`<p>Liked ${x}</p>\`` renders `Liked example.com` correctly. The collapse only happens when the separator spans lines (`Liked⏎    ${x}` → `Likedexample.com`). That is htm's JSX-style rule (whitespace containing a newline is removed), inherited rather than invented, but it is invisible in prettily-indented templates and changes rendered text. Ask: document it in the README, since nothing in async-htm-to-string's docs mentions it. (Searched 2026-12-02: no issue; developit/htm has only closed, adjacent whitespace issues.)
  Severity: minor · Ownership: us · Workaround: full — keep text and interpolation on one line, or use explicit `${' '}` (render-post-like.js, render-post-footer.js)

## Upstream Opportunities

_No entries yet._
