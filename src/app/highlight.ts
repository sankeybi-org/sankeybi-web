// Local click-to-highlight, in place of Power BI's cross-filtering. Click a node to light it and the
// routes through it, click a route to light it and its two ends; everything else dims. Click the
// empty diagram (or press Escape) to clear. It works from the data attributes the engine's painted
// elements are marked with (selectionRecorder.ts), so it is the same for a diagram painted on the
// page or in the Worker. Each highlighter holds its own selection, so several diagrams can share a page.

import { consumedByDrag } from "../engine/interaction";

export interface Relation { id: string; source: string; target: string }

type Pick = { kind: "node" | "band"; id: string } | undefined;

const DIM = "0.18";

/** Which key an engine decoration (a label, an outline) belongs to: ["band", id], ["node", id] or ["stripe", id, type]. */
function ownerOf(key: string | null): Pick {
    try {
        const k = JSON.parse(key ?? "") as unknown[];
        if (k[0] === "node") { return { kind: "node", id: String(k[1]) }; }
        if (k[0] === "band" || k[0] === "stripe") { return { kind: "band", id: String(k[1]) }; }
    } catch { /* not a key */ }
    return undefined;
}

export interface Highlighter {
    attach(svg: SVGSVGElement, relations: Relation[], nodeClicked?: (id: string) => void): void;
    apply(svg: SVGSVGElement): void;
    clear(svg?: SVGSVGElement | null): void;
    selectedNodeId(): string | undefined;
}

export function createHighlighter(): Highlighter {
    let selected: Pick;
    let relations: Relation[] = [];

    const scope = (): { bands: Set<string>; nodes: Set<string> } | undefined => {
        if (!selected) { return undefined; }
        const bands = new Set<string>(), nodes = new Set<string>();
        if (selected.kind === "node") {
            nodes.add(selected.id);
            relations.forEach(r => { if (r.source === selected!.id || r.target === selected!.id) { bands.add(r.id); nodes.add(r.source); nodes.add(r.target); } });
        } else {
            bands.add(selected.id);
            const r = relations.find(x => x.id === selected!.id);
            if (r) { nodes.add(r.source); nodes.add(r.target); }
        }
        return { bands, nodes };
    };

    const apply = (svg: SVGSVGElement): void => {
        const sc = scope();
        svg.querySelectorAll<SVGElement>("[data-sb]").forEach(el => {
            const kind = el.getAttribute("data-sb");
            const id = el.getAttribute("data-sb-id") ?? "";
            if (kind === "handle") { el.style.display = sc && !sc.bands.has(id) ? "none" : ""; return; }
            let lit = true;
            if (sc) {
                if (kind === "band") { lit = sc.bands.has(id); }
                else if (kind === "node") { lit = sc.nodes.has(id); }
                else if (kind === "deco") { const o = ownerOf(id); lit = !o || (o.kind === "node" ? sc.nodes.has(o.id) : sc.bands.has(o.id)); }
            }
            el.style.opacity = lit ? "" : DIM;
        });
    };

    return {
        apply,
        attach(svg, rels, nodeClicked) {
            relations = rels;
            // A selection of something that is no longer drawn (a filter removed it) clears itself.
            if (selected && !(selected.kind === "node" ? rels.some(r => r.source === selected!.id || r.target === selected!.id) : rels.some(r => r.id === selected!.id))) { selected = undefined; }
            svg.addEventListener("click", e => {
                const target = e.target as Element | null;
                if (consumedByDrag(target)) { return; }
                const hit = target?.closest<SVGElement>("[data-sb]");
                const kind = hit?.getAttribute("data-sb");
                let pick: Pick;
                if (hit && (kind === "node" || kind === "band")) { pick = { kind, id: hit.getAttribute("data-sb-id")! }; }
                else if (hit && kind === "deco") { pick = ownerOf(hit.getAttribute("data-sb-id")); }
                if (pick && selected && pick.kind === selected.kind && pick.id === selected.id) { pick = undefined; }
                selected = pick;
                apply(svg);
                if (pick?.kind === "node") { nodeClicked?.(pick.id); }
            });
            apply(svg);
        },
        clear(svg) { selected = undefined; if (svg) { apply(svg); } },
        selectedNodeId: () => (selected?.kind === "node" ? selected.id : undefined)
    };
}

/** The app has one diagram on screen, so one highlighter. */
const app = createHighlighter();
export const attachHighlight = app.attach;
export const applyHighlight = app.apply;
export const clearHighlight = app.clear;
export const selectedNodeId = app.selectedNodeId;
