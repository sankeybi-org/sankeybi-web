// What painted elements report while the engine draws. In Power BI the selection controller turns
// these into cross-filtering; here they are marked with data attributes so the page can offer local
// click-to-highlight (highlight.ts) whether the diagram was painted on the page or in the Worker.

import type { SelectionSink } from "../engine/selection";

export function makeRecorder(nativeTitles: boolean): SelectionSink {
    const mark = (el: SVGElement, kind: string, id: string, extra?: Record<string, string | undefined>): void => {
        el.setAttribute("data-sb", kind);
        el.setAttribute("data-sb-id", id);
        for (const [k, v] of Object.entries(extra ?? {})) { if (v !== undefined) { el.setAttribute(`data-sb-${k}`, v); } }
    };
    return {
        nativeTitles,
        registerBand: (el, corridorId, _tooltip, dimKey) => mark(el, "band", corridorId, { dim: dimKey }),
        registerNode: (el, nodeId) => mark(el, "node", nodeId),
        registerDecoration: (el, key, dimKey) => mark(el, "deco", key, { dim: dimKey }),
        registerHandle: (el, corridorId) => mark(el, "handle", corridorId)
    };
}
