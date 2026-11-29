import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { artspecChangelogPlugin, artspecRfcPlugin } from "artspec/vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export default defineConfig({
  site: "https://prism-shadow.github.io",
  base: process.env.ASTRO_BASE ?? "/artspec",
  trailingSlash: "always",
  vite: {
    plugins: [
      tailwindcss(),
      artspecRfcPlugin({
        rootDir,
        offline: process.env.ARTSPEC_OFFLINE === "1",
        force: process.env.ARTSPEC_REFRESH === "1",
      }),
      artspecChangelogPlugin({ rootDir }),
    ],
  },
});
