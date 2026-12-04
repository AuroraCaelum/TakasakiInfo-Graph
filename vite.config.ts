import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

import type { GraphFile } from "./shared/graph";
import { siteSchema, siteStatic } from "./scripts/lib/site-seo";

/**
 * Writes into index.html what readers that don't run scripts see of the map: a summary of the
 * site with links to the project and artist pages, and the site as schema.org JSON-LD. Both come
 * from the built graph (`npm run data`); without it the placeholders are left empty.
 */
function siteSummary(): Plugin {
  const graphFile = fileURLToPath(new URL("public/data/graph.json", import.meta.url));
  return {
    name: "site-summary",
    transformIndexHtml(html) {
      if (!html.includes("<!--site:static-->")) return html;
      if (!existsSync(graphFile)) return html.replace("<!--site:static-->", "").replace("<!--site:schema-->", "");
      const graph = JSON.parse(readFileSync(graphFile, "utf8")) as GraphFile;
      return html
        .replace("<!--site:schema-->", `<script type="application/ld+json">${siteSchema(graph)}</script>`)
        .replace("<!--site:static-->", siteStatic(graph));
    },
  };
}

// `base: "./"` keeps every asset and data URL relative, so the site works at any path
// (a node page's links into the map are relative too).
export default defineConfig({
  base: "./",
  plugins: [react(), siteSummary()],
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      // The map, and the API reference at /api/ (Swagger UI, its own bundle).
      input: {
        main: fileURLToPath(new URL("index.html", import.meta.url)),
        api: fileURLToPath(new URL("api/index.html", import.meta.url)),
      },
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
