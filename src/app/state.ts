// Application state and the actions that change it. Everything derived from the data (the built
// role columns, warnings, the empty-state message) is recomputed here, once, when the data, the
// mapping or the filters change, so the views only read.

import type { ImportResult } from "../data/table";
import { emptyMapping, mappingReady, suggestMapping, missingColumns, type Mapping } from "../data/mapping";
import { buildRoleColumns, type BuildResult } from "../data/build";
import type { Filter } from "../data/filters";
import type { NodePositions, RouteOverrides } from "../engine/positions";
import type { NodeEdits } from "../engine/nodeEdits";
import type { FlowTypeEdits } from "../engine/flowTypeColours";
import type { BackgroundImage } from "../engine/background";
import type { GridWindow } from "../engine/model";
import type { RenderResponse } from "../web/renderProtocol";
import type { SettingValue, SettingsValues } from "../web/settingsValues";
import { DEFAULT_VALUES } from "./formatModel";
import type { LoadedProject, ParseOptions } from "../project/project";
import { createStore } from "./store";

export type SourceKind = "file" | "paste" | "url" | "sample";

export interface AppState {
    sourceKind?: SourceKind;
    sourceName?: string;
    /** The address being polled; used for this session only if it looks like it carries a key. */
    url?: string;
    pollSeconds: number;
    /** Plain-language message from the last failed refresh; the data shown is the last good data. */
    refreshError?: string;
    refreshedAt?: number;

    imported?: ImportResult;
    parseOptions?: ParseOptions;
    /** A project that was opened and is waiting for its data to be imported. */
    pendingProject?: LoadedProject;
    mapping: Mapping;
    filters: Filter[];
    built?: BuildResult;

    /** Only the settings that differ from DEFAULT_VALUES: what a project stores. */
    settings: SettingsValues;
    /** Hand placement and edits, all CANONICAL (the left-to-right frame the Power BI visual stores). */
    nodePositions: NodePositions;
    routeOverrides: RouteOverrides;
    nodeEdits: NodeEdits;
    flowTypeEdits: FlowTypeEdits;
    gridWindow?: GridWindow;
    background?: BackgroundImage;
    /** The next render arranges first (new data, changed roles, or a button). */
    arrangeNext: false | "all" | "flows";
    /** What the last render reported, for the editors and for turning a drop into an edit. */
    last?: Pick<RenderResponse, "grid" | "handleFacts" | "relations" | "nodeFacts" | "flowRows" | "defaultPorts" | "chromeFrame" | "snapStep" | "baselineText">;

    editing: boolean;
    tab: "diagram" | "data";
    /** How the fixed-size diagram is shown: scaled to fit the window, or a fixed zoom. Not saved. */
    zoom: "fit" | number;
    /** While a slider or box is being changed continuously: show a quick draft until this time (pipeline.ts `draft`). */
    draftUntil: number;
    /** A field picked up with a click, waiting to be put in a well. */
    armedField?: string;
}

export const store = createStore<AppState>({
    pollSeconds: 0,
    mapping: emptyMapping(),
    filters: [],
    settings: {},
    nodePositions: new Map(),
    routeOverrides: new Map(),
    nodeEdits: new Map(),
    flowTypeEdits: new Map(),
    arrangeNext: false,
    editing: true,
    tab: "diagram",
    zoom: "fit",
    draftUntil: 0
});

const rebuild = (s: Pick<AppState, "imported" | "mapping" | "filters">): BuildResult | undefined =>
    s.imported ? buildRoleColumns(s.imported.table, { mapping: s.mapping, filters: s.filters }) : undefined;

/** The part of a mapping that decides which nodes exist and where they sit; a change re-arranges. */
const layoutKey = (m: Mapping): string => JSON.stringify(Object.keys(m.roles).sort().map(k => [k, (m.roles as Record<string, string>)[k]]));

/**
 * A new data set. A fresh start suggests a mapping and clears filters and placement; if a project is
 * waiting for its data (opened before the data was imported), its mapping, filters, settings and layout
 * are applied instead, by column name, and any column that is missing is flagged on its well.
 */
export function loadImport(
    imported: ImportResult,
    source: { kind: SourceKind; name: string; url?: string; pollSeconds?: number; parse?: ParseOptions }
): void {
    const pending = store.get().pendingProject;
    const mapping = pending ? pending.mapping : suggestMapping(imported.table).mapping;
    const filters: Filter[] = pending ? pending.filters : [];
    const next = { imported, mapping, filters };
    const placed = pending ? pending.nodePositions.size > 0 : false;
    store.set({
        ...next, built: rebuild(next), sourceKind: source.kind, sourceName: source.name, url: source.url, parseOptions: source.parse,
        pollSeconds: source.pollSeconds ?? 0, refreshError: undefined, refreshedAt: Date.now(),
        settings: pending ? pending.settings : {},
        nodePositions: pending ? pending.nodePositions : new Map(), routeOverrides: pending ? pending.routeOverrides : new Map(),
        nodeEdits: pending ? pending.nodeEdits : new Map(), flowTypeEdits: pending ? pending.flowTypeEdits : new Map(),
        gridWindow: pending?.gridWindow, background: pending?.background, pendingProject: undefined,
        arrangeNext: placed ? false : "all", armedField: undefined, tab: "diagram", last: undefined
    });
}

/**
 * The same source again (a refresh): the mapping, filters and hand placement stay. Columns that are
 * gone are reported by the field wells ("map this field again"); nothing is reset behind the user.
 */
export function refreshImport(imported: ImportResult): void {
    const s = store.get();
    const next = { imported, mapping: s.mapping, filters: s.filters };
    // A first import that never mapped anything gets a suggestion now that data has arrived.
    const mapping = mappingReady(imported.table, s.mapping) || missingColumns(imported.table, s.mapping).length > 0
        ? s.mapping : suggestMapping(imported.table).mapping;
    store.set({ ...next, mapping, built: rebuild({ ...next, mapping }), refreshError: undefined, refreshedAt: Date.now() });
}

/**
 * "Replace data, keep layout": a different file (or paste, or address) takes the place of the data, and the mapping,
 * filters, settings and hand placement stay. Nodes are matched by name, so a node whose name is still in the data
 * keeps its place, a new name is placed automatically, and a mapped column that is gone is flagged on its well.
 */
export function replaceImport(
    imported: ImportResult,
    source: { kind: SourceKind; name: string; url?: string; pollSeconds?: number; parse?: ParseOptions }
): void {
    refreshImport(imported);
    store.set({ sourceKind: source.kind, sourceName: source.name, url: source.url, parseOptions: source.parse, pollSeconds: source.pollSeconds ?? 0, pendingProject: undefined, armedField: undefined });
}

export function refreshFailed(message: string): void { store.set({ refreshError: message }); }

export function setMapping(mapping: Mapping): void {
    const s = store.get();
    const arrange = layoutKey(mapping) !== layoutKey(s.mapping);
    store.set({ mapping, built: rebuild({ imported: s.imported, mapping, filters: s.filters }), arrangeNext: s.arrangeNext || (arrange ? "all" : false), armedField: undefined });
}

export function setFilters(filters: Filter[]): void {
    const s = store.get();
    store.set({ filters, built: rebuild({ imported: s.imported, mapping: s.mapping, filters }) });
}

/** The renderer arranged nodes and flows: keep what it chose and stop asking. */
export function arranged(nodePositions: NodePositions, routeOverrides: RouteOverrides): void {
    store.set({ nodePositions, routeOverrides, arrangeNext: false });
}

/** Arrange nodes (then flows): nodes placed by hand stay where they are. */
export function requestArrange(): void { store.set({ arrangeNext: "all" }); }
/** Arrange flows: routes dragged by hand stay where they are. */
export function requestArrangeFlows(): void { store.set({ arrangeNext: "flows" }); }
export function resetNodePositions(): void { store.set({ nodePositions: new Map(), arrangeNext: "all" }); }
export function resetRouteHandles(): void { store.set({ routeOverrides: new Map() }); }

/** Every setting with the defaults filled in: what the renderer and the pane read. */
export const effectiveSettings = (s: Pick<AppState, "settings"> = store.get()): SettingsValues => ({ ...DEFAULT_VALUES, ...s.settings });

/**
 * The header switches that are derived from settings under them (the visual's `headerSwitch.ts`, applied
 * as each change is made rather than after a round trip through the host):
 *  - Show arrows is on when Arrow heads or Arrow tails is; flipping it sets both.
 *  - Show shapes is on when Shape is anything but None; flipping it off sets Shape to None, and flipping it
 *    on puts back the shape that was there (Rectangle if none was remembered).
 */
let restoreShape = "Rectangle";

export function derivedChanges(eff: SettingsValues, key: string, value: SettingValue): SettingsValues {
    const changes: SettingsValues = { [key]: value };
    const get = (k: string): SettingValue => (k in changes ? changes[k] : eff[k]);
    switch (key) {
        case "nodeShapes.showArrows":
            changes["nodeShapes.heads"] = value; changes["nodeShapes.tails"] = value; break;
        case "nodeShapes.heads":
        case "nodeShapes.tails":
            changes["nodeShapes.showArrows"] = Boolean(get("nodeShapes.heads")) || Boolean(get("nodeShapes.tails")); break;
        case "nodeShapes.showShapes":
            changes["nodeShapes.shape"] = value ? restoreShape : "None"; break;
        case "nodeShapes.shape":
            if (value !== "None") { restoreShape = String(value); }
            changes["nodeShapes.showShapes"] = value !== "None"; break;
        default: break;
    }
    return changes;
}

export function setSetting(key: string, value: SettingValue): void {
    store.set(s => {
        const settings = { ...s.settings };
        const changes = derivedChanges(effectiveSettings(s), key, value);
        for (const [k, v] of Object.entries(changes)) {
            if (DEFAULT_VALUES[k] === v) { delete settings[k]; } else { settings[k] = v; }
        }
        // Switching Lock grid off releases the held window (a background image keeps it held).
        const release = key === "positions.lockGrid" && value === false && !s.background;
        return release ? { settings, gridWindow: undefined } : { settings };
    });
}

/** "Reset to default" for a card: puts every listed setting back. */
export function resetSettings(keys: string[]): void {
    store.set(s => {
        const settings = { ...s.settings };
        keys.forEach(k => { delete settings[k]; });
        return { settings };
    });
}

let draftTimer: ReturnType<typeof setTimeout> | undefined;
/** A continuous control (a slider being dragged) changed something: draw drafts until it has been still for a moment. */
export function markContinuous(): void {
    store.set({ draftUntil: Date.now() + 450 });
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => store.set({ draftUntil: 0 }), 470);
}
