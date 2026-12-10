import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { importText } from "../src/data/importers";
import { suggestMapping } from "../src/data/mapping";
import { parseProject, serialiseProject, type ProjectState } from "../src/project/project";
import {
    buildSvg, embedConfig, loadedFrom, oneFile, pngSize, snippetWithConfig, snippetWithFile, baseName
} from "../src/export/exports";
import { composeFrame, titleHeight } from "../src/export/frame";
import { DEFAULT_VALUES } from "../src/app/formatModel";
import { newSvg } from "./helpers";

// linkedom has no XMLSerializer; its outerHTML is well-formed enough for these checks.
(globalThis as Record<string, unknown>).XMLSerializer = class { serializeToString(n: { outerHTML: string }) { return n.outerHTML; } };

const csv = "From,To,Amount,Carrier\nSolar,Grid,10,Solar\nWind,Grid,25,Wind\nGrid,Homes,35,Electricity\n";
const table = importText(csv).table;
const state = (settings: Record<string, string | number | boolean> = {}, name = "flows.csv"): ProjectState => ({
    sourceKind: "file", sourceName: name, pollSeconds: 0, table, mapping: suggestMapping(table).mapping, filters: [], settings,
    nodePositions: new Map(), routeOverrides: new Map(), nodeEdits: new Map(), flowTypeEdits: new Map()
});

describe("the page frame", () => {
    it("has no title room unless there is a title, and grows with its size", () => {
        expect(titleHeight(DEFAULT_VALUES)).toBe(0);
        const t = { ...DEFAULT_VALUES, "general.titleShow": true, "general.titleText": "Energy" };
        expect(titleHeight(t)).toBe(12 + Math.ceil(16 * 1.2) + 4);
        expect(titleHeight({ ...t, "general.titleSize": 30 })).toBeGreaterThan(titleHeight(t));
        expect(titleHeight({ ...t, "general.titleText": "   " })).toBe(0);
    });

    it("wraps the engine's drawing with background, title and border at the canvas size", () => {
        const v = { ...DEFAULT_VALUES, "general.titleShow": true, "general.titleText": "A <b>title</b>", "general.titleAlign": "Centre", "general.canvasPreset": "4:3" };
        const root = composeFrame(newSvg(), v);
        expect(root.getAttribute("viewBox")).toBe("0 0 1024 768");
        expect(root.querySelector("text")?.textContent).toBe("A <b>title</b>");
        expect(root.querySelector("text")?.getAttribute("text-anchor")).toBe("middle");
        expect(root.querySelectorAll("rect").length).toBe(2); // background and border
    });
});

describe("image export", () => {
    it("makes a standalone SVG with the font inside and no interactive marks", () => {
        const loaded = loadedFrom(state({ "general.titleShow": true, "general.titleText": "Flows" }), false);
        const out = buildSvg(loaded, table, "Flow diagram");
        expect(out.problem).toBeUndefined();
        expect(out.svg.startsWith("<?xml")).toBe(true);
        expect(out.svg).toContain("@font-face{font-family:\"Inter\"");
        expect(out.svg).toContain("data:font/woff2;base64,");
        expect(out.svg).not.toMatch(/data-sb/);
        expect(out.svg).toContain("Flows");
        expect([out.width, out.height]).toEqual([1280, 720]);
        // It parses as XML-ish markup with one root.
        const doc = parseHTML(out.svg.replace(/^<\?xml[^>]*>\s*/, "")).document;
        expect(doc.querySelectorAll("svg").length).toBeGreaterThan(1); // the page and the engine's own
    });

    it("leaves the font out when the diagram does not use Inter", () => {
        const loaded = loadedFrom(state({ "labels.labelFontFamily": "Arial, sans-serif", "flowLabels.flowLabelFontFamily": "Arial, sans-serif", "legend.legendFontFamily": "Arial, sans-serif" }), false);
        const out = buildSvg(loaded, table);
        expect(out.usesInter).toBe(false);
        expect(out.svg).not.toContain("@font-face");
    });

    it("reports why nothing was drawn", () => {
        const s = state();
        s.mapping = { ...s.mapping, roles: { source: "From" } };
        const out = buildSvg(loadedFrom(s, false), table);
        expect(out.svg).toBe("");
        expect(out.problem).toMatch(/Source, Target and Value/);
    });

    it("keeps a PNG inside what browsers can make", () => {
        expect(pngSize(1280, 720, 2)).toMatchObject({ width: 2560, height: 1440, limited: false });
        const big = pngSize(4000, 4000, 4);
        expect(big.limited).toBe(true);
        expect(big.width).toBeLessThanOrEqual(16384);
        expect(big.width * big.height).toBeLessThanOrEqual(100_000_000);
    });
});

describe("embed pieces", () => {
    it("writes a config that is the project format, with the data inside or not", () => {
        const withData = parseProject(embedConfig(state(), true));
        expect(withData.table?.rows.length).toBe(3);
        const without = parseProject(embedConfig(state(), false));
        expect(without.table).toBeUndefined();
    });

    it("never writes a key or token into an embed config", () => {
        const s = { ...state(), sourceKind: "url" as const, url: "https://x.org/d.json?api_key=SECRET123", pollSeconds: 30 };
        expect(embedConfig(s, false)).not.toContain("SECRET123");
        expect(JSON.parse(embedConfig(s, false)).source.urlQueryDropped).toBe(true);
    });

    it("the snippet with a config file has nothing inline", () => {
        const html = snippetWithFile("energy.sankeybi.json", "sankeybi-embed.js", "Energy \"system\"");
        expect(html).toContain("data-config=\"energy.sankeybi.json\"");
        expect(html).toContain("aria-label=\"Energy &quot;system&quot;\"");
        expect(html).toContain("<script src=\"sankeybi-embed.js\"></script>");
        expect(html).not.toMatch(/<script>/);
    });

    it("config placed in a page cannot close its own script element", () => {
        const s = state({ "general.titleShow": true, "general.titleText": "</script><img src=x onerror=alert(1)>" });
        const html = snippetWithConfig(embedConfig(s, true));
        expect(html.match(/<\/script>/g)?.length).toBe(2); // the config's own and the loader's, nothing smuggled in
        expect(html).not.toContain("</script><img");
        const json = html.match(/application\/json">([\s\S]*?)<\/script>/)![1];
        expect(parseProject(json).settings["general.titleText"]).toBe("</script><img src=x onerror=alert(1)>");
    });

    it("the one-file page inlines the script safely", () => {
        const page = oneFile("var a='</script><b>';", embedConfig(state(), true), "T <i>");
        expect(page).not.toContain("</script><b>");
        expect(page).toContain("<\\/script><b>");
        expect(page).toContain("<title>T &lt;i></title>");
    });

    it("names files from the source", () => {
        expect(baseName("Swedish electricity 2024.csv")).toBe("Swedish-electricity-2024");
        expect(baseName(undefined)).toBe("diagram");
        expect(baseName("<>.csv")).toBe("diagram");
    });
});

// The built script, run on a page with no network at all.
const built = "dist-embed/sankeybi-embed.js";
describe.skipIf(!existsSync(built))("the standalone script on a clean page", () => {
    const run = (html: string): { document: Document; fetched: string[] } => {
        const { window, document } = parseHTML(html);
        const fetched: string[] = [];
        const g = globalThis as Record<string, unknown>;
        const keep = { window: g.window, document: g.document, fetch: g.fetch, CSSStyleSheet: g.CSSStyleSheet };
        g.window = window; g.document = document;
        g.fetch = (url: string) => { fetched.push(String(url)); return Promise.reject(new TypeError("offline")); };
        // A page with no adoptedStyleSheets support falls back; linkedom has no constructable stylesheets.
        try { new Function("window", "document", readFileSync(built, "utf8"))(window, document); }
        finally { Object.assign(g, keep); }
        return { document, fetched };
    };

    it("draws a diagram from an inline config without fetching anything", async () => {
        const config = embedConfig(state(), true);
        const { document, fetched } = run(`<!doctype html><html><body><div data-sankeybi><script type="application/json">${snippetWithConfig(config).match(/application\/json">([\s\S]*?)<\/script>/)![1]}</script></div></body></html>`);
        await new Promise(r => setTimeout(r, 300));
        const host = document.querySelector("[data-sankeybi]") as HTMLElement;
        const root = host.shadowRoot;
        expect(root, "the diagram lives in a shadow root").toBeTruthy();
        expect(fetched).toEqual([]);
        expect(root!.querySelectorAll("[data-sb=\"band\"]").length).toBe(3); // one per flow in the data
        expect(root!.querySelector(".sb-note")).toBeNull();
    });

    it("says what is wrong, in plain text, when the config has no data", async () => {
        const config = JSON.stringify(serialiseProject(state(), { embedData: false }));
        const { document } = run(`<!doctype html><html><body><div data-sankeybi><script type="application/json">${config.replace(/</g, "\\u003c")}</script></div></body></html>`);
        await new Promise(r => setTimeout(r, 300));
        const note = (document.querySelector("[data-sankeybi]") as HTMLElement).shadowRoot!.querySelector(".sb-note");
        expect(note?.textContent).toMatch(/no data/i);
    });
});

import { interactiveScript, withInteractivity } from "../src/export/interactive";

describe("clickable SVG", () => {
    const evilCsv = "From,To,Amount,Carrier\nA]]></script><x,Grid,10,Solar\nWind,Grid,25,Wind\nGrid,Homes,35,Electricity\n";
    const evilTable = importText(evilCsv).table;
    const evilState = (): ProjectState => ({ ...state(), table: evilTable, mapping: suggestMapping(evilTable).mapping });

    it("a still SVG has no script and no marks; a clickable one has both", () => {
        const still = buildSvg(loadedFrom(state(), false), table);
        expect(still.interactive).toBe(false);
        expect(still.svg).not.toContain("<script");
        expect(still.svg).not.toContain("data-sb");
        const live = buildSvg(loadedFrom(state(), false), table, undefined, { interactive: true });
        expect(live.interactive).toBe(true);
        expect(live.svg).toContain("<script type=\"application/ecmascript\"><![CDATA[");
        expect(live.svg).toContain("data-sb=\"node\"");
        expect(live.svg).toContain("data-sb=\"band\"");
        expect(live.svg.trimEnd().endsWith("</svg>")).toBe(true);
    });

    it("data cannot break out of the script, however it is written", () => {
        const live = buildSvg(loadedFrom(evilState(), false), evilTable, undefined, { interactive: true });
        // Only the script section is examined: the real browser serialiser escapes the labels elsewhere in the file.
        const script = live.svg.slice(live.svg.lastIndexOf("<![CDATA["), live.svg.lastIndexOf("</script>") + 9);
        expect(script.match(/]]>/g)?.length).toBe(1);        // only the section's own end
        expect(script.match(/<\/script>/g)?.length).toBe(1); // only the element's own end
        expect(script).toContain("A]]\\u003e\\u003c/script>");
    });

    it("clicking lights what is connected and dims the rest, and Escape clears", () => {
        const relations: [string, string, string][] = [["A→G", "A", "G"], ["B→G", "B", "G"], ["G→H", "G", "H"]];
        const { document } = parseHTML(`<svg><g>
            <rect data-sb="band" data-sb-id="A→G"/><rect data-sb="band" data-sb-id="B→G"/><rect data-sb="band" data-sb-id="G→H"/>
            <rect data-sb="node" data-sb-id="A"/><rect data-sb="node" data-sb-id="B"/><rect data-sb="node" data-sb-id="G"/><rect data-sb="node" data-sb-id="H"/>
            <text data-sb="deco" data-sb-id='["node","B"]'/></g></svg>`);
        const root = document.querySelector("svg") as unknown as SVGSVGElement;
        const handlers: Record<string, (e: unknown) => void> = {};
        (root as unknown as { addEventListener: (t: string, f: (e: unknown) => void) => void }).addEventListener = (t, f) => { handlers[t] = f; };
        const keys: Record<string, (e: unknown) => void> = {};
        const stubDocument = { currentScript: { ownerSVGElement: root }, documentElement: root, addEventListener: (t: string, f: (e: unknown) => void) => { keys[t] = f; } };
        new Function("document", interactiveScript(relations))(stubDocument);

        const opacityOf = (sel: string) => (document.querySelector(sel) as unknown as HTMLElement).style.opacity;
        handlers.click({ target: document.querySelector("rect[data-sb=node][data-sb-id=A]") });
        expect(opacityOf("rect[data-sb=band][data-sb-id=\"A→G\"]")).toBe("");
        expect(opacityOf("rect[data-sb=band][data-sb-id=\"B→G\"]")).toBe("0.18");
        expect(opacityOf("rect[data-sb=node][data-sb-id=G]")).toBe("");
        expect(opacityOf("rect[data-sb=node][data-sb-id=H]")).toBe("0.18");
        expect(opacityOf("text[data-sb=deco]")).toBe("0.18");
        // Clicking the same node again, or Escape, clears.
        handlers.click({ target: document.querySelector("rect[data-sb=node][data-sb-id=A]") });
        expect(opacityOf("rect[data-sb=node][data-sb-id=H]")).toBe("");
        handlers.click({ target: document.querySelector("rect[data-sb=band][data-sb-id=\"G→H\"]") });
        expect(opacityOf("rect[data-sb=band][data-sb-id=\"A→G\"]")).toBe("0.18");
        expect(opacityOf("rect[data-sb=node][data-sb-id=H]")).toBe("");
        keys.keydown({ key: "Escape" });
        expect(opacityOf("rect[data-sb=band][data-sb-id=\"A→G\"]")).toBe("");
    });

    it("adds nothing when there is no closing tag to put it in", () => {
        expect(withInteractivity("<svg>", [])).toBe("<svg>");
    });
});

import { parseTip } from "../src/app/tooltip";

describe("hover details", () => {
    it("turns the engine's native title into a heading and rows", () => {
        expect(parseTip("Electricity grid\n\nTotal in: 381\nTotal out: 281")).toEqual({
            heading: "Electricity grid", rows: [{ label: "Total in", value: "381" }, { label: "Total out", value: "281" }], notes: []
        });
        expect(parseTip("Solar → Electricity grid\nSolar: 38").rows).toEqual([{ label: "Solar", value: "38" }]);
        expect(parseTip("Drag to move it. Double-click to reset it.")).toEqual({ heading: "Drag to move it. Double-click to reset it.", rows: [], notes: [] });
        const rule = "─".repeat(12);
        expect(parseTip(`Node\n\nIn: 5\n${rule}\nFrom A: 3`).rows.map(r => r.label)).toEqual(["In", "From A"]);
    });

    it("keeps hover details in every SVG, and the tooltip switch removes them", () => {
        const withTips = buildSvg(loadedFrom(state(), false), table);
        expect((withTips.svg.match(/<title>/g) ?? []).length).toBeGreaterThan(3);
        expect(withTips.svg).toContain("Solar");
        const off = buildSvg(loadedFrom(state({ "interaction.tooltips": false }), false), table);
        expect(off.svg).not.toMatch(/<title>[^<]*Total/);
    });

    it("in a clickable SVG the titles become a box that follows the pointer", () => {
        const { document } = parseHTML(`<svg><rect data-sb="node" data-sb-id="A"><title>Solar\n\nTotal out: 38</title></rect><rect data-sb="band" data-sb-id="B"/></svg>`);
        const root = document.querySelector("svg") as unknown as SVGSVGElement;
        const handlers: Record<string, (e: unknown) => void> = {};
        (root as unknown as { addEventListener: (t: string, f: (e: unknown) => void) => void }).addEventListener = (t, f) => { handlers[t] = f; };
        const stubDocument = {
            currentScript: { ownerSVGElement: root }, documentElement: root, addEventListener: () => undefined,
            createElementNS: (ns: string, tag: string) => document.createElementNS(ns, tag)
        };
        new Function("document", interactiveScript([]))(stubDocument);
        const node = document.querySelector("rect[data-sb=node]") as unknown as Element;
        // The native title is taken off (so the browser does not show its own box too), and kept as data.
        expect(node.querySelector("title")).toBeNull();
        expect(node.getAttribute("data-sb-tip")).toBe("Solar\n\nTotal out: 38");
        handlers.pointermove({ target: node, clientX: 100, clientY: 60 });
        const group = [...(root as unknown as Element).querySelectorAll("g")].pop() as unknown as HTMLElement;
        expect(group.style.display).toBe("");
        expect(group.getAttribute("transform")).toBe("translate(112,76)");
        expect([...group.querySelectorAll("tspan")].map(t => t.textContent)).toEqual(["Solar", "Total out: 38"]);
        handlers.pointermove({ target: document.querySelector("rect[data-sb=band]"), clientX: 5, clientY: 5 });
        expect(group.style.display).toBe("none");
    });
});
