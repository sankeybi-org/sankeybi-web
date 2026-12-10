// The one render function both the Worker and the main-thread fallback run: request in, response
// out, with a pipeline (and so a geometry cache) that lives as long as its owner.

import { createPipeline, snapStepOf, type Arranged, type Computed, type DiagramInput } from "./pipeline";
import { modelFrom } from "./settingsValues";
import { gridViewOf } from "./attachInteraction";
import { makeRecorder } from "./selectionRecorder";
import type { DragDescriptor } from "./interactionRecorder";
import type { HandleFact, RenderRequest, RenderResponse } from "./renderProtocol";
import type { MiniElement } from "./miniDom";
import type { WaypointDragOptions } from "../engine/interaction";
import { axisOfDirection, normaliseFlowDirection } from "../engine/flowAxis";
import { DEFAULT_PORTS } from "../engine/model";
import {
    transposeEditPorts, transposeOverrides, transposePositions, transposeWindow, transposedFor
} from "../engine/transpose";
import { aspectOf, letterbox } from "../engine/background";
import { drawingAreaOf, frameOfRect } from "../engine/layoutView";
import { textureColoursFor } from "../engine/render";
import { flowTypeLabel } from "../engine/flowTypeColours";
import type { FlowTypeRow } from "../engine/flowColourPanel";
import type { VisualFormattingSettingsModel } from "../engine/settings";

export interface RenderCore {
    /** Paints into `target` (a MiniElement in the Worker, a real SVG on the page). */
    run(
        request: RenderRequest, target: SVGSVGElement, takeDescriptors?: () => DragDescriptor[],
        /** On the page the engine attaches real drag handlers, which report through these. */
        callbacks?: Pick<WaypointDragOptions, "onCommit" | "onMoveHandle" | "onResetHandle" | "onResizeCorner">
    ): RenderResponse;
}

function handleFactsOf(computed: Computed): Record<string, HandleFact> {
    const out: Record<string, HandleFact> = {};
    computed.geometry?.routed.handles.forEach((h, id) => {
        out[id] = {
            ...(h.source ? { source: { point: h.source.point, angleSnap: Boolean((h.source as { angleSnap?: unknown }).angleSnap) } } : {}),
            ...(h.target ? { target: { point: h.target.point } } : {}),
            ...(h.middle ? { middle: { point: h.middle.point, axis: h.middle.axis, gesture: Boolean((h.middle as { gesture?: unknown }).gesture) } } : {}),
            ...(h.corner?.replacesLeads ? { cornerReplacesLeads: true } : {})
        };
    });
    return out;
}

/** The rows the flow colour editor lists, as the visual builds them (visual.ts refreshPanels). */
function flowRowsOf(computed: Computed, settings: VisualFormattingSettingsModel, input: DiagramInput): FlowTypeRow[] {
    const drawn = computed.flowTypeColours;
    if (!drawn) { return []; }
    const coloursFor = textureColoursFor(settings, computed.palette as never, computed.palette.getColor("sankeybi-corridor").value);
    return drawn.order.map(type => {
        const fromData = drawn.dataColours.get(type);
        const stored = input.flowTypeEdits.get(type);
        const textured = drawn.patterns?.has(type) === true;
        const pair = coloursFor(type, drawn);
        return {
            type,
            drawn: drawn.colours.get(type) ?? "#605e5c",
            shownAs: flowTypeLabel(type, drawn.labels),
            ...(stored?.pattern !== undefined ? { pattern: stored.pattern } : {}),
            ...(stored?.outline !== undefined ? { outline: stored.outline } : {}),
            ...(stored?.ink !== undefined ? { ink: stored.ink } : {}),
            ...(stored?.paper !== undefined ? { paper: stored.paper } : {}),
            ...(textured ? { textured: true, textureIndex: drawn.patterns?.get(type), inkDrawn: pair.ink, paperDrawn: pair.paper } : {}),
            ...(drawn.autoPatterns?.has(type) ? { autoPattern: drawn.autoPatterns.get(type) } : {}),
            ...(drawn.paneOutline !== undefined ? { autoOutline: drawn.paneOutline } : {}),
            ...(fromData !== undefined ? { fromData } : {})
        } as FlowTypeRow;
    });
}

export function createRenderCore(): RenderCore {
    const pipeline = createPipeline();
    return {
        run(request, target, takeDescriptors, callbacks) {
            const settings = modelFrom(request.settings);
            const direction = normaliseFlowDirection(settings.positionsCard.flowDirection.value.value);
            const axis = axisOfDirection(direction);
            // Stored layout is canonical; everything downstream is in screen terms (see renderProtocol.ts).
            const on = transposedFor(axis);
            let input: DiagramInput = {
                dataView: request.dataView, settings, width: request.width, height: request.height,
                nodePositions: transposePositions(request.nodePositions, on),
                routeOverrides: transposeOverrides(request.routeOverrides, on),
                nodeEdits: transposeEditPorts(request.nodeEdits, on),
                flowTypeEdits: request.flowTypeEdits, locale: request.locale,
                locked: request.gridWindow ? transposeWindow(request.gridWindow, on) : undefined,
                background: request.background, draft: request.draft,
                selection: makeRecorder(settings.interactionCard.tooltips.value)
            };
            // First view of new data, or a button: the automatic arrangement, handed back so the page keeps it.
            let arranged: Arranged | undefined;
            if (request.arrange) {
                arranged = pipeline.arrange(input, request.arrange === "flows");
                if (arranged) { input = { ...input, nodePositions: arranged.nodePositions, routeOverrides: arranged.routeOverrides }; }
            }
            const canonical = arranged && {
                nodePositions: transposePositions(arranged.nodePositions, on),
                routeOverrides: transposeOverrides(arranged.routeOverrides, on)
            };
            const snapStep = snapStepOf(settings.positionsCard.snap.value);
            const t0 = performance.now();
            const computed = pipeline.compute(input);
            const t1 = performance.now();
            const base = {
                warnings: computed.warnings, summary: computed.summary, snapStep, arranged: canonical,
                nodeFacts: computed.nodeFacts, defaultPorts: DEFAULT_PORTS[direction]
            };
            if (computed.empty || !computed.layout) {
                return { ...base, empty: true, descriptors: [], timing: { compute: t1 - t0, paint: 0 } };
            }
            // Lock grid, or a background image, wants a window held. With none stored, this layout's own
            // frame is what to hold (the picture's letterboxed rectangle, when there is one), exactly as
            // the visual captures it.
            const layout = computed.layout;
            const wantsLock = settings.positionsCard.lockGrid.value || request.background !== undefined;
            const frame = request.background
                ? frameOfRect(layout, letterbox(layout.chromeBox, aspectOf(request.background))) : layout.frame;
            const capturedGrid = wantsLock && !request.gridWindow ? transposeWindow(frame, on) : undefined;
            const chromeFrame = transposeWindow(frameOfRect(layout, layout.chromeBox), on);

            // In edit mode the engine is given drag options so it draws handles and marks draggables.
            // The callbacks are placeholders in the Worker: the real ones are attached on the page.
            const noop = () => undefined;
            const handlers = callbacks ?? { onCommit: noop, onMoveHandle: noop, onResetHandle: noop, onResizeCorner: noop };
            const editing = request.editing && !settings.positionsCard.lock.value;
            const drag = editing ? {
                layout, snapStep, viewport: { width: request.width, height: request.height },
                bounds: wantsLock && input.locked ? drawingAreaOf(layout) : undefined,
                ...handlers
            } : undefined;
            pipeline.paint(target, input, computed, { drag });
            const t2 = performance.now();
            const markup = typeof (target as unknown as MiniElement).serialise === "function"
                ? (target as unknown as MiniElement).serialise(true) : undefined;
            return {
                ...base, empty: false, markup, descriptors: takeDescriptors?.() ?? [], grid: gridViewOf(layout),
                handleFacts: handleFactsOf(computed),
                relations: computed.corridors.map(c => ({ id: c.id, source: c.source, target: c.target })),
                flowRows: flowRowsOf(computed, settings, input),
                capturedGrid, chromeFrame, baselineText: computed.numbers?.formatValue?.(layout.autoBaseline), timing: { compute: t1 - t0, paint: t2 - t1 }
            };
        }
    };
}
