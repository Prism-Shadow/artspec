import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export interface RfcHeadingConfig {
  changes: string;
  invariants: string;
}

export type InvariantsStyle = "blockquote" | "bullet" | "any";

export interface RfcConfig {
  dir: string;
  prefix: string;
  /** Label applied to PRs introducing a new RFC (mutually exclusive with `revisionLabel`). */
  label: string;
  /** Label applied to PRs revising existing landed RFCs (mutually exclusive with `label`). */
  revisionLabel: string;
  requiredSections: string[];
  headings: Record<string, RfcHeadingConfig>;
  invariantsStyle: InvariantsStyle;
  invariantsBeforeChanges: boolean;
  changesForNew: boolean;
  forbidHandKeptHeaders: boolean;
  forbidCodeLinks: boolean;
  requirePrChecklist: boolean;
  /** Require every RFC to declare `- Category:` in its header (auto-enabled when landed RFCs already use `- Category:`). */
  requireCategory?: boolean;
  duplicateAllowed: string[];
  /** Permanently retired 4-digit RFC numbers (e.g. `["0013"]`) that are never allocated. */
  retiredNumbers: string[];
  seedFile: string;
  cacheFile: string;
  titleOverrides: Record<string, { title?: string; titleZh?: string }>;
}

export interface ChangelogConfig {
  dir: string;
  unreleasedDir: string;
  types: string[];
  compatibilityHeadings: Record<string, string>;
  forbidReasoningHeadings: boolean;
  requirePrOnRelease: boolean;
}

export interface ArtspecConfig {
  repo: string;
  languages: string[];
  rfcs: RfcConfig;
  changelog: ChangelogConfig;
}

export interface PartialArtspecConfig {
  repo?: string;
  languages?: string[];
  rfcs?: Partial<RfcConfig>;
  changelog?: Partial<ChangelogConfig>;
}

export const DEFAULT_CONFIG: ArtspecConfig = {
  repo: "",
  languages: ["en"],
  rfcs: {
    dir: "rfcs",
    prefix: "RFC",
    label: "request-for-comments",
    revisionLabel: "rfc-revision",
    requiredSections: ["Changes"],
    headings: {
      en: { changes: "Changes", invariants: "Invariants" },
      zh: { changes: "变更记录", invariants: "不变量" },
    },
    invariantsStyle: "any",
    invariantsBeforeChanges: false,
    changesForNew: true,
    forbidHandKeptHeaders: true,
    forbidCodeLinks: true,
    requirePrChecklist: true,
    duplicateAllowed: [],
    retiredNumbers: [],
    seedFile: "",
    cacheFile: "node_modules/.cache/artspec/rfc-pr-status.json",
    titleOverrides: {},
  },
  changelog: {
    dir: "changelog",
    unreleasedDir: "unreleased",
    types: ["feature", "fix", "refactor", "process"],
    compatibilityHeadings: {
      en: "Compatibility",
      zh: "兼容性",
    },
    forbidReasoningHeadings: true,
    requirePrOnRelease: false,
  },
};

export function resolveConfig(raw: PartialArtspecConfig = {}): ArtspecConfig {
  const languages = raw.languages?.length ? [...raw.languages] : [...DEFAULT_CONFIG.languages];
  const mergedHeadings: Record<string, RfcHeadingConfig> = { ...DEFAULT_CONFIG.rfcs.headings };
  if (raw.rfcs?.headings) {
    for (const [lang, cfg] of Object.entries(raw.rfcs.headings)) {
      mergedHeadings[lang] = {
        changes: cfg.changes ?? mergedHeadings[lang]?.changes ?? "Changes",
        invariants: cfg.invariants ?? mergedHeadings[lang]?.invariants ?? "Invariants",
      };
    }
  }
  const mergedCompat: Record<string, string> = {
    ...DEFAULT_CONFIG.changelog.compatibilityHeadings,
    ...(raw.changelog?.compatibilityHeadings ?? {}),
  };

  return {
    repo: raw.repo ?? DEFAULT_CONFIG.repo,
    languages,
    rfcs: {
      ...DEFAULT_CONFIG.rfcs,
      ...(raw.rfcs ?? {}),
      headings: mergedHeadings,
      requiredSections: raw.rfcs?.requiredSections ?? [...DEFAULT_CONFIG.rfcs.requiredSections],
      duplicateAllowed: raw.rfcs?.duplicateAllowed ?? [...DEFAULT_CONFIG.rfcs.duplicateAllowed],
      retiredNumbers: raw.rfcs?.retiredNumbers ?? [...DEFAULT_CONFIG.rfcs.retiredNumbers],
      titleOverrides: { ...(raw.rfcs?.titleOverrides ?? {}) },
    },
    changelog: {
      ...DEFAULT_CONFIG.changelog,
      ...(raw.changelog ?? {}),
      types: raw.changelog?.types ?? [...DEFAULT_CONFIG.changelog.types],
      compatibilityHeadings: mergedCompat,
    },
  };
}

export function findConfigPath(startDir = process.cwd()): string | null {
  let dir = resolve(startDir);
  while (true) {
    const candidate = join(dir, "artspec.config.json");
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Walk upward from `startDir` looking for a `.git` directory/file to locate the repository root. */
export function findRepoRoot(startDir = process.cwd()): string | null {
  let dir = resolve(startDir);
  while (true) {
    if (existsSync(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function parseGithubRemoteUrl(url: string): string | null {
  const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(url.trim());
  return m ? m[1]! : null;
}

/** Detect `owner/name` from `GITHUB_REPOSITORY` or `git remote get-url` (`upstream` / `origin`). */
export function detectRepoSlug(rootDir: string): string {
  const envRepo = process.env.GITHUB_REPOSITORY?.trim();
  if (envRepo && parseRepoSlug(envRepo)) return envRepo;
  for (const remote of ["upstream", "origin"]) {
    try {
      const url = execFileSync("git", ["remote", "get-url", remote], {
        cwd: rootDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      const slug = parseGithubRemoteUrl(url);
      if (slug) return slug;
    } catch {
      // Try next remote.
    }
  }
  return "";
}

/** Auto-detect the RFC directory (`rfcs` or `design/rfcs`). */
export function detectRfcDir(rootDir: string): string {
  for (const candidate of ["rfcs", "design/rfcs"]) {
    if (existsSync(join(rootDir, candidate))) return candidate;
  }
  return DEFAULT_CONFIG.rfcs.dir;
}

/** Auto-detect the dominant `<PREFIX>` (e.g. `RFC`, `PRFC`, `MMSP-RFC`) from filenames in `rfcDir`. */
export function detectRfcPrefix(rootDir: string, rfcDir: string): string {
  const full = join(rootDir, rfcDir);
  if (!existsSync(full)) return DEFAULT_CONFIG.rfcs.prefix;
  const counts = new Map<string, number>();
  for (const name of readdirSync(full)) {
    const m = /^([A-Z][A-Z0-9_-]*RFC)-\d{4}-/.exec(name);
    if (m) counts.set(m[1]!, (counts.get(m[1]!) ?? 0) + 1);
  }
  let best = DEFAULT_CONFIG.rfcs.prefix;
  let bestCount = 0;
  for (const [prefix, count] of counts) {
    if (count > bestCount) {
      best = prefix;
      bestCount = count;
    }
  }
  return best;
}

function hasZhMarkdown(dir: string): boolean {
  if (!existsSync(dir)) return false;
  try {
    return readdirSync(dir).some((name) => name.endsWith(".zh.md"));
  } catch {
    return false;
  }
}

/** Auto-detect bilingual `["en", "zh"]` when `.zh.md` docs exist in the repository; otherwise `["en"]`. */
export function detectLanguages(rootDir: string, rfcDir: string): string[] {
  if (
    hasZhMarkdown(join(rootDir, rfcDir)) ||
    hasZhMarkdown(join(rootDir, "changelog", "unreleased")) ||
    hasZhMarkdown(join(rootDir, "changelog")) ||
    existsSync(join(rootDir, "README.zh.md")) ||
    existsSync(join(rootDir, ".github", "CONTRIBUTING.zh.md"))
  ) {
    return ["en", "zh"];
  }
  return ["en"];
}

/** Infer zero-config defaults from the repository layout and git remotes. */
export function detectConfig(rootDir: string): PartialArtspecConfig {
  const dir = detectRfcDir(rootDir);
  const prefix = detectRfcPrefix(rootDir, dir);
  const repo = detectRepoSlug(rootDir);
  const languages = detectLanguages(rootDir, dir);
  return {
    ...(repo ? { repo } : {}),
    languages,
    rfcs: { dir, prefix },
  };
}

export function loadConfig(cwd = process.cwd()): { config: ArtspecConfig; rootDir: string; configPath: string | null } {
  const configPath = findConfigPath(cwd);
  if (!configPath) {
    const rootDir = findRepoRoot(cwd) ?? resolve(cwd);
    return { config: resolveConfig(detectConfig(rootDir)), rootDir, configPath: null };
  }
  const rootDir = dirname(configPath);
  const raw = JSON.parse(readFileSync(configPath, "utf8")) as PartialArtspecConfig;
  const detected = detectConfig(rootDir);
  const merged: PartialArtspecConfig = {
    ...detected,
    ...raw,
    rfcs: { ...(detected.rfcs ?? {}), ...(raw.rfcs ?? {}) },
  };
  return {
    config: resolveConfig(merged),
    rootDir,
    configPath,
  };
}

export function parseRepoSlug(repo: string): { owner: string; name: string } | null {
  const m = /^([^/\s]+)\/([^/\s]+)$/.exec(repo.trim());
  if (!m) return null;
  return { owner: m[1]!, name: m[2]! };
}
