// Field wells: the visual's twelve data roles, and the mapping from table columns to them.
// Mappings store column NAMES, never positions, so a re-imported file with moved or missing columns
// still maps, and a missing one is reported instead of failing.

import type { Role } from "../web/dataview";
import { columnIndex, type ColumnType, type Table } from "./table";

export type { Role } from "../web/dataview";

export interface RoleDef {
    role: Role;
    /** Exactly as the Power BI visual's field well is named. */
    label: string;
    required: boolean;
    /** Column types the well accepts. */
    accepts: ColumnType[];
    /** Short help shown on hover (kept under 160 characters). */
    hint: string;
}

const ANY: ColumnType[] = ["text", "number", "date"];

export const ROLE_DEFS: readonly RoleDef[] = [
    { role: "source", label: "Source", required: true, accepts: ANY, hint: "The node a flow leaves." },
    { role: "target", label: "Target", required: true, accepts: ANY, hint: "The node a flow arrives at." },
    { role: "value", label: "Value", required: true, accepts: ["number"], hint: "The flow's size. Numbers only." },
    { role: "flowType", label: "Flow type", required: false, accepts: ANY, hint: "Splits a flow into typed bands, such as an energy carrier." },
    { role: "sourcePort", label: "Source port", required: false, accepts: ["text"], hint: "Which face a flow leaves from: North, South, East or West." },
    { role: "targetPort", label: "Target port", required: false, accepts: ["text"], hint: "Which face a flow arrives at: North, South, East or West." },
    { role: "sourceOrder", label: "Source order", required: false, accepts: ["number", "text"], hint: "Where a node sits among the others at its stage, or a group name." },
    { role: "targetOrder", label: "Target order", required: false, accepts: ["number", "text"], hint: "Where a node sits among the others at its stage, or a group name." },
    { role: "flowDisplayOrder", label: "Flow display order", required: false, accepts: ["number", "text"], hint: "The stacking order of flow types inside a route." },
    { role: "flowColour", label: "Flow colour", required: false, accepts: ["text", "number"], hint: "A colour for each flow type, such as #FFE066." },
    { role: "sourceIcon", label: "Source icon", required: false, accepts: ["text"], hint: "A small SVG for the source node's label." },
    { role: "targetIcon", label: "Target icon", required: false, accepts: ["text"], hint: "A small SVG for the target node's label." }
];

export type Aggregation = "sum" | "average" | "count";

export interface Mapping {
    /** Role to column name. */
    roles: Partial<Record<Role, string>>;
    aggregation: Aggregation;
}

export const emptyMapping = (): Mapping => ({ roles: {}, aggregation: "sum" });

/** Lower-case, Swedish letters folded to plain ones, everything but letters and digits removed. */
export const normaliseName = (s: string): string =>
    s.toLowerCase().replace(/[åä]/g, "a").replace(/ö/g, "o").replace(/é/g, "e").replace(/[^a-z0-9]/g, "");

// Header words for each role, English and Swedish, already normalised. Longest, most specific first.
const SYNONYMS: Partial<Record<Role, string[]>> = {
    source: ["source", "sourcenode", "from", "fromnode", "origin", "src", "start", "kalla", "fran", "franknut", "avsandare", "ursprung"],
    target: ["target", "targetnode", "to", "tonode", "destination", "dest", "dst", "end", "till", "mal", "malnod", "mottagare"],
    value: ["value", "amount", "quantity", "qty", "flow", "volume", "energy", "size", "weight", "sum", "total", "varde", "belopp", "mangd", "volym", "energi", "flode", "gwh", "twh", "mwh", "pj"],
    flowType: ["flowtype", "type", "category", "carrier", "kind", "series", "energycarrier", "typ", "flodestyp", "kategori", "energislag", "energibarare", "barare", "slag"],
    sourcePort: ["sourceport", "fromport", "outport", "startport", "kallport"],
    targetPort: ["targetport", "toport", "inport", "endport", "malport"],
    sourceOrder: ["sourceorder", "fromorder", "kallordning"],
    targetOrder: ["targetorder", "toorder", "malordning"],
    flowDisplayOrder: ["flowdisplayorder", "flowdisplay", "typeorder", "displayorder", "flowordning"],
    flowColour: ["flowcolour", "flowcolor", "colour", "color", "typecolour", "typecolor", "farg", "flodesfarg"],
    sourceIcon: ["sourceicon", "fromicon", "kallikon"],
    targetIcon: ["targeticon", "toicon", "malikon"]
};

export interface Suggestion {
    mapping: Mapping;
    /** Per role: how sure the match is. "guess" means positional, not by name. */
    confidence: Partial<Record<Role, "name" | "guess">>;
}

function scoreName(column: string, role: Role): number {
    const n = normaliseName(column);
    const words = SYNONYMS[role] ?? [];
    const exact = words.indexOf(n);
    if (exact >= 0) { return 100 - exact; }
    // A longer header that contains a specific synonym ("Source node name"), but not tiny ones like "to".
    let best = 0;
    words.forEach((w, i) => { if (w.length >= 4 && n.includes(w)) { best = Math.max(best, 60 - i * 0.5); } });
    return best;
}

/** Suggests a mapping from header names, so most people never have to drag. */
export function suggestMapping(table: Table): Suggestion {
    const mapping = emptyMapping();
    const confidence: Suggestion["confidence"] = {};
    const taken = new Set<string>();
    const defs = new Map(ROLE_DEFS.map(d => [d.role, d]));

    const candidates: { role: Role; column: string; score: number }[] = [];
    for (const def of ROLE_DEFS) {
        for (const col of table.columns) {
            if (!def.accepts.includes(col.type)) { continue; }
            const score = scoreName(col.name, def.role);
            if (score > 0) { candidates.push({ role: def.role, column: col.name, score }); }
        }
    }
    // Most certain matches first; specific roles (ports, icons) win over generic ones on a shared column.
    candidates.sort((a, b) => b.score - a.score);
    for (const c of candidates) {
        if (mapping.roles[c.role] !== undefined || taken.has(c.column)) { continue; }
        mapping.roles[c.role] = c.column;
        confidence[c.role] = "name";
        taken.add(c.column);
    }

    // Positional fallback for the three required roles, so a plain three-column file still works.
    const free = (type: ColumnType | "any") => table.columns.filter(c => !taken.has(c.name) && (type === "any" || c.type === type));
    if (!mapping.roles.value) {
        const numeric = free("number");
        const pick = numeric[numeric.length - 1];
        if (pick && defs.get("value")!.accepts.includes(pick.type)) { mapping.roles.value = pick.name; confidence.value = "guess"; taken.add(pick.name); }
    }
    for (const role of ["source", "target"] as const) {
        if (!mapping.roles[role]) {
            const pick = free("text")[0];
            if (pick) { mapping.roles[role] = pick.name; confidence[role] = "guess"; taken.add(pick.name); }
        }
    }

    return { mapping, confidence };
}

export interface MappingProblem { role?: Role; column: string; message: string }

/** Names in the mapping that are not in the table (a column that disappeared), for the "map this field again" prompt. */
export function missingColumns(table: Table, mapping: Mapping): MappingProblem[] {
    const problems: MappingProblem[] = [];
    const check = (column: string | undefined, role?: Role): void => {
        if (column && columnIndex(table, column) < 0) {
            problems.push({ role, column, message: `The column "${column}" is not in the data any more. Map this field again.` });
        }
    };
    (Object.entries(mapping.roles) as [Role, string][]).forEach(([role, column]) => check(column, role));
    return problems;
}

/** Whether every required well is filled (and nothing it points at is missing). */
export function mappingReady(table: Table, mapping: Mapping): boolean {
    if (missingColumns(table, mapping).length > 0) { return false; }
    const r = mapping.roles;
    return !!r.source && !!r.target && (!!r.value || mapping.aggregation === "count");
}

/** Assigns a column to a role, taking it off any other role it was on (one column, one well). */
export function assignRole(mapping: Mapping, role: Role, column: string | undefined): Mapping {
    const roles = { ...mapping.roles };
    if (column === undefined) { delete roles[role]; }
    else {
        for (const [r, c] of Object.entries(roles)) { if (c === column && r !== role) { delete roles[r as Role]; } }
        roles[role] = column;
    }
    return { ...mapping, roles };
}
