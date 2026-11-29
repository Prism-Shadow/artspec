import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ArtspecConfig } from "../config.js";
import { DEFAULT_CONFIG } from "../config.js";
import { compareSemver, isBareSemver } from "../semver.js";

export interface ChangelogMetadata {
  date?: string;
  type?: string;
  scopes: string[];
  prs: { label: string; url: string }[];
  issues: { label: string; url: string }[];
  breaking?: string;
  rawOrder: string[];
}

export interface ChangelogEntry {
  version: string;
  file: string;
  slug: string;
  lang: string;
  title: string;
  meta: ChangelogMetadata;
  lead: string;
  raw: string;
}

export interface ChangelogRelease {
  version: string;
  unreleased: boolean;
  releaseNotes?: string;
  entries: ChangelogEntry[];
}

const META_BULLET = /^-\s+\*\*(Date|Type|Scope|PR|Issue|Breaking):\*\*\s*(.+?)\s*$/;
const MD_LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;

export function parseLinks(value: string): { label: string; url: string }[] {
  const out: { label: string; url: string }[] = [];
  for (const m of value.matchAll(MD_LINK_RE)) {
    out.push({ label: m[1]!, url: m[2]! });
  }
  return out;
}

export function parseChangelogEntry(
  raw: string,
  info: { version: string; file: string; primaryLang?: string },
): ChangelogEntry {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const primaryLang = info.primaryLang ?? "en";
  const langMatch = /\.([a-z]{2})\.md$/.exec(info.file);
  const lang = langMatch?.[1] ?? primaryLang;
  const slug = info.file.replace(/\.[a-z]{2}\.md$|\.md$/, "");

  let title = slug;
  let idx = 0;
  while (idx < lines.length && lines[idx]!.trim() === "") idx += 1;
  if (idx < lines.length && lines[idx]!.startsWith("# ")) {
    title = lines[idx]!.slice(2).trim();
    idx += 1;
  }

  while (idx < lines.length && lines[idx]!.trim() === "") idx += 1;

  const meta: ChangelogMetadata = { scopes: [], prs: [], issues: [], rawOrder: [] };
  while (idx < lines.length) {
    const line = lines[idx]!;
    const m = META_BULLET.exec(line);
    if (!m) break;
    const key = m[1]!;
    const val = m[2]!;
    meta.rawOrder.push(key);
    if (key === "Date") meta.date = val;
    else if (key === "Type") meta.type = val;
    else if (key === "Scope") {
      meta.scopes = [...val.matchAll(/`([^`]+)`/g)].map((x) => x[1]!);
    } else if (key === "PR") meta.prs = parseLinks(val);
    else if (key === "Issue") meta.issues = parseLinks(val);
    else if (key === "Breaking") meta.breaking = val;
    idx += 1;
  }

  // Find first lead paragraph (skipping blank lines and counterpart language link)
  const leadLines: string[] = [];
  for (; idx < lines.length; idx += 1) {
    const trimmed = lines[idx]!.trim();
    if (!trimmed) {
      if (leadLines.length > 0) break;
      continue;
    }
    if (/^\[[^\]]+\]\([^)]+\.md\)$/.test(trimmed)) continue;
    if (trimmed.startsWith("## ")) break;
    leadLines.push(trimmed);
  }

  return {
    version: info.version,
    file: info.file,
    slug,
    lang,
    title,
    meta,
    lead: leadLines.join(" "),
    raw,
  };
}

/** Parse all releases and entries under `changelog/` for sites or release automation. */
export function parseChangelogDir(
  rootDir: string,
  config: ArtspecConfig = DEFAULT_CONFIG,
): ChangelogRelease[] {
  const dir = join(rootDir, config.changelog.dir);
  if (!existsSync(dir)) return [];

  const primaryLang = config.languages[0] ?? "en";
  const releases: ChangelogRelease[] = [];

  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (!statSync(full).isDirectory()) continue;
    const unreleased = name === config.changelog.unreleasedDir;
    if (!unreleased && !isBareSemver(name)) continue;

    let releaseNotes: string | undefined;
    const entries: ChangelogEntry[] = [];

    for (const file of readdirSync(full).sort()) {
      if (!file.endsWith(".md")) continue;
      const content = readFileSync(join(full, file), "utf8");
      if (file === "RELEASE.md") {
        releaseNotes = content;
        continue;
      }
      entries.push(parseChangelogEntry(content, { version: name, file, primaryLang }));
    }

    releases.push({
      version: name,
      unreleased,
      ...(releaseNotes ? { releaseNotes } : {}),
      entries: entries.sort((a, b) => b.file.localeCompare(a.file)),
    });
  }

  return releases.sort((a, b) => {
    if (a.unreleased && !b.unreleased) return -1;
    if (!a.unreleased && b.unreleased) return 1;
    return compareSemver(`v${b.version}`, `v${a.version}`);
  });
}
