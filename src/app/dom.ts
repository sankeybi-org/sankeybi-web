// Small helpers for building the UI. Everything is created with createElement and textContent, so
// no data value (a column name, a label, a fetched string) can ever become markup.

type Child = Node | string | number | null | undefined | false;
type Props = Partial<Record<string, string | number | boolean | EventListener | null | undefined>>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
        if (value === undefined || value === null || value === false) { continue; }
        if (key.startsWith("on") && typeof value === "function") { el.addEventListener(key.slice(2).toLowerCase(), value as EventListener); }
        else if (key === "class") { el.className = String(value); }
        else if (value === true) { el.setAttribute(key, ""); }
        else { el.setAttribute(key, String(value)); }
    }
    append(el, children);
    return el;
}

export function append(el: Element, children: Child[]): void {
    for (const c of children) {
        if (c === null || c === undefined || c === false) { continue; }
        el.append(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    }
}

export function clear(el: Element): void { el.replaceChildren(); }

const SVG = "http://www.w3.org/2000/svg";

/** A 16px line icon from a path (paths are written here, never taken from data). */
export function icon(path: string, size = 16): SVGSVGElement {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.5");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", path);
    svg.append(p);
    return svg;
}

export const ICONS = {
    upload: "M8 11V3M5 6l3-3 3 3M3 13h10",
    link: "M6.5 9.5a3 3 0 004 0l2-2a3 3 0 00-4-4l-.7.7M9.5 6.5a3 3 0 00-4 0l-2 2a3 3 0 004 4l.7-.7",
    paste: "M6 3h4v2H6zM5 4H4a1 1 0 00-1 1v8a1 1 0 001 1h8a1 1 0 001-1V5a1 1 0 00-1-1h-1",
    table: "M2.5 3.5h11v9h-11zM2.5 7h11M2.5 10h11M6.5 3.5v9",
    close: "M4 4l8 8M12 4l-8 8",
    x: "M4 4l8 8M12 4l-8 8",
    filter: "M2.5 3.5h11L9.5 8.5V13l-3-1.5V8.5z",
    warn: "M8 2.5l6 10.5H2zM8 7v3M8 11.5v.01",
    refresh: "M13 8a5 5 0 11-1.5-3.5M13 3v3h-3",
    chevron: "M5 6l3 3 3-3",
    calendar: "M3 4.5h10v8.5H3zM3 7h10M6 3v3M10 3v3",
    save: "M3 3h8l2 2v8H3zM5 3v3h5V3M5 13V9h6v4",
    panelLeft: "M2.5 3.5h11v9h-11zM6.5 3.5v9",
    panelRight: "M2.5 3.5h11v9h-11zM9.5 3.5v9"
} as const;
