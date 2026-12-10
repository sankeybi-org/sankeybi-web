// The project file: one JSON document holding everything needed to rebuild a diagram except the data
// itself (unless you choose to embed it): which data it came from, how the columns are mapped, the
// filters, every changed setting, and where nodes and routes were put, by id.
//
// The file is versioned (`schemaVersion`). A newer app reads an older file through `migrate`, one small
// function per version step. A file from a newer app than this one is refused with a plain message
// instead of being half-read. Hand placement uses the engine's own stored forms in the left-to-right
// frame, which is also what the Power BI visual stores, so a layout moves between the two.

import type { Aggregation, Mapping, Role } from "../data/mapping";
import { ROLE_DEFS, emptyMapping } from "../data/mapping";
import type { Filter } from "../data/filters";
import type { Cell, Column, ColumnType, Table } from "../data/table";
import { MAX_ROWS } from "../data/table";
import { withoutQuery, urlLooksSecret } from "../data/url";
import {
    parseNodePositions, parseRouteOverrides, parseGridWindow, serialiseNodePositions, serialiseRouteOverrides, serialiseGridWindow,
    type NodePositions, type RouteOverrides
} from "../engine/positions";
import { parseNodeEdits, serialiseNodeEdits, type NodeEdits } from "../engine/nodeEdits";
import { parseFlowTypeColours, serialiseFlowTypeColours, type FlowTypeEdits } from "../engine/flowTypeColours";
import { parseBackground, serialiseBackground, type BackgroundImage } from "../engine/background";
import type { GridWindow } from "../engine/model";
import { DEFAULT_VALUES } from "../app/formatModel";
import type { SettingsValues } from "../web/settingsValues";

export const SCHEMA_VERSION = 1;
export const APP_NAME = "SankeyBI";
export const APP_VERSION = "0.1.0";
const MAX_PROJECT_BYTES = 40 * 1024 * 1024;

export interface ParseOptions { delimiter?: string; decimal?: "." | ","; headerRow?: number; noHeader?: boolean; path?: string; flatten?: boolean }

export interface ProjectSource {
    kind: "file" | "paste" | "url" | "sample";
    name?: string;
    /** The address without its query: a key or token is never written to a file. */
    url?: string;
    /** True when the address had a query that was dropped (it must be typed again). */
    urlQueryDropped?: boolean;
    pollSeconds?: number;
    parse?: ParseOptions;
    /** The data itself, when the project was saved with it. */
    embedded?: { columns: { name: string; type: ColumnType }[]; rows: Cell[][] };
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export interface Project {
    schemaVersion: number;
    app: { name: string; version: string };
    savedAt?: string;
    source: ProjectSource;
    mapping: Mapping;
    filters: Filter[];
    /** Only the settings that differ from the defaults. */
    settings: SettingsValues;
    /** Hand placement and edits, by id, in the left-to-right frame. */
    layout: {
        nodes?: Json;
        routes?: Json;
        grid?: Json;
        nodeEdits?: Json;
        flowTypes?: Json;
    };
    background?: Json;
}

export interface ProjectState {
    sourceKind?: ProjectSource["kind"];
    sourceName?: string;
    url?: string;
    pollSeconds: number;
    parseOptions?: ParseOptions;
    table?: Table;
    mapping: Mapping;
    filters: Filter[];
    settings: SettingsValues;
    nodePositions: NodePositions;
    routeOverrides: RouteOverrides;
    nodeEdits: NodeEdits;
    flowTypeEdits: FlowTypeEdits;
    gridWindow?: GridWindow;
    background?: BackgroundImage;
}

const blob = (text: string): Json | undefined => { try { return text ? JSON.parse(text) as Json : undefined; } catch { return undefined; } };
const unblob = (v: Json | undefined): string => (v === undefined || v === null ? "" : JSON.stringify(v));

export function serialiseProject(s: ProjectState, options: { embedData: boolean }): Project {
    const source: ProjectSource = { kind: s.sourceKind ?? "file", name: s.sourceName, parse: s.parseOptions };
    if (s.url) {
        // A query that looks like a key or token is dropped; an ordinary one (?year=2024) is kept.
        const secret = urlLooksSecret(s.url);
        source.url = secret ? withoutQuery(s.url) : s.url;
        source.urlQueryDropped = secret || undefined;
        if (s.pollSeconds > 0) { source.pollSeconds = s.pollSeconds; }
    }
    if (options.embedData && s.table) {
        source.embedded = { columns: s.table.columns.map(c => ({ name: c.name, type: c.type })), rows: s.table.rows };
    }
    return {
        schemaVersion: SCHEMA_VERSION,
        app: { name: APP_NAME, version: APP_VERSION },
        savedAt: new Date().toISOString(),
        source, mapping: s.mapping, filters: s.filters, settings: s.settings,
        layout: {
            nodes: blob(serialiseNodePositions(s.nodePositions)),
            routes: blob(serialiseRouteOverrides(s.routeOverrides)),
            grid: blob(serialiseGridWindow(s.gridWindow)),
            nodeEdits: blob(serialiseNodeEdits(s.nodeEdits)),
            flowTypes: blob(serialiseFlowTypeColours(s.flowTypeEdits))
        },
        background: blob(serialiseBackground(s.background))
    };
}

// ---------- versions ----------

/** One function per step: `MIGRATIONS[n]` turns a version n project into version n + 1. */
export type Migrations = Record<number, (project: Record<string, unknown>) => Record<string, unknown>>;
export const MIGRATIONS: Migrations = {};

export class ProjectError extends Error {}

/** Brings a parsed project of any older version up to the current one. Throws a ProjectError in plain words. */
export function migrate(input: unknown, migrations: Migrations = MIGRATIONS, latest = SCHEMA_VERSION): Record<string, unknown> {
    if (!input || typeof input !== "object" || Array.isArray(input)) { throw new ProjectError("This is not a SankeyBI project file."); }
    let project = input as Record<string, unknown>;
    const version = project.schemaVersion;
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1) { throw new ProjectError("This file has no valid schema version, so it is not a SankeyBI project."); }
    if (version > latest) { throw new ProjectError(`This project was saved by a newer version of SankeyBI (schema ${version}; this one reads up to ${latest}). Update the app, or open it in the newer one.`); }
    for (let v = version; v < latest; v++) {
        const step = migrations[v];
        if (!step) { throw new ProjectError(`This project is schema ${version} and there is no way to bring it up to ${latest}.`); }
        project = { ...step(project), schemaVersion: v + 1 };
    }
    return project;
}

// ---------- reading ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 500): string | undefined => (typeof v === "string" ? v.slice(0, max) : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const TYPES: ColumnType[] = ["text", "number", "date"];
const ROLES = new Set<string>(ROLE_DEFS.map(d => d.role));

function sanitiseMapping(raw: unknown): Mapping {
    const m = emptyMapping();
    if (!isObj(raw)) { return m; }
    m.aggregation = (["sum", "average", "count"].includes(raw.aggregation as string) ? raw.aggregation : "sum") as Aggregation;
    if (isObj(raw.roles)) {
        for (const [role, column] of Object.entries(raw.roles)) {
            const c = str(column);
            if (ROLES.has(role) && c) { m.roles[role as Role] = c; }
        }
    }
    return m;
}

function sanitiseFilters(raw: unknown): Filter[] {
    if (!Array.isArray(raw)) { return []; }
    const out: Filter[] = [];
    for (const f of raw.slice(0, 50)) {
        if (!isObj(f)) { continue; }
        const column = str(f.column);
        if (!column) { continue; }
        if (f.kind === "values" && Array.isArray(f.include)) { out.push({ column, kind: "values", include: f.include.map(v => String(v).slice(0, 500)).slice(0, 5000) }); }
        else if (f.kind === "range") { out.push({ column, kind: "range", min: num(f.min), max: num(f.max) }); }
    }
    return out;
}

/** Only settings that exist, with the right type; anything else is dropped rather than trusted. */
function sanitiseSettings(raw: unknown): SettingsValues {
    const out: SettingsValues = {};
    if (!isObj(raw)) { return out; }
    for (const [key, value] of Object.entries(raw)) {
        const known = DEFAULT_VALUES[key];
        if (known === undefined || typeof value !== typeof known) { continue; }
        out[key] = typeof value === "string" ? value.slice(0, 400) : value as number | boolean;
    }
    // The two derived header switches follow the settings under them, whatever a hand-edited file says.
    const eff = { ...DEFAULT_VALUES, ...out };
    const derived: SettingsValues = {
        "nodeShapes.showArrows": Boolean(eff["nodeShapes.heads"]) || Boolean(eff["nodeShapes.tails"]),
        "nodeShapes.showShapes": eff["nodeShapes.shape"] !== "None"
    };
    for (const [k, v] of Object.entries(derived)) { if (DEFAULT_VALUES[k] === v) { delete out[k]; } else { out[k] = v; } }
    return out;
}

function sanitiseTable(raw: unknown): Table | undefined {
    if (!isObj(raw) || !Array.isArray(raw.columns) || !Array.isArray(raw.rows)) { return undefined; }
    const columns: Column[] = raw.columns.slice(0, 500).map(c => ({
        name: str(isObj(c) ? c.name : undefined, 200) ?? "Column", unreadable: 0,
        type: (isObj(c) && TYPES.includes(c.type as ColumnType) ? c.type : "text") as ColumnType
    }));
    const rows: Cell[][] = raw.rows.slice(0, MAX_ROWS).filter(Array.isArray).map(r =>
        columns.map((_, i) => { const v = (r as unknown[])[i]; return typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" ? v.slice(0, 2000) : null; }));
    return { columns, rows };
}

export interface LoadedProject {
    source: ProjectSource;
    table?: Table;
    mapping: Mapping;
    filters: Filter[];
    settings: SettingsValues;
    nodePositions: NodePositions;
    routeOverrides: RouteOverrides;
    nodeEdits: NodeEdits;
    flowTypeEdits: FlowTypeEdits;
    gridWindow?: GridWindow;
    background?: BackgroundImage;
}

/** Reads a project file's text: size-capped, migrated, and every part checked before it is used. */
export function parseProject(text: string): LoadedProject {
    if (text.length > MAX_PROJECT_BYTES) { throw new ProjectError("This file is too large to be a project."); }
    let data: unknown;
    try { data = JSON.parse(text); } catch { throw new ProjectError("This file is not valid JSON, so it is not a SankeyBI project."); }
    const p = migrate(data);
    const src = isObj(p.source) ? p.source : {};
    const kind = (["file", "paste", "url", "sample"].includes(src.kind as string) ? src.kind : "file") as ProjectSource["kind"];
    const url = str(src.url, 2000);
    const source: ProjectSource = {
        kind, name: str(src.name, 300), url: url && /^https?:\/\//i.test(url) ? url : undefined,
        urlQueryDropped: src.urlQueryDropped === true || undefined, pollSeconds: num(src.pollSeconds),
        parse: isObj(src.parse) ? {
            delimiter: str(src.parse.delimiter, 4), decimal: src.parse.decimal === "," ? "," : src.parse.decimal === "." ? "." : undefined,
            headerRow: num(src.parse.headerRow), noHeader: src.parse.noHeader === true || undefined, path: str(src.parse.path, 300), flatten: typeof src.parse.flatten === "boolean" ? src.parse.flatten : undefined
        } : undefined
    };
    const layout = isObj(p.layout) ? p.layout : {};
    return {
        source,
        table: sanitiseTable(src.embedded),
        mapping: sanitiseMapping(p.mapping),
        filters: sanitiseFilters(p.filters),
        settings: sanitiseSettings(p.settings),
        // The engine's own readers are total: anything that is not a well-formed blob becomes "nothing stored".
        nodePositions: parseNodePositions(unblob(layout.nodes as Json)),
        routeOverrides: parseRouteOverrides(unblob(layout.routes as Json)),
        gridWindow: parseGridWindow(unblob(layout.grid as Json)),
        nodeEdits: parseNodeEdits(unblob(layout.nodeEdits as Json)),
        flowTypeEdits: parseFlowTypeColours(unblob(layout.flowTypes as Json)),
        background: parseBackground(unblob(p.background as Json))
    };
}
