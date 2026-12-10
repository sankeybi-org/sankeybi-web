// Styled hover details for the diagram: the same facts as the Power BI visual's tooltip (the name, then a
// row for each total or connection), in a box that follows the pointer, instead of the browser's slow plain
// one. The engine already writes those facts as a native <title> on every node and route (what the Tooltips
// card switches on and off), so this reads them from there: no second source, nothing to keep in step.
//
// The <title> is taken off the element once it is read (otherwise the browser would show its own box as well)
// and its text is kept as the element's aria-label, so screen readers still get it. Used by the app and by the
// standalone script; the exported SVG has its own small version (interactive.ts).

export interface TipContent {
    heading: string;
    rows: { label: string; value: string }[];
    notes: string[];
}

const RULE = /^[─—-]{4,}$/;

/** A native title ("Solar\n\nTotal out: 38") as a heading, rows of label and value, and any plain lines. */
export function parseTip(text: string): TipContent {
    const lines = text.split("\n").map(l => l.trimEnd());
    const heading = lines[0] ?? "";
    const rows: TipContent["rows"] = [];
    const notes: string[] = [];
    for (const line of lines.slice(1)) {
        if (line.trim() === "" || RULE.test(line.trim())) { continue; }
        const at = line.lastIndexOf(": ");
        if (at > 0) { rows.push({ label: line.slice(0, at), value: line.slice(at + 2) }); } else { notes.push(line); }
    }
    return { heading, rows, notes };
}

/** The look of the box. One source for the app and the standalone script. */
export const TIP_CSS = `
.sb-tip { position: fixed; z-index: 2147483000; display: none; max-width: 320px; box-sizing: border-box; padding: 8px 10px; pointer-events: none;
  background: #fff; color: #1b2733; border: 1px solid #c9d4dd; border-radius: 6px; box-shadow: 0 4px 14px rgba(15, 30, 45, .18);
  font: 12px/1.4 Inter, system-ui, -apple-system, "Segoe UI", sans-serif; }
.sb-tip-h { font-weight: 600; margin-bottom: 2px; word-break: break-word; }
.sb-tip-row { display: flex; gap: 14px; justify-content: space-between; }
.sb-tip-k { color: #52606d; word-break: break-word; }
.sb-tip-v { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.sb-tip-n { color: #52606d; margin-top: 2px; word-break: break-word; }
`;

export interface Tooltips { attach(svg: SVGSVGElement): void; hide(): void }

/** `container` is where the box lives: the page body, or a diagram's shadow root. */
export function createTooltips(container: Node): Tooltips {
    const box = document.createElement("div");
    box.className = "sb-tip";
    box.setAttribute("role", "tooltip");
    container.appendChild(box);
    const texts = new WeakMap<Element, string>();
    let down = false;

    const hide = (): void => { box.style.display = "none"; };

    const fill = (c: TipContent): void => {
        box.replaceChildren();
        const h = document.createElement("div");
        h.className = "sb-tip-h";
        h.textContent = c.heading;
        box.appendChild(h);
        for (const r of c.rows) {
            const row = document.createElement("div");
            row.className = "sb-tip-row";
            const k = document.createElement("span"); k.className = "sb-tip-k"; k.textContent = r.label;
            const v = document.createElement("span"); v.className = "sb-tip-v"; v.textContent = r.value;
            row.append(k, v);
            box.appendChild(row);
        }
        for (const n of c.notes) {
            const p = document.createElement("div");
            p.className = "sb-tip-n";
            p.textContent = n;
            box.appendChild(p);
        }
    };

    const place = (x: number, y: number): void => {
        box.style.display = "block";
        const w = box.offsetWidth, h = box.offsetHeight;
        const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
        let left = x + 14, top = y + 18;
        if (left + w > vw - 6) { left = Math.max(6, x - w - 14); }
        if (top + h > vh - 6) { top = Math.max(6, y - h - 14); }
        box.style.left = `${left}px`;
        box.style.top = `${top}px`;
    };

    return {
        hide,
        attach(svg) {
            svg.querySelectorAll("[data-sb]").forEach(el => {
                const title = [...el.children].find(c => c.tagName.toLowerCase() === "title");
                if (!title) { return; }
                const text = title.textContent ?? "";
                if (text !== "") { texts.set(el, text); el.setAttribute("aria-label", text.replace(/\n+/g, ". ")); }
                title.remove();
            });
            svg.addEventListener("pointermove", e => {
                if (down) { return; }
                const hit = (e.target as Element | null)?.closest("[data-sb]");
                const text = hit ? texts.get(hit) : undefined;
                if (!text) { hide(); return; }
                fill(parseTip(text));
                place(e.clientX, e.clientY);
            });
            svg.addEventListener("pointerleave", hide);
            svg.addEventListener("pointerdown", () => { down = true; hide(); });
            const up = (): void => { down = false; };
            svg.addEventListener("pointerup", up);
            svg.addEventListener("pointercancel", up);
            svg.addEventListener("lostpointercapture", up);
        }
    };
}

/** Adds the box's styles to the page once (through the style object, so a strict policy is fine). */
export function installTipStyles(doc: Document = document): void {
    try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(TIP_CSS);
        doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
    } catch {
        const style = doc.createElement("style");
        style.textContent = TIP_CSS;
        doc.head.append(style);
    }
}
