---
name: artspec-rfcs
description: Draft, revise, version, and validate design RFC documents managed by ArtificialSpectrum (artspec). Use when creating a new RFC, updating a landed RFC's body, authoring ## Invariants or SemVer ## Changes sections, keeping bilingual RFC pairs in sync, or diagnosing check-rfcs CI failures.
---

# Agentic RFC Contract (`artspec-rfcs`)

Read `artspec.config.json` at the repository root first to learn this repository's `rfcs.dir`, `rfcs.prefix` (e.g. `RFC` or `PRFC`), `languages` (e.g. `["en"]` or `["en", "zh"]`), `rfcs.requiredSections`, and `rfcs.headings`. If `artspec.config.json` is absent, use the defaults (`dir: "rfcs"`, `prefix: "RFC"`, `languages: ["en"]`, headings `Changes` / `Invariants`).

## Core Rules

1. **Separate design from implementation**: An RFC and its implementation code ship in separate pull requests.
2. **Filename & numbering**:
   - Name files `<PREFIX>-NNNN-<kebab-slug>.md` (and `<PREFIX>-NNNN-<kebab-slug>.<lang>.md` for every secondary language in `languages`).
   - Pick the next unused 4-digit number across both landed files and open `request-for-comments` PRs. Never reuse a retired or existing number.
3. **Immutable static header — NEVER write PR links or revisions by hand**:
   - Keep only timeless metadata at the top: `Feature Name`, `Start Date`, and optional `Related` RFC links.
   - **Forbidden in headers**: `RFC PR`, `PRFC PR`, `Implementation PR`, `Updated by`, `Rev`, `修订`, or provenance blockquotes. CI rejects them.
   - The site computes **Current version** (highest SemVer under `## Changes`), **Related PRs** (all PRs labeled `rfcs.label` that edit the file), and **Update time** (latest open/merge date of those PRs) automatically.
4. **Optional `## Invariants`** (or localized heading configured in `rfcs.headings`):
   - Omit when the design carries no permanent property.
   - When present, include only properties that pass three checks: **speaks concepts** (references defined concepts, not file paths), **matters** (breaking it defeats the RFC's purpose), and **survives implementation** (holds even if every implementing file is rewritten).
   - Follow the repo's configured style (`blockquote`: `### <Name>` followed by a one-sentence `> ...` statement; `bullet`: `- **Name**: ...`; or `any`).
   - Retire an invariant only by name in a new revision recorded under `## Changes`.
5. **Mandatory SemVer `## Changes`** (or localized heading configured in `rfcs.headings`):
   - Every RFC closes with `## Changes`, starting at `### v1.0.0`.
   - Every heading must be valid SemVer 2.0 (`vMAJOR.MINOR.PATCH`, never `v0.0.0`).
   - **Body edit ⇒ version bump**: modifying a landed RFC's body (anything at or after the first `## ` heading) requires raising the highest `### vX.Y.Z` heading. Header-only edits do not require a bump.
   - Across multi-language pairs, every language file must list the **exact same set of version headings**.

## Multi-Language Pairs

When `languages` includes more than one locale (e.g. `["en", "zh"]`):

- Ship all language files in the same pull request; mirror sections, invariants, and SemVer `## Changes` version headings across the pair.
- Link counterparts directly below the H1 (e.g. `[中文版](RFC-NNNN-slug.zh.md)` and `[English](RFC-NNNN-slug.md)`).
- Keep code identifiers, filenames, and SemVer headings verbatim in English.

## Templates

Read the templates in `references/template.en.md` (and `references/template.zh.md` for Chinese pairs) before drafting a new RFC.

## Verification

Before opening or updating a PR, run:

```sh
npx artspec check-rfcs --base origin/main
```

Fix every reported error before requesting review.
