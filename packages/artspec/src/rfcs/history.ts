import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compareSemver, isSemver } from "../semver.js";
import { rfcDocVersion } from "./meta.js";
import type { RfcHistoryMap, RfcVersionSnapshot } from "./rich-diff.js";

const LEGACY_REV_RE = /^\s*>\s*(?:-\s*)?\*\*(?:Rev|修订)\*\*\s*[:：]\s*(v\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/m;

function versionOfRaw(raw: string, changesHeadings: readonly string[]): string | undefined {
  const fromChanges = rfcDocVersion(raw, changesHeadings);
  if (fromChanges) return fromChanges;
  const legacy = LEGACY_REV_RE.exec(raw)?.[1];
  return legacy && isSemver(legacy) ? legacy : undefined;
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
    const currentVer = versionOfRaw(currentRaw, changesHeadings) ?? "current";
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
      const ver = versionOfRaw(raw, changesHeadings);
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

function readGitBlobsBatch(
  repoRoot: string,
  specs: readonly string[],
): Map<string, string> {
  const out = new Map<string, string>();
  if (specs.length === 0) return out;
  const buf = execFileSync("git", ["cat-file", "--batch"], {
    cwd: repoRoot,
    input: `${specs.join("\n")}\n`,
    stdio: ["pipe", "pipe", "ignore"],
    maxBuffer: 64 * 1024 * 1024,
  });

  let offset = 0;
  let idx = 0;
  while (offset < buf.length && idx < specs.length) {
    const nl = buf.indexOf(0x0a, offset);
    if (nl < 0) break;
    const header = buf.subarray(offset, nl).toString("utf8").replace(/\r$/, "");
    offset = nl + 1;
    const spec = specs[idx++]!;
    if (header.endsWith(" missing")) continue;
    const parts = header.split(" ");
    const size = Number(parts[2]);
    if (!Number.isFinite(size) || size < 0) break;
    const content = buf.subarray(offset, offset + size).toString("utf8");
    offset += size + 1; // trailing LF
    if (parts[1] === "blob") {
      out.set(spec, content);
    }
  }
  return out;
}

/**
 * Extract SemVer version snapshots for EVERY RFC file in `rfcDir` using a single `git log`
 * plus a single `git cat-file --batch` pass (~150ms even in large monorepos).
 */
export function extractAllRfcVersionSnapshots(
  repoRoot: string,
  rfcDir = "rfcs",
  options: {
    prefix?: string;
    changesHeadings?: readonly string[];
  } = {},
): RfcHistoryMap {
  const dirPosix = rfcDir.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const changesHeadings = options.changesHeadings ?? ["Changes", "变更记录"];
  const prefixEsc = options.prefix
    ? options.prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    : "[A-Z][A-Z0-9_-]*";
  const fileRe = new RegExp(`^(${prefixEsc}-\\d+-[A-Za-z0-9_-]+)(\\.zh)?\\.md$`);

  const byFile = new Map<string, Map<string, RfcVersionSnapshot>>();
  const ensureFileMap = (file: string) => {
    let m = byFile.get(file);
    if (!m) {
      m = new Map();
      byFile.set(file, m);
    }
    return m;
  };

  // Seed with current working-tree files first.
  const fullDir = join(repoRoot, dirPosix);
  if (existsSync(fullDir)) {
    for (const name of readdirSync(fullDir)) {
      if (!fileRe.test(name)) continue;
      const raw = readFileSync(join(fullDir, name), "utf8");
      const ver = versionOfRaw(raw, changesHeadings) ?? "current";
      ensureFileMap(name).set(ver, { version: ver, raw });
    }
  }

  try {
    const logOut = execFileSync(
      "git",
      ["log", "--format=COMMIT:%H%x09%cs", "--name-only", "--", dirPosix],
      {
        cwd: repoRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        maxBuffer: 32 * 1024 * 1024,
      },
    );

    const entries: { file: string; hash: string; date: string; spec: string }[] = [];
    let cur: { hash: string; date: string } | null = null;
    for (const rawLine of logOut.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith("COMMIT:")) {
        const [hash, date] = line.slice("COMMIT:".length).split("\t");
        cur = hash && date ? { hash, date } : null;
        continue;
      }
      if (!cur || !line.startsWith(`${dirPosix}/`)) continue;
      const file = line.slice(dirPosix.length + 1);
      if (!fileRe.test(file) || !byFile.has(file)) continue;
      entries.push({ file, hash: cur.hash, date: cur.date, spec: `${cur.hash}:${line}` });
    }

    const blobs = readGitBlobsBatch(
      repoRoot,
      entries.map((e) => e.spec),
    );

    for (const entry of entries) {
      const raw = blobs.get(entry.spec);
      if (!raw) continue;
      const ver = versionOfRaw(raw, changesHeadings);
      if (!ver) continue;
      const map = ensureFileMap(entry.file);
      const existing = map.get(ver);
      if (!existing) {
        map.set(ver, { version: ver, commit: entry.hash.slice(0, 7), date: entry.date, raw });
      } else if (!existing.commit) {
        existing.commit = entry.hash.slice(0, 7);
        existing.date = entry.date;
      }
    }
  } catch {
    // No git repo or shallow clone; working-tree snapshots alone are fine.
  }

  const result: RfcHistoryMap = {};
  for (const [file, verMap] of byFile) {
    const match = fileRe.exec(file);
    if (!match) continue;
    const id = match[1]!;
    const isZh = Boolean(match[2]);
    const sorted = [...verMap.values()].sort((a, b) => compareSemver(b.version, a.version));
    const slot = result[id] ?? {};
    if (isZh) slot.zh = sorted;
    else slot.en = sorted;
    result[id] = slot;
  }
  return result;
}
