# RFC-0002 Zero-Conflict Agentic Changelog

[中文版](RFC-0002-zero-conflict-changelog.zh.md)

- Feature Name: `zero-conflict-changelog`
- Start Date: 2026-11-30

## Summary

Replace monolithic single-file changelogs (`CHANGELOG.md` edited on every pull request) with a per-change directory architecture (`changelog/unreleased/<date>-<slug>.md`) and frozen version directories (`changelog/<version>/`), allowing coding agents and human contributors to land many concurrent commits and pull requests without merge conflicts.

## Motivation

In agent-assisted repositories, multiple coding agents and contributors frequently open parallel pull requests within the same hour. When every pull request appends bullets to the top of a shared `CHANGELOG.md` or a per-release index file, almost every concurrent branch collides on the same two lines—triggering repeated rebase loops, wasted CI runs, and accidental entry drops.

At the same time, both humans and agents need to query history reliably: *which release broke X?*, *what changed in scope Y?*, and *what is waiting in the next release?* Storing one small, structured Markdown file per change turns the filesystem itself into a conflict-free, `grep`-queryable changelog database.

## Specification

1. **One file per change under `changelog/unreleased/`**: each user-visible pull request adds its own `<YYYY-MM-DD>-<slug>.md` (and configured language counterparts such as `.zh.md`) without touching any existing changelog file or index.
2. **Structured metadata header**: every entry opens with machine-checkable bullet metadata (`Type`, `Scope`, `Date`, `PR`, and optional `Breaking` — omitted entirely when non-breaking so `grep -rl 'Breaking:' changelog/` is exact).
3. **User-facing scope only**: entries describe what changed for users and operators; internal reasoning headings (such as `Why` or `Motivation`) belong in RFCs or commit messages, not release notes.
4. **Release freeze**: at release time, `changelog/unreleased/` is renamed to `changelog/<version>/` (e.g. `changelog/0.1.0/`), a concise `RELEASE.md` summary is added, and a single link is appended to the root `CHANGELOG.md`.

## Invariants

### No shared index file in `changelog/unreleased/`

> Pull requests adding unreleased changes must never modify a shared changelog index file; every change lives in its own file under `changelog/unreleased/`.

Eliminating shared index edits removes the single hot spot that causes merge conflicts across concurrent agent-generated pull requests.

### Frozen released version directories

> Once `changelog/unreleased/` is moved to `changelog/<version>/`, files inside that version directory are immutable and must never be edited by subsequent pull requests.

Immutability ensures published release notes remain a faithful historical record of what actually shipped under a given tag.

## Changes

### v1.0.0

- Initial specification of the zero-conflict per-change changelog contract and release-freeze workflow.
