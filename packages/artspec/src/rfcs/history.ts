import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compareSemver } from "../semver.js";
import { rfcDocVersion } from "./meta.js";

export interface RfcVersionSnapshot {
  version: string;
  commit?: string;
  date?: string;
  raw: string;
}

/**
 * Walk git history for a single RFC file and return one snapshot per distinct SemVer version
 * (latest commit for each version, sorted newest-first). Falls back gracefully to the working
 * tree copy when git history is unavailable or shallow.
 */
export function extractRfcVersionSnapshots(
  repoRoot: string,
  fileRelPath: string,
  changesHeadings: readonly string[] = ["Changes", "变更记录"],
): RfcVersionSnapshot[] {
  const relPosix = fileRelPath.replace(/\\/g, "/");
  const absPath = join(repoRoot, fileRelPath);
  const currentRaw = existsSync(absPath) ? readFileSync(absPath, "utf8") : undefined;
  const byVersion = new Map<string, RfcVersionSnapshot>();

  if (currentRaw) {
    const currentVer = rfcDocVersion(currentRaw, changesHeadings) ?? "current";
    byVersion.set(currentVer, { version: currentVer, raw: currentRaw });
  }

  try {
    const logOut = execFileSync(
      "git",
      ["log", "--follow", "--format=COMMIT:%H%x09%cs", "--name-only", "--", relPosix],
      { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024 },
    );

    const commits: { hash: string; date: string; path: string }[] = [];
    let cur: { hash: string; date: string } | null = null;
    for (const rawLine of logOut.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith("COMMIT:")) {
        const [hash, date] = line.slice("COMMIT:".length).split("\t");
        cur = hash && date ? { hash, date } : null;
      } else if (cur) {
        commits.push({ hash: cur.hash, date: cur.date, path: line });
        cur = null;
      }
    }

    for (const entry of commits) {
      let raw: string;
      try {
        raw = execFileSync("git", ["show", `${entry.hash}:${entry.path}`], {
          cwd: repoRoot,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
          maxBuffer: 8 * 1024 * 1024,
        });
      } catch {
        continue;
      }
      const ver = rfcDocVersion(raw, changesHeadings);
      if (!ver) continue;
      const existing = byVersion.get(ver);
      if (!existing) {
        byVersion.set(ver, { version: ver, commit: entry.hash.slice(0, 7), date: entry.date, raw });
      } else if (!existing.commit) {
        // Attach commit & date metadata to the working-tree copy of the latest version
        existing.commit = entry.hash.slice(0, 7);
        existing.date = entry.date;
      }
    }
  } catch {
    // No git repo or git unavailable; working-tree snapshot alone is fine
  }

  return [...byVersion.values()].sort((a, b) => compareSemver(b.version, a.version));
}
