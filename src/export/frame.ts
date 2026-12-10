// The diagram's page: background, title and border (the General card) wrapped around what the engine
// draws. The app shows these as page elements; exports and the standalone script need them inside one SVG
// so a saved image or an embedded diagram looks like the screen. Both use `titleHeight`, so the engine
// is given the same room either way.

import { canvasSize } from "../app/formatModel";
import type { SettingsValues } from "../web/settingsValues";

const SVG = "http://www.w3.org/2000/svg";

const num = (v: unknown, d: number): number => (Number.isFinite(Number(v)) ? Number(v) : d);

export function titleOf(v: SettingsValues): { show: boolean; text: string; size: number; bold: boolean; colour: string; align: string } {
    const text = String(v["general.titleText"] ?? "").trim();
    return {
        show: Boolean(v["general.titleShow"]) && text !== "", text, size: num(v["general.titleSize"], 16),
        bold: v["general.titleBold"] !== false, colour: String(v["general.titleColour"] ?? "#1B2733"), align: String(v["general.titleAlign"] ?? "Left")
    };
}

/** The room the title takes at the top of the page, in pixels (0 when there is no title). */
export function titleHeight(v: SettingsValues): number {
    const t = titleOf(v);
    return t.show ? 12 + Math.ceil(t.size * 1.2) + 4 : 0;
}

const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, val] of Object.entries(attrs)) { e.setAttribute(k, String(val)); }
    return e;
};

export function alphaOf(v: SettingsValues): number {
    return 1 - Math.min(100, Math.max(0, num(v["general.backgroundTransparency"], 0))) / 100;
}

/**
 * One SVG for the whole page: background, the engine's diagram below the title, the title, and the border
 * drawn over the top (so it never changes the diagram's size). `fontCss` is an @font-face block to embed,
 * for an image that has to look the same on a machine without the font.
 */
export function composeFrame(engine: SVGSVGElement, v: SettingsValues, options: { fontCss?: string; label?: string } = {}): SVGSVGElement {
    const { width, height } = canvasSize(v);
    const top = titleHeight(v);
    const radius = Math.max(0, num(v["general.borderRadius"], 8));
    const root = el("svg", {
        xmlns: SVG, viewBox: `0 0 ${width} ${height}`, width, height, role: "img", "aria-label": options.label || titleOf(v).text || "Flow diagram"
    }) as SVGSVGElement;
    if (options.fontCss) {
        const defs = el("defs", {});
        const style = el("style", {});
        style.textContent = options.fontCss;
        defs.append(style);
        root.append(defs);
    }
    root.append(el("rect", { width, height, rx: radius, ry: radius, fill: String(v["general.backgroundColour"] ?? "#FFFFFF"), "fill-opacity": alphaOf(v) }));

    engine.setAttribute("x", "0");
    engine.setAttribute("y", String(top));
    engine.setAttribute("width", String(width));
    engine.setAttribute("height", String(height - top));
    root.append(engine);

    const t = titleOf(v);
    if (t.show) {
        const anchor = ({ Left: "start", Centre: "middle", Right: "end" } as Record<string, string>)[t.align] ?? "start";
        const x = anchor === "start" ? 20 : anchor === "middle" ? width / 2 : width - 20;
        const text = el("text", {
            x, y: 12 + t.size, "text-anchor": anchor, "font-size": t.size, "font-weight": t.bold ? 700 : 400,
            "font-family": String(v["labels.labelFontFamily"] ?? "\"Inter\", sans-serif"), fill: t.colour
        });
        text.textContent = t.text;
        root.append(text);
    }
    if (v["general.borderShow"]) {
        const w = Math.max(1, num(v["general.borderWidth"], 1));
        root.append(el("rect", {
            x: w / 2, y: w / 2, width: width - w, height: height - w, rx: Math.max(0, radius - w / 2), ry: Math.max(0, radius - w / 2),
            fill: "none", stroke: String(v["general.borderColour"] ?? "#DDE4EA"), "stroke-width": w, "pointer-events": "none"
        }));
    }
    return root;
}
