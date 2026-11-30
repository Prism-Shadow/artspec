/**
 * Browser-safe RFC catalog, taxonomy tree, locale helpers, pagination, and collapsed-state storage.
 * Zero `node:*` dependencies so React / Vite / Astro clients can import directly from `artspec/browser`.
 */
import { compareSemver, isMajorRfcVersion } from "../semver.js";
import {
  extractRfcChanges,
  extractRfcHeaderFields,
  relatedRfcPrs,
  rfcDocVersion,
  stripRfcMarkdown,
  type RfcChangeRelease,
  type RfcEditionPr,
  type RfcMeta,
  type RfcPrDocRef,
  type RfcPrRecord,
  type RfcStatus,
  type RfcTreeNode,
} from "./meta.js";

/** One language version of a landed RFC document. */
export interface RfcDocument {
  /** The in-site route of this version, e.g. `/rfcs/PRFC-0001-module`. */
  href: string;
  /** The document's file name in the repository's RFC directory. */
  file: string;
  /** The raw Markdown, title included. */
  raw: string;
}

/** An external link for an open design PR carrying a revision or draft. */
export interface ExternalDocument {
  href: string;
}

/** A single RFC entry merging landed en/zh documents and GitHub PR records. */
export interface RfcEntry {
  /** The document pair's id, e.g. `PRFC-0001-module`. */
  id: string;
  /** The RFC number, e.g. `PRFC-0001` or `RFC-0001`. */
  number: string;
  title: string;
  titleZh?: string;
  status: RfcStatus;
  prNumber?: number;
  prTitle?: string;
  prHref?: string;
  en?: RfcDocument;
  zh?: RfcDocument;
  openRevision?: ExternalDocument;
  openEditions?: RfcEditionPr[];
}

export interface ParsedRfcDocument {
  file: string;
  raw: string;
  id: string;
  zh: boolean;
  title: string;
  status: RfcStatus;
  prHref?: string;
  openRevisionHref?: string;
}

export interface RfcChangesSection {
  heading: string;
  releases: RfcChangeRelease[];
}

export interface RfcPagerItem {
  id: string;
  href: string;
  title: string;
}

/** Declarative taxonomy specification for grouping RFCs into a Smartlog tree. */
export interface RfcTreeSpec {
  key: string;
  label?: string;
  rfcId?: string;
  children?: RfcTreeSpec[];
}

/** Locale-agnostic RFC taxonomy tree node holding full `RfcEntry` objects. */
export interface RfcCatalogTreeNode {
  key: string;
  label?: string;
  entry?: RfcEntry;
  editionPr?: RfcEditionPr;
  children?: RfcCatalogTreeNode[];
}

export interface RfcIndexOptions {
  /** RFC filename prefix (default `"RFC"`). */
  prefix?: string;
  /** In-site base path for landed RFC pages (default `"/rfcs"`). */
  basePath?: string;
  /** Default git branch for landed PRs (default `"main"`). */
  defaultBranch?: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeBasePath(basePath = "/rfcs"): string {
  return basePath.replace(/\/+$/, "");
}

function inSiteHref(id: string, zh: boolean, basePath = "/rfcs"): string {
  const base = normalizeBasePath(basePath);
  return zh ? `${base}/${id}.zh` : `${base}/${id}`;
}

function pickLastMajorRfcPr(items: readonly { pr: RfcPrRecord; ref: RfcPrDocRef }[]): {
  pr: RfcPrRecord;
  ref: RfcPrDocRef;
} {
  // The highest major version wins; among pull requests carrying the same version, the first one
  // that merged (or opened, when timestamps are absent) does — a later PR only touched the doc.
  const explicitMajor = items
    .filter(({ ref }) => Boolean(ref.version && isMajorRfcVersion(ref.version)))
    .slice()
    .sort((a, b) => {
      const ver = compareSemver(a.ref.version, b.ref.version);
      if (ver !== 0) return ver;
      if (a.pr.mergedAt && b.pr.mergedAt && a.pr.mergedAt !== b.pr.mergedAt) {
        return b.pr.mergedAt.localeCompare(a.pr.mergedAt);
      }
      return b.pr.number - a.pr.number;
    });
  if (explicitMajor.length > 0) return explicitMajor.at(-1)!;
  const unversioned = items.filter(({ ref }) => !ref.version);
  if (unversioned.length > 0) return unversioned.at(-1)!;
  return items.at(-1)!;
}

/**
 * Parse one landed RFC file (`<PREFIX>-NNNN-slug.md` or `.zh.md`) into its index facts.
 */
export function parseRfcDocument(
  file: string,
  raw: string,
  prefix = "RFC",
): ParsedRfcDocument | null {
  const re = new RegExp(`^${escapeRegExp(prefix)}-\\d+-.+\\.md$`);
  if (!re.test(file)) return null;
  const title = raw.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (!title) return null;
  return {
    file,
    raw,
    id: file.replace(/\.zh\.md$|\.md$/, ""),
    zh: file.endsWith(".zh.md"),
    title,
    status: "merged",
  };
}

/**
 * Build the RFC index from raw `rfcs/` documents and labeled GitHub PR status records.
 */
export function buildRfcIndex(
  documents: Record<string, string>,
  prRecords: readonly RfcPrRecord[] = [],
  options: RfcIndexOptions = {},
): RfcEntry[] {
  const prefix = options.prefix ?? "RFC";
  const basePath = options.basePath ?? "/rfcs";
  const defaultBranch = options.defaultBranch ?? "main";
  const numberRe = new RegExp(`^${escapeRegExp(prefix)}-\\d+`);

  const pairs = new Map<string, { en?: ParsedRfcDocument; zh?: ParsedRfcDocument }>();
  for (const [path, raw] of Object.entries(documents)) {
    const file = path.slice(path.lastIndexOf("/") + 1);
    const parsed = parseRfcDocument(file, raw, prefix);
    if (!parsed) continue;
    const pair = pairs.get(parsed.id) ?? {};
    pair[parsed.zh ? "zh" : "en"] = parsed;
    pairs.set(parsed.id, pair);
  }

  const mainPrs = prRecords
    .filter((pr) => !pr.baseRefName || pr.baseRefName === defaultBranch)
    .slice()
    .sort((a, b) => a.number - b.number);

  const settledPrUrls = new Set(
    mainPrs.filter((pr) => pr.status === "merged" || pr.status === "closed").map((pr) => pr.url),
  );
  const closedPrByUrl = new Map(
    mainPrs.filter((pr) => pr.status === "closed").map((pr) => [pr.url, pr]),
  );
  const closedPrByRfcId = new Map<string, RfcPrRecord>();
  for (const pr of mainPrs) {
    if (pr.status !== "closed") continue;
    for (const ref of pr.rfcs ?? []) {
      closedPrByRfcId.set(ref.id, pr);
    }
  }

  const itemsByRfcId = new Map<string, { pr: RfcPrRecord; ref: RfcPrDocRef }[]>();
  for (const pr of mainPrs) {
    if (pr.status === "closed") continue;
    for (const ref of pr.rfcs ?? []) {
      const list = itemsByRfcId.get(ref.id) ?? [];
      if (!list.some((item) => item.pr.number === pr.number)) {
        list.push({ pr, ref });
      }
      itemsByRfcId.set(ref.id, list);
    }
  }

  const resolvedPrByRfcId = new Map<
    string,
    {
      main?: { pr: RfcPrRecord; ref: RfcPrDocRef };
      openEditions: RfcEditionPr[];
    }
  >();

  for (const [id, items] of itemsByRfcId) {
    const mergedItems = items.filter(({ pr }) => pr.status === "merged");
    const openingItems = items.filter(({ pr }) => pr.status === "open" || pr.status === "draft");
    const landed = pairs.has(id);

    const main =
      mergedItems.length > 0
        ? pickLastMajorRfcPr(mergedItems)
        : landed
          ? undefined
          : pickLastMajorRfcPr(openingItems);

    const openEditions: RfcEditionPr[] = openingItems
      .filter(({ pr }) => pr.number !== main?.pr.number)
      .map(({ pr, ref }) => ({
        number: pr.number,
        title: pr.title,
        url: pr.url,
        status: pr.status,
        ...(ref.version ? { version: ref.version } : {}),
      }));

    resolvedPrByRfcId.set(id, { main, openEditions });
  }

  const entriesById = new Map<string, RfcEntry>();
  for (const [id, { en, zh }] of pairs) {
    const resolved = resolvedPrByRfcId.get(id);
    const mainPr = resolved?.main?.pr;
    const openEditions = resolved?.openEditions ?? [];
    const docStatus = en?.status ?? zh?.status ?? "draft";
    const docPrHref = en?.prHref ?? zh?.prHref;
    const closedPr =
      !mainPr && docStatus !== "merged"
        ? ((docPrHref ? closedPrByUrl.get(docPrHref) : undefined) ?? closedPrByRfcId.get(id))
        : undefined;
    const effectivePr = mainPr ?? closedPr;
    const status: RfcStatus =
      docStatus === "merged" ? "merged" : (effectivePr?.status ?? docStatus);
    const linked = (doc?: ParsedRfcDocument): RfcDocument | undefined => {
      if (!doc || status === "draft" || status === "closed") return undefined;
      if (status === "open") {
        const href = effectivePr?.url ?? doc.prHref;
        return href ? { href, file: doc.file, raw: doc.raw } : undefined;
      }
      return { href: inSiteHref(doc.id, doc.zh, basePath), file: doc.file, raw: doc.raw };
    };
    const docOpenRevHref = en?.openRevisionHref ?? zh?.openRevisionHref;
    const validDocOpenRevHref =
      docOpenRevHref && !settledPrUrls.has(docOpenRevHref) ? docOpenRevHref : undefined;
    const openRevisionHref =
      (status === "merged" ? openEditions[0]?.url : undefined) ?? validDocOpenRevHref;
    const prHref = effectivePr?.url ?? docPrHref;
    entriesById.set(id, {
      id,
      number: id.match(numberRe)?.[0] ?? id,
      title: en?.title ?? zh!.title,
      titleZh: zh?.title,
      status,
      ...(effectivePr?.number ? { prNumber: effectivePr.number } : {}),
      ...(effectivePr?.title ? { prTitle: effectivePr.title } : {}),
      ...(prHref ? { prHref } : {}),
      en: linked(en),
      zh: linked(zh),
      openRevision: openRevisionHref ? { href: openRevisionHref } : undefined,
      ...(openEditions.length > 0 ? { openEditions } : {}),
    });
  }

  for (const [id, { main, openEditions }] of resolvedPrByRfcId) {
    if (entriesById.has(id) || !main || main.pr.status === "closed") continue;
    const { pr, ref } = main;
    entriesById.set(id, {
      id,
      number: ref.number || (id.match(numberRe)?.[0] ?? id),
      title: ref.title,
      ...(ref.titleZh ? { titleZh: ref.titleZh } : {}),
      status: pr.status,
      prNumber: pr.number,
      prTitle: pr.title,
      prHref: pr.url,
      ...(openEditions.length > 0 ? { openEditions } : {}),
    });
  }

  return [...entriesById.values()].sort(
    (a, b) => a.number.localeCompare(b.number) || a.id.localeCompare(b.id),
  );
}

/** An RFC's title without its leading `<PREFIX>-NNNN` prefix or `: subtitle`. */
export function shortRfcTitle(title: string, prefix?: string): string {
  const prefixRe = prefix
    ? new RegExp(`^${escapeRegExp(prefix)}-\\d+\\s*[:：—–-]?\\s*`)
    : /^[A-Z][A-Z0-9_-]*-\d+\s*[:：—–-]?\s*/;
  const withoutNumber = title.replace(prefixRe, "").trim();
  const withoutSubtitle = withoutNumber.replace(/\s*[:：]\s*.+$/, "").trim();
  return withoutSubtitle || withoutNumber || title;
}

/** The full H1 title of an RFC entry in the active locale. */
export function rfcEntryTitle(entry: RfcEntry, locale: string): string {
  return locale === "zh" ? (entry.titleZh ?? entry.title) : entry.title;
}

/** The short title of an RFC entry in the active locale. */
export function rfcEntryShortTitle(entry: RfcEntry, locale: string, prefix?: string): string {
  return shortRfcTitle(rfcEntryTitle(entry, locale), prefix);
}

/** The document version for the active locale, falling back when only one language exists. */
export function rfcDocForLocale(entry: RfcEntry, locale: string): RfcDocument | undefined {
  return locale === "zh" ? (entry.zh ?? entry.en) : (entry.en ?? entry.zh);
}

/** Extract structured SemVer releases from `## Changes` for an `RfcEntry`. */
export function rfcEntryChanges(
  entry: RfcEntry,
  locale: string,
  records: readonly RfcPrRecord[],
  options?: { changesHeadings?: readonly string[]; defaultBranch?: string },
): RfcChangesSection | undefined {
  const doc = rfcDocForLocale(entry, locale);
  if (!doc) return undefined;
  return extractRfcChanges(doc.raw, entry.id, entry.number, records, options) ?? undefined;
}

/** Compute an `RfcEntry`'s page header metadata (`fields`, `version`, `updatedAt`, `latestPr`, `prs`). */
export function rfcEntryMeta(
  entry: RfcEntry,
  locale: string,
  records: readonly RfcPrRecord[],
  options?: { changesHeadings?: readonly string[]; defaultBranch?: string },
): RfcMeta {
  const doc = rfcDocForLocale(entry, locale);
  const fields = doc ? extractRfcHeaderFields(doc.raw) : [];
  const version =
    (doc ? rfcDocVersion(doc.raw, options?.changesHeadings) : undefined) ??
    (entry.en ? rfcDocVersion(entry.en.raw, options?.changesHeadings) : undefined);
  const prs = relatedRfcPrs(entry.id, entry.number, records, options?.defaultBranch);
  const updatedAt = prs
    .filter((pr) => pr.status !== "closed" && pr.date)
    .map((pr) => pr.date!)
    .sort()
    .at(-1);
  const latestPr =
    [...prs].reverse().find((pr) => pr.status === "merged") ??
    [...prs].reverse().find((pr) => pr.status === "open" || pr.status === "draft") ??
    prs.at(-1);
  return {
    ...(fields.length > 0 ? { fields } : {}),
    ...(version ? { version } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    ...(latestPr ? { latestPr } : {}),
    prs,
  };
}

/** Find an RFC entry by exact id, registered slug alias, or unique bare `<PREFIX>-NNNN` number. */
export function rfcEntryOf(
  entries: readonly RfcEntry[],
  id: string,
  options?: { prefix?: string; aliases?: Readonly<Record<string, string>> },
): RfcEntry | undefined {
  const baseId = id.replace(/\.zh$/, "");
  const resolvedId = options?.aliases?.[baseId] ?? baseId;
  const exact = entries.find((entry) => entry.id === resolvedId);
  if (exact) return exact;
  const numberRe = options?.prefix
    ? new RegExp(`^${escapeRegExp(options.prefix)}-\\d+$`)
    : /^[A-Z][A-Z0-9_-]*-\d+$/;
  if (numberRe.test(baseId)) {
    const matches = entries.filter((entry) => entry.number === baseId);
    return matches.length === 1 ? matches[0] : undefined;
  }
  return undefined;
}

/** Split `rfcs/README.md` or `rfcs/README.zh.md` into its intro paragraph and `## ` sections. */
export function rfcReadmeParts(
  documents: Record<string, string>,
  locale: string,
): { intro: string; tail: string } {
  const file = locale === "zh" ? "README.zh.md" : "README.md";
  const raw =
    Object.entries(documents).find(
      ([path]) => path.slice(path.lastIndexOf("/") + 1) === file,
    )?.[1] ?? "";
  const body = stripRfcMarkdown(raw);
  const firstSection = body.indexOf("\n## ");
  if (firstSection === -1) return { intro: body.trim(), tail: "" };
  return {
    intro: body.slice(0, firstSection).trim(),
    tail: body.slice(firstSection + 1).trim(),
  };
}

/** Previous / next pagination across the RFC index and every merged RFC in entry order. */
export function rfcPagerFor(
  entries: readonly RfcEntry[],
  activeId: string,
  locale: string,
  indexLabel: string,
  basePath = "/rfcs",
): { prev?: RfcPagerItem; next?: RfcPagerItem } {
  const base = normalizeBasePath(basePath);
  const baseId = activeId.replace(/\.zh$/, "");
  const pages: RfcPagerItem[] = [
    { id: "index", href: base, title: indexLabel },
    ...entries
      .filter((entry) => entry.status === "merged" && rfcDocForLocale(entry, locale))
      .map((entry) => ({
        id: entry.id,
        href: `${base}/${entry.id}`,
        title: rfcEntryTitle(entry, locale),
      })),
  ];
  const idx = pages.findIndex((page) => page.id === baseId);
  if (idx === -1) return {};
  return { prev: pages[idx - 1], next: pages[idx + 1] };
}

/** Build a hierarchical RFC tree from a declarative `RfcTreeSpec[]`, appending unplaced entries to a fallback group. */
export function buildRfcTreeFromSpec(
  entries: readonly RfcEntry[],
  specs: readonly RfcTreeSpec[],
  options?: { fallbackGroupKey?: string; fallbackGroupLabel?: string },
): RfcCatalogTreeNode[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const placed = new Set<string>();

  const buildNode = (spec: RfcTreeSpec): RfcCatalogTreeNode | null => {
    const entry = spec.rfcId ? byId.get(spec.rfcId) : undefined;
    if (spec.rfcId && !entry) return null;
    if (entry) placed.add(entry.id);
    const editionChildren: RfcCatalogTreeNode[] = (entry?.openEditions ?? []).map((editionPr) => ({
      key: `${entry!.id}:pr-${editionPr.number}`,
      editionPr,
    }));
    const specChildren = (spec.children ?? [])
      .map(buildNode)
      .filter((child): child is RfcCatalogTreeNode => child !== null);
    const children = [...editionChildren, ...specChildren];
    if (!entry && children.length === 0) return null;
    return {
      key: spec.key,
      ...(spec.label ? { label: spec.label } : {}),
      ...(entry ? { entry } : {}),
      ...(children.length > 0 ? { children } : {}),
    };
  };

  const tree = specs.map(buildNode).filter((node): node is RfcCatalogTreeNode => node !== null);
  const unplaced = entries.filter((entry) => !placed.has(entry.id));
  if (unplaced.length > 0) {
    const fallbackKey = options?.fallbackGroupKey ?? "other";
    const fallbackLabel = options?.fallbackGroupLabel ?? "Other";
    const target = tree.find((node) => node.key === fallbackKey);
    const extraNodes: RfcCatalogTreeNode[] = unplaced.map((entry) => {
      const editionChildren: RfcCatalogTreeNode[] = (entry.openEditions ?? []).map((editionPr) => ({
        key: `${entry.id}:pr-${editionPr.number}`,
        editionPr,
      }));
      return {
        key: entry.id,
        entry,
        ...(editionChildren.length > 0 ? { children: editionChildren } : {}),
      };
    });
    if (target) {
      target.children = [...(target.children ?? []), ...extraNodes];
    } else {
      tree.push({ key: fallbackKey, label: fallbackLabel, children: extraNodes });
    }
  }
  return tree;
}

/** Convert a locale-agnostic `RfcCatalogTreeNode[]` into `@artspec/ui-react`'s `RfcTreeNode[]` for rendering. */
export function toRfcIndexTree(
  nodes: readonly RfcCatalogTreeNode[],
  locale: string,
  options?: { basePath?: string; prefix?: string },
): RfcTreeNode[] {
  const base = normalizeBasePath(options?.basePath);
  return nodes.map((node) => {
    const entry = node.entry;
    const doc = entry ? rfcDocForLocale(entry, locale) : undefined;
    const isMergedDoc = Boolean(entry && entry.status === "merged" && doc);
    return {
      key: node.key,
      ...(node.label ? { label: node.label } : {}),
      ...(node.editionPr ? { editionPr: node.editionPr } : {}),
      ...(entry
        ? {
            entry: {
              id: entry.id,
              number: entry.number,
              title: rfcEntryShortTitle(entry, locale, options?.prefix),
              href: isMergedDoc ? `${base}/${entry.id}` : (entry.prHref ?? ""),
              external: !isMergedDoc,
              status: entry.status,
              ...(entry.prNumber !== undefined ? { prNumber: entry.prNumber } : {}),
              ...(entry.prHref ? { prHref: entry.prHref } : {}),
              prs: [],
              openEditions: entry.openEditions ?? [],
            },
          }
        : {}),
      ...(node.children?.length
        ? { children: toRfcIndexTree(node.children, locale, options) }
        : {}),
    };
  });
}

/** Render an `RfcCatalogTreeNode[]` as a nested Markdown bullet list (for copy-as-Markdown / search indexing). */
export function formatRfcTreeMarkdown(
  nodes: readonly RfcCatalogTreeNode[],
  locale: string,
  options?: { basePath?: string; prefix?: string },
  depth = 0,
): string[] {
  const base = normalizeBasePath(options?.basePath);
  const indent = "  ".repeat(depth);
  const lines: string[] = [];
  for (const node of nodes) {
    if (node.editionPr) {
      const pr = node.editionPr;
      const safeTitle = pr.title.replace(/([[\]])/g, "\\$1");
      lines.push(`${indent}- [#${pr.number} ${safeTitle}](${pr.url})`);
    } else if (!node.entry) {
      lines.push(`${indent}- **${node.label}**`);
    } else {
      const entry = node.entry;
      const doc = rfcDocForLocale(entry, locale);
      const shortTitle = rfcEntryShortTitle(entry, locale, options?.prefix);
      const rfcLink =
        entry.status === "merged" && doc
          ? `[${entry.number}](${base}/${entry.id})`
          : entry.prHref
            ? `[${entry.number}](${entry.prHref})`
            : entry.number;
      const prBadge =
        entry.prNumber && entry.prHref ? ` ([#${entry.prNumber}](${entry.prHref}))` : "";
      lines.push(`${indent}- ${rfcLink} ${shortTitle}${prBadge}`);
    }
    if (node.children?.length) {
      lines.push(...formatRfcTreeMarkdown(node.children, locale, options, depth + 1));
    }
  }
  return lines;
}

function defaultStorage(): Storage | null {
  try {
    return typeof globalThis !== "undefined" && "localStorage" in globalThis
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

/** Read the persisted set of collapsed RFC tree node keys from storage. */
export function readRfcTreeCollapsed(
  storageKey: string,
  validKeys: ReadonlySet<string>,
  storage: Pick<Storage, "getItem"> | null | undefined = defaultStorage(),
): Set<string> {
  try {
    const raw = storage?.getItem(storageKey);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((item): item is string => typeof item === "string" && validKeys.has(item)),
    );
  } catch {
    return new Set();
  }
}

/** Persist the set of collapsed RFC tree node keys to storage. */
export function writeRfcTreeCollapsed(
  storageKey: string,
  collapsed: Iterable<string>,
  storage: Pick<Storage, "setItem"> | null | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(storageKey, JSON.stringify([...collapsed]));
  } catch {
    // Ignore storage access errors.
  }
}
