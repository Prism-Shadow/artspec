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
  <a href="https://prism-shadow.github.io/artspec/">Website</a> · <a href="README.zh.md">中文版</a> · <a href="rfcs/RFC-0001-artspec-contract.md">RFC-0001</a>
</p>

Extracted from [PenguinHarness](https://github.com/Prism-Shadow/penguin-harness) and shared across Prism-Shadow projects (`penguin-harness`, `penguin-harness-community`, `awesome-rsi`) and any open-source repository.

## Install Agent Skills

```sh
# RFC authoring, Invariants, SemVer Changes & bilingual sync
npx skills add Prism-Shadow/artspec --skill artspec-rfcs

# Zero-conflict per-change changelogs, metadata checks & RELEASE.md
npx skills add Prism-Shadow/artspec --skill artspec-changelog

# All artspec skills (including repository scaffolding)
npx skills add Prism-Shadow/artspec
```

## Quick Start in Any Repository

```sh
# Scaffold artspec.config.json, rfcs/, changelog/, and GitHub workflows
npx artspec init

# Validate RFCs and changelogs locally (same checks CI runs)
npx artspec check-rfcs --base origin/main
npx artspec check-changelog --base origin/main
```

## What's Inside

| Path | Purpose |
| --- | --- |
| `skills/artspec` | Setup & installation guide for adopting `artspec` in any repo |
| `skills/artspec-rfcs` | Agent skill for drafting & revising RFCs (`## Invariants`, SemVer `## Changes`, computed PR meta) |
| `skills/artspec-changelog` | Agent skill for zero-conflict `changelog/unreleased/` entries and `RELEASE.md` |
| `packages/artspec` (`artspec`) | Zero-dependency core library, CLI, RFC & Changelog checkers, GitHub GraphQL PR cache, Vite plugins |
| `packages/ui-astro` (`@artspec/ui-astro`) | Drop-in Astro components (`RfcMeta`, `RfcIndex`, `ChangelogTimeline`) |
| `packages/ui-react` (`@artspec/ui-react`) | Headless/minimal React components (`RfcMeta`, `RfcIndex`, `ChangelogTimeline`) |
| `.github/workflows/` | Reusable `workflow_call` CI workflows (`check-rfcs.yml`, `check-changelog.yml`, `label-rfc-prs.yml`) |
| `site/` | ArtificialSpectrum homepage & docs (dogfooding `artspec`'s own `rfcs/` and `changelog/`) |

## Configuration

Every repository configures its conventions in a single `artspec.config.json`:

- Defaults to English-only (`"languages": ["en"]`) and `"prefix": "RFC"` so external OSS projects can adopt it cleanly.
- Opt into bilingual pairs (`"languages": ["en", "zh"]`), custom prefixes (`"PRFC"`), custom localized headings, and offline PR status seeds as needed.

See [rfcs/RFC-0001-artspec-contract.md](rfcs/RFC-0001-artspec-contract.md) for the full contract.
