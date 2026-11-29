<p align="center">
  <a href="https://prism-shadow.github.io/artspec/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="assets/logo-light.svg" />
      <img alt="ArtificialSpectrum (artspec)" src="assets/logo-light.svg" width="880" />
    </picture>
  </a>
</p>

<p align="center">
  <strong>Agent-native RFCs &amp; zero-conflict changelogs</strong> — skills, validators, Vite site plugins, UI kits, and reusable CI workflows.<br />
  <a href="https://prism-shadow.github.io/artspec/">Website</a> · <a href="README.zh.md">中文版</a> · <a href="https://prism-shadow.github.io/artspec/rfcs/">RFCs</a> · <a href="https://prism-shadow.github.io/artspec/changelog/">Changelog</a>
</p>

## Installation

Install the agent skills into any repository (all skills, or selectively RFC-only / Changelog-only):

```sh
# Install all artspec skills (setup guide + RFCs + Changelogs)
npx skills add Prism-Shadow/artspec

# Or install only what you need
npx skills add Prism-Shadow/artspec --skill artspec-rfcs
npx skills add Prism-Shadow/artspec --skill artspec-changelog
```

For site plugins (`artspec/vite`), UI components (`@artspec/ui-astro`, `@artspec/ui-react`), and local CLI checks, add `artspec` to your project:

```sh
pnpm add -D artspec
```

## Quick Start

```sh
# 1. Scaffold artspec.config.json, rfcs/, changelog/, and reusable GitHub workflows
npx artspec init

# 2. Run the exact RFC and Changelog checks enforced by CI
npx artspec check-rfcs --base origin/main
npx artspec check-changelog --base origin/main
```

Repositories default to single-language English (`"languages": ["en"]`) and `"prefix": "RFC"`. Enable bilingual pairs (`["en", "zh"]`), custom prefixes (`PRFC`), or localized headings in `artspec.config.json`.

## Philosophy

### Arrange Internal Design and External Interfaces

Software evolves cleanly when **internal design** and **external interfaces** are kept distinct yet traceable:

- **RFCs** anchor the conceptual model, boundaries, and permanent invariants behind internal design and external contracts.
- **Changelogs** record only what changed at the external boundary for users and operators—never leaking internal implementation churn into release notes.
- Together, they give both humans and coding agents a crisp map of *what must remain true* and *what actually changed*.

### Why Zero-Conflict Changelog

> See [RFC-0002](https://prism-shadow.github.io/artspec/rfcs/rfc-0002-zero-conflict-changelog/) ([PR #2](https://github.com/Prism-Shadow/artspec/pull/2)).

Coding agents can produce many parallel commits and pull requests in the same time window. When every pull request edits the top of a shared `CHANGELOG.md` or per-release index file, concurrent branches constantly collide on the same lines.

`artspec` stores **one small Markdown file per change** under `changelog/unreleased/` with no shared index file, and freezes the directory into `changelog/<version>/` upon release—giving agents zero merge conflicts while keeping history directly `grep`-queryable.

### Why RFC

> See [RFC-0003](https://prism-shadow.github.io/artspec/rfcs/rfc-0003-invariants-and-rfcs/) ([PR #3](https://github.com/Prism-Shadow/artspec/pull/3)).

RFCs do not try to cover everything or mirror every line of implementation. Instead, they provide crisp **statements about core concepts** and build durable **invariants** for software—permanent properties that must still hold across refactors, rewrites, and agent handoffs.

## Skills

### Changelog (`artspec-changelog`)

- **Zero-conflict per-change entries**: one `<YYYY-MM-DD>-<slug>.md` file per change under `changelog/unreleased/` with zero shared index file.
- **Structured, `grep`-exact metadata**: enforces `Type`, `Scope`, `Date`, `PR`, and optional `Breaking` (omitted entirely when non-breaking so `grep -rl 'Breaking:' changelog/` is exact).
- **User-facing discipline**: rejects internal reasoning headings (`Why` / `Motivation`) and enforces `Compatibility` notes whenever `Breaking` is declared.
- **Frozen release folders & `RELEASE.md`**: moving `unreleased/` to `<version>/` freezes past releases and prevents retroactive edits in CI.
- **Bilingual & site ready**: optional language pairing (`.zh.md`), Vite virtual module (`virtual:artspec-changelog`), and `<ChangelogTimeline>` UI kits.

### RFC (`artspec-rfcs`)

- **Static headers, zero hand-kept PR metadata**: leading `- Feature Name:` / `- Start Date:` fields render cleanly inside the header frontmatter card, while `Version`, `Updated`, and `Latest PR` are computed automatically from SemVer `## Changes` and labeled pull requests.
- **First-class `## Invariants`**: dedicated blockquote invariants with optional cross-language alignment checks in CI.
- **Living SemVer `## Changes` timeline**: in-place SemVer revisions (`### vX.Y.Z`, strictly at most one new version per PR) rendered as a release timeline with automatic per-version PR links and dates.
- **Smartlog PR Stack Graph**: collapsible SVG PR stack tree (`<RfcIndex>`) displaying merged RFCs, open revision PR branches, and active draft proposals.
- **Diff Mode**: inspect requested changes from open/draft PRs or compare any two historical SemVer versions (`v1.0.0 → v1.1.0`) rendered inline in rich prose with right-rail jump navigation.
- **W3C bilingual reading mode**: instant `EN` / `中文` / `中英对照` switching with top-to-bottom merged headings, paragraphs, lists, blockquotes, and `Changes`, plus right-hand TOC and raw `.md` endpoints.
- **Automated CI & PR labeling**: reusable `check-rfcs` (enforcing `artspec-rfcs` PR checklist attestation, single-SemVer-per-PR, and no code permalinks) and `label-rfc-prs` workflows plus 24h GraphQL PR caching with offline seed fallback.

## Documentation

Browse the live site, specifications, and release timeline at **[prism-shadow.github.io/artspec](https://prism-shadow.github.io/artspec/)** (including [RFC-0001](https://prism-shadow.github.io/artspec/rfcs/rfc-0001-artspec-contract/), [RFC-0002](https://prism-shadow.github.io/artspec/rfcs/rfc-0002-zero-conflict-changelog/), and [RFC-0003](https://prism-shadow.github.io/artspec/rfcs/rfc-0003-invariants-and-rfcs/)).

## License

Licensed under the [Apache License, Version 2.0](LICENSE).

## Acknowledgement

- Extracted from [PenguinHarness](https://github.com/Prism-Shadow/penguin-harness) and shared across the [Prism-Shadow](https://github.com/Prism-Shadow) ecosystem (`penguin-harness`, `penguin-harness-community`, `awesome-rsi`).
- Inspired by [Rust RFCs](https://github.com/rust-lang/rfcs), [W3C](https://www.w3.org/) bilingual specification conventions, and [Sapling Smartlog](https://sapling-scm.com/) commit-stack graphs.
