# Working on ArtificialSpectrum (`artspec`)

This repository dogfoods its own RFC and Changelog contracts (`artspec.config.json`).

## Skills

All three repo skills live in `skills/` and are exposed under `.agents/skills/` (and `.claude/skills/`):

- **`artspec`** (`skills/artspec/SKILL.md`) — Installation, configuration, Vite plugin wiring, and CI workflows.
- **`artspec-rfcs`** (`skills/artspec-rfcs/SKILL.md`) — Drafting & revising RFCs under `rfcs/` (`## Invariants`, SemVer `## Changes`, bilingual EN/ZH pairs, zero hand-kept PR headers).
- **`artspec-changelog`** (`skills/artspec-changelog/SKILL.md`) — Zero-conflict per-change entries under `changelog/unreleased/` (bilingual EN/ZH pairs, frozen released folders, `RELEASE.md`).

## Workflow & Verification

1. Every non-trivial design change gets a bilingual RFC pair under `rfcs/RFC-NNNN-<slug>.{md,zh.md}` in its own PR.
2. Every code/skill/CI change ships a bilingual changelog entry pair under `changelog/unreleased/YYYY-MM-DD-<slug>.{md,zh.md}` inside the same PR.
3. Before opening or updating a PR, run:

```sh
pnpm build
pnpm typecheck
pnpm test
pnpm check:rfcs
pnpm check:changelog
pnpm site:build
```
