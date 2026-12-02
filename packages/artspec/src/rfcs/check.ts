import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ArtspecConfig, RfcConfig } from "../config.js";
import { DEFAULT_CONFIG } from "../config.js";
import { compareSemver, isSemver } from "../semver.js";
import {
  extractPrimaryRfcFiles,
  formatRfcOwner,
  planRfcNumberAllocation,
  type OpenRfcClaim,
} from "./allocate.js";
import {
  listTaxonomyGroupPaths,
  resolveTaxonomyCategory,
  type RfcTreeSpec,
} from "./catalog.js";
import { extractRfcCategory } from "./meta.js";

const FORBIDDEN_HEADER_LINES = [
  /^\s*-\s*(?:PRFC PR|RFC PR|Implementation PR|Updated by)\s*[:：]/i,
  /^\s*>\s*(?:-\s*)?\*\*(?:Rev|修订|Source|来源|Unmerged revision|未合并修订)\*\*/,
];

const PR_CHECKLIST_RE = /^\s*[-*]\s*\[[xX]\]\s+.*artspec-rfcs/im;

const CODE_PERMALINK_RE =
  /^https?:\/\/(?:(?:www\.)?github\.com\/[^/\s)]+\/[^/\s)]+\/(?:blob|tree|commit|raw)\/|(?:www\.)?gitlab\.com\/[^/\s)]+\/[^/\s)]+\/-\/(?:blob|tree|commit|raw)\/|raw\.githubusercontent\.com\/)/i;

const BARE_CODE_PERMALINK_RE =
  /https?:\/\/(?:(?:www\.)?github\.com\/[^/\s)>]+\/[^/\s)>]+\/(?:blob|tree|commit|raw)\/[^\s)>]+|(?:www\.)?gitlab\.com\/[^/\s)>]+\/[^/\s)>]+\/-\/(?:blob|tree|commit|raw)\/[^\s)>]+|raw\.githubusercontent\.com\/[^\s)>]+)/gi;

const RELATIVE_ESCAPE_RE = /^(?:\.\/)?\.\.(?:\/|\\|$)/;
const ALLOWED_PARENT_RFC_DOC_RE = /^(?:\.\/)?\.\.\/(?:README(?:\.[a-z-]+)?\.md|0000-template\.md|TEMPLATE\.md)(?:#.*)?$/i;

/** Strip fenced code blocks, HTML comments, and inline code spans before scanning prose links. */
function stripCodeAndComments(text: string): string {
  const noComments = text.replace(/<!--[\s\S]*?-->/g, "");
  const lines = noComments.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  let fence: string | null = null;
  for (const line of lines) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1]![0]!;
      else if (f[1]![0] === fence) fence = null;
      continue;
    }
    if (!fence) kept.push(line.replace(/`[^`]*`/g, ""));
  }
  return kept.join("\n");
}

/** Find forbidden GitHub/GitLab source code permalinks or relative links escaping the RFC directory. */
export function findForbiddenCodeLinks(text: string): string[] {
  const cleaned = stripCodeAndComments(text);
  const found = new Set<string>();

  // Markdown inline links: [text](url "optional title")
  for (const m of cleaned.matchAll(/\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g)) {
    const target = m[1]!;
    if (
      CODE_PERMALINK_RE.test(target) ||
      (RELATIVE_ESCAPE_RE.test(target) && !ALLOWED_PARENT_RFC_DOC_RE.test(target))
    ) {
      found.add(target);
    }
  }

  // Reference-style link definitions: [ref]: url
  for (const m of cleaned.matchAll(/^\s*\[[^\]]+\]:\s*<?(\S+?)>?(?:\s+["'(].*)?$/gm)) {
    const target = m[1]!;
    if (
      CODE_PERMALINK_RE.test(target) ||
      (RELATIVE_ESCAPE_RE.test(target) && !ALLOWED_PARENT_RFC_DOC_RE.test(target))
    ) {
      found.add(target);
    }
  }

  // Bare source code permalinks
  for (const m of cleaned.matchAll(BARE_CODE_PERMALINK_RE)) {
    found.add(m[0]!);
  }

  return [...found];
}

/** Returns true when a PR description contains a checked `artspec-rfcs` attestation box. */
export function hasRfcPrChecklist(prBody: string): boolean {
  return PR_CHECKLIST_RE.test(prBody);
}

/** Validate that an RFC PR description carries a checked `artspec-rfcs` confirmation box. */
export function checkRfcPrBody(prBody: string): string[] {
  if (hasRfcPrChecklist(prBody)) return [];
  return [
    'PR description must include a checked artspec-rfcs confirmation box, e.g. "- [x] I have written/updated this RFC in accordance with `artspec-rfcs`."',
  ];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Split Markdown into header (before first `## `) and body, ignoring fenced code blocks. */
export function splitDoc(text: string): { header: string; body: string } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1]![0]!;
      else if (f[1]![0] === fence) fence = null;
      continue;
    }
    if (!fence && /^##\s/.test(line)) {
      return { header: lines.slice(0, i).join("\n"), body: lines.slice(i).join("\n") };
    }
  }
  return { header: lines.join("\n"), body: "" };
}

/** Map of `## <heading>` sections in insertion order, stripping HTML comments and ignoring code fences. */
export function sections(body: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let current: string | null = null;
  let fence: string | null = null;
  for (const line of body.replace(/<!--[\s\S]*?-->/g, "").split("\n")) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1]![0]!;
      else if (f[1]![0] === fence) fence = null;
    }
    const h = !fence && /^##\s+(.+?)\s*$/.exec(line);
    if (h) {
      current = h[1]!;
      out.set(current, []);
      continue;
    }
    if (current !== null) out.get(current)!.push(line);
  }
  return out;
}

/** All `### <version>` headings inside any matching `## <heading>`, or `null` when absent. */
export function versionsOf(text: string, heading: string | readonly string[]): string[] | null {
  const secMap = sections(splitDoc(text).body);
  const candidates = typeof heading === "string" ? [heading] : heading;
  let lines: string[] | undefined;
  for (const h of candidates) {
    lines = secMap.get(h);
    if (lines) break;
  }
  if (!lines) return null;
  return lines.flatMap((line) => {
    const m = /^###\s+(.+?)\s*$/.exec(line);
    return m?.[1] ? [m[1]] : [];
  });
}

function highest(versions: readonly string[]): string | undefined {
  return versions.filter(isSemver).sort(compareSemver).at(-1);
}

function checkInvariants(
  name: string,
  text: string,
  headings: readonly string[],
  changesHeadings: readonly string[],
  config: RfcConfig,
  errors: string[],
): boolean {
  const secMap = sections(splitDoc(text).body);
  const heading = headings.find((h) => secMap.has(h));
  if (!heading) return false;
  const lines = secMap.get(heading)!;
  const changesHeading = changesHeadings.find((h) => secMap.has(h)) ?? changesHeadings[0] ?? "Changes";

  if (config.invariantsBeforeChanges) {
    const names = [...secMap.keys()];
    const invIdx = names.indexOf(heading);
    const chgIdx = names.indexOf(changesHeading);
    if (chgIdx >= 0 && invIdx !== chgIdx - 1) {
      errors.push(`${name}: ## ${heading} must appear immediately before ## ${changesHeading}`);
    }
  }

  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  if (nonEmpty.length === 0) {
    errors.push(`${name}: ## ${heading} is empty; omit it when there are no invariants`);
    return true;
  }

  if (config.invariantsStyle === "blockquote" || lines.some((l) => /^###\s+/.test(l))) {
    let entry: string | null = null;
    let stated = false;
    const close = () => {
      if (entry !== null && !stated) {
        errors.push(`${name}: invariant "${entry}" has no one-sentence "> …" statement`);
      }
    };
    for (const line of lines) {
      const h = /^###\s+(.+?)\s*$/.exec(line);
      if (h) {
        close();
        entry = h[1]!;
        stated = false;
      } else if (entry !== null && !stated && /^\s*>\s*\S/.test(line)) {
        stated = true;
      }
    }
    close();
    if (config.invariantsStyle === "blockquote" && entry === null) {
      errors.push(`${name}: ## ${heading} must contain ### <Name> entries with a "> …" statement`);
    }
  } else if (config.invariantsStyle === "bullet") {
    const hasBullet = nonEmpty.some((l) => /^\s*[-*]\s+\S/.test(l));
    if (!hasBullet) {
      errors.push(`${name}: ## ${heading} must list concrete bullet entries`);
    }
  }

  return true;
}

export interface CheckRfcsOptions {
  rfcs?: Partial<RfcConfig>;
  languages?: readonly string[];
  /** Optional pull-request description text; when provided on an RFC-touching PR, verifies the checked `artspec-rfcs` box. */
  prBody?: string;
  /** Optional taxonomy specification (`<rfcs.dir>/taxonomy.json`); when provided, uncategorized RFCs fail validation. */
  taxonomy?: readonly RfcTreeSpec[];
  /** Optional OPEN `request-for-comments` PR claims for cross-PR RFC number collision detection (lower PR number wins). */
  openPrClaims?: readonly OpenRfcClaim[];
  /** Current PR number when checking a pull request branch (`null` / omitted when no PR is open yet). */
  currentPrNumber?: number | null;
}

/**
 * Validate all RFC documents in `files` (`filename -> text`).
 * When `base` is provided, also enforces SemVer version bump (and at most one new SemVer per PR) on RFC edits.
 */
export function checkRfcs(
  files: ReadonlyMap<string, string>,
  base: ReadonlyMap<string, string> | null = null,
  options: CheckRfcsOptions | ArtspecConfig = DEFAULT_CONFIG,
): string[] {
  const rfcs: RfcConfig = {
    ...DEFAULT_CONFIG.rfcs,
    ...("rfcs" in options ? options.rfcs : {}),
    headings: {
      ...DEFAULT_CONFIG.rfcs.headings,
      ...("rfcs" in options ? options.rfcs?.headings : {}),
    },
  };
  const languages = options.languages?.length ? [...options.languages] : ["en"];
  const primaryLang = languages[0]!;
  const secondaryLangs = languages.slice(1);
  const secondaryPattern = secondaryLangs.length
    ? `(?:\\.(${secondaryLangs.map(escapeRe).join("|")}))?`
    : "";

  const errors: string[] = [];
  const docName = new RegExp(`^${escapeRe(rfcs.prefix)}-(\\d{4})-[a-z0-9-]+${secondaryPattern}\\.md$`);
  const anyDoc = new RegExp(`^${escapeRe(rfcs.prefix)}-`);
  const numbers = new Map<string, string[]>();
  const invariantsPresent = new Map<string, Map<string, boolean>>();
  const primaryDocs = new Map<string, { name: string; text: string }>();
  let anyRfcTouched = false;

  for (const [name, text] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    if (!anyDoc.test(name)) continue;
    const baseText = base?.get(name);
    if (!base || baseText === undefined || baseText.replace(/\r\n/g, "\n") !== text.replace(/\r\n/g, "\n")) {
      anyRfcTouched = true;
    }
    const m = docName.exec(name);
    if (!m) {
      const example =
        secondaryLangs.length > 0
          ? `${rfcs.prefix}-NNNN-slug.md and ${rfcs.prefix}-NNNN-slug.${secondaryLangs[0]}.md`
          : `${rfcs.prefix}-NNNN-slug.md`;
      errors.push(`${name}: file names must follow ${example}`);
      continue;
    }

    const num = m[1]!;
    const lang = m[2] ?? primaryLang;
    const isPrimary = lang === primaryLang;
    const baseName = isPrimary
      ? name.replace(/\.md$/, "")
      : name.replace(new RegExp(`\\.${escapeRe(lang)}\\.md$`), "");

    // Check counterpart existence across all configured languages
    if (isPrimary) {
      primaryDocs.set(baseName, { name, text });
      const slugs = numbers.get(num) ?? [];
      slugs.push(name);
      numbers.set(num, slugs);
      for (const sec of secondaryLangs) {
        const pair = `${baseName}.${sec}.md`;
        if (!files.has(pair)) {
          errors.push(`${name}: its ${sec} counterpart ${pair} is missing`);
        }
      }
    } else {
      const primaryFile = `${baseName}.md`;
      if (!files.has(primaryFile)) {
        errors.push(`${name}: its ${primaryLang} counterpart ${primaryFile} is missing`);
      }
    }

    // Forbidden hand-kept PR / Rev header lines
    const { header, body } = splitDoc(text);
    const baseSplit = base?.has(name) ? splitDoc(base.get(name)!) : null;
    const baseUnchanged = baseSplit !== null && baseSplit.body.trim() === body.trim();
    const primaryHeadings = rfcs.headings[primaryLang] ?? { changes: "Changes", invariants: "Invariants" };
    const headings = rfcs.headings[lang] ?? primaryHeadings;
    const changesCandidates = [...new Set([headings.changes, primaryHeadings.changes])];
    const invariantsCandidates = [...new Set([headings.invariants, primaryHeadings.invariants])];

    if (rfcs.forbidHandKeptHeaders) {
      const legacyHeaderLines = baseSplit
        ? new Set(baseSplit.header.split("\n").map((l) => l.trim()))
        : null;
      for (const line of header.split("\n")) {
        if (FORBIDDEN_HEADER_LINES.some((re) => re.test(line))) {
          if (legacyHeaderLines?.has(line.trim())) continue;
          errors.push(
            `${name}: the header line "${line.trim()}" is kept by hand; related pull requests come from labels and the version from ## ${headings.changes}`,
          );
        }
      }
    }

    // Required sections (checked on primary language; Changes mirrored on secondary when required).
    // When comparing against git base, untouched legacy RFCs that already lacked a section do not block unrelated PRs.
    const present = sections(body);
    const basePresent = baseSplit ? sections(baseSplit.body) : null;
    if (isPrimary) {
      for (const section of rfcs.requiredSections) {
        if (!present.has(section)) {
          if (baseUnchanged && basePresent && !basePresent.has(section)) continue;
          errors.push(`${name}: missing section ## ${section}`);
        }
      }
    } else if (
      rfcs.requiredSections.includes(primaryHeadings.changes) &&
      !changesCandidates.some((h) => present.has(h))
    ) {
      const legacyMissing =
        baseUnchanged && basePresent && !changesCandidates.some((h) => basePresent.has(h));
      if (!legacyMissing) {
        errors.push(`${name}: missing section ## ${headings.changes}`);
      }
    }

    // Forbidden source code permalinks / repo-escaping relative links
    // When comparing against git base for an existing RFC, only reject newly introduced links
    // so untouched historical RFCs do not block adoption while all new/revised RFCs stay strict.
    if (rfcs.forbidCodeLinks) {
      const legacyLinks = base?.has(name) ? new Set(findForbiddenCodeLinks(base.get(name)!)) : null;
      for (const link of findForbiddenCodeLinks(text)) {
        if (legacyLinks?.has(link)) continue;
        errors.push(
          `${name}: link "${link}" points to source code (implementation detail); RFCs may only link to other RFCs or permanent external specifications`,
        );
      }
    }

    // SemVer `## Changes`
    const changes = versionsOf(text, changesCandidates);
    if (changes !== null) {
      if (changes.length === 0) {
        errors.push(`${name}: ## ${headings.changes} has no ### vX.Y.Z heading`);
      }
      const seenVersions = new Set<string>();
      for (const v of changes) {
        if (!isSemver(v)) {
          errors.push(`${name}: "### ${v}" is not a SemVer 2.0 version (v1.0.0, v1.1.0, …)`);
        }
        if (seenVersions.has(v)) {
          errors.push(`${name}: duplicate version heading "### ${v}" under ## ${headings.changes}`);
        }
        seenVersions.add(v);
      }
    }

    // Optional `## Invariants`
    const hasInv = checkInvariants(
      name,
      text,
      invariantsCandidates,
      changesCandidates,
      rfcs,
      errors,
    );
    if (!invariantsPresent.has(baseName)) invariantsPresent.set(baseName, new Map());
    invariantsPresent.get(baseName)!.set(lang, hasInv);

    // Cross-language version parity
    if (!isPrimary) {
      const primaryFile = `${baseName}.md`;
      if (files.has(primaryFile)) {
        const primaryVersions = versionsOf(files.get(primaryFile)!, primaryHeadings.changes) ?? [];
        const ownVersions = changes ?? [];
        if (primaryVersions.slice().sort().join() !== ownVersions.slice().sort().join()) {
          errors.push(`${name}: its ## ${headings.changes} versions differ from ${primaryFile}'s`);
        }
      }
    }

    // Revision bump & single-SemVer-per-PR checks against git base
    if (base?.has(name)) {
      const baseVersions = versionsOf(base.get(name)!, changesCandidates) ?? [];
      const before = splitDoc(base.get(name)!).body.trim();
      const after = body.trim();
      if (before !== after) {
        const was = highest(baseVersions);
        const now = highest(changes ?? []);
        if (!now || (was && compareSemver(now, was) <= 0)) {
          errors.push(
            `${name}: its body changed, so ## ${headings.changes} needs a version above ${was ?? "none"}`,
          );
        }
      }
      const baseVersionSet = new Set(baseVersions);
      const addedVersions = (changes ?? []).filter((v) => !baseVersionSet.has(v));
      if (addedVersions.length > 1) {
        errors.push(
          `${name}: a single pull request may add at most one new SemVer entry under ## ${headings.changes} (added ${addedVersions.length}: ${addedVersions.join(", ")}); keep updating that single version in place until the PR merges`,
        );
      }
    } else if (base) {
      if (changes === null && rfcs.changesForNew) {
        errors.push(`${name}: a new RFC starts its ## ${headings.changes} at ### v1.0.0`);
      } else if (changes !== null && changes.length > 1) {
        errors.push(
          `${name}: a new RFC pull request may introduce only one SemVer entry under ## ${headings.changes} (found ${changes.length}: ${changes.join(", ")}); fold draft revisions into a single version before merge`,
        );
      }
    }
  }

  // Cross-language Invariants pairing check
  for (const [baseName, langMap] of invariantsPresent) {
    if (langMap.size < 2) continue;
    const anyHas = [...langMap.values()].some(Boolean);
    if (!anyHas) continue;
    for (const [lang, has] of langMap) {
      if (!has) {
        const fileName = lang === primaryLang ? `${baseName}.md` : `${baseName}.${lang}.md`;
        const h = rfcs.headings[lang]?.invariants ?? "Invariants";
        errors.push(`${fileName}: missing ## ${h} section present in its counterpart`);
      }
    }
  }

  // Duplicate number check
  for (const [number, names] of numbers) {
    if (names.length > 1 && !rfcs.duplicateAllowed.includes(number)) {
      errors.push(`${rfcs.prefix}-${number} is used by ${names.join(", ")}`);
    }
  }

  // Retired number & cross-PR number collision check for newly introduced RFCs
  const openPrClaims = "openPrClaims" in options ? options.openPrClaims : undefined;
  const currentPrNumber = "currentPrNumber" in options ? (options.currentPrNumber ?? null) : null;
  const retiredSet = new Set(
    (rfcs.retiredNumbers ?? []).map((n) => n.replace(/^\D+/, "").padStart(4, "0")),
  );
  if (base && (openPrClaims !== undefined || retiredSet.size > 0)) {
    const localNewRfcs = extractPrimaryRfcFiles(
      [...primaryDocs.values()].map((d) => d.name).filter((name) => !base.has(name)),
      rfcs.prefix,
    );
    if (localNewRfcs.length > 0) {
      const plan = planRfcNumberAllocation({
        prefix: rfcs.prefix,
        landedFiles: base,
        openPrClaims: openPrClaims ?? [],
        retiredNumbers: rfcs.retiredNumbers ?? [],
        localNewRfcs,
        currentPrNumber,
      });
      for (const col of plan.localCollisions) {
        // Avoid duplicating errors already caught by the local duplicate-number check against landed files.
        if (col.winner.kind === "landed" && (numbers.get(col.rfcNumber)?.length ?? 0) > 1) {
          continue;
        }
        const ownerDesc = formatRfcOwner(col.winner, rfcs.prefix);
        errors.push(
          `${col.fileName}: number ${rfcs.prefix}-${col.rfcNumber} is already claimed by ${ownerDesc}; run "npx artspec allocate-rfc --fix" to renumber to ${rfcs.prefix}-${col.recommendedNumber}`,
        );
      }
    }
  }

  // Strict taxonomy check (when `<rfcs.dir>/taxonomy.json` is provided)
  const taxonomy = "taxonomy" in options ? options.taxonomy : undefined;
  if (taxonomy && taxonomy.length > 0) {
    const explicitIds = new Set<string>();
    const collectExplicit = (nodes: readonly RfcTreeSpec[]) => {
      for (const node of nodes) {
        if (node.rfcId) explicitIds.add(node.rfcId);
        if (node.children?.length) collectExplicit(node.children);
      }
    };
    collectExplicit(taxonomy);
    const knownParentIds = new Set(primaryDocs.keys());
    for (const claim of openPrClaims ?? []) {
      knownParentIds.add(claim.rfcId);
    }
    const validGroups = listTaxonomyGroupPaths(taxonomy);
    const groupHint =
      validGroups.length > 0
        ? ` (valid groups: ${validGroups.join(", ")}, or a parent ${rfcs.prefix}-NNNN)`
        : "";

    const resolvedTarget = new Map<string, string>();
    for (const [baseName, { name, text }] of primaryDocs) {
      const declaredCategory = extractRfcCategory(text);
      if (declaredCategory) {
        const resolved = resolveTaxonomyCategory(declaredCategory, taxonomy, knownParentIds);
        if (!resolved || resolved === baseName) {
          errors.push(`${name}: unknown Category "${declaredCategory}"${groupHint}`);
        } else {
          resolvedTarget.set(baseName, resolved);
        }
        continue;
      }
      if (!explicitIds.has(baseName)) {
        errors.push(
          `${name}: uncategorized RFC — add "- Category: <group or parent ${rfcs.prefix}-NNNN>" to the header${groupHint}`,
        );
      }
    }

    // Reject circular `- Category:` parent chains (e.g. A -> B -> A)
    for (const [baseName, { name }] of primaryDocs) {
      if (!resolvedTarget.has(baseName)) continue;
      const seen = new Set<string>([baseName]);
      let cur: string | undefined = resolvedTarget.get(baseName);
      while (cur && resolvedTarget.has(cur)) {
        if (seen.has(cur)) {
          errors.push(`${name}: circular Category reference involving ${cur}`);
          break;
        }
        seen.add(cur);
        cur = resolvedTarget.get(cur);
      }
    }
  } else {
    // Taxonomy-free `- Category:` validation: enabled explicitly via `rfcs.requireCategory`
    // or automatically when existing RFCs in the repo already declare `- Category:`.
    const knownParentIds = new Set(primaryDocs.keys());
    for (const claim of openPrClaims ?? []) {
      knownParentIds.add(claim.rfcId);
    }
    const categoryById = new Map<string, string>();
    for (const [baseName, { text }] of primaryDocs) {
      const cat = extractRfcCategory(text);
      if (cat) categoryById.set(baseName, cat);
    }
    const enforceCategory =
      rfcs.requireCategory === true ||
      (rfcs.requireCategory !== false && categoryById.size > 0);
    const parentNumRe = new RegExp(`\\b(${escapeRe(rfcs.prefix)}-\\d+)\\b`, "i");

    if (enforceCategory) {
      const parentTarget = new Map<string, string>();
      for (const [baseName, { name }] of primaryDocs) {
        const declared = categoryById.get(baseName);
        if (!declared) {
          errors.push(
            `${name}: uncategorized RFC — add "- Category: <group or parent ${rfcs.prefix}-NNNN>" to the header`,
          );
          continue;
        }
        const m = parentNumRe.exec(declared);
        if (m?.[1]) {
          const targetNum = m[1].toUpperCase();
          let matchedId: string | null = null;
          for (const id of knownParentIds) {
            if (id.toUpperCase() === targetNum || id.toUpperCase().startsWith(`${targetNum}-`)) {
              matchedId = id;
              break;
            }
          }
          if (!matchedId || matchedId === baseName) {
            errors.push(
              `${name}: unknown parent RFC "${declared}" in Category`,
            );
          } else {
            parentTarget.set(baseName, matchedId);
          }
        }
      }

      for (const [baseName, { name }] of primaryDocs) {
        if (!parentTarget.has(baseName)) continue;
        const seen = new Set<string>([baseName]);
        let cur: string | undefined = parentTarget.get(baseName);
        while (cur && parentTarget.has(cur)) {
          if (seen.has(cur)) {
            errors.push(`${name}: circular Category reference involving ${cur}`);
            break;
          }
          seen.add(cur);
          cur = parentTarget.get(cur);
        }
      }
    }
  }

  // PR description attestation checklist (when prBody is supplied and any RFC file was touched)
  const prBody = "prBody" in options ? options.prBody : undefined;
  if (typeof prBody === "string" && rfcs.requirePrChecklist && anyRfcTouched) {
    errors.push(...checkRfcPrBody(prBody));
  }

  return errors;
}

export function readGitDirFiles(ref: string, dir: string, cwd = process.cwd()): Map<string, string> | null {
  try {
    const listing = execFileSync("git", ["ls-tree", "--name-only", `${ref}:${dir}`], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const base = new Map<string, string>();
    for (const name of listing.split("\n").filter(Boolean)) {
      if (!name.endsWith(".md")) continue;
      base.set(
        name,
        execFileSync("git", ["show", `${ref}:${dir}/${name}`], {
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

export function readLocalRfcFiles(rootDir: string, dir = "rfcs"): Map<string, string> {
  const full = join(rootDir, dir);
  const files = new Map<string, string>();
  if (!existsSync(full)) return files;
  for (const name of readdirSync(full)) {
    if (name.endsWith(".md")) {
      files.set(name, readFileSync(join(full, name), "utf8"));
    }
  }
  return files;
}

/** Read `<rootDir>/<dir>/taxonomy.json` when present; returns `null` when absent. */
export function readLocalTaxonomy(rootDir: string, dir = "rfcs"): RfcTreeSpec[] | null {
  const file = join(rootDir, dir, "taxonomy.json");
  if (!existsSync(file)) return null;
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(parsed)) {
    throw new Error(`${dir}/taxonomy.json must export a JSON array of taxonomy nodes`);
  }
  return parsed as RfcTreeSpec[];
}
