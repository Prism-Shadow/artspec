import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import type { ArtspecConfig } from "../config.js";
import { DEFAULT_CONFIG, parseRepoSlug } from "../config.js";
import { buildRfcPathRegex, rfcLabelsFor } from "./labels.js";
import {
  extractH1Title,
  extractRfcCategory,
  rfcDocVersion,
  type RfcPrDocRef,
  type RfcPrRecord,
  type RfcStatus,
} from "./meta.js";

export const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface RfcPrStatusCache {
  updatedAt: string;
  prs: RfcPrRecord[];
}

export type GraphqlRunner = (query: string) => Record<string, unknown>;

export function normalizePrStatus(state: string, isDraft: boolean): RfcStatus {
  if (state === "MERGED") return "merged";
  if (state === "CLOSED") return "closed";
  return isDraft ? "draft" : "open";
}

const GRAPHQL_MAX_ATTEMPTS = 3;

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function isTransientGithubError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.message} ${String((err as { stderr?: unknown }).stderr ?? "")}` : String(err);
  return /\b(?:502|503|504)\b|Bad Gateway|Service Unavailable|Gateway Timeout|ECONNRESET|ETIMEDOUT|timeout/i.test(
    msg,
  );
}

export function runGithubGraphql(query: string): Record<string, unknown> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= GRAPHQL_MAX_ATTEMPTS; attempt += 1) {
    try {
      const out = execFileSync("gh", ["api", "graphql", "-f", `query=${query}`], {
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const parsed = JSON.parse(out) as {
        data?: Record<string, unknown>;
        errors?: { message: string }[];
      };
      if (parsed.errors?.length) {
        throw new Error(parsed.errors.map((e) => e.message).join("; "));
      }
      return parsed.data ?? {};
    } catch (err) {
      lastError = err;
      if (attempt < GRAPHQL_MAX_ATTEMPTS && isTransientGithubError(err)) {
        sleepSync(attempt * 1000);
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

const PR_FIELDS = `
  number
  title
  url
  state
  isDraft
  baseRefName
  headRefOid
  createdAt
  mergedAt
  closedAt
  files(first: 100) {
    nodes {
      path
    }
  }
`;

interface RawPrNode {
  number?: number;
  title?: string;
  url?: string;
  state?: string;
  isDraft?: boolean;
  baseRefName?: string;
  headRefOid?: string;
  createdAt?: string | null;
  mergedAt?: string | null;
  closedAt?: string | null;
  files?: { nodes?: { path?: string }[] };
}

const BLOB_BATCH_SIZE = 40;
const OPEN_PR_SCAN_PAGE_SIZE = 20;
const OPEN_PR_SCAN_MAX_PAGES = 45;

function fetchBlobMetadata(
  owner: string,
  name: string,
  items: { key: string; oid: string; path: string }[],
  changesHeadings: readonly string[],
  graphql: GraphqlRunner,
): Map<string, { title?: string; version?: string; category?: string; raw?: string }> {
  const result = new Map<
    string,
    { title?: string; version?: string; category?: string; raw?: string }
  >();
  if (items.length === 0) return result;

  for (let start = 0; start < items.length; start += BLOB_BATCH_SIZE) {
    const batch = items.slice(start, start + BLOB_BATCH_SIZE);
    const aliases = batch
      .map(
        (item, idx) =>
          `b_${idx}: object(expression: ${JSON.stringify(`${item.oid}:${item.path}`)}) { ... on Blob { text } }`,
      )
      .join("\n    ");
    const query = `{
  repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) {
    ${aliases}
  }
}`;
    const data = graphql(query);
    const repo = (data.repository ?? {}) as Record<string, { text?: string } | undefined>;
    batch.forEach((item, idx) => {
      const text = repo[`b_${idx}`]?.text;
      const h1 = extractH1Title(text);
      const version = text ? rfcDocVersion(text, changesHeadings) : undefined;
      const category = extractRfcCategory(text);
      if (h1 || version || category || text) {
        result.set(item.key, {
          title: h1,
          version,
          ...(category ? { category } : {}),
          ...(text ? { raw: text } : {}),
        });
      }
    });
  }
  return result;
}

export function hydratePrRecords(
  nodes: readonly RawPrNode[],
  cachedByNumber: ReadonlyMap<number, RfcPrRecord>,
  config: ArtspecConfig = DEFAULT_CONFIG,
  graphql: GraphqlRunner = runGithubGraphql,
): RfcPrRecord[] {
  const slug = parseRepoSlug(config.repo);
  if (!slug) return [];

  const pathRe = buildRfcPathRegex(config.rfcs, config.languages);
  const dirPrefix = `${config.rfcs.dir.replace(/^\/+|\/+$/g, "")}/`;
  const prefixRe = new RegExp(`^${config.rfcs.prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-\\d+`);
  const changesHeadings = [
    ...new Set(Object.values(config.rfcs.headings).map((h) => h.changes)),
  ];

  const blobRequests: { key: string; oid: string; path: string }[] = [];
  const pending: (Omit<RfcPrRecord, "rfcs"> & { rfcs?: RfcPrDocRef[]; ids?: string[] })[] = [];

  for (const node of nodes) {
    if (!node || typeof node.number !== "number") continue;
    const status = normalizePrStatus(node.state ?? "OPEN", Boolean(node.isDraft));
    const cached = cachedByNumber.get(node.number);
    const rfcPaths = (node.files?.nodes ?? [])
      .map((f) => f.path ?? "")
      .filter((p) => pathRe.test(p));

    const base: Omit<RfcPrRecord, "rfcs"> = {
      number: node.number,
      title: node.title ?? "",
      url: node.url ?? "",
      status,
      baseRefName: node.baseRefName ?? "main",
      headRefOid: node.headRefOid ?? "",
      createdAt: node.createdAt ?? cached?.createdAt ?? null,
      mergedAt: node.mergedAt ?? null,
      closedAt: node.closedAt ?? null,
    };

    if (
      cached &&
      cached.headRefOid === base.headRefOid &&
      Array.isArray(cached.rfcs) &&
      (rfcPaths.length === 0 ||
        (cached.rfcs.length > 0 && cached.rfcs.every((r) => typeof r.version === "string")))
    ) {
      pending.push({
        ...base,
        rfcs: cached.rfcs.map((r) => ({ ...r, ...config.rfcs.titleOverrides[r.id] })),
      });
      continue;
    }

    const ids = [
      ...new Set(
        rfcPaths.map((p) =>
          p
            .slice(dirPrefix.length)
            .replace(/\.[a-z]{2}\.md$|\.md$/, ""),
        ),
      ),
    ].sort();

    for (const id of ids) {
      const enPath = `${dirPrefix}${id}.md`;
      const zhPath = `${dirPrefix}${id}.zh.md`;
      if (rfcPaths.includes(enPath)) {
        blobRequests.push({ key: `${node.number}:${id}:en`, oid: base.headRefOid, path: enPath });
      }
      if (rfcPaths.includes(zhPath)) {
        blobRequests.push({ key: `${node.number}:${id}:zh`, oid: base.headRefOid, path: zhPath });
      }
    }
    pending.push({ ...base, ids });
  }

  const metaByKey = fetchBlobMetadata(slug.owner, slug.name, blobRequests, changesHeadings, graphql);

  return pending
    .map((item): RfcPrRecord => {
      if (item.rfcs) return item as RfcPrRecord;
      const { ids, ...record } = item;
      const rfcs: RfcPrDocRef[] = (ids ?? []).map((id) => {
        const number = id.match(prefixRe)?.[0] ?? id;
        const override = config.rfcs.titleOverrides[id];
        const enMeta = metaByKey.get(`${item.number}:${id}:en`);
        const zhMeta = metaByKey.get(`${item.number}:${id}:zh`);
        const title =
          override?.title ?? enMeta?.title ?? `${number} ${id.replace(new RegExp(`^${number}-`), "")}`;
        const titleZh = override?.titleZh ?? zhMeta?.title;
        const version = enMeta?.version ?? zhMeta?.version;
        const category = enMeta?.category ?? zhMeta?.category;
        const isOpenOrDraft = record.status === "open" || record.status === "draft";
        return {
          id,
          number,
          title,
          ...(titleZh ? { titleZh } : {}),
          ...(version ? { version } : {}),
          ...(category ? { category } : {}),
          ...(isOpenOrDraft && enMeta?.raw ? { raw: enMeta.raw } : {}),
          ...(isOpenOrDraft && zhMeta?.raw ? { rawZh: zhMeta.raw } : {}),
        };
      });
      return { ...record, rfcs };
    })
    .sort((a, b) => a.number - b.number);
}

interface PrConnection {
  pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
  nodes?: RawPrNode[];
}

function prTouchesRfc(node: RawPrNode | undefined, pathRe: RegExp): boolean {
  return (node?.files?.nodes ?? []).some((f) => typeof f.path === "string" && pathRe.test(f.path));
}

function scanOpenRfcPrNodes(
  slug: { owner: string; name: string },
  pathRe: RegExp,
  graphql: GraphqlRunner,
  firstPage?: PrConnection,
): RawPrNode[] {
  const matched: RawPrNode[] = [];
  const collect = (nodes: readonly RawPrNode[] | undefined) => {
    for (const node of nodes ?? []) {
      if (node?.number && prTouchesRfc(node, pathRe)) {
        matched.push(node);
      }
    }
  };

  let cursor: string | null = null;
  let startPage = 0;
  if (firstPage) {
    collect(firstPage.nodes);
    if (!firstPage.pageInfo?.hasNextPage || !firstPage.pageInfo.endCursor) {
      return matched;
    }
    cursor = firstPage.pageInfo.endCursor;
    startPage = 1;
  }

  for (let page = startPage; page < OPEN_PR_SCAN_MAX_PAGES; page += 1) {
    const after = cursor ? `, after: ${JSON.stringify(cursor)}` : "";
    const query = `{
  repository(owner: ${JSON.stringify(slug.owner)}, name: ${JSON.stringify(slug.name)}) {
    pullRequests(states: [OPEN], first: ${OPEN_PR_SCAN_PAGE_SIZE}, orderBy: {field: UPDATED_AT, direction: DESC}${after}) {
      pageInfo { hasNextPage endCursor }
      nodes { ${PR_FIELDS} }
    }
  }
}`;
    const data = graphql(query);
    const conn = (data.repository as { pullRequests?: PrConnection } | undefined)?.pullRequests;
    collect(conn?.nodes);
    if (!conn?.pageInfo?.hasNextPage || !conn.pageInfo.endCursor) break;
    cursor = conn.pageInfo.endCursor;
  }
  return matched;
}

export function refreshRfcPrStatusCache({
  config = DEFAULT_CONFIG,
  cache = null,
  now = Date.now(),
  force = false,
  seedAll = false,
  graphql = runGithubGraphql,
}: {
  config?: ArtspecConfig;
  cache?: RfcPrStatusCache | null;
  now?: number;
  force?: boolean;
  seedAll?: boolean;
  graphql?: GraphqlRunner;
} = {}): { cache: RfcPrStatusCache; fetched: boolean } {
  const hasCache = Boolean(cache && Array.isArray(cache.prs) && cache.prs.length > 0);
  if (hasCache && !force && !seedAll && cache?.updatedAt) {
    const age = now - Date.parse(cache.updatedAt);
    if (Number.isFinite(age) && age >= 0 && age < MAX_AGE_MS) {
      return { cache, fetched: false };
    }
  }

  const slug = parseRepoSlug(config.repo);
  if (!slug) {
    return { cache: cache ?? { updatedAt: new Date(now).toISOString(), prs: [] }, fetched: false };
  }

  const existingPrs = hasCache ? cache!.prs : [];
  const cachedByNumber = new Map(existingPrs.map((p) => [p.number, p]));
  const rfcLabels = [
    ...new Set([config.rfcs.label, config.rfcs.revisionLabel].filter(Boolean)),
  ];
  const labelsArg = rfcLabels.map((l) => JSON.stringify(l)).join(", ");
  const pathRe = buildRfcPathRegex(config.rfcs, config.languages);

  if (!hasCache || seedAll) {
    const byNumber = new Map<number, RawPrNode>();
    let cursor: string | null = null;
    for (let page = 0; page < 50; page += 1) {
      const after = cursor ? `, after: ${JSON.stringify(cursor)}` : "";
      const query = `{
  repository(owner: ${JSON.stringify(slug.owner)}, name: ${JSON.stringify(slug.name)}) {
    pullRequests(states: [OPEN, MERGED, CLOSED], labels: [${labelsArg}], first: 50, orderBy: {field: CREATED_AT, direction: ASC}${after}) {
      pageInfo { hasNextPage endCursor }
      nodes { ${PR_FIELDS} }
    }
  }
}`;
      const data = graphql(query);
      const conn = (data.repository as { pullRequests?: PrConnection } | undefined)?.pullRequests;
      for (const node of conn?.nodes ?? []) {
        if (node?.number) byNumber.set(node.number, node);
      }
      if (!conn?.pageInfo?.hasNextPage) break;
      cursor = conn.pageInfo.endCursor ?? null;
    }
    // Also discover open/draft PRs touching RFC files even when the RFC label has not been applied.
    try {
      for (const node of scanOpenRfcPrNodes(slug, pathRe, graphql)) {
        if (node.number && !byNumber.has(node.number)) {
          byNumber.set(node.number, node);
        }
      }
    } catch {
      // Keep labeled PR results if the supplementary open-PR scan fails (e.g. partial mocks or transient API limits).
    }
    const prs = hydratePrRecords([...byNumber.values()], cachedByNumber, config, graphql);
    return { cache: { updatedAt: new Date(now).toISOString(), prs }, fetched: true };
  }

  const immutableMerged = existingPrs.filter(
    (p) => p.status === "merged" && typeof p.createdAt === "string",
  );
  const immutableNumbers = new Set(immutableMerged.map((p) => p.number));
  const previouslyOpen = existingPrs.filter(
    (p) => (p.status === "open" || p.status === "draft") && !immutableNumbers.has(p.number),
  );
  const previousClosed = existingPrs.filter(
    (p) => p.status === "closed" && !immutableNumbers.has(p.number),
  );

  const trackedAliases = previouslyOpen
    .map((p) => `pr_${p.number}: pullRequest(number: ${p.number}) { ${PR_FIELDS} }`)
    .join("\n    ");

  const query = `{
  repository(owner: ${JSON.stringify(slug.owner)}, name: ${JSON.stringify(slug.name)}) {
    openPrs: pullRequests(states: [OPEN], labels: [${labelsArg}], first: 50, orderBy: {field: UPDATED_AT, direction: DESC}) {
      nodes { ${PR_FIELDS} }
    }
    mergedPrs: pullRequests(states: [MERGED], labels: [${labelsArg}], first: 50, orderBy: {field: UPDATED_AT, direction: DESC}) {
      nodes { ${PR_FIELDS} }
    }
    allOpenPrs: pullRequests(states: [OPEN], first: ${OPEN_PR_SCAN_PAGE_SIZE}, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes { ${PR_FIELDS} }
    }
    ${trackedAliases}
  }
}`;

  const data = graphql(query);
  const repo = (data.repository ?? {}) as Record<string, unknown>;
  const byNumber = new Map<number, RawPrNode>();

  for (const node of ((repo.openPrs as PrConnection | undefined)?.nodes ?? [])) {
    if (node?.number && !immutableNumbers.has(node.number)) byNumber.set(node.number, node);
  }
  for (const node of ((repo.mergedPrs as PrConnection | undefined)?.nodes ?? [])) {
    if (node?.number && !immutableNumbers.has(node.number) && !byNumber.has(node.number)) {
      byNumber.set(node.number, node);
    }
  }
  for (const p of previouslyOpen) {
    const node = repo[`pr_${p.number}`] as RawPrNode | undefined;
    if (node?.number && !byNumber.has(node.number) && !immutableNumbers.has(node.number)) {
      byNumber.set(node.number, node);
    }
  }
  const firstOpenPage = repo.allOpenPrs as PrConnection | undefined;
  if (firstOpenPage) {
    try {
      for (const node of scanOpenRfcPrNodes(slug, pathRe, graphql, firstOpenPage)) {
        if (node.number && !immutableNumbers.has(node.number) && !byNumber.has(node.number)) {
          byNumber.set(node.number, node);
        }
      }
    } catch {
      // Keep primary incremental results if follow-up pagination fails.
    }
  }

  const refreshed = hydratePrRecords([...byNumber.values()], cachedByNumber, config, graphql);
  const refreshedNumbers = new Set(refreshed.map((r) => r.number));
  const keptClosed = previousClosed.filter((p) => !refreshedNumbers.has(p.number));

  const prs = [...immutableMerged, ...keptClosed, ...refreshed].sort((a, b) => a.number - b.number);
  return { cache: { updatedAt: new Date(now).toISOString(), prs }, fetched: true };
}

function readJsonIfExists(file: string): RfcPrStatusCache | null {
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as RfcPrStatusCache;
    return parsed && Array.isArray(parsed.prs) ? parsed : null;
  } catch {
    return null;
  }
}

export function loadRfcPrStatuses({
  config = DEFAULT_CONFIG,
  rootDir = process.cwd(),
  cacheFile,
  seedFile,
  now = Date.now(),
  force = false,
  offline = false,
  seedAll = false,
  graphql = runGithubGraphql,
}: {
  config?: ArtspecConfig;
  rootDir?: string;
  cacheFile?: string;
  seedFile?: string;
  now?: number;
  force?: boolean;
  offline?: boolean;
  seedAll?: boolean;
  graphql?: GraphqlRunner;
} = {}): RfcPrStatusCache {
  const resolvePath = (p: string) => (isAbsolute(p) ? p : join(rootDir, p));
  const rawSeed = seedFile ?? config.rfcs.seedFile;
  const resolvedSeed = rawSeed ? resolvePath(rawSeed) : null;
  const resolvedCache = resolvePath(cacheFile ?? config.rfcs.cacheFile);

  const seedNewer =
    resolvedSeed !== null &&
    existsSync(resolvedSeed) &&
    existsSync(resolvedCache) &&
    statSync(resolvedSeed).mtimeMs >= statSync(resolvedCache).mtimeMs;
  const cached = seedNewer
    ? ((resolvedSeed ? readJsonIfExists(resolvedSeed) : undefined) ?? readJsonIfExists(resolvedCache))
    : (readJsonIfExists(resolvedCache) ?? (resolvedSeed ? readJsonIfExists(resolvedSeed) : undefined));

  if (offline) {
    return (
      (resolvedSeed ? readJsonIfExists(resolvedSeed) : undefined) ??
      readJsonIfExists(resolvedCache) ?? {
        updatedAt: new Date(now).toISOString(),
        prs: [],
      }
    );
  }

  try {
    const { cache, fetched } = refreshRfcPrStatusCache({
      config,
      cache: cached,
      now,
      force,
      seedAll,
      graphql,
    });
    if (fetched || !existsSync(resolvedCache)) {
      mkdirSync(dirname(resolvedCache), { recursive: true });
      writeFileSync(resolvedCache, `${JSON.stringify(cache, null, 2)}\n`);
    }
    return cache;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(`[artspec] GitHub PR refresh failed (${reason}); falling back to cached snapshot`);
    return cached ?? { updatedAt: new Date(now).toISOString(), prs: [] };
  }
}

/**
 * Apply the mutually-exclusive RFC label (`config.rfcs.label` for new RFCs, `config.rfcs.revisionLabel`
 * for revisions to existing RFCs) via `gh api` and remove the conflicting label if present.
 */
export function labelPr({
  prNumber,
  config = DEFAULT_CONFIG,
  repoOverride,
  dryRun = false,
}: {
  prNumber: number | string;
  config?: ArtspecConfig;
  repoOverride?: string;
  dryRun?: boolean;
}): { wanted: string[]; added: string[]; removed: string[] } {
  const repo = repoOverride || config.repo || process.env.GITHUB_REPOSITORY || "";
  if (!repo) throw new Error("Missing repository slug (set `repo` in artspec.config.json or pass --repo)");

  const gh = (argv: string[]) =>
    execFileSync("gh", argv, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });

  const pr = JSON.parse(gh(["api", `repos/${repo}/pulls/${prNumber}`])) as {
    labels: { name: string }[];
  };
  const files = (
    JSON.parse(
      gh(["api", "--paginate", "--slurp", `repos/${repo}/pulls/${prNumber}/files?per_page=100`]),
    ) as { filename: string; status?: string }[][]
  ).flat();

  const have = new Set(pr.labels.map((l) => l.name));
  const wanted = rfcLabelsFor({ files, config: config.rfcs, languages: config.languages });
  const managed = [...new Set([config.rfcs.label, config.rfcs.revisionLabel].filter(Boolean))];
  const missing = wanted.filter((l) => !have.has(l));
  const obsolete = managed.filter((l) => have.has(l) && !wanted.includes(l));

  if (missing.length > 0 && !dryRun) {
    gh([
      "api",
      "-X",
      "POST",
      `repos/${repo}/issues/${prNumber}/labels`,
      ...missing.flatMap((label) => ["-f", `labels[]=${label}`]),
    ]);
  }
  if (obsolete.length > 0 && !dryRun) {
    for (const label of obsolete) {
      gh([
        "api",
        "-X",
        "DELETE",
        `repos/${repo}/issues/${prNumber}/labels/${encodeURIComponent(label)}`,
      ]);
    }
  }
  return { wanted, added: dryRun ? [] : missing, removed: dryRun ? [] : obsolete };
}
