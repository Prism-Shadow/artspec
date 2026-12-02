import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ArtspecConfig } from "../config.js";
import { DEFAULT_CONFIG, parseRepoSlug } from "../config.js";
import { buildPrimaryRfcPathRegex } from "./labels.js";
import { runGithubGraphql, type GraphqlRunner } from "./pr-status.js";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeFourDigit(num: string): string | null {
  const m = /(\d{1,4})$/.exec(num.trim());
  if (!m?.[1]) return null;
  const parsed = Number.parseInt(m[1], 10);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 9999) return null;
  return String(parsed).padStart(4, "0");
}

export interface LocalNewRfc {
  rfcNumber: string;
  rfcId: string;
  fileName: string;
}

export interface OpenRfcClaim extends LocalNewRfc {
  prNumber: number;
}

export interface RfcNumberOwner {
  kind: "landed" | "retired" | "pr";
  prNumber?: number;
  rfcId?: string;
}

export interface RfcNumberCollision {
  rfcNumber: string;
  rfcId: string;
  fileName: string;
  prNumber: number | null;
  winner: RfcNumberOwner;
  recommendedNumber: string;
  recommendedId: string;
}

export interface AllocateRfcPlan {
  prefix: string;
  /** Lowest unused 4-digit number (e.g. `"0012"`). */
  nextNumber: string;
  /** Full prefixed identifier for the next unused number (e.g. `"PRFC-0012"`). */
  nextPrefixed: string;
  /** Authoritative owner of every occupied 4-digit number after Pass 1. */
  owners: Map<string, RfcNumberOwner>;
  /** All collisions across open RFC PRs and any local draft RFCs. */
  collisions: RfcNumberCollision[];
  /** Collisions affecting the inspected PR (or local draft branch when no PR is open). */
  localCollisions: RfcNumberCollision[];
}

/** Extract primary-language RFC descriptors from a set/list of filenames inside the RFC directory. */
export function extractPrimaryRfcFiles(
  fileNames: Iterable<string>,
  prefix = DEFAULT_CONFIG.rfcs.prefix,
): LocalNewRfc[] {
  const re = new RegExp(`^(${escapeRe(prefix)}-(\\d{4})-[a-z0-9-]+)\\.md$`);
  const out: LocalNewRfc[] = [];
  for (const fileName of fileNames) {
    const m = re.exec(fileName);
    if (!m?.[1] || !m[2]) continue;
    out.push({ rfcNumber: m[2], rfcId: m[1], fileName });
  }
  return out.sort((a, b) => a.rfcNumber.localeCompare(b.rfcNumber) || a.fileName.localeCompare(b.fileName));
}

function nextUnusedNumber(occupied: ReadonlySet<string>): string {
  for (let n = 1; n <= 9999; n += 1) {
    const formatted = String(n).padStart(4, "0");
    if (!occupied.has(formatted)) return formatted;
  }
  throw new Error("Exhausted all 4-digit RFC numbers (0001-9999)");
}

/**
 * Deterministic 2-pass RFC number allocator & collision resolver:
 *
 * 1. Landed RFCs and configured `retiredNumbers` permanently occupy their numbers.
 * 2. Only **OPEN** `request-for-comments` PRs participate (CLOSED unmerged PRs are excluded).
 * 3. **Pass 1 (Winners):** Process OPEN PRs in ascending `prNumber` order. The first PR to claim an
 *    unoccupied number wins it; any later PR claiming the same number is recorded as a collision.
 * 4. **Pass 2 (Corrections):** Process colliding RFCs in ascending `prNumber` order and assign each
 *    the lowest unused 4-digit number without disturbing any non-colliding PR.
 * 5. **Brand-new RFC (no PR yet):** Returns `nextNumber` = lowest unused 4-digit number.
 */
export function planRfcNumberAllocation({
  prefix = DEFAULT_CONFIG.rfcs.prefix,
  landedFiles,
  openPrClaims = [],
  retiredNumbers = [],
  localNewRfcs,
  currentPrNumber = null,
}: {
  prefix?: string;
  landedFiles: ReadonlyMap<string, string> | Iterable<string>;
  openPrClaims?: readonly OpenRfcClaim[];
  retiredNumbers?: readonly string[];
  localNewRfcs?: readonly LocalNewRfc[];
  currentPrNumber?: number | null;
}): AllocateRfcPlan {
  const landedNames = new Set<string>(
    landedFiles instanceof Map ? landedFiles.keys() : (landedFiles as Iterable<string>),
  );
  const landedPrimary = extractPrimaryRfcFiles(landedNames, prefix);

  const owners = new Map<string, RfcNumberOwner>();
  for (const rfc of landedPrimary) {
    if (!owners.has(rfc.rfcNumber)) {
      owners.set(rfc.rfcNumber, { kind: "landed", rfcId: rfc.rfcId });
    }
  }
  for (const raw of retiredNumbers) {
    const normalized = normalizeFourDigit(raw);
    if (normalized && !owners.has(normalized)) {
      owners.set(normalized, { kind: "retired" });
    }
  }

  // Filter out any claims for files already landed on base, and substitute local branch files for currentPrNumber.
  const effectiveClaims: OpenRfcClaim[] = openPrClaims
    .filter((c) => !landedNames.has(c.fileName))
    .filter((c) => !(currentPrNumber != null && localNewRfcs && c.prNumber === currentPrNumber));

  if (currentPrNumber != null && localNewRfcs) {
    for (const local of localNewRfcs) {
      if (!landedNames.has(local.fileName)) {
        effectiveClaims.push({ ...local, prNumber: currentPrNumber });
      }
    }
  }

  effectiveClaims.sort(
    (a, b) =>
      a.prNumber - b.prNumber ||
      a.rfcNumber.localeCompare(b.rfcNumber) ||
      a.fileName.localeCompare(b.fileName),
  );

  // Pass 1: Claim winners in ascending PR number order.
  const pendingCollisions: { claim: OpenRfcClaim; winner: RfcNumberOwner }[] = [];
  for (const claim of effectiveClaims) {
    const existing = owners.get(claim.rfcNumber);
    if (!existing) {
      owners.set(claim.rfcNumber, {
        kind: "pr",
        prNumber: claim.prNumber,
        rfcId: claim.rfcId,
      });
    } else {
      pendingCollisions.push({ claim, winner: existing });
    }
  }

  // Check local draft RFCs when no open PR exists yet for this branch.
  if (currentPrNumber == null && localNewRfcs && localNewRfcs.length > 0) {
    const sortedLocal = [...localNewRfcs]
      .filter((l) => !landedNames.has(l.fileName))
      .sort((a, b) => a.rfcNumber.localeCompare(b.rfcNumber) || a.fileName.localeCompare(b.fileName));
    for (const local of sortedLocal) {
      const existing = owners.get(local.rfcNumber);
      if (!existing) {
        owners.set(local.rfcNumber, { kind: "pr", rfcId: local.rfcId });
      } else {
        pendingCollisions.push({
          claim: { ...local, prNumber: Number.POSITIVE_INFINITY },
          winner: existing,
        });
      }
    }
  }

  // Pass 2: Assign lowest unused numbers to colliding RFCs in ascending PR number order.
  const occupied = new Set(owners.keys());
  const prefixRe = new RegExp(`^${escapeRe(prefix)}-\\d{4}`);
  const collisions: RfcNumberCollision[] = [];
  for (const { claim, winner } of pendingCollisions) {
    const recommendedNumber = nextUnusedNumber(occupied);
    occupied.add(recommendedNumber);
    const recommendedId = claim.rfcId.replace(prefixRe, `${prefix}-${recommendedNumber}`);
    collisions.push({
      rfcNumber: claim.rfcNumber,
      rfcId: claim.rfcId,
      fileName: claim.fileName,
      prNumber: Number.isFinite(claim.prNumber) ? claim.prNumber : null,
      winner,
      recommendedNumber,
      recommendedId,
    });
  }

  const nextNumber = nextUnusedNumber(occupied);
  const localCollisions =
    currentPrNumber != null
      ? collisions.filter((c) => c.prNumber === currentPrNumber)
      : localNewRfcs && localNewRfcs.length > 0
        ? collisions.filter((c) => c.prNumber === null)
        : [];

  return {
    prefix,
    nextNumber,
    nextPrefixed: `${prefix}-${nextNumber}`,
    owners,
    collisions,
    localCollisions,
  };
}

export function formatRfcOwner(owner: RfcNumberOwner, prefix = DEFAULT_CONFIG.rfcs.prefix): string {
  if (owner.kind === "landed") return `landed RFC ${owner.rfcId ?? prefix}`;
  if (owner.kind === "retired") return "retired RFC number";
  if (owner.prNumber != null) return `open PR #${owner.prNumber} (smaller PR number wins)`;
  return `existing RFC ${owner.rfcId ?? prefix}`;
}

interface RawOpenPrNode {
  number?: number;
  files?: { nodes?: { path?: string; changeType?: string }[] };
}

interface RawOpenPrConnection {
  pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
  nodes?: RawOpenPrNode[];
}

/**
 * Query GitHub for all **OPEN** PRs labeled `config.rfcs.label` (`request-for-comments`) and return
 * the new RFC numbers they claim. CLOSED and MERGED PRs are strictly excluded.
 */
export function fetchOpenNewRfcClaims({
  config = DEFAULT_CONFIG,
  repoOverride,
  landedFileNames = new Set<string>(),
  graphql = runGithubGraphql,
}: {
  config?: ArtspecConfig;
  repoOverride?: string;
  landedFileNames?: ReadonlySet<string>;
  graphql?: GraphqlRunner;
} = {}): OpenRfcClaim[] {
  const repoSlug = repoOverride || config.repo || process.env.GITHUB_REPOSITORY || "";
  const slug = parseRepoSlug(repoSlug);
  if (!slug) {
    throw new Error("Missing repository slug (set `repo` in artspec.config.json or pass --repo)");
  }

  const primaryPathRe = buildPrimaryRfcPathRegex(config.rfcs);
  const dirPrefix = `${config.rfcs.dir.replace(/^\/+|\/+$/g, "")}/`;
  const claims: OpenRfcClaim[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < 20; page += 1) {
    const after = cursor ? `, after: ${JSON.stringify(cursor)}` : "";
    const query = `{
  repository(owner: ${JSON.stringify(slug.owner)}, name: ${JSON.stringify(slug.name)}) {
    pullRequests(states: [OPEN], labels: [${JSON.stringify(config.rfcs.label)}], first: 100, orderBy: {field: CREATED_AT, direction: ASC}${after}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        files(first: 100) {
          nodes { path changeType }
        }
      }
    }
  }
}`;
    const data = graphql(query);
    const conn = (data.repository as { pullRequests?: RawOpenPrConnection } | undefined)?.pullRequests;
    for (const pr of conn?.nodes ?? []) {
      if (typeof pr?.number !== "number") continue;
      for (const file of pr.files?.nodes ?? []) {
        const path = file?.path ?? "";
        const m = primaryPathRe.exec(path);
        if (!m?.[1] || !m[2]) continue;
        const fileName = path.slice(dirPrefix.length);
        // Revisions to already-landed files do not claim new RFC numbers.
        if (landedFileNames.has(fileName)) continue;
        if (file.changeType && file.changeType.toUpperCase() !== "ADDED") continue;
        claims.push({
          prNumber: pr.number,
          rfcNumber: m[2],
          rfcId: m[1],
          fileName,
        });
      }
    }
    if (!conn?.pageInfo?.hasNextPage) break;
    cursor = conn.pageInfo.endCursor ?? null;
  }

  return claims;
}

/** Detect the current git branch's OPEN PR number via `gh pr view`, returning `null` if none exists or PR is closed/merged. */
export function detectCurrentOpenPrNumber(cwd = process.cwd()): number | null {
  try {
    const out = execFileSync("gh", ["pr", "view", "--json", "number,state"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const parsed = JSON.parse(out) as { number?: number; state?: string };
    if (typeof parsed.number === "number" && parsed.state?.toUpperCase() === "OPEN") {
      return parsed.number;
    }
    return null;
  } catch {
    return null;
  }
}

export interface RenumberResult {
  oldId: string;
  newId: string;
  renamedFiles: { from: string; to: string }[];
  updatedTaxonomy: boolean;
}

/**
 * Rename a local new RFC (primary + all secondary language counterparts) from `oldNumber` to
 * `newNumber`, updating internal `<PREFIX>-NNNN` references and `<rfcs.dir>/taxonomy.json` if present.
 */
export function renumberLocalRfc({
  rootDir,
  dir = DEFAULT_CONFIG.rfcs.dir,
  prefix = DEFAULT_CONFIG.rfcs.prefix,
  languages = ["en", "zh"],
  rfcId,
  oldNumber,
  newNumber,
}: {
  rootDir: string;
  dir?: string;
  prefix?: string;
  languages?: readonly string[];
  rfcId: string;
  oldNumber: string;
  newNumber: string;
}): RenumberResult {
  const newId = rfcId.replace(new RegExp(`^${escapeRe(prefix)}-${escapeRe(oldNumber)}`), `${prefix}-${newNumber}`);
  const rfcDir = join(rootDir, dir);
  const suffixes = ["", ...languages.slice(1).map((lang) => `.${lang}`)];
  const renamedFiles: { from: string; to: string }[] = [];
  const tokenRe = new RegExp(`\\b${escapeRe(prefix)}-${escapeRe(oldNumber)}(?!\\d)`, "g");

  // Validate all targets before mutating disk.
  const planned: { fromPath: string; toPath: string; fromRel: string; toRel: string }[] = [];
  for (const suffix of suffixes) {
    const fromName = `${rfcId}${suffix}.md`;
    const toName = `${newId}${suffix}.md`;
    const fromPath = join(rfcDir, fromName);
    const toPath = join(rfcDir, toName);
    if (!existsSync(fromPath)) continue;
    if (existsSync(toPath)) {
      throw new Error(`Refusing to overwrite existing RFC file: ${dir}/${toName}`);
    }
    planned.push({ fromPath, toPath, fromRel: `${dir}/${fromName}`, toRel: `${dir}/${toName}` });
  }

  for (const item of planned) {
    const content = readFileSync(item.fromPath, "utf8");
    const updated = content.replace(tokenRe, `${prefix}-${newNumber}`);
    renameSync(item.fromPath, item.toPath);
    if (updated !== content) {
      writeFileSync(item.toPath, updated, "utf8");
    }
    renamedFiles.push({ from: item.fromRel, to: item.toRel });
  }

  let updatedTaxonomy = false;
  const taxonomyPath = join(rfcDir, "taxonomy.json");
  if (existsSync(taxonomyPath)) {
    const raw = readFileSync(taxonomyPath, "utf8");
    const next = raw.replaceAll(`"${rfcId}"`, `"${newId}"`);
    if (next !== raw) {
      writeFileSync(taxonomyPath, next, "utf8");
      updatedTaxonomy = true;
    }
  }

  return { oldId: rfcId, newId, renamedFiles, updatedTaxonomy };
}
