# Design RFCs (RFC)

This directory is ArtificialSpectrum's own design RFC surface, managed by `artspec` (`artspec.config.json`).

## Conventions

1. Submit RFCs separately from implementation pull requests — and remember implementation can reference an open RFC before it merges.
2. Name pairs `RFC-NNNN-slug.md` and `RFC-NNNN-slug.zh.md`; never reuse a number.
3. Keep the header timeless (`Feature Name`, `Start Date`); never add PR links or `Rev` lines by hand — CI rejects them and the site computes version, update date, and related PRs automatically.
4. Discuss invariant concepts and contracts, not plans, full interface dumps, or source code links (never link GitHub `/blob/` permalinks or `../` paths).
5. Include optional `## Invariants` / `## 不变量` when a property must endure across rewrites.
6. Close every document with SemVer `## Changes` / `## 变更记录` starting at `### v1.0.0`. Add **at most one** new SemVer entry per PR; update that single version in place during review.
7. Include a checked `- [x] I have written/updated this RFC in accordance with artspec-rfcs.` box in the PR description.

Run `pnpm check:rfcs` locally to verify before opening a PR.
