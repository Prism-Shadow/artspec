import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export interface RfcHeadingConfig {
  changes: string;
  invariants: string;
}

export type InvariantsStyle = "blockquote" | "bullet" | "any";

export interface RfcConfig {
  dir: string;
  prefix: string;
  label: string;
  requiredSections: string[];
  headings: Record<string, RfcHeadingConfig>;
  invariantsStyle: InvariantsStyle;
  invariantsBeforeChanges: boolean;
  changesForNew: boolean;
  forbidHandKeptHeaders: boolean;
  forbidCodeLinks: boolean;
  requirePrChecklist: boolean;
  duplicateAllowed: string[];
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
    seedFile: ".artspec/rfc-pr-status.json",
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

export function loadConfig(cwd = process.cwd()): { config: ArtspecConfig; rootDir: string; configPath: string | null } {
  const configPath = findConfigPath(cwd);
  if (!configPath) {
    return { config: resolveConfig(), rootDir: resolve(cwd), configPath: null };
  }
  const raw = JSON.parse(readFileSync(configPath, "utf8")) as PartialArtspecConfig;
  return {
    config: resolveConfig(raw),
    rootDir: dirname(configPath),
    configPath,
  };
}

export function parseRepoSlug(repo: string): { owner: string; name: string } | null {
  const m = /^([^/\s]+)\/([^/\s]+)$/.exec(repo.trim());
  if (!m) return null;
  return { owner: m[1]!, name: m[2]! };
}
