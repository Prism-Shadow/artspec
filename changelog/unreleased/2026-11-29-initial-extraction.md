# Extract ArtificialSpectrum (`artspec`) skills, core checkers, plugins, and site

- **Date:** 2026-11-29
- **Type:** feature
- **Scope:** `artspec`, `skills`, `ui-astro`, `ui-react`, `ci`, `site`

[中文版](2026-11-29-initial-extraction.zh.md)

Extracted the reusable RFC and Changelog skills, validators, GitHub PR automation, Vite plugins, Astro/React UI components, reusable CI workflows, and landing site into the standalone `artspec` monorepo.

## Details

- Added `skills/artspec`, `skills/artspec-rfcs`, and `skills/artspec-changelog` installable via `npx skills add Prism-Shadow/artspec`.
- Built `packages/artspec` (`artspec`) with configurable `check-rfcs`, `check-changelog`, `label-pr`, `sync-prs`, `init`, and Vite plugins for both React and Astro sites.
- Added `@artspec/ui-astro` and `@artspec/ui-react` component kits plus reusable GitHub Actions workflows.
- Built the `ArtificialSpectrum` homepage featuring the White Hole × Nautilus cosmic fluid hero.
