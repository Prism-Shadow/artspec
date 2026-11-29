# Changelog Details

Zero-conflict per-change history managed by `artspec` (`skills/artspec-changelog/SKILL.md`).

- Add one bilingual pair per change under `changelog/unreleased/YYYY-MM-DD-<slug>.{md,zh.md}` inside the PR that makes the change.
- Never add a per-release index file.
- Metadata bullets directly under `# H1` in order: `Date`, `Type`, `Scope`, optional `PR`, `Issue`, `Breaking`. Keep field names and values in English across both languages (translate only the `Breaking` reason prose).
- No reasoning sections (`## Why`, `## Decision`, `## Verification`, `## Risks`) on disk — keep reasoning in the PR description.
- Released SemVer version directories are frozen.

Run `pnpm check:changelog` locally to verify before opening a PR.
