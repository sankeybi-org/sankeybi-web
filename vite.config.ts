import { defineConfig, type Plugin } from "vite";
import { engineInteraction, legendBandWidth } from "./vite.plugins";

// The production page declares what it may do: scripts and workers from its own folder only, no frames,
// no forms, and network requests only over http(s) (the one request is a data URL the user typed).
const CSP = [
    "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "font-src 'self'", "connect-src https: http:", "worker-src 'self'", "manifest-src 'self'", "base-uri 'none'", "form-action 'none'"
].join("; ");
function contentSecurityPolicy(): Plugin {
    return {
        name: "sankeybi-csp", apply: "build",
        transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" }]
    };
}

// The site is served under /app on the same static host as the marketing site.
export default defineConfig({
    base: "/app/",
    // Built output is not source: watching it only breaks the dev server when a build rewrites it.
    server: { watch: { ignored: ["**/dist/**", "**/dist-embed/**", "**/dist-test/**"] } },
    plugins: [engineInteraction(), legendBandWidth(), contentSecurityPolicy()],
    build: { target: "es2022", outDir: "dist", sourcemap: false },
    worker: { format: "es", plugins: () => [engineInteraction(), legendBandWidth()] },
    test: { include: ["tests/**/*.test.ts"] }
} as never);
