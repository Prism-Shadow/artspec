import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { resolveConfig, type PartialArtspecConfig } from "./config.js";

export interface InitOptions {
  targetDir: string;
  repo?: string;
  prefix?: string;
  languages?: string[];
  force?: boolean;
}

export interface InitResult {
  created: string[];
  skipped: string[];
}

function writeIfMissing(
  root: string,
  rel: string,
  content: string,
  force: boolean,
  result: InitResult,
): void {
  const abs = join(root, rel);
  if (existsSync(abs) && !force) {
    result.skipped.push(rel);
    return;
  }
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, "utf8");
  result.created.push(rel);
}

/** Scaffold `artspec.config.json`, `rfcs/`, `changelog/`, and GitHub Actions workflows in a repository. */
export function initRepository(options: InitOptions): InitResult {
  const force = Boolean(options.force);
  const languages = options.languages?.length ? options.languages : ["en"];
  const prefix = options.prefix || "RFC";
  const repo = options.repo || "OWNER/REPO";

  const partial: PartialArtspecConfig = {
    repo,
    languages,
    rfcs: {
      dir: "rfcs",
      prefix,
      label: "request-for-comments",
      requiredSections: ["Summary", "Motivation", "Specification", "Changes"],
    },
    changelog: {
      dir: "changelog",
      unreleasedDir: "unreleased",
      types: ["feature", "fix", "refactor", "process"],
      forbidReasoningHeadings: true,
    },
  };
  const cfg = resolveConfig(partial);
  const result: InitResult = { created: [], skipped: [] };

  writeIfMissing(
    options.targetDir,
    "artspec.config.json",
    `${JSON.stringify(
      {
        repo: cfg.repo,
        languages: cfg.languages,
        rfcs: {
          dir: cfg.rfcs.dir,
          prefix: cfg.rfcs.prefix,
          label: cfg.rfcs.label,
          requiredSections: cfg.rfcs.requiredSections,
          headings: cfg.rfcs.headings,
          seedFile: cfg.rfcs.seedFile,
        },
        changelog: {
          dir: cfg.changelog.dir,
          unreleasedDir: cfg.changelog.unreleasedDir,
          types: cfg.changelog.types,
          forbidReasoningHeadings: cfg.changelog.forbidReasoningHeadings,
        },
      },
      null,
      2,
    )}\n`,
    force,
    result,
  );

  writeIfMissing(
    options.targetDir,
    `${cfg.rfcs.dir}/README.md`,
    `# Design RFCs (${prefix})\n\n` +
      `Managed with [ArtificialSpectrum (artspec)](https://github.com/Prism-Shadow/artspec).\n\n` +
      `## Conventions\n\n` +
      `1. Name documents \`${prefix}-NNNN-slug.md\`${languages.includes("zh") ? ` (with \`${prefix}-NNNN-slug.zh.md\` pairs)` : ""}.\n` +
      `2. Never keep PR links or revision numbers in the header; CI rejects them and the site computes them automatically.\n` +
      `3. Record invariant concepts and contracts — not plans, full interface dumps, or GitHub code permalinks.\n` +
      `4. Include \`## Invariants\` when the design carries permanent properties.\n` +
      `5. Close every RFC with SemVer \`## Changes\` starting at \`### v1.0.0\`; add at most one new SemVer entry per PR and update it in place during review.\n` +
      `6. Check the \`artspec-rfcs\` confirmation box in the PR description.\n`,
    force,
    result,
  );

  writeIfMissing(
    options.targetDir,
    `${cfg.rfcs.dir}/TEMPLATE.md`,
    `# ${prefix}-NNNN Title\n\n` +
      `- Feature Name: \`kebab-case-identifier\`\n` +
      `- Start Date: YYYY-MM-DD\n\n` +
      `## Summary\n\nOne paragraph overview.\n\n` +
      `## Motivation\n\nWhy this change is needed.\n\n` +
      `## Specification\n\nDetailed design.\n\n` +
      `## Invariants\n\n<!-- Optional: omit when no permanent invariant applies. -->\n\n` +
      `### <Invariant name>\n\n> <One sentence stating what always holds.>\n\n` +
      `## Changes\n\n### v1.0.0\n\n- Initial version.\n`,
    force,
    result,
  );

  writeIfMissing(
    options.targetDir,
    `${cfg.changelog.dir}/README.md`,
    `# Changelog\n\n` +
      `Zero-conflict per-change history managed with [ArtificialSpectrum (artspec)](https://github.com/Prism-Shadow/artspec).\n\n` +
      `- Add one file per change under \`${cfg.changelog.dir}/${cfg.changelog.unreleasedDir}/YYYY-MM-DD-slug.md\`.\n` +
      `- Never add a per-release index file.\n` +
      `- Metadata fields directly under H1 in order: \`Date\`, \`Type\`, \`Scope\`, optional \`PR\`, \`Issue\`, \`Breaking\`.\n` +
      `- Released SemVer folders are frozen.\n`,
    force,
    result,
  );

  writeIfMissing(
    options.targetDir,
    `${cfg.changelog.dir}/${cfg.changelog.unreleasedDir}/.gitkeep`,
    "",
    force,
    result,
  );

  writeIfMissing(
    options.targetDir,
    ".github/workflows/check-rfcs.yml",
    `name: Check RFCs\n\non:\n  pull_request:\n    types: [opened, edited, reopened, synchronize]\n    paths:\n      - "${cfg.rfcs.dir}/**"\n      - "artspec.config.json"\n      - ".github/workflows/check-rfcs.yml"\n\njobs:\n  check-rfcs:\n    uses: Prism-Shadow/artspec/.github/workflows/check-rfcs.yml@main\n`,
    force,
    result,
  );

  writeIfMissing(
    options.targetDir,
    ".github/workflows/check-changelog.yml",
    `name: Check Changelog\n\non:\n  pull_request:\n    paths:\n      - "${cfg.changelog.dir}/**"\n      - "artspec.config.json"\n      - ".github/workflows/check-changelog.yml"\n\njobs:\n  check-changelog:\n    uses: Prism-Shadow/artspec/.github/workflows/check-changelog.yml@main\n`,
    force,
    result,
  );

  writeIfMissing(
    options.targetDir,
    ".github/workflows/label-rfc-prs.yml",
    `name: Label RFC PRs\n\non:\n  pull_request_target:\n    types: [opened, reopened, synchronize, ready_for_review]\n\npermissions:\n  contents: read\n  issues: write\n  pull-requests: write\n\nconcurrency:\n  group: label-rfc-prs-\${{ github.event.pull_request.number }}\n  cancel-in-progress: true\n\njobs:\n  label:\n    uses: Prism-Shadow/artspec/.github/workflows/label-rfc-prs.yml@main\n    with:\n      pr-number: \${{ github.event.pull_request.number }}\n`,
    force,
    result,
  );

  return result;
}
