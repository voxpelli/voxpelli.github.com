Tracks `@voxpelli/eslint-config` (voxpelli's own), the shared lint config. Last
verified against **25.1.0** on 2026-12-02. Self-serve: no third party to wait on.

## Feature Requests

- **Allow ESLint 10 — the only supported ESLint line** (2026-12-02) — 25.1.0 peers `eslint: ^9.38.0`, and npm now marks `eslint@9.39.5` as deprecated ("This version is no longer supported"). ESLint 10.16.0 is current. So every consumer of the config is pinned to an unsupported ESLint, and this repo cannot take ESLint 10 without breaking the peer range. Ask: a release peering `^9.38.0 || ^10`, or a major that moves to 10. The deprecation warning is the only symptom today; there is no known functional bug.
  **In flight:** [voxpelli/eslint-config#510](https://github.com/voxpelli/eslint-config/pull/510) (open, "feat!: require ESLint 10") lands in release PR [#481](https://github.com/voxpelli/eslint-config/pull/481) (26.0.0). It peers ESLint `^10.6.0` (drops 9) and needs Node `^22.23.0 || ^24.18.0 || >=26.4.0` — so adopting it also raises this repo's engines floor from `^24.15.0` to `^24.18.0`.
  Ownership: us (upstream is our own package) · Workaround: full — stay on ESLint 9 until 26.0.0 ships

## Bugs

- **Bundles `eslint-plugin-package-json@^0.91`, whose declarations fail `tsc`** (2026-12-03) [minor] — 0.91.2's `lib/createRule.d.mts` has 3 TS2430 errors (`PackageJsonAst` incorrectly extends ESTree `Program`; `PackageJsonRuleContext` vs `RuleContext`), so this repo keeps `skipLibCheck: true` — and since DomStack 12.4.1 that plugin is the *only* reason. **Already fixed upstream:** 1.14.0 type-checks clean with `skipLibCheck: false` (verified in a scratch consumer). The bump is in flight twice: Renovate's [#500](https://github.com/voxpelli/eslint-config/pull/500) (`^1.14.0`, open since 2026-08) and [#510](https://github.com/voxpelli/eslint-config/pull/510)'s branch, which also takes `^1.14.0` alongside ESLint 10. **Adopted early (2026-12-03):** an npm `overrides` entry (`@voxpelli/eslint-config` → `eslint-plugin-package-json ^1.14.0`) — the config needed no changes (Renovate's #500 bumps only the version), lint passes, and `skipLibCheck` is gone from `tsconfig.json`. Drop the override once 26.0.0 ships with 1.x.
  Severity: minor · Ownership: us (our own package) · Workaround: full — the override above

## Upstream Opportunities

_No entries yet._
