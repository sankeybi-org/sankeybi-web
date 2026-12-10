// Test helpers: a DOM for the renderer, a tiny CSV reader for the fixtures, and a settings setter.
// (The app's own CSV parser arrives with data import; fixtures here are well-formed.)

import "../src/web/shim";
import { parseHTML } from "linkedom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { VisualFormattingSettingsModel } from "../src/engine/settings";
import { dataViewFromCsvText } from "../src/web/simpleCsv";
import { createPipeline, DiagramInput, Pipeline } from "../src/web/pipeline";

const { document } = parseHTML("<!doctype html><html><body></body></html>");
(globalThis as Record<string, unknown>).document = document;

export function newSvg(): SVGSVGElement {
    return document.createElementNS("http://www.w3.org/2000/svg", "svg") as unknown as SVGSVGElement;
}

export function loadFixture(name: string): unknown {
    return dataViewFromCsvText(readFileSync(join(__dirname, "..", "src", "app", "samples", name), "utf8"));
}

export function settingsWith(overrides: { style?: string; direction?: string } = {}): VisualFormattingSettingsModel {
    const s = new VisualFormattingSettingsModel();
    if (overrides.style) {
        const item = s.corridorsCard.routingStyle.items.find(i => i.value === overrides.style)!;
        s.corridorsCard.routingStyle.value = item;
    }
    if (overrides.direction) {
        const item = s.positionsCard.flowDirection.items.find(i => i.value === overrides.direction)!;
        s.positionsCard.flowDirection.value = item;
    }
    return s;
}

export function inputFor(dataView: unknown, settings = settingsWith(), size = { width: 900, height: 560 }): DiagramInput {
    return {
        dataView, settings, ...size, nodePositions: new Map(), routeOverrides: new Map(),
        nodeEdits: new Map(), flowTypeEdits: new Map()
    };
}

export function draw(pipeline: Pipeline, input: DiagramInput): { svg: SVGSVGElement; markup: string; computed: ReturnType<Pipeline["compute"]> } {
    const computed = pipeline.compute(input);
    const svg = newSvg();
    pipeline.paint(svg, input, computed);
    // Element ids carry a per-SVG scope number that depends on how many SVGs were drawn before.
    const markup = (svg as unknown as { outerHTML: string }).outerHTML.replace(/sankeybi-\d+-/g, "sankeybi-N-");
    return { svg, markup, computed };
}

export { createPipeline };
