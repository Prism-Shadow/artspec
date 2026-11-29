import { loadConfig, type ArtspecConfig } from "../config.js";
import { parseChangelogDir } from "../changelog/parse.js";
import type { ViteLikePlugin } from "./rfc-plugin.js";

export interface ArtspecChangelogPluginOptions {
  /** Virtual module specifier (default: `"virtual:artspec-changelog"`). */
  virtualId?: string;
  rootDir?: string;
  config?: ArtspecConfig;
}

/**
 * Vite plugin exposing `virtual:artspec-changelog`: parsed releases and zero-conflict
 * per-change entries from `changelog/` for both React+Vite and Astro sites.
 */
export function artspecChangelogPlugin(
  options: ArtspecChangelogPluginOptions = {},
): ViteLikePlugin {
  const virtualId = options.virtualId ?? "virtual:artspec-changelog";
  const resolvedId = `\0${virtualId}`;
  const loaded = options.config
    ? { config: options.config, rootDir: options.rootDir ?? process.cwd() }
    : loadConfig(options.rootDir ?? process.cwd());

  return {
    name: `artspec:changelog(${virtualId})`,
    resolveId(id) {
      return id === virtualId ? resolvedId : null;
    },
    load(id) {
      if (id !== resolvedId) return null;
      const releases = parseChangelogDir(loaded.rootDir, loaded.config);
      return [
        `export const releases = ${JSON.stringify(releases)};`,
        `export default releases;`,
      ].join("\n");
    },
  };
}
