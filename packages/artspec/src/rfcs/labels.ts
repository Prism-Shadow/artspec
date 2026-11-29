import type { RfcConfig } from "../config.js";
import { DEFAULT_CONFIG } from "../config.js";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Build the regex matching an RFC document path under the configured directory and prefix. */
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

/** Return the label(s) a PR should carry based on changed file paths. */
export function rfcLabelsFor({
  paths = [],
  config = DEFAULT_CONFIG.rfcs,
  languages = ["en", "zh"],
}: {
  paths?: readonly string[];
  config?: Pick<RfcConfig, "dir" | "prefix" | "label">;
  languages?: readonly string[];
} = {}): string[] {
  return rfcNumbersInPaths(paths, config, languages).length > 0 ? [config.label] : [];
}
