// The parts of the export code that need no bundled data, so the Export dialog can draw itself without loading
// the script and font (exports.ts holds those and is loaded when an export is made).

import { EMBED_VERSION, EMBED_BYTES } from "./embedInfo.generated";
import { parseProject, serialiseProject, type LoadedProject, type ProjectState } from "../project/project";

// ---------- from the app's state to a project ----------

/** A saved-and-reloaded copy of the state, so exports use exactly what a project file would hold. */
export function loadedFrom(state: ProjectState, embedData: boolean): LoadedProject {
    return parseProject(JSON.stringify(serialiseProject(state, { embedData })));
}

export const baseName = (name: string | undefined): string =>
    (name ?? "diagram").replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "diagram";


export const PNG_SCALES = [1, 2, 3, 4] as const;
/** Browsers refuse canvases past these limits, so a scale that would exceed them is reduced. */
const MAX_SIDE = 16384;
const MAX_PIXELS = 100_000_000;

export function pngSize(width: number, height: number, scale: number): { width: number; height: number; scale: number; limited: boolean } {
    let s = scale;
    while ((width * s > MAX_SIDE || height * s > MAX_SIDE || width * s * height * s > MAX_PIXELS) && s > 0.1) { s = Math.floor((s - 0.5) * 2) / 2; if (s <= 0) { s = 0.5; break; } }
    return { width: Math.round(width * s), height: Math.round(height * s), scale: s, limited: s !== scale };
}

/** The config the script reads: a project file, with the data inside or a data address in it. */
export function embedConfig(state: ProjectState, includeData: boolean): string {
    return `${JSON.stringify(serialiseProject(state, { embedData: includeData }), null, 2)}\n`;
}

const escapeAttr = (s: string): string => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
/** JSON that is safe inside a script element: no closing tag or comment can be written in it. */
const LS = new RegExp(String.fromCharCode(0x2028), "g");
const PS = new RegExp(String.fromCharCode(0x2029), "g");
const safeJson = (s: string): string => s.replace(/</g, "\\u003c").replace(LS, "\\u2028").replace(PS, "\\u2029");


export const SCRIPT_NAME = "sankeybi-embed.js";

/** Config in a file next to the page. Nothing inline: works under a strict Content Security Policy. */
export function snippetWithFile(configFile: string, scriptSrc = SCRIPT_NAME, label?: string): string {
    return `<div data-sankeybi data-config="${escapeAttr(configFile)}"${label ? ` role="img" aria-label="${escapeAttr(label)}"` : ""}></div>\n<script src="${escapeAttr(scriptSrc)}"></script>`;
}

/** Config inline as data (a JSON script is never run), with the script hosted: still no inline script. */
export function snippetWithConfig(config: string, scriptSrc = SCRIPT_NAME): string {
    return `<div data-sankeybi>\n<script type="application/json">${safeJson(config.trim())}</script>\n</div>\n<script src="${escapeAttr(scriptSrc)}"></script>`;
}

/** One HTML file holding the script and the config. Needs a page that allows an inline script. */
export function oneFile(runtime: string, config: string, title: string): string {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeAttr(title)}</title>
<style>body{margin:0;padding:16px;font-family:system-ui,sans-serif}</style>
</head>
<body>
<div data-sankeybi>
<script type="application/json">${safeJson(config.trim())}</script>
</div>
<script>
${runtime.replace(/<\/script/gi, "<\\/script")}
</script>
</body>
</html>
`;
}

export const MIT_NOTE = "MIT License. The script and your diagram are yours to host and share; nothing in them depends on a SankeyBI server.";
export const EMBED_INFO = { version: EMBED_VERSION, bytes: EMBED_BYTES };
