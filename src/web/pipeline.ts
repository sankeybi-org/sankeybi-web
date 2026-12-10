// The SankeyBI pipeline without a host: the stages of `Visual.update()` in the Power BI visual
// (parse, transpose, corridors, graph, node edits, colours, layout, justify, straighten, route,
// flow and overflow passes, layering, render), as plain functions over plain inputs.
//
// It is split at the point where the diagram is final but not yet painted:
//   computeGeometry  parse ... route, cached by the engine's own geometryKey
//   paintDiagram     SVG only, no decisions
// Edit-mode actions (arrange, drag commits) live in editing.ts and only change the inputs.
//
// Kept deliberately close to visual.ts so a change there is easy to carry across; the stages that
// depend on the Power BI host (persisting, panels, selection, Lock grid, background image) are
// left out here; the app supplies them (src/app).

import "./shim";
import { computeLayout, LayoutChrome } from "../engine/layout";
import { flowExtentOf, flowPassNeeded, gridPositionOf, pixelPositionOf, unionOf } from "../engine/layoutView";
import { EdgeReserve, LegendPosition } from "../engine/layoutConstants";
import {
    ArrowOptions, Corridor, DisplayUnits, FlowAxis, FlowDirection, FlowRow, Graph, GridWindow, LayoutResult, NodeShape, Point, RoutedBand
} from "../engine/model";
import { axisOf, axisOfDirection, normaliseFlowDirection } from "../engine/flowAxis";
import { VisualFormattingSettingsModel } from "../engine/settings";
import { parseDataView, valueFormatOf } from "../engine/dataParsing";
import { buildGraph } from "../engine/graph";
import { inferCorridors } from "../engine/corridors";
import { FlowPaintDefaults, FlowTypeColours, resolveFlowTypeColours } from "../engine/colours";
import { FlowTypeEdits } from "../engine/flowTypeColours";
import { DiagramRouting, NodeInfill, RouteOverridePoints } from "../engine/routeTypes";
import { draggableHandles } from "../engine/handles";
import { normaliseStyle } from "../engine/routingStyle";
import { routeDiagram } from "../engine/routing";
import { geometryKey } from "../engine/geometryKey";
import { CrossingPairs, paintLayering } from "../engine/layers";
import { straightenNodes } from "../engine/straighten";
import { justifyEnds } from "../engine/justify";
import { labelOptionsFrom, NumberFields } from "../engine/renderLabels";
import { render } from "../engine/render";
import { FlowLabelCorridor } from "../engine/flowLabels";
import { summariseWarnings } from "../engine/warnings";
import { transposedFor, transposeFlows } from "../engine/transpose";
import { arrangeNodes } from "../engine/arrangeNodes";
import { arrangeFlows } from "../engine/arrangeFlows";
import { WaypointDragOptions } from "../engine/interaction";
import {
    handPlacedPositions, NodePositions, RouteHandleKind, RouteOverrides, radiusInForce, withAutoPlacement, withRouteHandle
} from "../engine/positions";
import { applyLabelScope, applyNodeEdits, NodeDataFacts, NodeEdits, portDefaultsOf } from "../engine/nodeEdits";
import { aspectOf, backgroundFilterOf, BackgroundImage } from "../engine/background";
import type { SelectionSink } from "../engine/selection";
import { DEFAULT_FONT_FAMILY } from "../engine/model";
import { textMeasurerFor, valueFormatterFor } from "./formatting";
import { legendBandWidth, setLegendBandWidth } from "./legendBand";
import { fontFrom } from "../engine/renderSupport";
import { DEFAULT_LEGEND_SIZE } from "../engine/model";
import { makePalette, WebPalette } from "./palette";

const MAX_FLOW_PASSES = 3;
const OVERFLOW_TOLERANCE = 1;

/** Everything a diagram depends on. Nothing else is read, so equal inputs mean an equal picture. */
export interface DiagramInput {
    dataView: unknown;
    settings: VisualFormattingSettingsModel;
    width: number;
    height: number;
    nodePositions: NodePositions;
    routeOverrides: RouteOverrides;
    nodeEdits: NodeEdits;
    flowTypeEdits: FlowTypeEdits;
    /** Lock grid: the grid window held, in screen terms (positions.ts keeps it canonical). */
    locked?: GridWindow;
    background?: BackgroundImage;
    /** What painted elements report to (the highlight recorder); absent draws no hooks. */
    selection?: SelectionSink;
    /**
     * A quick draft: skip deciding which route is painted over which where two cross. That step compares every
     * pair of routes and is most of the cost of a large diagram, so a draft is what to show while a slider is being
     * dragged; the full picture follows when the pointer stops.
     */
    draft?: boolean;
    palette?: WebPalette;
    locale?: string;
}

export interface Geometry {
    key: string;
    layout: LayoutResult;
    routed: DiagramRouting;
    order: readonly string[];
    crossings: CrossingPairs;
}

export interface Computed {
    empty: boolean;
    warnings: string[];
    /** One line for the data-quality banner, as the Power BI visual's warning icon shows. */
    summary?: { hover: string; detail: string };
    flows: FlowRow[];
    flowDirection: FlowDirection;
    axis: FlowAxis;
    corridors: Corridor[];
    graph?: Graph;
    /** What a Left or Right legend takes, fitted to its text. */
    legendBand?: number;
    nodeFacts: NodeDataFacts[];
    flowTypeColours?: FlowTypeColours;
    numbers?: NumberFields;
    routingOptions?: ReturnType<typeof routingOptionsOf>;
    geometry?: Geometry;
    layout?: LayoutResult;
    bands?: RoutedBand[];
    infill?: NodeInfill[];
    palette: WebPalette;
}

export function snapStepOf(divisions: number): number {
    const n = Math.floor(divisions);
    return n >= 1 ? 1 / n : 0;
}

function routingOptionsOf(s: VisualFormattingSettingsModel, arrows: ArrowOptions) {
    return {
        curvaturePercent: s.corridorsCard.curvature.value,
        style: normaliseStyle(String(s.corridorsCard.routingStyle.value.value)),
        avoidNodes: s.corridorsCard.avoidNodes.value,
        arrows
    };
}

function overflowOf(layout: LayoutResult, bands: RoutedBand[], width: number, height: number): EdgeReserve | undefined {
    const xs0: number[] = [], ys0: number[] = [], xs1: number[] = [], ys1: number[] = [];
    bands.forEach(b => { xs0.push(b.bounds.minX); ys0.push(b.bounds.minY); xs1.push(b.bounds.maxX); ys1.push(b.bounds.maxY); });
    layout.nodes.forEach(n => { xs0.push(n.x); ys0.push(n.y); xs1.push(n.x + n.width); ys1.push(n.y + n.height); });
    if (xs0.length === 0) { return undefined; }
    const reserve: EdgeReserve = {
        left: Math.max(0, -Math.min(...xs0)),
        top: Math.max(0, -Math.min(...ys0)),
        right: Math.max(0, Math.max(...xs1) - width),
        bottom: Math.max(0, Math.max(...ys1) - height)
    };
    const spill = Math.max(reserve.left, reserve.top, reserve.right, reserve.bottom);
    return spill > OVERFLOW_TOLERANCE ? reserve : undefined;
}

/** The stored grid-unit handles as pixels for one layout (visual.ts `overridesInPixels`). */
export function overridesInPixels(
    layout: LayoutResult, stored: RouteOverrides, curvature: number, axis: FlowAxis
): Map<string, RouteOverridePoints> {
    const out = new Map<string, RouteOverridePoints>();
    stored.forEach((handles, corridorId) => {
        const points: RouteOverridePoints = {};
        (["source", "target", "middle", "detour"] as RouteHandleKind[]).forEach(kind => {
            const p = handles[kind];
            if (p) { points[kind] = pixelPositionOf(layout, p.column, p.row, 0); }
        });
        const radius = radiusInForce(handles, curvature, axis);
        if (radius !== undefined) { points.radius = radius; }
        out.set(corridorId, points);
    });
    return out;
}

/** Corridor id to spine and drawn thickness, for flow labels (visual.ts `flowLabelInputOf`). */
export function flowLabelInputOf(
    corridors: Corridor[], bands: RoutedBand[], spines: Map<string, Point[]>
): FlowLabelCorridor[] {
    const thickness = new Map<string, number>();
    bands.forEach(band => thickness.set(band.corridorId, (thickness.get(band.corridorId) ?? 0) + band.width));
    const out: FlowLabelCorridor[] = [];
    corridors.forEach(corridor => {
        const spine = spines.get(corridor.id);
        const width = thickness.get(corridor.id);
        if (!spine || width === undefined) { return; }
        out.push({ id: corridor.id, value: corridor.value, source: corridor.source, spine, thickness: width, colour: undefined });
    });
    return out;
}

export interface Arranged { nodePositions: NodePositions; routeOverrides: RouteOverrides }

export interface Pipeline {
    compute(input: DiagramInput): Computed;
    /** Arrange nodes, then Arrange flows: the automatic starting layout (visual.ts runArrangeNodes and runArrangeFlows). */
    arrange(input: DiagramInput, flowsOnly?: boolean): Arranged | undefined;
    paint(svg: SVGSVGElement, input: DiagramInput, computed: Computed, extra?: PaintExtras): void;
}

export interface PaintExtras {
    /** Present in edit mode; absent leaves the diagram static. */
    drag?: WaypointDragOptions;
}

/** A pipeline instance keeps the last geometry, so a paint-only change skips layout and routing. */
export function createPipeline(): Pipeline {
    let cached: Geometry | undefined;
    const measureText = textMeasurerFor(DEFAULT_FONT_FAMILY);

    function compute(input: DiagramInput): Computed {
        const { settings: s, width, height } = input;
        const palette = input.palette ?? makePalette();
        const locale = input.locale ?? "en-US";
        const warnings: string[] = [];
        const note = (list: string[]): void => { warnings.push(...list); };

        const flowDirection = normaliseFlowDirection(s.positionsCard.flowDirection.value.value);
        const axis = axisOfDirection(flowDirection);
        const parsed = parseDataView(input.dataView as never);
        note(parsed.warnings);
        const flows = transposeFlows(parsed.flows, transposedFor(axis));
        const empty: Computed = {
            empty: true, warnings, flows, flowDirection, axis, corridors: [], palette, nodeFacts: [],
            summary: summariseWarnings(warnings) ?? undefined
        };
        if (flows.length === 0) { return empty; }

        const { corridors, warnings: corridorWarnings } =
            inferCorridors(flows, portDefaultsOf(input.nodeEdits), flowDirection);
        note(corridorWarnings);
        const { graph, warnings: graphWarnings } = buildGraph(flows, input.nodePositions, axisOf(corridors));
        note(graphWarnings);
        const nodeFacts = applyNodeEdits(graph, input.nodeEdits);
        applyLabelScope(graph, corridors, input.nodeEdits, {
            shown: s.labelsCard.showLabels?.value !== false,
            terminalOnly: Boolean(s.labelsCard.terminalLabelsOnly?.value)
        });
        const flowPaint: FlowPaintDefaults = {
            texture: String(s.corridorsCard.flowTexture.value.value),
            outline: String(s.corridorsCard.flowOutline.value.value)
        };
        const flowTypeColours = resolveFlowTypeColours(
            corridors, palette as never, locale, input.flowTypeEdits, flowPaint);
        note(flowTypeColours.warnings);

        // Numbers, formatted the way the model and the data ask. The largest figure sets Auto units.
        let largest = 0;
        graph.nodes.forEach(node => { largest = Math.max(largest, Math.abs(node.inflow), Math.abs(node.outflow)); });
        const valueFormat = valueFormatOf(input.dataView as never);
        const numbers: NumberFields = {
            valueFormat, locale, measureText,
            formatValue: valueFormatterFor({
                displayUnits: (s.valuesCard.displayUnits?.value?.value ?? "None") as DisplayUnits,
                autoDecimals: s.valuesCard.autoDecimals?.value ?? false,
                decimalPlaces: s.valuesCard.decimalPlaces.value
            }, { valueFormat, locale, largest })
        };
        const arrows: ArrowOptions = {
            heads: s.nodeShapesCard.heads.value,
            tails: s.nodeShapesCard.tails.value,
            angleDegrees: s.nodeShapesCard.angle.value,
            gapPercent: s.nodeShapesCard.gapPercent.value
        };
        const routingOptions = routingOptionsOf(s, arrows);
        const straighten = s.corridorsCard.straighten.value;
        const labelOptions = labelOptionsFrom(s, numbers, flowTypeColours.labels);
        // A side legend takes the room its text needs, not the engine's fixed 130 px (legendBand.ts).
        const legendPosition = s.legendCard.position.value.value as LegendPosition;
        const legendBand = legendBandWidth({
            position: legendPosition, labels: flowTypeColours.order.map(t => flowTypeColours.labels?.get(t) ?? t),
            title: (s.legendCard.titleText?.value ?? "").trim(), font: fontFrom(s.legendCard.font, DEFAULT_LEGEND_SIZE), measure: measureText
        });
        setLegendBandWidth(legendBand);
        const chrome: LayoutChrome = {
            // Not read by layout (it reads the constant); here so the geometry cache key moves with it.
            ...({ legendBand } as object),
            legendVisible: s.legendCard.show.value && flowTypeColours.order.length > 0,
            legendPosition: s.legendCard.position.value.value as LegendPosition,
            nodeShape: s.nodeShapesCard.shape.value.value as NodeShape,
            nodeMinWidthPercent: s.nodeShapesCard.minWidth.value,
            nodeMinHeightPercent: s.nodeShapesCard.minHeight.value,
            nodeShapeFitLabel: s.nodeShapesCard.fitLabel.value,
            nodeShapePaddingPercent: s.nodeShapesCard.padding.value,
            labels: labelOptions,
            arrows,
            flowWidthPercent: s.corridorsCard.flowWidth.value,
            flowBaselineValue: s.corridorsCard.fixedBaseline.value ? s.corridorsCard.baselineValue.value : undefined,
            flowSeparationPercent: s.corridorsCard.flowSeparation.value,
            backdropAspect: input.background ? aspectOf(input.background) : undefined
        };

        // Lock grid holds the window once one has been captured; a background image locks it too.
        const lockGrid = s.positionsCard.lockGrid.value || input.background !== undefined;
        const locked: GridWindow | undefined = lockGrid ? input.locked : undefined;

        // Geometry, reusing the kept result when the engine's own key says nothing that shapes it moved.
        const handPlacedIds = new Set(handPlacedPositions(input.nodePositions).keys());
        const curvature = s.corridorsCard.curvature.value;
        const pixels = (lay: LayoutResult) => overridesInPixels(lay, input.routeOverrides, curvature, axis);
        const key = geometryKey(graph, corridors, {
            width, height, chrome, routing: routingOptions, straighten,
            locked, positionsRaw: JSON.stringify([...input.nodePositions, ...input.routeOverrides]) + (input.draft ? "|draft" : "")
        });
        let geometry = cached?.key === key ? cached : undefined;
        let layout: LayoutResult;
        let bands: RoutedBand[];
        let infill: NodeInfill[];
        if (geometry) {
            ({ layout } = geometry);
            bands = geometry.routed.bands;
            infill = geometry.routed.infill;
        } else {
            layout = computeLayout(graph, corridors, width, height, chrome, undefined, locked);
            let overrides = pixels(layout);
            justifyEnds(layout, handPlacedIds);
            straightenNodes(layout, straighten);
            let routed = routeDiagram(layout, routingOptions, overrides);
            bands = routed.bands;
            infill = routed.infill;
            let window: GridWindow | undefined;
            for (let pass = 0; pass <= MAX_FLOW_PASSES && !locked; pass++) {
                const measured = flowExtentOf(layout, bands);
                if (!measured || !flowPassNeeded(layout, measured)) { break; }
                window = pass < MAX_FLOW_PASSES || !window ? measured : unionOf(window, measured);
                layout = computeLayout(graph, corridors, width, height, chrome, undefined, undefined, window);
                overrides = pixels(layout);
                justifyEnds(layout, handPlacedIds);
                straightenNodes(layout, straighten);
                routed = routeDiagram(layout, routingOptions, overrides);
                bands = routed.bands;
                infill = routed.infill;
            }
            const overflow = locked ? undefined : overflowOf(layout, bands, width, height);
            if (overflow) {
                layout = computeLayout(graph, corridors, width, height, chrome, overflow, locked, window);
                overrides = pixels(layout);
                justifyEnds(layout, handPlacedIds);
                straightenNodes(layout, straighten);
                routed = routeDiagram(layout, routingOptions, overrides);
                bands = routed.bands;
                infill = routed.infill;
            }
            const layering = input.draft
                ? { order: [] as string[], crossings: new Map() as CrossingPairs }
                : paintLayering(layout, bands, routed.centrelines);
            geometry = { key, layout, routed, order: layering.order, crossings: layering.crossings };
            cached = geometry;
        }
        return {
            empty: false, warnings, summary: summariseWarnings(warnings) ?? undefined, flows, flowDirection, axis,
            corridors, graph, legendBand, nodeFacts, flowTypeColours, numbers, routingOptions, geometry, layout, bands, infill, palette
        };
    }

    function paint(svg: SVGSVGElement, input: DiagramInput, c: Computed, extra: PaintExtras = {}): void {
        if (c.empty || !c.geometry || !c.layout || !c.flowTypeColours || !c.routingOptions) { return; }
        setLegendBandWidth(c.legendBand ?? 130);
        const s = input.settings;
        const { routed } = c.geometry;
        const handles = extra.drag && s.positionsCard.showHandles.value
            ? draggableHandles(routed.handles, c.routingOptions.style)
            : new Map();
        render(svg, {
            layout: c.layout,
            bands: c.bands!,
            colorPalette: c.palette as never,
            settings: s,
            flowTypeColours: c.flowTypeColours,
            viewportWidth: input.width,
            viewportHeight: input.height,
            drag: extra.drag,
            routeHandles: handles,
            corridors: c.corridors,
            infill: c.infill,
            paintOrder: c.geometry.order,
            routeGhosts: routed.ghosts,
            crossings: {
                margin: Math.max(0, s.corridorsCard.crossingSeparation.value),
                silhouettes: routed.silhouettes,
                pairs: c.geometry.crossings
            },
            selection: input.selection,
            background: input.background && s.backgroundCard.show.value
                ? {
                    url: input.background.url,
                    transparency: s.backgroundCard.transparency.value,
                    filter: backgroundFilterOf(String(s.backgroundCard.colourMode.value.value),
                        s.backgroundCard.darkColour.value.value, s.backgroundCard.lightColour.value.value)
                }
                : undefined,
            numbers: c.numbers,
            flowLabelInput: flowLabelInputOf(c.corridors, c.bands!, routed.spines)
        });
    }

    function arrange(input: DiagramInput, flowsOnly = false): Arranged | undefined {
        const s = input.settings;
        const flowDirection = normaliseFlowDirection(s.positionsCard.flowDirection.value.value);
        const axis = axisOfDirection(flowDirection);
        const flows = transposeFlows(parseDataView(input.dataView as never).flows, transposedFor(axis));
        if (flows.length === 0) { return undefined; }
        try {
            // Graph, corridors and axis from one set of rows, as the visual does, so they cannot disagree.
            const staging = inferCorridors(flows, portDefaultsOf(input.nodeEdits), flowDirection).corridors;
            const staged = buildGraph(flows, new Map(), axisOf(staging)).graph;
            const nodePositions = flowsOnly ? input.nodePositions : withAutoPlacement(input.nodePositions, arrangeNodes({
                graph: staged, corridors: staging, pinned: handPlacedPositions(input.nodePositions),
                snapStep: snapStepOf(s.positionsCard.snap.value)
            }).positions);
            // Arrange flows needs the layout the new positions produce.
            const placed = compute({ ...input, nodePositions });
            let routeOverrides = input.routeOverrides;
            if (!placed.empty && placed.layout && placed.routingOptions) {
                const layout = placed.layout;
                const fitted = arrangeFlows(layout, placed.routingOptions,
                    overridesInPixels(layout, routeOverrides, s.corridorsCard.curvature.value, axis));
                fitted.overrides.forEach((points, corridorId) => {
                    (["source", "target", "middle"] as RouteHandleKind[]).forEach(kind => {
                        const point = points[kind];
                        if (point) { routeOverrides = withRouteHandle(routeOverrides, corridorId, kind, gridPositionOf(layout, point.x, point.y)); }
                    });
                });
            }
            return { nodePositions, routeOverrides };
        } catch (error) {
            console.error("Arrange failed", error);
            return undefined;
        }
    }

    return { compute, arrange, paint };
}
