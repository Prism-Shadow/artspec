import { isAbsolute, join } from "node:path";
import { loadConfig, type ArtspecConfig } from "../config.js";
import { loadRfcPrStatuses, type RfcPrStatusCache } from "../rfcs/pr-status.js";

/** Minimal Vite-compatible plugin shape (avoids requiring Vite as a runtime dependency). */
export interface ViteLikePlugin {
  name: string;
  resolveId?(id: string): string | null | undefined;
  load?(this: { addWatchFile?: (file: string) => void }, id: string): string | null | undefined;
  handleHotUpdate?(ctx: {
    file: string;
    server: {
      moduleGraph: {
        getModuleById(id: string): unknown;
        invalidateModule(mod: unknown): void;
      };
      ws: { send(payload: { type: string }): void };
    };
  }): void;
}

export interface ArtspecRfcPluginOptions {
  /** Virtual module specifier (default: `"virtual:artspec-rfc-prs"`). */
  virtualId?: string;
  /** Override root directory (defaults to searching upwards for `artspec.config.json`). */
  rootDir?: string;
  /** Override config directly instead of reading `artspec.config.json`. */
  config?: ArtspecConfig;
  /** Skip network refresh and read only the committed seed / local cache. */
  offline?: boolean;
  /** Force a fresh GraphQL query regardless of cache age. */
  force?: boolean;
}

/**
 * Vite plugin (works in both React+Vite and Astro+Vite) exposing build-time GitHub PR status
 * records for RFC documents with 24h local caching and offline seed fallback.
 */
export function artspecRfcPlugin(options: ArtspecRfcPluginOptions = {}): ViteLikePlugin {
  const virtualId = options.virtualId ?? "virtual:artspec-rfc-prs";
  const resolvedId = `\0${virtualId}`;
  const loaded = options.config
    ? { config: options.config, rootDir: options.rootDir ?? process.cwd() }
    : loadConfig(options.rootDir ?? process.cwd());

  const seedPath = loaded.config.rfcs.seedFile
    ? isAbsolute(loaded.config.rfcs.seedFile)
      ? loaded.config.rfcs.seedFile
      : join(loaded.rootDir, loaded.config.rfcs.seedFile)
    : null;

  let cache: RfcPrStatusCache | undefined;

  return {
    name: `artspec:rfcs(${virtualId})`,
    resolveId(id) {
      return id === virtualId ? resolvedId : null;
    },
    load(id) {
      if (id !== resolvedId) return null;
      if (seedPath) this.addWatchFile?.(seedPath);
      const offline =
        options.offline ??
        (process.env.ARTSPEC_OFFLINE === "1" || process.env.VITEST === "true");
      const force = options.force ?? process.env.ARTSPEC_REFRESH === "1";
      cache ??= loadRfcPrStatuses({
        config: loaded.config,
        rootDir: loaded.rootDir,
        offline,
        force,
      });
      return [
        `export const updatedAt = ${JSON.stringify(cache.updatedAt)};`,
        `export const prs = ${JSON.stringify(cache.prs)};`,
        `export default ${JSON.stringify(cache)};`,
      ].join("\n");
    },
    handleHotUpdate({ file, server }) {
      if (seedPath && file === seedPath) {
        cache = undefined;
        const mod = server.moduleGraph.getModuleById(resolvedId);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: "full-reload" });
      }
    },
  };
}
