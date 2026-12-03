Tracks `knip`, the dead-code and unused-dependency check in `npm run check`.
Last verified against **6.50.0** on 2026-12-03.

## Feature Requests

- **Follow `@import` in plain `.css` files** (2026-12-03) — knip has built-in compilers for Sass, Less, Stylus, Svelte and MDX, but not for plain CSS. `src/global.css` `@import`s `@fontsource/jetbrains-mono`, `@fontsource/newsreader` and `@fontsource/public-sans`, and DomStack's esbuild bundles them. knip reports all three as unused dependencies. Ask: a built-in CSS compiler that follows `@import '<package>/…'`, like the SCSS one. Related: [webpro-nl/knip#2462](https://github.com/webpro-nl/knip/issues/2462) (open, stylesheets linked from Vite HTML as entries). [upstream: searched, none found 2026-12-03]
  Ownership: upstream · Workaround: full — `ignoreDependencies` in `knip.json` lists the three packages. A custom `compilers.css` function would be more precise, but it needs a JS config file (`knip.config.js`) instead of `knip.json`. Revisit if more CSS-only dependencies appear.

## Bugs

_No entries yet._

## Upstream Opportunities

_No entries yet._
