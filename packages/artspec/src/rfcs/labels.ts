import type { RfcConfig } from "../config.js";
import { DEFAULT_CONFIG } from "../config.js";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Build the regex matching an RFC document path (primary or secondary language) under the configured directory and prefix. */
export function buildRfcPathRegex(
  config: Pick<RfcConfig, "dir" | "prefix"> = DEFAULT_CONFIG.rfcs,
  languages: readonly string[] = ["en", "zh"],
): RegExp {
  const dir = escapeRe(config.dir.replace(/^\/+|\/+$/g, ""));
  const prefix = escapeRe(config.prefix);
  const secondary = languages.slice(1).map(escapeRe);
  const langSuffix = secondary.length > 0 ? `(?:\\.(?:${secondary.join("|")}))?` : "";
  return new RegExp(`^${dir}\\/(${prefix}-\\d{4})-[a-z0-9-]+${langSuffix}\\.md$`);
}

/** Build the regex matching only primary-language RFC document paths (`<dir>/<PREFIX>-NNNN-slug.md`). */
export function buildPrimaryRfcPathRegex(
  config: Pick<RfcConfig, "dir" | "prefix"> = DEFAULT_CONFIG.rfcs,
): RegExp {
  const dir = escapeRe(config.dir.replace(/^\/+|\/+$/g, ""));
  const prefix = escapeRe(config.prefix);
  return new RegExp(`^${dir}\\/(${prefix}-(\\d{4})-[a-z0-9-]+)\\.md$`);
}

export interface RfcPrFileChange {
  filename: string;
  /** GitHub change status: `"added"` / `"ADDED"`, `"modified"`, `"renamed"`, `"removed"`, etc. */
  status?: string;
}

/** Extract sorted unique RFC numbers (e.g. `["RFC-0003"]`) touched by `paths`. */
export function rfcNumbersInPaths(
  paths: readonly string[],
  config: Pick<RfcConfig, "dir" | "prefix"> = DEFAULT_CONFIG.rfcs,
  languages: readonly string[] = ["en", "zh"],
): string[] {
  const re = buildRfcPathRegex(config, languages);
  const numbers = new Set<string>();
  for (const path of paths) {
    const m = re.exec(path);
    if (m?.[1]) numbers.add(m[1]);
  }
  return [...numbers].sort();
}

/**
 * Return the single mutually-exclusive RFC label a PR should carry:
 * - `config.label` (default `"request-for-comments"`) when the PR adds a new primary RFC document.
 * - `config.revisionLabel` (default `"rfc-revision"`) when the PR only revises existing RFC document(s).
 * - `[]` when no RFC files are touched.
 *
 * When only `paths` (without file `status`) are provided, falls back to `[config.label]` for backwards compatibility.
 */
export function rfcLabelsFor({
  paths = [],
  files,
  config = DEFAULT_CONFIG.rfcs,
  languages = ["en", "zh"],
}: {
  paths?: readonly string[];
  files?: readonly RfcPrFileChange[];
  config?: Pick<RfcConfig, "dir" | "prefix" | "label"> & { revisionLabel?: string };
  languages?: readonly string[];
} = {}): string[] {
  const revisionLabel = config.revisionLabel ?? DEFAULT_CONFIG.rfcs.revisionLabel;
  if (files) {
    const anyRe = buildRfcPathRegex(config, languages);
    const primaryRe = buildPrimaryRfcPathRegex(config);
    const rfcFiles = files.filter((f) => anyRe.test(f.filename));
    if (rfcFiles.length === 0) return [];
    const addsNewPrimary = rfcFiles.some(
      (f) => primaryRe.test(f.filename) && f.status?.toLowerCase() === "added",
    );
    if (addsNewPrimary) return [config.label];
    return [revisionLabel || config.label];
  }
  return rfcNumbersInPaths(paths, config, languages).length > 0 ? [config.label] : [];
}
