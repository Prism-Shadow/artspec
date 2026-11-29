import { compareSemver, isSemver } from "../semver.js";

export type RfcStatus = "merged" | "open" | "draft" | "closed";

export interface RfcPrDocRef {
  id: string;
  number: string;
  title: string;
  titleZh?: string;
  version?: string;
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
}

export interface RfcMeta {
  version?: string;
  updatedAt?: string;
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

/** Pull requests labeled as RFCs that edit a given RFC document, oldest first. */
export function relatedRfcPrs(
  rfcId: string,
  rfcNumber: string,
  records: readonly RfcPrRecord[],
  defaultBranch = "main",
): RfcRelatedPr[] {
  return records
    .flatMap((pr): RfcRelatedPr[] => {
      const edits = (pr.rfcs ?? []).some((ref) => ref.id === rfcId || ref.number === rfcNumber);
      if (!edits) return [];
      const date = relatedPrDate(pr, defaultBranch);
      return [
        {
          number: pr.number,
          title: pr.title,
          url: pr.url,
          status: pr.status,
          ...(date ? { date } : {}),
        },
      ];
    })
    .sort((a, b) => a.number - b.number);
}

/** Compute an RFC page header's current version, last open/merge date, and related PRs. */
export function computeRfcMeta(
  rfcId: string,
  rfcNumber: string,
  rawMarkdown: string,
  records: readonly RfcPrRecord[],
  options?: { changesHeadings?: readonly string[]; defaultBranch?: string },
): RfcMeta {
  const version = rfcDocVersion(rawMarkdown, options?.changesHeadings);
  const prs = relatedRfcPrs(rfcId, rfcNumber, records, options?.defaultBranch);
  const dates = prs
    .filter((pr) => pr.status !== "closed" && typeof pr.date === "string")
    .map((pr) => pr.date!)
    .sort();
  const updatedAt = dates.at(-1);
  return {
    ...(version ? { version } : {}),
    ...(updatedAt ? { updatedAt } : {}),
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

export function countRfcTreeEntries(node: RfcTreeNode): number {
  let count = 0;
  for (const child of node.children ?? []) {
    if (child.entry) count += 1;
    count += countRfcTreeEntries(child);
  }
  return count;
}
