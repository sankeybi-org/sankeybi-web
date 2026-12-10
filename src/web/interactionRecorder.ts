// Worker-only stand-in for the engine's `interaction.ts`.
//
// The engine's renderer calls makeNodeDraggable / makeHandleDraggable / makeCornerDraggable while it
// paints, attaching pointer listeners that close over the layout. A Worker has no pointer input
// and cannot send closures to the page, so the build swaps this module in for the Worker bundle
// (see vite.config.ts). It marks each draggable element with `data-sb-drag="<n>"` and records what
// the real function would have been given, as plain data. The page then calls the real functions
// (attachInteraction.ts) on the parsed SVG. The engine's drag code is not copied or changed.

import type { PositionedNode, Point } from "../engine/model";
import type { AngleSnap, CornerHandle, LeadSide } from "../engine/routeTypes";
import type { RouteHandleKind } from "../engine/positions";

export type DragDescriptor =
    | { t: "node"; node: Pick<PositionedNode, "id" | "x" | "y" | "width" | "height" | "shapeWidth" | "shapeHeight" | "drawnReach"> }
    | { t: "handle"; corridorId: string; kind: RouteHandleKind; axis: "x" | "y"; origin: Point; side?: SideSamples; angleSnap?: AngleSnap }
    | { t: "corner"; corridorId: string; corner: CornerHandle };

/**
 * A Smooth self-loop lead's `toDrawn` and `toStub` are affine along one axis. They are sent as
 * samples (origin, plus one step along each axis) and rebuilt on the page; `exact` records that the
 * samples reproduced the function at a fourth point, so a non-affine one is noticed, not trusted.
 */
export interface SideSamples { drawn: Point; toDrawn: Affine; toStub: Affine; exact: boolean }
interface Affine { o: Point; x: Point; y: Point }

const sample = (f: (p: Point) => Point): { affine: Affine; exact: boolean } => {
    const o = f({ x: 0, y: 0 });
    const x = f({ x: 1, y: 0 });
    const y = f({ x: 0, y: 1 });
    const affine: Affine = { o, x: { x: x.x - o.x, y: x.y - o.y }, y: { x: y.x - o.x, y: y.y - o.y } };
    const probe = f({ x: 3.5, y: -2.25 });
    const exact = Math.abs(probe.x - (o.x + 3.5 * affine.x.x - 2.25 * affine.y.x)) < 1e-6
        && Math.abs(probe.y - (o.y + 3.5 * affine.x.y - 2.25 * affine.y.y)) < 1e-6;
    return { affine, exact };
};

let recorded: DragDescriptor[] = [];

function mark(shape: SVGElement, descriptor: DragDescriptor): void {
    shape.setAttribute("data-sb-drag", String(recorded.length));
    recorded.push(descriptor);
}

/** Returns what the last render recorded and starts a fresh list. */
export function takeDescriptors(): DragDescriptor[] {
    const out = recorded;
    recorded = [];
    return out;
}

export function consumedByDrag(): boolean { return false; }

export function makeNodeDraggable(shape: SVGElement, node: PositionedNode): void {
    const { id, x, y, width, height, shapeWidth, shapeHeight, drawnReach } = node;
    mark(shape, { t: "node", node: { id, x, y, width, height, shapeWidth, shapeHeight, drawnReach } });
}

export function makeHandleDraggable(
    handle: SVGElement, corridorId: string, kind: RouteHandleKind, axis: "x" | "y", origin: Point,
    _svg: SVGSVGElement, _options: unknown, side?: LeadSide, angleSnap?: AngleSnap
): void {
    let samples: SideSamples | undefined;
    if (side) {
        const d = sample(side.toDrawn), s = sample(side.toStub);
        samples = { drawn: side.drawn, toDrawn: d.affine, toStub: s.affine, exact: d.exact && s.exact };
    }
    mark(handle, { t: "handle", corridorId, kind, axis, origin, side: samples, angleSnap });
}

export function makeCornerDraggable(handle: SVGElement, corridorId: string, corner: CornerHandle): void {
    mark(handle, { t: "corner", corridorId, corner });
}


