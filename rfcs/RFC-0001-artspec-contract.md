# RFC-0001 ArtificialSpectrum Configuration and Surface Contract

[中文版](RFC-0001-artspec-contract.zh.md)

- Feature Name: `artspec-contract`
- Start Date: 2026-11-29

## Summary

Define the shared `artspec.config.json` configuration schema, the RFC and Changelog document contracts, and the framework-agnostic Vite plugin surface extracted from PenguinHarness for reuse across Prism-Shadow and external open-source repositories.

## Motivation

Maintaining parallel copies of RFC checkers, PR auto-labelers, GraphQL PR status caches, and undocumented changelog prose contracts across `penguin-harness`, `penguin-harness-community`, and `awesome-rsi` causes drift and duplicated maintenance. Extracting a single configurable toolkit lets each project declare its differences in one JSON file while inheriting the same skills, CI gates, and site plugins.

## Specification

1. **Single config file (`artspec.config.json`)** at the repository root declares `repo`, `languages`, `rfcs` (`dir`, `prefix`, `label`, `requiredSections`, `headings`, `invariantsStyle`, `seedFile`), and `changelog` (`dir`, `unreleasedDir`, `types`, `forbidReasoningHeadings`).
2. **External OSS defaults**: omit `languages` to default to `["en"]` and `prefix` to `"RFC"`, so single-language open-source projects can adopt `artspec` without bilingual overhead.
3. **Computed RFC metadata**: RFC headers never carry hand-maintained PR links or revision numbers; the current version is read from `## Changes`, and related PRs plus update date are derived from GitHub pull requests labeled with `rfcs.label`.
4. **Zero-conflict Changelog**: every change adds its own file(s) under `changelog/unreleased/` with no per-release index file; released version directories are frozen.
5. **Smartlog PR Stack Graph UI**: `@artspec/ui-astro` and `@artspec/ui-react` render RFC indices as collapsible Smartlog PR stack graphs with live merged/open/draft status indicators, open revision edition branches, and computed `<RfcMeta>` headers.

## Invariants

### No hand-maintained PR metadata in RFC headers

> An RFC document header never records pull-request links or revision numbers by hand; CI refuses them and site builders compute them from `## Changes` and labeled pull requests.

Hand-kept PR links rot as soon as an RFC is revised across multiple PRs. Computing them from GitHub labels and SemVer `## Changes` keeps the document immutable to PR churn.

### Frozen released changelog directories

> Once `changelog/unreleased/` is renamed to a released SemVer directory, its entries are immutable and never modified by subsequent pull requests.

Freezing released directories guarantees that historical release records remain faithful snapshots of what shipped in each version.

## Changes

### v1.1.0

- Specify the Smartlog PR Stack Graph UI contract for RFC indices, nested open revision PR branches, and computed `<RfcMeta>` headers.

### v1.0.0

- Initial specification of the ArtificialSpectrum (`artspec`) configuration and surface contract.
