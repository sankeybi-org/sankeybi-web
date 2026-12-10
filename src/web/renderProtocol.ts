// The messages between the page and the render Worker. Everything here is plain, structured-clonable
// data: settings travel as values (settingsValues.ts), never as model instances.
//
// Stored layout (positions, routes, node edits, the locked grid) is CANONICAL: the left-to-right
// frame the Power BI visual stores, so a project and a layout file mean the same in both. The render
// core turns it to screen terms for the chosen flow direction, and turns what it returns back.

import type { NodePositions, RouteOverrides } from "../engine/positions";
import type { NodeDataFacts, NodeEdits } from "../engine/nodeEdits";
import type { FlowTypeEdits } from "../engine/flowTypeColours";
import type { BackgroundImage } from "../engine/background";
import type { GridWindow, Point } from "../engine/model";
import type { Port } from "../engine/model";
import type { FlowTypeRow } from "../engine/flowColourPanel";
import type { SettingsValues } from "./settingsValues";
import type { DragDescriptor } from "./interactionRecorder";
import type { GridView } from "./attachInteraction";

export interface RenderRequest {
    dataView: unknown;
    settings: SettingsValues;
    width: number;
    height: number;
    nodePositions: NodePositions;
    routeOverrides: RouteOverrides;
    nodeEdits: NodeEdits;
    flowTypeEdits: FlowTypeEdits;
    gridWindow?: GridWindow;
    background?: BackgroundImage;
    /** Edit mode: handles are drawn and elements are marked draggable. */
    editing: boolean;
    /** Arrange nodes and flows first (new data or a changed mapping) and hand the result back. */
    arrange?: "all" | "flows";
    /** Skip the slowest step for a quick picture (pipeline.ts `draft`). */
    draft?: boolean;
    locale?: string;
}

/** What the page needs to know about a route's handles to turn a drop into a stored edit. Plain data only. */
export interface HandleFact {
    source?: { point: Point; angleSnap: boolean };
    target?: { point: Point };
    middle?: { point: Point; axis: "x" | "y"; gesture: boolean };
    cornerReplacesLeads?: boolean;
}

export interface RenderResponse {
    empty: boolean;
    warnings: string[];
    summary?: { hover: string; detail: string };
    /** Well-formed SVG text for the diagram (absent when empty, and on the page where the SVG is live). */
    markup?: string;
    descriptors: DragDescriptor[];
    /** The automatic arrangement, in canonical terms, when one was asked for and succeeded. */
    arranged?: { nodePositions: NodePositions; routeOverrides: RouteOverrides };
    grid?: GridView;
    snapStep: number;
    handleFacts?: Record<string, HandleFact>;
    /** Routes and their ends, for local highlighting. */
    relations?: { id: string; source: string; target: string }[];
    /** What the node and flow editors list. */
    nodeFacts?: NodeDataFacts[];
    flowRows?: FlowTypeRow[];
    defaultPorts?: { out: Port; in: Port };
    /** Lock grid or a background image wants a window held and none is stored: the one to store (canonical). */
    capturedGrid?: GridWindow;
    /** The whole drawing area read through the grid (canonical): what Remove image keeps. */
    chromeFrame?: GridWindow;
    /** Under Fixed flow baseline: the busiest node's throughput at this selection, formatted. */
    baselineText?: string;
    /** Milliseconds spent in the Worker: layout and routing, then painting to text. */
    timing: { compute: number; paint: number };
    error?: string;
}

export interface WorkerMessage { id: number; request: RenderRequest }
export interface WorkerReply { id: number; response: RenderResponse }
