import { compareSemver, isSemver } from "../semver.js";

export type RfcStatus = "merged" | "open" | "draft" | "closed";

export interface RfcPrDocRef {
  id: string;
  number: string;
  title: string;
  titleZh?: string;
  version?: string;
  /** Optional taxonomy category or parent RFC extracted from `- Category:` / `- Parent:` header bullets. */
  category?: string;
  /** Raw Markdown at the PR head commit (populated for active `open`/`draft` PRs to power Diff Mode). */
  raw?: string;
  /** Raw Chinese Markdown at the PR head commit (populated for active `open`/`draft` PRs). */
  rawZh?: string;
}

export interface RfcPrRecord {
  number: number;
  title: string;
  url: string;
  status: RfcStatus;
  baseRefName: string;
  headRefOid: string;
  createdAt?: string | null;
  mergedAt?: string | null;
  closedAt?: string | null;
  rfcs: RfcPrDocRef[];
}

export interface RfcRelatedPr {
  number: number;
  title: string;
  url: string;
  status: RfcStatus;
  date?: string;
  version?: string;
}

export interface RfcHeaderField {
  label: string;
  value: string;
  code?: boolean;
}

export interface RfcChangeRelease {
  version: string;
  items: string[];
  prs: RfcRelatedPr[];
  date?: string;
}

export interface RfcMeta {
  version?: string;
  updatedAt?: string;
  latestPr?: RfcRelatedPr;
  fields?: RfcHeaderField[];
  prs: RfcRelatedPr[];
}

export interface RfcEditionPr {
  number: number;
  title: string;
  url: string;
  status: RfcStatus;
  version?: string;
}

export interface RfcIndexRow {
  id: string;
  number: string;
  title: string;
  href: string;
  external: boolean;
  status: RfcStatus;
  prNumber?: number;
  prHref?: string;
  version?: string;
  updatedAt?: string;
  prs: RfcRelatedPr[];
  openEditions: RfcEditionPr[];
}

export interface RfcTreeNode {
  key: string;
  label?: string;
  entry?: RfcIndexRow;
  editionPr?: RfcEditionPr;
  children?: RfcTreeNode[];
}

export function extractH1Title(raw: string | undefined): string | undefined {
  return raw?.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? undefined;
}

/** Highest SemVer `### vX.Y.Z` heading under `## Changes` (or any configured Changes heading). */
export function rfcDocVersion(
  raw: string,
  changesHeadings: readonly string[] = ["Changes", "变更记录"],
): string | undefined {
  const text = raw.replace(/<!--[\s\S]*?-->/g, "");
  const escaped = changesHeadings.map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`^##\\s+(?:${escaped.join("|")})\\s*$`, "m");
  const changes = re.exec(text);
  if (!changes) return undefined;
  const after = text.slice(changes.index + changes[0].length);
  const next = after.search(/\n##\s+/);
  const block = next >= 0 ? after.slice(0, next) : after;
  const versions = [...block.matchAll(/^###\s+(\S+)\s*$/gm)]
    .map((m) => m[1]!)
    .filter((v) => isSemver(v));
  return versions.sort(compareSemver).at(-1);
}

function relatedPrDate(pr: RfcPrRecord, defaultBranch = "main"): string | undefined {
  const mergedIntoDefault =
    pr.status === "merged" && (!pr.baseRefName || pr.baseRefName === defaultBranch);
  const at = mergedIntoDefault ? (pr.mergedAt ?? pr.createdAt) : pr.createdAt;
  return at ? at.slice(0, 10) : undefined;
}

/** Extract leading `- Key: value` header bullets (e.g. `Feature Name`, `Start Date`) before the first `##` heading. */
export function extractRfcHeaderFields(raw: string): RfcHeaderField[] {
  const cleaned = raw.replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, "");
  const lines = cleaned.split("\n");
  let i = 0;
  while (i < lines.length && lines[i]!.trim() === "") i++;
  if (i < lines.length && /^#\s+/.test(lines[i]!)) i++;
  while (i < lines.length && lines[i]!.trim() === "") i++;
  if (i < lines.length && /^\[[^\]]+\]\([^)]*\.md\)\s*$/.test(lines[i]!.trim())) i++;
  while (i < lines.length && lines[i]!.trim() === "") i++;

  const fields: RfcHeaderField[] = [];
  while (i < lines.length) {
    const trimmed = lines[i]!.trim();
    if (trimmed === "" || /^##\s+/.test(trimmed)) break;
    const m = /^[-*]\s+([^:：]+)[:：]\s*(.+)$/.exec(trimmed);
    if (!m) break;
    const label = m[1]!.trim();
    const rawVal = m[2]!.trim();
    const codeMatch = /^`([^`]+)`$/.exec(rawVal);
    fields.push({
      label,
      value: codeMatch ? codeMatch[1]! : rawVal,
      ...(codeMatch ? { code: true } : {}),
    });
    i++;
  }
  return fields;
}

const CATEGORY_LABELS = new Set(["category", "parent", "group", "分类", "父级"]);

/**
 * Extract an RFC's declared taxonomy target from leading header bullets
 * (`- Category: ...`, `- Parent: ...`, `- Group: ...`, or `- 分类: ...`).
 */
export function extractRfcCategory(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  for (const field of extractRfcHeaderFields(raw)) {
    if (CATEGORY_LABELS.has(field.label.trim().toLowerCase())) {
      const value = field.value.trim();
      if (value) return value;
    }
  }
  return undefined;
}

/** Pull requests labeled as RFCs that edit a given RFC document, oldest first. */
export function relatedRfcPrs(
  rfcId: string,
  rfcNumber: string,
  records: readonly RfcPrRecord[],
  defaultBranch = "main",
): RfcRelatedPr[] {
  return records
    .flatMap((pr): RfcRelatedPr[] => {
      const ref = (pr.rfcs ?? []).find((item) => item.id === rfcId || item.number === rfcNumber);
      if (!ref) return [];
      const date = relatedPrDate(pr, defaultBranch);
      return [
        {
          number: pr.number,
          title: pr.title,
          url: pr.url,
          status: pr.status,
          ...(date ? { date } : {}),
          ...(ref.version ? { version: ref.version } : {}),
        },
      ];
    })
    .sort((a, b) => a.number - b.number);
}

/** Parse `## Changes` / `## 变更记录` into structured releases linked with matching PRs. */
export function extractRfcChanges(
  rawMarkdown: string,
  rfcId: string,
  rfcNumber: string,
  records: readonly RfcPrRecord[],
  options?: { changesHeadings?: readonly string[]; defaultBranch?: string },
): { heading: string; releases: RfcChangeRelease[] } | null {
  const changesHeadings = options?.changesHeadings ?? ["Changes", "变更记录"];
  const text = rawMarkdown.replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, "");
  const escaped = changesHeadings.map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`^##\\s+(${escaped.join("|")})\\s*$`, "m");
  const match = re.exec(text);
  if (!match) return null;

  const heading = match[1]!;
  const after = text.slice(match.index + match[0].length);
  const next = after.search(/\n##\s+/);
  const block = next >= 0 ? after.slice(0, next) : after;

  const allPrs = relatedRfcPrs(rfcId, rfcNumber, records, options?.defaultBranch);
  const releases: RfcChangeRelease[] = [];
  let current: { version: string; items: string[] } | null = null;

  for (const line of block.split("\n")) {
    const trimmed = line.trim();
    const vm = /^###\s+(\S+)\s*$/.exec(trimmed);
    if (vm) {
      if (current) releases.push(finalizeRelease(current, allPrs));
      current = { version: vm[1]!, items: [] };
      continue;
    }
    if (!current || trimmed === "") continue;
    const bm = /^[-*]\s+(.+)$/.exec(trimmed);
    if (bm) {
      current.items.push(bm[1]!.trim());
    } else if (current.items.length > 0) {
      current.items[current.items.length - 1] += ` ${trimmed}`;
    } else {
      current.items.push(trimmed);
    }
  }
  if (current) releases.push(finalizeRelease(current, allPrs));

  return { heading, releases };
}

function finalizeRelease(
  raw: { version: string; items: string[] },
  allPrs: readonly RfcRelatedPr[],
): RfcChangeRelease {
  const prs = allPrs.filter((pr) => pr.version === raw.version);
  const date = prs
    .filter((pr) => pr.status !== "closed" && typeof pr.date === "string")
    .map((pr) => pr.date!)
    .sort()
    .at(-1);
  return {
    version: raw.version,
    items: raw.items,
    prs,
    ...(date ? { date } : {}),
  };
}

/** Compute an RFC page header's current version, last open/merge date, leading fields, latest PR, and related PRs. */
export function computeRfcMeta(
  rfcId: string,
  rfcNumber: string,
  rawMarkdown: string,
  records: readonly RfcPrRecord[],
  options?: { changesHeadings?: readonly string[]; defaultBranch?: string },
): RfcMeta {
  const version = rfcDocVersion(rawMarkdown, options?.changesHeadings);
  const fields = extractRfcHeaderFields(rawMarkdown);
  const prs = relatedRfcPrs(rfcId, rfcNumber, records, options?.defaultBranch);
  const activePrs = prs.filter((pr) => pr.status !== "closed");
  const latestPr = activePrs.at(-1) ?? prs.at(-1);
  const dates = activePrs
    .filter((pr) => typeof pr.date === "string")
    .map((pr) => pr.date!)
    .sort();
  const updatedAt = dates.at(-1);
  return {
    ...(version ? { version } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    ...(latestPr ? { latestPr } : {}),
    ...(fields.length > 0 ? { fields } : {}),
    prs,
  };
}

/** Group RFC index rows into a Smartlog-style PR stack tree (landed vs active drafts + open revision editions). */
export function buildRfcTree(
  rows: readonly RfcIndexRow[],
  labels: { landed?: string; drafts?: string } = {},
): RfcTreeNode[] {
  const landedLabel = labels.landed ?? "Landed";
  const draftsLabel = labels.drafts ?? "In Discussion";

  const landed = rows
    .filter((r) => r.status === "merged")
    .sort((a, b) => a.number.localeCompare(b.number));
  const drafts = rows
    .filter((r) => r.status !== "merged")
    .sort((a, b) => a.number.localeCompare(b.number));

  const toNode = (entry: RfcIndexRow): RfcTreeNode => ({
    key: `rfc:${entry.id}`,
    entry,
    ...(entry.openEditions.length > 0
      ? {
          children: entry.openEditions.map((editionPr) => ({
            key: `pr:${entry.id}:${editionPr.number}`,
            editionPr,
          })),
        }
      : {}),
  });

  const roots: RfcTreeNode[] = [];
  if (landed.length > 0) {
    roots.push({
      key: "group:landed",
      label: landedLabel,
      children: landed.map(toNode),
    });
  }
  if (drafts.length > 0) {
    roots.push({
      key: "group:drafts",
      label: draftsLabel,
      children: drafts.map(toNode),
    });
  }
  return roots;
}

export interface RfcTreeLikeNode {
  key: string;
  entry?: unknown;
  children?: readonly RfcTreeLikeNode[];
}

export function countRfcTreeEntries(node: RfcTreeLikeNode): number {
  let count = 0;
  for (const child of node.children ?? []) {
    if (child.entry) count += 1;
    count += countRfcTreeEntries(child);
  }
  return count;
}

/** Collect every tree node key that has collapsible children. */
export function collapsibleRfcTreeKeys(nodes: readonly RfcTreeLikeNode[]): string[] {
  const keys: string[] = [];
  const walk = (list: readonly RfcTreeLikeNode[]) => {
    for (const node of list) {
      if (node.children?.length) {
        keys.push(node.key);
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return keys;
}

/** Short numeric portion of an RFC number (e.g. `"PRFC-0001"` / `"RFC-0001"` -> `"0001"`). */
export function shortRfcNumber(number: string): string {
  return number.trim().replace(/^[A-Z][A-Z0-9_-]*-/, "");
}

/**
 * Strip the leading `# H1` title, language-switch link (`[中文版]` / `[English]`),
 * optional header metadata bullets (`Feature Name`, `Start Date`), and optional trailing
 * `## Changes` / `## 变更记录` section from a raw RFC Markdown string.
 */
export function stripRfcMarkdown(
  raw: string,
  options: {
    stripHeaderFields?: boolean;
    stripChanges?: boolean;
    changesHeadings?: readonly string[];
  } = {},
): string {
  let out = raw
    .replace(/\r\n/g, "\n")
    .replace(/^#\s+.+\n+/, "")
    .replace(/^\[(?:中文版|English)\]\([^)\n]+\.md\)\n+/m, "")
    .trimStart();

  if (options.stripHeaderFields) {
    const idx = out.search(/^##\s/m);
    if (idx > 0) {
      const head = out
        .slice(0, idx)
        .split("\n")
        .filter((line) => !/^\s*[-*]\s*[^:：\n]+?\s*[:：]\s*.+$/.test(line))
        .join("\n")
        .trim();
      out = head ? `${head}\n\n${out.slice(idx)}` : out.slice(idx);
    }
  }

  if (options.stripChanges) {
    const headings = options.changesHeadings ?? ["Changes", "变更记录"];
    const escaped = headings.map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const re = new RegExp(`\\n*^##\\s+(?:${escaped.join("|")})\\s*\\n[\\s\\S]*$`, "m");
    out = out.replace(re, "").trimEnd();
  }

  return out;
}
