/**
 * Browser-safe exports for client-side React/Vite SPAs (zero `node:*` imports).
 */
export * from "./semver.js";
export * from "./rfcs/meta.js";
export * from "./rfcs/catalog.js";
export * from "./rfcs/search.js";
export * from "./rfcs/diff.js";
export * from "./rfcs/rich-diff.js";
export type { ChangelogEntry, ChangelogMetadata, ChangelogRelease } from "./changelog/parse.js";
