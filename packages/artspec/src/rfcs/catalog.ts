/**
 * Browser-safe RFC catalog, taxonomy tree, locale helpers, pagination, and collapsed-state storage.
 * Zero `node:*` dependencies so React / Vite / Astro clients can import directly from `artspec/browser`.
 */
import { compareSemver, isMajorRfcVersion } from "../semver.js";
import {
  extractRfcCategory,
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
  /** Optional taxonomy group or parent RFC declared via `- Category:` / `- Parent:` header bullet. */
  category?: string;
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
    const category =
      extractRfcCategory(en?.raw) ?? extractRfcCategory(zh?.raw) ?? resolved?.main?.ref.category;
    entriesById.set(id, {
      id,
      number: id.match(numberRe)?.[0] ?? id,
      title: en?.title ?? zh!.title,
      titleZh: zh?.title,
      status,
      ...(category ? { category } : {}),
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
    const category =
      ref.category ?? extractRfcCategory(ref.raw) ?? extractRfcCategory(ref.rawZh);
    entriesById.set(id, {
      id,
      number: ref.number || (id.match(numberRe)?.[0] ?? id),
      title: ref.title,
      ...(ref.titleZh ? { titleZh: ref.titleZh } : {}),
      status: pr.status,
      ...(category ? { category } : {}),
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

/** An RFC's title without its leading `<PREFIX>-NNNN` prefix, inline code backticks, or `: subtitle`. */
export function shortRfcTitle(title: string, prefix?: string): string {
  const prefixRe = prefix
    ? new RegExp(`^${escapeRegExp(prefix)}-\\d+\\s*[:：—–-]?\\s*`)
    : /^[A-Z][A-Z0-9_-]*-\d+\s*[:：—–-]?\s*/;
  const withoutNumber = title.replace(prefixRe, "").trim();
  const withoutSubtitle = withoutNumber.replace(/\s*[:：]\s*.+$/, "").trim();
  return (withoutSubtitle || withoutNumber || title).replace(/`([^`]+)`/g, "$1");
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

export type RfcStatusFilter = "all" | "merged" | "open";

export interface RfcStatusCounts {
  all: number;
  merged: number;
  open: number;
  draft: number;
}

function normalizeTaxonomyToken(value: string): string {
  return value
    .trim()
    .replace(/^`([^`]+)`$/, "$1")
    .replace(/^\[([^\]]+)\]\([^)]+\)$/, "$1")
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

interface TaxonomyIndex {
  explicitRfcIds: Set<string>;
  /** Maps normalized key, label, slash path, rfcId, or rfcNumber -> canonical spec key. */
  targetKeyByToken: Map<string, string>;
  /** Maps canonical spec key -> ancestor chain of specs from root down to that key. */
  specPathByKey: Map<string, RfcTreeSpec[]>;
  /** Declared sibling order index of every spec key within its parent list. */
  specOrderByKey: Map<string, number>;
  groupPaths: string[];
}

function indexTaxonomySpecs(specs: readonly RfcTreeSpec[]): TaxonomyIndex {
  const explicitRfcIds = new Set<string>();
  const targetKeyByToken = new Map<string, string>();
  const specPathByKey = new Map<string, RfcTreeSpec[]>();
  const specOrderByKey = new Map<string, number>();
  const groupPaths: string[] = [];

  const register = (token: string, key: string) => {
    const norm = normalizeTaxonomyToken(token);
    if (norm && !targetKeyByToken.has(norm)) targetKeyByToken.set(norm, key);
  };

  const visit = (
    list: readonly RfcTreeSpec[],
    ancestors: RfcTreeSpec[],
    labelPath: string[],
    keyPath: string[],
  ) => {
    list.forEach((spec, orderIdx) => {
      const chain = [...ancestors, spec];
      specPathByKey.set(spec.key, chain);
      specOrderByKey.set(spec.key, orderIdx);
      const nextKeyPath = [...keyPath, spec.key];
      const nextLabelPath = spec.label ? [...labelPath, spec.label] : labelPath;

      register(spec.key, spec.key);
      register(nextKeyPath.join("/"), spec.key);
      if (spec.label) {
        register(spec.label, spec.key);
        register(nextLabelPath.join("/"), spec.key);
        if (!spec.rfcId) {
          groupPaths.push(nextLabelPath.join(" / "));
        }
      }
      if (spec.rfcId) {
        explicitRfcIds.add(spec.rfcId);
        register(spec.rfcId, spec.key);
        const numMatch = /^([A-Z][A-Z0-9_-]*-\d+)/.exec(spec.rfcId);
        if (numMatch?.[1]) register(numMatch[1], spec.key);
      }
      if (spec.children?.length) {
        visit(spec.children, chain, nextLabelPath, nextKeyPath);
      }
    });
  };

  visit(specs, [], [], []);
  return { explicitRfcIds, targetKeyByToken, specPathByKey, specOrderByKey, groupPaths };
}

/** Return the human-readable group paths defined in a taxonomy specification (for validation messages). */
export function listTaxonomyGroupPaths(specs: readonly RfcTreeSpec[]): string[] {
  return indexTaxonomySpecs(specs).groupPaths;
}

/**
 * Resolve an RFC's `- Category:` / `- Parent:` value to a target node key in `specs`
 * (or to another RFC id in `extraRfcIds`). Returns `null` when unresolved.
 */
export function resolveTaxonomyCategory(
  category: string | undefined,
  specs: readonly RfcTreeSpec[],
  extraRfcIds?: ReadonlySet<string>,
): string | null {
  if (!category?.trim()) return null;
  const idx = indexTaxonomySpecs(specs);
  const norm = normalizeTaxonomyToken(category);
  const direct = idx.targetKeyByToken.get(norm);
  if (direct) return direct;

  // Allow referencing a parent RFC prefix (e.g. "PRFC-0003 Plugin" or "[PRFC-0003](./PRFC-0003-plugin.md)").
  const numMatch = /\b([A-Z][A-Z0-9_-]*-\d+)\b/i.exec(category);
  if (numMatch?.[1]) {
    const byNum = idx.targetKeyByToken.get(numMatch[1].toLowerCase());
    if (byNum) return byNum;
    if (extraRfcIds) {
      const targetNum = numMatch[1].toUpperCase();
      for (const id of extraRfcIds) {
        if (id.toUpperCase() === targetNum || id.toUpperCase().startsWith(`${targetNum}-`)) {
          return id;
        }
      }
    }
  }
  if (extraRfcIds) {
    for (const id of extraRfcIds) {
      if (id.toLowerCase() === norm) return id;
    }
  }
  return null;
}

/** Return RFC entries that are neither explicitly placed in `specs` nor resolved via `- Category:`. */
export function findUncategorizedRfcs(
  entries: readonly RfcEntry[],
  specs: readonly RfcTreeSpec[],
  fallbackCategories?: Readonly<Record<string, string>>,
  options?: { allowDynamicGroups?: boolean },
): RfcEntry[] {
  const idx = indexTaxonomySpecs(specs);
  const allIds = new Set(entries.map((e) => e.id));
  return entries.filter((entry) => {
    if (idx.explicitRfcIds.has(entry.id)) return false;
    const category =
      entry.category ?? fallbackCategories?.[entry.id] ?? fallbackCategories?.[entry.number];
    if (!category?.trim()) return true;
    const target = resolveTaxonomyCategory(category, specs, allIds);
    if (target && target !== entry.id) return false;
    if (options?.allowDynamicGroups && !/\b[A-Z][A-Z0-9_-]*-\d+\b/i.test(category)) {
      return false;
    }
    return true;
  });
}

function makeEntryTreeNode(entry: RfcEntry): RfcCatalogTreeNode {
  const editionChildren: RfcCatalogTreeNode[] = (entry.openEditions ?? []).map((editionPr) => ({
    key: `${entry.id}:pr-${editionPr.number}`,
    editionPr,
  }));
  return {
    key: entry.id,
    entry,
    ...(editionChildren.length > 0 ? { children: editionChildren } : {}),
  };
}

/**
 * Build a hierarchical RFC tree from a declarative `RfcTreeSpec[]`.
 * Entries not listed explicitly in `specs` are placed using their `- Category:` / `- Parent:` header
 * when resolvable; remaining unplaced entries either throw (when `disallowUncategorized` is true)
 * or fall into the configured fallback group.
 */
export function buildRfcTreeFromSpec(
  entries: readonly RfcEntry[],
  specs: readonly RfcTreeSpec[],
  options?: {
    fallbackGroupKey?: string;
    fallbackGroupLabel?: string;
    disallowUncategorized?: boolean;
    /** Optional fallback category map (`rfcId` or `rfcNumber` -> group path or parent RFC) for legacy PRs without `- Category:`. */
    fallbackCategories?: Readonly<Record<string, string>>;
    /** When true, free-form `- Category: Group / Subgroup` paths not pre-declared in `specs` create group nodes dynamically. */
    allowDynamicGroups?: boolean;
  },
): RfcCatalogTreeNode[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const allIds = new Set(entries.map((entry) => entry.id));
  const placed = new Set<string>();
  const nodeByKey = new Map<string, RfcCatalogTreeNode>();
  const idx = indexTaxonomySpecs(specs);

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
    const built: RfcCatalogTreeNode = {
      key: spec.key,
      ...(spec.label ? { label: spec.label } : {}),
      ...(entry ? { entry } : {}),
      ...(children.length > 0 ? { children } : {}),
    };
    nodeByKey.set(built.key, built);
    return built;
  };

  const tree = specs.map(buildNode).filter((node): node is RfcCatalogTreeNode => node !== null);

  const insertInSpecOrder = (list: RfcCatalogTreeNode[], node: RfcCatalogTreeNode): void => {
    const order = idx.specOrderByKey.get(node.key);
    if (order === undefined) {
      list.push(node);
      return;
    }
    const insertAt = list.findIndex((existing) => {
      const existingOrder = idx.specOrderByKey.get(existing.key);
      return existingOrder !== undefined && existingOrder > order;
    });
    if (insertAt === -1) list.push(node);
    else list.splice(insertAt, 0, node);
  };

  const ensureSpecNode = (targetKey: string): RfcCatalogTreeNode | null => {
    const existing = nodeByKey.get(targetKey);
    if (existing) return existing;
    const chain = idx.specPathByKey.get(targetKey);
    if (!chain || chain.length === 0) return null;
    // Cannot materialize an RFC-backed spec node whose RFC entry is missing from `entries`.
    if (chain.some((s) => s.rfcId && !nodeByKey.has(s.key))) return null;

    let parentList: RfcCatalogTreeNode[] = tree;
    let current: RfcCatalogTreeNode | null = null;
    for (const step of chain) {
      let node = nodeByKey.get(step.key);
      if (!node) {
        node = {
          key: step.key,
          ...(step.label ? { label: step.label } : {}),
          children: [],
        };
        nodeByKey.set(node.key, node);
        insertInSpecOrder(parentList, node);
      }
      if (!node.children) node.children = [];
      parentList = node.children;
      current = node;
    }
    return current;
  };

  const ensureDynamicGroupPath = (category: string): RfcCatalogTreeNode | null => {
    const parts = category
      .split("/")
      .map((s) => s.trim().replace(/^`([^`]+)`$/, "$1"))
      .filter(Boolean);
    if (parts.length === 0) return null;
    let parentList: RfcCatalogTreeNode[] = tree;
    let prefixPath = "";
    let current: RfcCatalogTreeNode | null = null;
    for (const part of parts) {
      const slug = part
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      const candidatePath = prefixPath ? `${prefixPath}/${part}` : part;
      const matchedSpecKey = idx.targetKeyByToken.get(normalizeTaxonomyToken(candidatePath));
      if (matchedSpecKey) {
        const specNode = ensureSpecNode(matchedSpecKey);
        if (specNode) {
          if (!specNode.children) specNode.children = [];
          parentList = specNode.children;
          current = specNode;
          prefixPath = candidatePath;
          continue;
        }
      }
      const key: string = prefixPath
        ? `${current?.key ?? ""}/${slug || part.toLowerCase()}`
        : slug || part.toLowerCase();
      let node: RfcCatalogTreeNode | undefined =
        nodeByKey.get(key) ??
        parentList.find((n) => !n.entry && n.label?.toLowerCase() === part.toLowerCase());
      if (!node) {
        node = { key, label: part, children: [] };
        nodeByKey.set(node.key, node);
        parentList.push(node);
      }
      if (!node.children) node.children = [];
      parentList = node.children;
      current = node;
      prefixPath = candidatePath;
    }
    return current;
  };

  // Place entries declaring `- Category:` / `- Parent:` (iterating so child-of-categorized-RFC works too).
  const fallbackCats = options?.fallbackCategories;
  const allowDynamicGroups = Boolean(options?.allowDynamicGroups);
  let progress = true;
  while (progress) {
    progress = false;
    for (const entry of entries) {
      if (placed.has(entry.id)) continue;
      const category =
        entry.category ?? fallbackCats?.[entry.id] ?? fallbackCats?.[entry.number];
      if (!category) continue;
      const targetKey = resolveTaxonomyCategory(category, specs, allIds);
      let targetNode: RfcCatalogTreeNode | null = null;
      if (targetKey && targetKey !== entry.id) {
        targetNode = ensureSpecNode(targetKey);
      } else if (
        allowDynamicGroups &&
        !/\b[A-Z][A-Z0-9_-]*-\d+\b/i.test(category)
      ) {
        targetNode = ensureDynamicGroupPath(category);
      }
      if (!targetNode) continue;
      const built = makeEntryTreeNode(entry);
      targetNode.children = [...(targetNode.children ?? []), built];
      nodeByKey.set(built.key, built);
      placed.add(entry.id);
      progress = true;
    }
  }

  const unplaced = entries.filter((entry) => !placed.has(entry.id));
  if (unplaced.length > 0) {
    if (options?.disallowUncategorized) {
      const ids = unplaced.map((e) => e.id).join(", ");
      throw new Error(`Uncategorized RFC(s) are not allowed: ${ids}`);
    }
    const fallbackKey = options?.fallbackGroupKey ?? "other";
    const fallbackLabel = options?.fallbackGroupLabel ?? "Other";
    const target = tree.find((node) => node.key === fallbackKey);
    const extraNodes: RfcCatalogTreeNode[] = unplaced.map(makeEntryTreeNode);
    if (target) {
      target.children = [...(target.children ?? []), ...extraNodes];
    } else {
      tree.push({ key: fallbackKey, label: fallbackLabel, children: extraNodes });
    }
  }
  return tree;
}

/** Count entries by lifecycle status across an `RfcTreeNode[]`. */
export function countRfcTreeStatuses(nodes: readonly RfcTreeNode[]): RfcStatusCounts {
  const counts: RfcStatusCounts = { all: 0, merged: 0, open: 0, draft: 0 };
  const visit = (list: readonly RfcTreeNode[]) => {
    for (const node of list) {
      if (node.entry) {
        counts.all += 1;
        if (node.entry.status === "merged") counts.merged += 1;
        else if (node.entry.status === "open") counts.open += 1;
        else if (node.entry.status === "draft") counts.draft += 1;
      }
      if (node.children?.length) visit(node.children);
    }
  };
  visit(nodes);
  return counts;
}

/**
 * Filter an `RfcTreeNode[]` by lifecycle status (`"all"`, `"merged"`, or `"open"` for open+draft).
 * Empty groups are pruned, and matching child RFCs whose parent RFC was filtered out are promoted
 * cleanly to the nearest kept ancestor group so no open/draft proposal disappears.
 */
export function filterRfcTreeByStatus(
  nodes: readonly RfcTreeNode[],
  filter: RfcStatusFilter,
): RfcTreeNode[] {
  if (filter === "all") return [...nodes];
  const matches = (status: RfcStatus): boolean =>
    filter === "merged" ? status === "merged" : status === "open" || status === "draft";

  const visit = (list: readonly RfcTreeNode[]): RfcTreeNode[] => {
    const out: RfcTreeNode[] = [];
    for (const node of list) {
      if (node.editionPr) {
        out.push(node);
        continue;
      }
      const rawChildren = node.children ?? [];
      if (!node.entry) {
        const keptChildren = visit(rawChildren);
        if (keptChildren.length > 0) {
          out.push({ ...node, children: keptChildren });
        }
        continue;
      }

      const rfcChildren = rawChildren.filter((c) => !c.editionPr);
      const editionChildren = rawChildren.filter((c) => Boolean(c.editionPr));
      const keptRfcChildren = visit(rfcChildren);

      if (matches(node.entry.status)) {
        const nextChildren = [...editionChildren, ...keptRfcChildren];
        out.push({
          ...node,
          ...(nextChildren.length > 0 ? { children: nextChildren } : { children: undefined }),
        });
      } else if (keptRfcChildren.length > 0) {
        // Promote matching descendant RFCs to the nearest kept ancestor group.
        out.push(...keptRfcChildren);
      }
    }
    return out;
  };

  return visit(nodes);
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
