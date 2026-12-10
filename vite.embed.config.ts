import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import { engineInteraction, legendBandWidth } from "./vite.plugins";

// The standalone script: one minified file, no imports at run time, nothing that talks to a SankeyBI server.
const version = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;

// The licence header is added in front of the finished file by scripts/build-embed.mjs (the minifier moves comments).

export default defineConfig({
    publicDir: false,
    plugins: [engineInteraction(), legendBandWidth()],
    define: { __EMBED_VERSION__: JSON.stringify(version), "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
        target: "es2020",
        outDir: "dist-embed",
        emptyOutDir: true,
        minify: "esbuild",
        assetsInlineLimit: 100_000_000,
        lib: { entry: "src/embed/main.ts", name: "SankeyBI", formats: ["iife"], fileName: () => "sankeybi-embed.js" }
    }
});
