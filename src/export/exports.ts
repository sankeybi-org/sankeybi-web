// Building the things the Export dialog hands out: an SVG or PNG of the diagram, and the pieces of a
// standalone embed (the script, the config file, an HTML snippet, or one self-contained HTML file).
// Everything is made in the browser from the current state; nothing is sent anywhere.

import { INTER_LATIN_B64, EMBED_GZ_B64 } from "./embedRuntime.generated";
import { createProjectRenderer } from "./renderProject";
import type { LoadedProject } from "../project/project";
import { pngSize } from "./exportsLite";
import { withInteractivity, type Relation } from "./interactive";

export * from "./exportsLite";
import type { Table } from "../data/table";
import { canvasSize, DEFAULT_VALUES } from "../app/formatModel";

// ---------- images ----------

/** The bundled Inter as an @font-face rule, for an image that must look the same where Inter is not installed. */
export function fontFaceCss(): string {
    return `@font-face{font-family:"Inter";font-style:normal;font-weight:100 900;src:url(data:font/woff2;base64,${INTER_LATIN_B64}) format("woff2");}`;
}

export interface ImageExport { svg: string; width: number; height: number; usesInter: boolean; interactive: boolean; problem?: string }

/** The diagram as a standalone SVG document: frame, fonts embedded, no interactive marks. */
export function buildSvg(loaded: LoadedProject, table: Table, label?: string, options: { interactive?: boolean } = {}): ImageExport {
    const renderer = createProjectRenderer();
    const settings = { ...DEFAULT_VALUES, ...loaded.settings };
    const { width, height } = canvasSize(settings);
    // Drawn first without the font, to learn whether the picture uses Inter; embedded only if it does.
    const probe = renderer.render(loaded, table, { label });
    if (!probe.svg) { return { svg: "", width, height, usesInter: false, interactive: false, problem: probe.problem }; }
    const serialiser = new XMLSerializer();
    const usesInter = /Inter/.test(serialiser.serializeToString(probe.svg));
    const out = usesInter ? renderer.render(loaded, table, { label, fontCss: fontFaceCss() }) : probe;
    const svg = out.svg!;
    const interactive = options.interactive === true;
    // A still image has no use for the marks that make the on-screen diagram clickable; a clickable one keeps them.
    if (!interactive) {
        svg.querySelectorAll("[data-sb]").forEach(e => {
            for (const a of [...e.getAttributeNames()]) { if (a.startsWith("data-sb")) { e.removeAttribute(a); } }
        });
    }
    let text = serialiser.serializeToString(svg);
    if (interactive) {
        const relations: Relation[] = (out.response?.relations ?? []).map(r => [r.id, r.source, r.target]);
        text = withInteractivity(text, relations);
    }
    return { svg: `<?xml version="1.0" encoding="UTF-8"?>\n${text}\n`, width, height, usesInter, interactive };
}

/** Rasterises an exported SVG. A transparent page background stays transparent. */
export async function buildPng(svg: string, width: number, height: number, scale: number): Promise<Blob> {
    const size = pngSize(width, height, scale);
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    try {
        const img = new Image();
        img.decoding = "async";
        img.src = url;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = size.width;
        canvas.height = size.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) { throw new Error("This browser cannot make an image of that size."); }
        ctx.drawImage(img, 0, 0, size.width, size.height);
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
        if (!blob) { throw new Error("The image could not be made. Try a smaller scale."); }
        return blob;
    } finally {
        URL.revokeObjectURL(url);
    }
}

// ---------- the standalone script ----------


/** The standalone script, inflated from the copy held in the app (so this works offline). */
export async function embedRuntime(): Promise<string> {
    const bin = atob(EMBED_GZ_B64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) { bytes[i] = bin.charCodeAt(i); }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).text();
}
