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
  detectCurrentOpenPrNumber,
  extractPrimaryRfcFiles,
  fetchOpenNewRfcClaims,
  formatRfcOwner,
  planRfcNumberAllocation,
  renumberLocalRfc,
  type OpenRfcClaim,
  type RenumberResult,
} from "./rfcs/allocate.js";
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

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number.parseInt(trimmed, 10);
  return n > 0 ? n : null;
}

function usage(): void {
  console.log(`artspec — ArtificialSpectrum CLI

Usage:
  artspec init [--repo owner/name] [--prefix RFC] [--languages en,zh] [--force]
  artspec allocate-rfc [--base origin/main] [--repo owner/name] [--pr <number>|--no-pr] [--fix] [--json]
  artspec check-rfcs [--base origin/main] [--pr-body-env ENV_VAR] [--check-open-prs] [--pr <number>|--pr-env ENV_VAR]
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

  if (cmd === "allocate-rfc") {
    const ref = flagValue(args, "--base") ?? "origin/main";
    const repoOverride = flagValue(args, "--repo");
    const fix = args.includes("--fix");
    const json = args.includes("--json");
    const noPr = args.includes("--no-pr");
    const prFlag = parsePositiveInt(flagValue(args, "--pr"));
    const localFiles = readLocalRfcFiles(rootDir, config.rfcs.dir);
    const baseFiles = readGitDirFiles(ref, config.rfcs.dir, rootDir);
    const landedFiles = baseFiles ?? localFiles;
    const landedFileNames = new Set(landedFiles.keys());

    const localNewRfcs = baseFiles
      ? extractPrimaryRfcFiles(
          [...localFiles.keys()].filter((name) => !baseFiles.has(name)),
          config.rfcs.prefix,
        )
      : [];

    const openPrClaims = fetchOpenNewRfcClaims({
      config,
      repoOverride,
      landedFileNames,
    });

    const currentPrNumber = noPr
      ? null
      : (prFlag ?? (localNewRfcs.length > 0 ? detectCurrentOpenPrNumber(rootDir) : null));

    const plan = planRfcNumberAllocation({
      prefix: config.rfcs.prefix,
      landedFiles,
      openPrClaims,
      retiredNumbers: config.rfcs.retiredNumbers,
      localNewRfcs,
      currentPrNumber,
    });

    const fixed: RenumberResult[] = [];
    if (fix && plan.localCollisions.length > 0) {
      for (const col of plan.localCollisions) {
        fixed.push(
          renumberLocalRfc({
            rootDir,
            dir: config.rfcs.dir,
            prefix: config.rfcs.prefix,
            languages: config.languages,
            rfcId: col.rfcId,
            oldNumber: col.rfcNumber,
            newNumber: col.recommendedNumber,
          }),
        );
      }
    }

    if (json) {
      console.log(
        JSON.stringify(
          {
            prefix: plan.prefix,
            nextNumber: plan.nextNumber,
            nextPrefixed: plan.nextPrefixed,
            currentPrNumber,
            localNewRfcs,
            collisions: plan.collisions,
            localCollisions: plan.localCollisions,
            fixed,
          },
          null,
          2,
        ),
      );
      if (!fix && plan.localCollisions.length > 0) process.exit(1);
      return;
    }

    if (plan.localCollisions.length > 0) {
      if (fix) {
        for (const r of fixed) {
          console.log(`[artspec allocate-rfc] renumbered ${r.oldId} -> ${r.newId}`);
          for (const f of r.renamedFiles) {
            console.log(`  renamed ${f.from} -> ${f.to}`);
          }
          if (r.updatedTaxonomy) {
            console.log(`  updated ${config.rfcs.dir}/taxonomy.json`);
          }
        }
        return;
      }
      for (const col of plan.localCollisions) {
        const ownerDesc = formatRfcOwner(col.winner, config.rfcs.prefix);
        console.log(
          `[artspec allocate-rfc] CONFLICT: ${col.rfcId} is claimed by ${ownerDesc} -> use ${config.rfcs.prefix}-${col.recommendedNumber} (${col.recommendedId})`,
        );
      }
      console.log(`[artspec allocate-rfc] Run "artspec allocate-rfc --fix" to renumber automatically.`);
      process.exit(1);
    }

    if (localNewRfcs.length > 0) {
      const ids = localNewRfcs.map((r) => r.rfcId).join(", ");
      const prNote = currentPrNumber != null ? ` (PR #${currentPrNumber})` : "";
      console.log(`[artspec allocate-rfc] OK: ${ids}${prNote} — no number conflicts (next unused: ${plan.nextPrefixed})`);
      return;
    }

    console.log(plan.nextPrefixed);
    return;
  }

  if (cmd === "check-rfcs") {
    const ref = flagValue(args, "--base") ?? "origin/main";
    const prBodyEnv = flagValue(args, "--pr-body-env");
    const prBody = prBodyEnv ? (process.env[prBodyEnv] ?? "") : undefined;
    const prEnvName = flagValue(args, "--pr-env");
    const currentPrNumber =
      parsePositiveInt(flagValue(args, "--pr")) ??
      (prEnvName ? parsePositiveInt(process.env[prEnvName]) : null);
    const checkOpenPrs = args.includes("--check-open-prs");
    const repoOverride = flagValue(args, "--repo");

    const files = readLocalRfcFiles(rootDir, config.rfcs.dir);
    const base = readGitDirFiles(ref, config.rfcs.dir, rootDir);
    const taxonomy = readLocalTaxonomy(rootDir, config.rfcs.dir);
    if (!base) {
      console.log(`[artspec check-rfcs] no ${ref} to compare with; revision bump check skipped`);
    }

    let openPrClaims: OpenRfcClaim[] | undefined;
    if (checkOpenPrs && base) {
      const hasNewLocal = extractPrimaryRfcFiles(
        [...files.keys()].filter((name) => !base.has(name)),
        config.rfcs.prefix,
      ).length > 0;
      if (hasNewLocal) {
        try {
          openPrClaims = fetchOpenNewRfcClaims({
            config,
            repoOverride,
            landedFileNames: new Set(base.keys()),
          });
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          console.log(`[artspec check-rfcs] warning: skipped open-PR number collision check (${reason})`);
        }
      }
    }

    const errors = checkRfcs(files, base, {
      ...config,
      prBody,
      ...(taxonomy ? { taxonomy } : {}),
      ...(openPrClaims !== undefined ? { openPrClaims, currentPrNumber } : {}),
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
      `[artspec label-pr] #${num}: wants [${res.wanted.join(", ") || "none"}], added [${res.added.join(", ") || "none"}], removed [${res.removed.join(", ") || "none"}]`,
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
