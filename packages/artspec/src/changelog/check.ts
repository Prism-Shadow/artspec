import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ArtspecConfig, ChangelogConfig } from "../config.js";
import { DEFAULT_CONFIG } from "../config.js";
import { isBareSemver } from "../semver.js";
import { parseChangelogEntry } from "./parse.js";

const FIELD_ORDER = ["Date", "Type", "Scope", "PR", "Issue", "Breaking"] as const;
const FORBIDDEN_REASONING_HEADINGS = [
  /^##\s+(?:Why|Problem|Decision|Alternatives considered|Verification|Risks|为什么|问题|决策|备选方案|验证|风险)\s*$/i,
];
const FORBIDDEN_INDEX_FILES = new Set(["index.md", "INDEX.md", "README.md", "README.zh.md"]);

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripCodeFences(text: string): string[] {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1]![0]!;
      else if (f[1]![0] === fence) fence = null;
      continue;
    }
    if (!fence) out.push(line);
  }
  return out;
}

/** Detect bare `#123` issue/PR references outside code spans and Markdown links. */
function findBareReferences(text: string): string[] {
  const hits: string[] = [];
  for (const line of stripCodeFences(text)) {
    if (line.startsWith("#")) continue; // headings
    const cleaned = line
      .replace(/`[^`]*`/g, "")
      .replace(/\[[^\]]*\]\([^)]*\)/g, "");
    for (const m of cleaned.matchAll(/(?:^|[\s(（，,.;:])(#\d+)\b/g)) {
      hits.push(m[1]!);
    }
  }
  return hits;
}

export interface CheckChangelogOptions {
  changelog?: Partial<ChangelogConfig>;
  languages?: readonly string[];
  /** Strict release sweep (e.g. enforce PR field on unreleased entries before cutting a tag). */
  release?: boolean;
}

/**
 * Validate changelog entries. `files` maps relative paths under `changelog/` (e.g.
 * `unreleased/2026-11-29-foo.md` or `0.2.0/2026-11-01-bar.md`) to file contents.
 * When `base` is provided, rejects any modification to already-released version directories.
 */
export function checkChangelog(
  files: ReadonlyMap<string, string>,
  base: ReadonlyMap<string, string> | null = null,
  options: CheckChangelogOptions | ArtspecConfig = DEFAULT_CONFIG,
): string[] {
  const cfg: ChangelogConfig = {
    ...DEFAULT_CONFIG.changelog,
    ...("changelog" in options ? options.changelog : {}),
    compatibilityHeadings: {
      ...DEFAULT_CONFIG.changelog.compatibilityHeadings,
      ...("changelog" in options ? options.changelog?.compatibilityHeadings : {}),
    },
  };
  const languages = options.languages?.length ? [...options.languages] : ["en"];
  const primaryLang = languages[0]!;
  const secondaryLangs = languages.slice(1);
  const secondaryPattern = secondaryLangs.length
    ? `(?:\\.(${secondaryLangs.map(escapeRe).join("|")}))?`
    : "";
  const entryNameRe = new RegExp(`^(\\d{4}-\\d{2}-\\d{2})-[a-z0-9-]+${secondaryPattern}\\.md$`);
  const releaseSweep = "release" in options ? Boolean(options.release) : false;

  const errors: string[] = [];

  // 1. Frozen released folder guard against git base
  if (base) {
    const baseReleasedDirs = new Set<string>();
    for (const rel of base.keys()) {
      const folder = rel.split("/")[0]!;
      if (rel.includes("/") && folder !== cfg.unreleasedDir && isBareSemver(folder)) {
        baseReleasedDirs.add(folder);
      }
    }
    for (const folder of baseReleasedDirs) {
      const prefix = `${folder}/`;
      const baseKeys = [...base.keys()].filter((k) => k.startsWith(prefix)).sort();
      const headKeys = [...files.keys()].filter((k) => k.startsWith(prefix)).sort();
      for (const k of headKeys) {
        if (!base.has(k)) {
          errors.push(`${k}: released folder ${folder}/ is frozen; add new entries under ${cfg.unreleasedDir}/`);
        } else if (base.get(k) !== files.get(k)) {
          errors.push(`${k}: released folder ${folder}/ is frozen and cannot be modified`);
        }
      }
      for (const k of baseKeys) {
        if (!files.has(k)) {
          errors.push(`${k}: released folder ${folder}/ is frozen; do not delete released entries`);
        }
      }
    }
  }

  // 2. Validate every entry file inside subfolders
  const entriesByFolder = new Map<string, Map<string, string>>();
  for (const [rel, text] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    if (!rel.includes("/")) continue; // root README.md / README.zh.md
    const parts = rel.split("/");
    const folder = parts[0]!;
    const file = parts.slice(1).join("/");

    if (folder !== cfg.unreleasedDir && !isBareSemver(folder)) {
      errors.push(`${rel}: folder "${folder}" must be "${cfg.unreleasedDir}" or a SemVer version (e.g. 0.2.0)`);
      continue;
    }

    if (FORBIDDEN_INDEX_FILES.has(file)) {
      errors.push(`${rel}: per-release index files are forbidden (zero-conflict changelog contract)`);
      continue;
    }

    if (file === "RELEASE.md") {
      if (folder === cfg.unreleasedDir) {
        errors.push(`${rel}: RELEASE.md belongs only in a numbered version folder, never in ${cfg.unreleasedDir}/`);
      }
      continue;
    }

    if (!file.endsWith(".md")) continue;
    if (!entriesByFolder.has(folder)) entriesByFolder.set(folder, new Map());
    entriesByFolder.get(folder)!.set(file, text);
  }

  for (const [folder, folderFiles] of entriesByFolder) {
    const isUnreleased = folder === cfg.unreleasedDir;

    for (const [file, text] of folderFiles) {
      const rel = `${folder}/${file}`;
      const m = entryNameRe.exec(file);
      if (!m) {
        errors.push(`${rel}: filename must follow YYYY-MM-DD-slug.md${secondaryLangs.length ? ` (or .${secondaryLangs[0]}.md)` : ""}`);
        continue;
      }

      const fileDate = m[1]!;
      const lang = m[2] ?? primaryLang;
      const isPrimary = lang === primaryLang;
      const baseSlug = isPrimary
        ? file.replace(/\.md$/, "")
        : file.replace(new RegExp(`\\.${escapeRe(lang)}\\.md$`), "");

      // Bilingual pair presence
      if (isPrimary) {
        for (const sec of secondaryLangs) {
          const pair = `${baseSlug}.${sec}.md`;
          if (!folderFiles.has(pair)) {
            errors.push(`${rel}: missing ${sec} counterpart ${folder}/${pair}`);
          }
        }
      } else {
        const primaryFile = `${baseSlug}.md`;
        if (!folderFiles.has(primaryFile)) {
          errors.push(`${rel}: missing ${primaryLang} counterpart ${folder}/${primaryFile}`);
        }
      }

      const entry = parseChangelogEntry(text, { version: folder, file, primaryLang });
      const { meta } = entry;

      // Required metadata fields
      if (!meta.date) errors.push(`${rel}: missing **Date:** metadata bullet`);
      else if (meta.date !== fileDate) {
        errors.push(`${rel}: **Date:** (${meta.date}) does not match filename prefix (${fileDate})`);
      }

      if (!meta.type) errors.push(`${rel}: missing **Type:** metadata bullet`);
      else if (!cfg.types.includes(meta.type)) {
        errors.push(`${rel}: **Type:** "${meta.type}" must be one of ${cfg.types.join(", ")}`);
      }

      if (meta.scopes.length === 0) {
        errors.push(`${rel}: missing backticked **Scope:** values (e.g. \`core\`, \`cli\`)`);
      }

      // Metadata ordering
      let lastRank = -1;
      for (const field of meta.rawOrder) {
        const rank = FIELD_ORDER.indexOf(field as (typeof FIELD_ORDER)[number]);
        if (rank < lastRank) {
          errors.push(`${rel}: metadata field **${field}:** is out of order (expected ${FIELD_ORDER.join(" → ")})`);
          break;
        }
        lastRank = rank;
      }

      // PR / Issue must contain full URL links when present
      if (meta.rawOrder.includes("PR") && meta.prs.length === 0) {
        errors.push(`${rel}: **PR:** must use full Markdown URL(s), e.g. [#12](https://github.com/...)`);
      }
      if (meta.rawOrder.includes("Issue") && meta.issues.length === 0) {
        errors.push(`${rel}: **Issue:** must use full Markdown URL(s), e.g. [#12](https://github.com/...)`);
      }
      if (releaseSweep && isUnreleased && cfg.requirePrOnRelease && meta.prs.length === 0) {
        errors.push(`${rel}: release sweep requires a **PR:** link before freezing ${cfg.unreleasedDir}/`);
      }

      // Breaking requires Compatibility heading
      const plainLines = stripCodeFences(text);
      const h2s = plainLines
        .map((l) => /^##\s+(.+?)\s*$/.exec(l)?.[1])
        .filter((h): h is string => Boolean(h));

      if (meta.breaking !== undefined) {
        if (!/^yes\s+[—-]/i.test(meta.breaking)) {
          errors.push(`${rel}: **Breaking:** must start with "yes — <one line>"`);
        }
        const expectedCompat = cfg.compatibilityHeadings[lang] ?? "Compatibility";
        if (!h2s.includes(expectedCompat)) {
          errors.push(`${rel}: **Breaking:** entry must include a ## ${expectedCompat} section`);
        }
      }

      // Forbid reasoning sections on disk
      if (cfg.forbidReasoningHeadings) {
        for (const line of plainLines) {
          if (FORBIDDEN_REASONING_HEADINGS.some((re) => re.test(line))) {
            errors.push(`${rel}: reasoning section "${line.trim()}" does not belong in changelog entries (keep in PR description)`);
          }
        }
      }

      // Bare `#123` detection
      const bare = findBareReferences(text);
      if (bare.length > 0) {
        errors.push(`${rel}: bare reference(s) ${[...new Set(bare)].join(", ")} must be full URL links`);
      }

      // Cross-language metadata parity (all fields except Breaking prose stay identical in English)
      if (!isPrimary && folderFiles.has(`${baseSlug}.md`)) {
        const primaryEntry = parseChangelogEntry(folderFiles.get(`${baseSlug}.md`)!, {
          version: folder,
          file: `${baseSlug}.md`,
          primaryLang,
        });
        if (primaryEntry.meta.type !== meta.type) {
          errors.push(`${rel}: **Type:** (${meta.type}) differs from ${baseSlug}.md (${primaryEntry.meta.type})`);
        }
        if (primaryEntry.meta.scopes.join(",") !== meta.scopes.join(",")) {
          errors.push(`${rel}: **Scope:** values differ from ${baseSlug}.md`);
        }
        if (Boolean(primaryEntry.meta.breaking) !== Boolean(meta.breaking)) {
          errors.push(`${rel}: **Breaking:** presence differs from ${baseSlug}.md`);
        }
      }
    }
  }

  return errors;
}

export function readLocalChangelogFiles(rootDir: string, dir = "changelog"): Map<string, string> {
  const full = join(rootDir, dir);
  const files = new Map<string, string>();
  if (!existsSync(full)) return files;

  for (const name of readdirSync(full)) {
    const p = join(full, name);
    const st = statSync(p);
    if (st.isFile() && name.endsWith(".md")) {
      files.set(name, readFileSync(p, "utf8"));
    } else if (st.isDirectory()) {
      for (const child of readdirSync(p)) {
        const cp = join(p, child);
        if (statSync(cp).isFile() && child.endsWith(".md")) {
          files.set(`${name}/${child}`, readFileSync(cp, "utf8"));
        }
      }
    }
  }
  return files;
}

export function readGitChangelogFiles(
  ref: string,
  dir = "changelog",
  cwd = process.cwd(),
): Map<string, string> | null {
  try {
    const listing = execFileSync("git", ["ls-tree", "-r", "--name-only", `${ref}:${dir}`], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const base = new Map<string, string>();
    for (const rel of listing.split("\n").filter(Boolean)) {
      if (!rel.endsWith(".md")) continue;
      base.set(
        rel,
        execFileSync("git", ["show", `${ref}:${dir}/${rel}`], {
          cwd,
          encoding: "utf8",
          maxBuffer: 16 << 20,
        }),
      );
    }
    return base;
  } catch {
    return null;
  }
}
