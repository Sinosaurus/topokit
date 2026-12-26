# Changelog

This page records notable changes, performance improvements, and engineering milestones for **Kaiyang**.

## v1.0.0-beta.1

**Release Date:** 2026-12-26

### Changes & Release

- Renamed npm package scope to `@kaiyangjs/*` and updated repository URLs to `Sinosaurus/kaiyangjs`.
- Added a tag-triggered npm publish workflow (`.github/workflows/publish.yml`) and synced `pnpm-lock.yaml`.
- Updated intro videos (including the English version), removed legacy TopoKit assets, and cleaned up obsolete `v3` labels in user-facing copy.

### Fixes

- Fixed the Playground link in the docs navbar double-prefixing `DOCS_BASE` on subpath deployments (e.g. GitHub Pages `/kaiyangjs/kaiyangjs/playground/?lang=en` returning 404).

### Docs

- Added bilingual Changelog pages (`/changelog` and `/en/changelog`).

---

## v1.0.0-beta.0

**Release Date:** 2026-12-26

### Features

- **Rebrand to Kaiyang**: Established the `v1.0.0-beta.0` baseline across 16 modular ESM packages.
- **Bilingual Docs & Playground**: Added full Chinese / English support across guides, API references, protocol docs, and 40+ live examples, plus dedicated tactical plotting documentation.
- **2.5D View & Macro Constellation**: Added 2.5D isometric projection view, Macro Constellation LOD clustering mode, node/group visibility semantics, and the standalone `@kaiyangjs/plugin-tactical-plot` plugin.
- **Framework-Agnostic Canvas Package**: Extracted `@kaiyangjs/canvas` from the Vue adapter for cleaner layering and reuse.
- **API & Types**: Added `view.remove` and generated `topo-protocol.d.ts` type declarations.

### Performance

- Improved WebGL2 rendering with adaptive edge LOD, collector reuse, and dense L1 arrowhead skipping (~51% lower p95 frame time on 2,000 nodes / 4,000 edges).
- Improved Canvas2D rendering by skipping dense background dashing (~77% lower p95 on 2,000 nodes / 4,000 edges).
- Eliminated minimap DOM churn and added LRU caching with ref-counted canvas cleanup.

### Quality & Engineering

- Added 460+ regression tests and split large modules across `scene`, `vue`, `collab`, `tactical-plot`, and `playground`.
- Fixed edge-connect interaction, extracted component scoped styles, DOM package tsconfig detection, and publish/tree-shaking checks.
- Aligned CI gates with `import/no-cycle`, `oxfmt`, `lefthook`, `vitest` `isolate: false`, and real-browser E2E testing.
- Removed archived `poc-r1`, added GPU benchmark script, and configured playground chunk splitting.

---

## Early Milestones

- **2026-12-20**: Added GitHub Pages CI deployment for docs and playground (`deploy-pages.yml`), Macro Constellation LOD, and bubble interactions.
- **2026-12-18**: Extracted standalone `adapter-x6`, added edge animations, delete confirmation, and dynamic SVG icon tinting.
- **2026-12-16**: Expanded animation system, renamed `ops-dark` to `dark`, and added X6-aligned examples with theme sync, fullscreen demos, and `@vue/repl` live editing.
- **2026-12-14**: Upgraded to Vite 8 (Rolldown / Oxc); added group drill-down, nested drag, z-order, focus mode, edge width scaling, and rich node badges.
- **2026-12-13**: Built VitePress 2 + `vitepress-theme-nova` documentation site with live `<demo>` previews.
- **2026-12-12**: Initialized monorepo workspace, zero-DOM microkernel, scene picking, routing, async layout, WebGL2/Canvas2D rendering, SVG/PNG exporters, built-in plugins, and 10k-node SLA harness.
