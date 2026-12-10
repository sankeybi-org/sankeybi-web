// What a drop, a button or an editor changes. Stored layout is canonical (the left-to-right frame),
// while the engine's drag code and the page work in screen terms, so every edit turns the stored
// copy to screen terms, applies the change, and turns it back (the visual's `persistPositions`).

import { axisOfDirection, normaliseFlowDirection } from "../engine/flowAxis";
import {
    withNodeMoved, withRouteHandle, withRouteRadius, withoutStaleRadii, type GridPosition, type RouteHandleKind, type RouteOverrides
} from "../engine/positions";
import {
    transposeEditPorts, transposeOverrides, transposePositions, transposeWindow, transposedFor
} from "../engine/transpose";
import { gridPositionOf, pixelPositionOf } from "../engine/layoutView";
import type { LayoutResult } from "../engine/model";
import { VisualFormattingSettingsModel } from "../engine/settings";
import { withFlowTypeEdit } from "../engine/flowTypeColours";
import type { NodeEdits } from "../engine/nodeEdits";
import type { FlowTypePatch } from "../engine/flowColourPanel";
import type { BackgroundImage } from "../engine/background";
import { effectiveSettings, store } from "./state";

const defaultCurvature = new VisualFormattingSettingsModel().corridorsCard.curvature.value;

export function flowDirectionOf(settings = store.get().settings): ReturnType<typeof normaliseFlowDirection> {
    return normaliseFlowDirection(settings["positions.flowDirection"] ?? "LeftToRight");
}

/** True when the screen frame is the stored frame turned a quarter (a vertical flow direction). */
export const turned = (): boolean => transposedFor(axisOfDirection(flowDirectionOf()));

function screen(): { on: boolean; positions: ReturnType<typeof transposePositions>; overrides: RouteOverrides } {
    const s = store.get();
    const on = turned();
    return { on, positions: transposePositions(s.nodePositions, on), overrides: transposeOverrides(s.routeOverrides, on) };
}

function commit(on: boolean, positions: ReturnType<typeof transposePositions>, overrides: RouteOverrides): void {
    store.set({ nodePositions: transposePositions(positions, on), routeOverrides: transposeOverrides(overrides, on) });
}

const layoutStub = (): LayoutResult | undefined => store.get().last?.grid as unknown as LayoutResult | undefined;

function moveNode(id: string, position: GridPosition): void {
    const { on, positions, overrides } = screen();
    commit(on, withNodeMoved(positions, id, position), overrides);
}

/** Polyline's bend handle is a gesture: it slides both leads together (visual.ts `slideBend`). */
function slideBend(id: string, position: GridPosition | undefined): void {
    const { on, positions, overrides } = screen();
    const layout = layoutStub();
    const facts = store.get().last?.handleFacts?.[id];
    if (!layout || !facts?.middle) { return; }
    const clear = (o: RouteOverrides): RouteOverrides => withRouteHandle(withRouteHandle(o, id, "source", undefined), id, "target", undefined);
    if (position === undefined) { commit(on, positions, clear(overrides)); return; }
    const axis = facts.middle.axis;
    const drop = pixelPositionOf(layout, position.column, position.row, 0);
    const delta = drop[axis] - facts.middle.point[axis];
    const slid = (p: { x: number; y: number }): GridPosition =>
        gridPositionOf(layout, axis === "x" ? p.x + delta : p.x, axis === "x" ? p.y : p.y + delta);
    if (!facts.source || !facts.target) { return; }
    let next = withRouteHandle(overrides, id, "source", slid(facts.source.point));
    next = withRouteHandle(next, id, "target", slid(facts.target.point));
    commit(on, positions, next);
}

function moveHandle(id: string, kind: RouteHandleKind, position: GridPosition | undefined): void {
    const facts = store.get().last?.handleFacts?.[id];
    if (kind === "middle" && facts?.middle?.gesture) { slideBend(id, position); return; }
    const { on, positions, overrides } = screen();
    const layout = layoutStub();
    // An Octilinear lead pins the other lead where it is, so the drop lands where the ghost promised.
    const isLead = kind === "source" || kind === "target";
    if (position && layout && facts && isLead && facts[kind]?.["angleSnap" as never]) {
        const otherKind: RouteHandleKind = kind === "source" ? "target" : "source";
        const other = facts[otherKind];
        if (other) {
            const pinned = gridPositionOf(layout, other.point.x, other.point.y);
            commit(on, positions, withRouteHandle(withRouteHandle(overrides, id, kind, position), id, otherKind, pinned));
            return;
        }
    }
    commit(on, positions, withRouteHandle(overrides, id, kind, position));
}

function resizeCorner(id: string, radius: number | undefined): void {
    const { on, positions, overrides } = screen();
    const curvature = Number(store.get().settings["corridors.curvature"] ?? defaultCurvature);
    let next = withRouteRadius(overrides, id, radius, curvature, axisOfDirection(flowDirectionOf()));
    if (radius === undefined && store.get().last?.handleFacts?.[id]?.cornerReplacesLeads) {
        next = withRouteHandle(withRouteHandle(next, id, "source", undefined), id, "target", undefined);
    }
    commit(on, positions, next);
}

/** Passed to the renderer; the engine's drag code calls these on release only. */
export const dragCallbacks = {
    onCommit: moveNode,
    onMoveHandle: moveHandle,
    onResetHandle: (id: string, kind: RouteHandleKind) => moveHandle(id, kind, undefined),
    onResizeCorner: resizeCorner
};

// ---------- editors (the node editor hands screen-frame ports; the store keeps them canonical) ----------

export function setNodeEdits(screenEdits: NodeEdits): void {
    store.set({ nodeEdits: transposeEditPorts(screenEdits, turned()) });
}
export const resetNodeEdits = (): void => store.set({ nodeEdits: new Map() });

export function patchFlowType(type: string, patch: FlowTypePatch): void {
    store.set(s => ({ flowTypeEdits: withFlowTypeEdit(s.flowTypeEdits, type, patch) }));
}
export const resetFlowTypeEdits = (): void => store.set({ flowTypeEdits: new Map() });

// ---------- background image ----------

/** The picture is stored with the frame the lock will hold; the next render captures it (renderCore.ts). */
export function setBackground(image: BackgroundImage): void {
    store.set({ background: image, gridWindow: undefined });
}

/** Remove image: the diagram keeps its place and scale (the drawing area read through the grid). */
export function removeBackground(): void {
    const s = store.get();
    const frame = s.last?.chromeFrame;
    store.set({ background: undefined, gridWindow: frame ? frame : undefined });
}

/** Lock grid captured (or Remove image's frame): kept canonical already. */
export const holdGrid = (w: ReturnType<typeof transposeWindow> | undefined): void => store.set({ gridWindow: w });

/**
 * Moving the Curvature slider (or turning the diagram) clears every hand-set corner, so all corners follow
 * the slider together (the visual's `clearStaleRadii`). Only in Edit mode, like everything that writes layout.
 */
export function watchStaleRadii(): void {
    store.subscribe((s, p) => {
        if (!s.editing) { return; }
        const was = effectiveSettings(p), now = effectiveSettings(s);
        if (was["corridors.curvature"] === now["corridors.curvature"] && was["positions.flowDirection"] === now["positions.flowDirection"] && s.editing === p.editing) { return; }
        const { on, positions, overrides } = screen();
        const cleared = withoutStaleRadii(overrides, Number(now["corridors.curvature"]), axisOfDirection(flowDirectionOf(s.settings)));
        if (cleared) { commit(on, positions, cleared); }
    });
}
