#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import {
  checkChangelog,
  readGitChangelogFiles,
  readLocalChangelogFiles,
} from "./changelog/check.js";
import { loadConfig } from "./config.js";
import { initRepository } from "./init.js";
import {
  checkRfcs,
  readGitDirFiles,
  readLocalRfcFiles,
  readLocalTaxonomy,
} from "./rfcs/check.js";
import { labelPr, loadRfcPrStatuses } from "./rfcs/pr-status.js";

function flagValue(args: readonly string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function usage(): void {
  console.log(`artspec — ArtificialSpectrum CLI

Usage:
  artspec init [--repo owner/name] [--prefix RFC] [--languages en,zh] [--force]
  artspec check-rfcs [--base origin/main] [--pr-body-env ENV_VAR]
  artspec check-changelog [--base origin/main] [--release]
  artspec label-pr <pr-number> [--repo owner/name] [--dry-run]
  artspec sync-prs [--force] [--seed-all] [--write-seed]
`);
}

function main(): void {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd || cmd === "-h" || cmd === "--help") {
    usage();
    return;
  }

  if (cmd === "init") {
    const repo = flagValue(args, "--repo");
    const prefix = flagValue(args, "--prefix");
    const langs = flagValue(args, "--languages")
      ?.split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const force = args.includes("--force");
    const res = initRepository({ targetDir: process.cwd(), repo, prefix, languages: langs, force });
    for (const f of res.created) console.log(`[artspec init] created  ${f}`);
    for (const f of res.skipped) console.log(`[artspec init] skipped  ${f} (exists)`);
    return;
  }

  const { config, rootDir } = loadConfig(process.cwd());

  if (cmd === "check-rfcs") {
    const ref = flagValue(args, "--base") ?? "origin/main";
    const prBodyEnv = flagValue(args, "--pr-body-env");
    const prBody = prBodyEnv ? (process.env[prBodyEnv] ?? "") : undefined;
    const files = readLocalRfcFiles(rootDir, config.rfcs.dir);
    const base = readGitDirFiles(ref, config.rfcs.dir, rootDir);
    const taxonomy = readLocalTaxonomy(rootDir, config.rfcs.dir);
    if (!base) {
      console.log(`[artspec check-rfcs] no ${ref} to compare with; revision bump check skipped`);
    }
    const errors = checkRfcs(files, base, {
      ...config,
      prBody,
      ...(taxonomy ? { taxonomy } : {}),
    });
    for (const e of errors) console.log(`::error::${e}`);
    if (errors.length > 0) {
      console.log(`[artspec check-rfcs] ${errors.length} problem(s) found`);
      process.exit(1);
    }
    console.log(`[artspec check-rfcs] ${files.size} file(s) checked, all good`);
    return;
  }

  if (cmd === "check-changelog") {
    const ref = flagValue(args, "--base") ?? "origin/main";
    const release = args.includes("--release");
    const files = readLocalChangelogFiles(rootDir, config.changelog.dir);
    const base = readGitChangelogFiles(ref, config.changelog.dir, rootDir);
    if (!base) {
      console.log(`[artspec check-changelog] no ${ref} to compare with; frozen folder check skipped`);
    }
    const errors = checkChangelog(files, base, { ...config, release });
    for (const e of errors) console.log(`::error::${e}`);
    if (errors.length > 0) {
      console.log(`[artspec check-changelog] ${errors.length} problem(s) found`);
      process.exit(1);
    }
    console.log(`[artspec check-changelog] ${files.size} file(s) checked, all good`);
    return;
  }

  if (cmd === "label-pr") {
    const repo = flagValue(args, "--repo");
    const dryRun = args.includes("--dry-run");
    const num = args.find((a, i) => /^\d+$/.test(a) && args[i - 1] !== "--repo");
    if (!num) {
      console.error("usage: artspec label-pr <pr-number> [--repo owner/name] [--dry-run]");
      process.exit(2);
    }
    const res = labelPr({ prNumber: num, config, repoOverride: repo, dryRun });
    console.log(
      `[artspec label-pr] #${num}: wants [${res.wanted.join(", ") || "none"}], added [${res.added.join(", ") || "none"}]`,
    );
    return;
  }

  if (cmd === "sync-prs") {
    const force = args.includes("--force");
    const seedAll = args.includes("--seed-all");
    const writeSeed = args.includes("--write-seed");
    const data = loadRfcPrStatuses({ config, rootDir, force: force || writeSeed, seedAll });
    if (writeSeed) {
      const seedPath = isAbsolute(config.rfcs.seedFile)
        ? config.rfcs.seedFile
        : join(rootDir, config.rfcs.seedFile);
      mkdirSync(dirname(seedPath), { recursive: true });
      writeFileSync(seedPath, `${JSON.stringify(data, null, 2)}\n`);
      console.log(`[artspec sync-prs] wrote ${data.prs.length} PR(s) to ${config.rfcs.seedFile}`);
    } else {
      console.log(`[artspec sync-prs] cached ${data.prs.length} PR(s) (updatedAt: ${data.updatedAt})`);
    }
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  usage();
  process.exit(2);
}

main();
