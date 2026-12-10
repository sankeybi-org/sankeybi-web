// Page side of the drag handoff: finds the elements the Worker marked `data-sb-drag` and calls the
// engine's real drag functions on them, with the grid described as plain numbers.

import type { DragDescriptor, SideSamples } from "./interactionRecorder";
import { makeCornerDraggable, makeHandleDraggable, makeNodeDraggable, WaypointDragOptions } from "../engine/interaction";
import type { LayoutResult, Point, PositionedNode } from "../engine/model";
import type { LeadSide } from "../engine/routeTypes";

/** The only parts of the layout that dragging reads: the affine map between grid units and pixels. */
export interface GridView {
    contentLeft: number; contentTop: number; originColumn: number; originRow: number;
    columnGap: number; rowPitch: number; columnSign: number; rowSign: number;
}

export const gridViewOf = (l: LayoutResult): GridView => ({
    contentLeft: l.contentLeft, contentTop: l.contentTop, originColumn: l.originColumn, originRow: l.originRow,
    columnGap: l.columnGap, rowPitch: l.rowPitch, columnSign: l.columnSign, rowSign: l.rowSign
});

export interface DragSetup {
    grid: GridView;
    snapStep: number;
    viewport: { width: number; height: number };
    /** Called on release; the page forwards these to the Worker as edits. */
    callbacks: Pick<WaypointDragOptions, "onCommit" | "onMoveHandle" | "onResetHandle" | "onResizeCorner">;
}

const apply = (a: { o: Point; x: Point; y: Point }) => (p: Point): Point => ({
    x: a.o.x + p.x * a.x.x + p.y * a.y.x,
    y: a.o.y + p.x * a.x.y + p.y * a.y.y
});

function sideOf(s: SideSamples | undefined): LeadSide | undefined {
    return s && { drawn: s.drawn, toDrawn: apply(s.toDrawn), toStub: apply(s.toStub) };
}

export function attachInteraction(svg: SVGSVGElement, descriptors: DragDescriptor[], setup: DragSetup): void {
    const options: WaypointDragOptions = {
        layout: setup.grid as unknown as LayoutResult,
        snapStep: setup.snapStep,
        viewport: setup.viewport,
        ...setup.callbacks
    };
    svg.querySelectorAll<SVGElement>("[data-sb-drag]").forEach(el => {
        const d = descriptors[Number(el.getAttribute("data-sb-drag"))];
        if (!d) { return; }
        el.removeAttribute("data-sb-drag");
        if (d.t === "node") { makeNodeDraggable(el, d.node as PositionedNode, svg, options); }
        else if (d.t === "handle") {
            makeHandleDraggable(el, d.corridorId, d.kind, d.axis, d.origin, svg, options, sideOf(d.side), d.angleSnap);
        } else { makeCornerDraggable(el, d.corridorId, d.corner, svg, options); }
    });
}
