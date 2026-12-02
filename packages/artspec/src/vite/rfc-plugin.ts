import { isAbsolute, join } from "node:path";
import { loadConfig, type ArtspecConfig } from "../config.js";
import { extractAllRfcVersionSnapshots } from "../rfcs/history.js";
import { loadRfcPrStatuses, type RfcPrStatusCache } from "../rfcs/pr-status.js";
import type { RfcHistoryMap } from "../rfcs/rich-diff.js";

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
  /** Virtual module specifier for GitHub PR status records (default: `"virtual:artspec-rfc-prs"`). */
  virtualId?: string;
  /** Virtual module specifier for git SemVer version history snapshots (default: `"virtual:artspec-rfc-history"`). */
  historyVirtualId?: string;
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
 * records (`virtualId`) and git SemVer version snapshots (`historyVirtualId`) for Diff Mode.
 */
export function artspecRfcPlugin(options: ArtspecRfcPluginOptions = {}): ViteLikePlugin {
  const virtualId = options.virtualId ?? "virtual:artspec-rfc-prs";
  const resolvedId = `\0${virtualId}`;
  const historyVirtualId = options.historyVirtualId ?? "virtual:artspec-rfc-history";
  const resolvedHistoryId = `\0${historyVirtualId}`;
  const loaded = options.config
    ? { config: options.config, rootDir: options.rootDir ?? process.cwd() }
    : loadConfig(options.rootDir ?? process.cwd());

  const seedPath = loaded.config.rfcs.seedFile
    ? isAbsolute(loaded.config.rfcs.seedFile)
      ? loaded.config.rfcs.seedFile
      : join(loaded.rootDir, loaded.config.rfcs.seedFile)
    : null;

  const changesHeadings = [
    ...new Set(Object.values(loaded.config.rfcs.headings).map((h) => h.changes)),
  ];
  const rfcDirAbs = join(loaded.rootDir, loaded.config.rfcs.dir);

  let cache: RfcPrStatusCache | undefined;
  let historyCache: RfcHistoryMap | undefined;

  return {
    name: `artspec:rfcs(${virtualId})`,
    resolveId(id) {
      if (id === virtualId) return resolvedId;
      if (id === historyVirtualId) return resolvedHistoryId;
      return null;
    },
    load(id) {
      if (id === resolvedHistoryId) {
        if (process.env.VITEST === "true") {
          return "export const history = {};\nexport default {};\n";
        }
        historyCache ??= extractAllRfcVersionSnapshots(loaded.rootDir, loaded.config.rfcs.dir, {
          prefix: loaded.config.rfcs.prefix,
          changesHeadings,
        });
        return `export const history = ${JSON.stringify(historyCache)};\nexport default history;\n`;
      }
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
      if (file.startsWith(rfcDirAbs) && file.endsWith(".md")) {
        historyCache = undefined;
        const mod = server.moduleGraph.getModuleById(resolvedHistoryId);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: "full-reload" });
      }
    },
  };
}
