---
name: artspec
description: Install, configure, and adopt ArtificialSpectrum (artspec) in any repository. Use when setting up artspec-rfcs, artspec-changelog, artspec.config.json, Vite plugins (React or Astro), UI kits, or reusable GitHub Actions workflows, or when migrating from repo-local RFC/changelog scripts.
---

# ArtificialSpectrum (`artspec`) — Installation & Setup

ArtificialSpectrum (`artspec`) provides a shared, project-agnostic toolchain for **agent-native RFCs** and **zero-conflict changelogs** across internal monorepos and external open-source projects.

## 1. Install Agent Skills

Install individual skills or the full bundle via `skills`:

```sh
# Install only RFC authoring & validation skill
npx skills add Prism-Shadow/artspec --skill artspec-rfcs

# Install only zero-conflict changelog skill
npx skills add Prism-Shadow/artspec --skill artspec-changelog

# Install setup guide + both skills together
npx skills add Prism-Shadow/artspec
```

- Use **`artspec-rfcs`** when drafting, revising, versioning, or checking RFCs (`## Invariants`, SemVer `## Changes`, computed PR metadata).
- Use **`artspec-changelog`** when writing entries in `changelog/unreleased/`, auditing bilingual pairs, or cutting `RELEASE.md`.

## 2. Install the `artspec` Package & CLI

Add `artspec` to the repository (or site package):

```sh
pnpm add -D artspec
# or npm / yarn:
npm install -D artspec
```

Optional UI component kits:

- Astro sites: `pnpm add @artspec/ui-astro`
- React sites: `pnpm add @artspec/ui-react`

## 3. Configure `artspec.config.json`

Run the scaffolder or create `artspec.config.json` at the repository root:

```sh
# English-only OSS default
npx artspec init --repo OWNER/REPO

# Bilingual repo (e.g. en + zh)
npx artspec init --repo OWNER/REPO --languages en,zh --prefix RFC
```

Minimal RFC-only configuration example:

```json
{
  "repo": "OWNER/REPO",
  "languages": ["en", "zh"],
  "rfcs": {
    "dir": "rfcs",
    "prefix": "RFC",
    "label": "request-for-comments",
    "requiredSections": ["Changes"],
    "headings": {
      "en": { "changes": "Changes", "invariants": "Invariants" },
      "zh": { "changes": "变更记录", "invariants": "不变量" }
    },
    "invariantsStyle": "any",
    "invariantsBeforeChanges": true,
    "seedFile": "site/src/shared/rfc-pr-status.json"
  }
}
```

## 4. Wire CI Workflows

Ensure the GitHub labels configured in `rfcs.label` (default `request-for-comments`, for new RFC PRs) and `rfcs.revisionLabel` (default `rfc-revision`, for revision PRs; mutually exclusive) exist in the repository, then call `artspec` in GitHub Actions:

- **Reusable workflows**: `uses: Prism-Shadow/artspec/.github/workflows/check-rfcs.yml@main`, `check-changelog.yml@main`, `label-rfc-prs.yml@main`
- **Or direct CLI**:
  - `npx artspec check-rfcs --base "origin/${{ github.base_ref }}"`
  - `npx artspec check-changelog --base "origin/${{ github.base_ref }}"`
  - `npx artspec label-pr "${{ github.event.pull_request.number }}" --repo "${{ github.repository }}"`

## 5. Wire Vite Site Plugins (Astro or React)

```js
import { artspecRfcPlugin, artspecChangelogPlugin } from "artspec/vite";

export default {
  vite: {
    plugins: [
      artspecRfcPlugin({ virtualId: "virtual:artspec-rfc-prs" }),
      artspecChangelogPlugin(),
    ],
  },
};
```

## 6. Local Verification

```sh
npx artspec check-rfcs --base origin/main
npx artspec check-changelog --base origin/main
npx artspec sync-prs --write-seed   # refresh committed offline PR snapshot
```
