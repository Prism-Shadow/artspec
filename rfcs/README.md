# Design RFCs (RFC)

This directory is ArtificialSpectrum's own design RFC surface, managed by `artspec` (`artspec.config.json`).

## Conventions

1. Submit RFCs separately from implementation pull requests.
2. Name pairs `RFC-NNNN-slug.md` and `RFC-NNNN-slug.zh.md`; never reuse a number.
3. Keep the header timeless (`Feature Name`, `Start Date`); never add PR links or `Rev` lines by hand — CI rejects them and the site computes version, update date, and related PRs automatically.
4. Include optional `## Invariants` / `## 不变量` when a property must endure across rewrites.
5. Close every document with SemVer `## Changes` / `## 变更记录` starting at `### v1.0.0`, and bump the version whenever a landed RFC's body changes.

Run `pnpm check:rfcs` locally to verify before opening a PR.
