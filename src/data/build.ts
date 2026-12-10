// From table + mapping + filters to the role columns the engine reads: invalid
// rows are skipped with a warning that says which and why, duplicates are aggregated, caps enforced.

import type { RoleColumns } from "../web/dataview";
import { columnIndex, MAX_LINKS, MAX_NODES, type Cell, type Table } from "./table";
import { passingRows, type Filter } from "./filters";
import { ROLE_DEFS, mappingReady, missingColumns, type Mapping, type Role } from "./mapping";

/** Hook for later table-to-table steps (an unpivot for matrix data); applied before everything else. */
export type TableTransform = (table: Table) => Table;

export interface BuildStats {
    rowsInTable: number;
    rowsAfterFilter: number;
    rowsSkipped: number;
    skippedBy: Record<string, number>;
    links: number;
    nodes: number;
}

export interface BuildResult {
    columns: RoleColumns;
    warnings: string[];
    /** Information, not problems: how rows were combined. Shown in the Data tab, not as a warning. */
    notes: string[];
    stats: BuildStats;
    /** Set when nothing can be drawn yet: a field to map, or a cap exceeded. In plain words. */
    blocked?: string;
    /** The aggregated rows as a table (named by role), for "export cleaned data". */
    cleaned?: Table;
}

export interface BuildOptions {
    mapping: Mapping;
    filters?: Filter[];
    transforms?: TableTransform[];
}

interface LinkRow { row: number; cells: Partial<Record<Role, Cell>> }

const isBlank = (c: Cell | undefined): boolean => c === null || c === undefined || (typeof c === "string" && c.trim() === "");
const emptyStats = (): BuildStats => ({ rowsInTable: 0, rowsAfterFilter: 0, rowsSkipped: 0, skippedBy: {}, links: 0, nodes: 0 });

function linksFromRoles(table: Table, rows: number[], mapping: Mapping): LinkRow[] {
    const at = (Object.entries(mapping.roles) as [Role, string][]).map(([role, column]) => [role, columnIndex(table, column)] as const);
    return rows.map(i => {
        const cells: Partial<Record<Role, Cell>> = {};
        for (const [role, a] of at) { if (a >= 0) { cells[role] = table.rows[i][a]; } }
        return { row: i + 1, cells };
    });
}

export function buildRoleColumns(input: Table, options: BuildOptions): BuildResult {
    const { mapping } = options;
    const table = (options.transforms ?? []).reduce((t, f) => f(t), input);
    const stats = emptyStats();
    stats.rowsInTable = table.rows.length;
    const empty: RoleColumns = {};
    const blocked = (message: string): BuildResult => ({ columns: empty, warnings: [], notes: [], stats, blocked: message });

    const missing = missingColumns(table, mapping);
    if (missing.length > 0) { return blocked(missing[0].message); }
    if (!mappingReady(table, mapping)) {
        return blocked("Fill the Source, Target and Value fields to draw a diagram.");
    }

    const warnings: string[] = [];
    const skippedBy: Record<string, number> = {};
    const skip = (row: number, why: string): void => {
        warnings.push(`Row ${row}: ${why} — skipped.`);
        skippedBy[why] = (skippedBy[why] ?? 0) + 1;
    };

    const rows = passingRows(table, options.filters ?? []);
    stats.rowsAfterFilter = rows.length;
    const links = linksFromRoles(table, rows, mapping);

    const counting = mapping.aggregation === "count";
    const valid: LinkRow[] = [];
    for (const link of links) {
        const { source, target, value } = link.cells;
        if (isBlank(source)) { skip(link.row, "missing Source"); continue; }
        if (isBlank(target)) { skip(link.row, "missing Target"); continue; }
        if (!counting) {
            if (typeof value !== "number" || !Number.isFinite(value)) { skip(link.row, "non-numeric Value"); continue; }
            if (value < 0) { skip(link.row, "negative Value"); continue; }
        }
        valid.push(link);
    }

    // Aggregate rows that agree on every mapped field except the value, as Power BI does.
    const keyRoles = ROLE_DEFS.map(d => d.role).filter(r => r !== "value");
    const groups = new Map<string, { first: LinkRow; sum: number; n: number }>();
    for (const link of valid) {
        const key = JSON.stringify(keyRoles.map(r => link.cells[r] ?? null));
        const v = counting ? 1 : (link.cells.value as number);
        const g = groups.get(key);
        if (g) { g.sum += v; g.n++; } else { groups.set(key, { first: link, sum: v, n: 1 }); }
    }

    const aggregated = [...groups.values()];
    const nodes = new Set<string>();
    aggregated.forEach(g => { nodes.add(String(g.first.cells.source)); nodes.add(String(g.first.cells.target)); });
    stats.links = aggregated.length;
    stats.nodes = nodes.size;
    stats.rowsSkipped = Object.values(skippedBy).reduce((a, b) => a + b, 0);
    stats.skippedBy = skippedBy;

    if (aggregated.length === 0) { return { columns: empty, warnings, notes: [], stats, blocked: "No usable rows are left to draw." }; }
    if (stats.nodes > MAX_NODES || stats.links > MAX_LINKS) {
        return {
            columns: empty, warnings, notes: [], stats,
            blocked: `This would draw ${stats.nodes.toLocaleString("en")} nodes and ${stats.links.toLocaleString("en")} routes. `
                + `The limit is ${MAX_NODES} nodes and ${MAX_LINKS} routes, because a diagram that dense cannot be read or drawn quickly. `
                + "Filter the data or aggregate it first."
        };
    }
    const notes: string[] = [];
    const how = counting ? "counted" : mapping.aggregation === "average" ? "averaged" : "summed";
    if (valid.length > aggregated.length) {
        notes.push(`${valid.length} rows were combined into ${aggregated.length} routes (${how}).`);
    }

    const columns: RoleColumns = {};
    const used = keyRoles.filter(r => aggregated.some(g => !isBlank(g.first.cells[r])));
    for (const role of used) { columns[role] = aggregated.map(g => g.first.cells[role] ?? null); }
    columns.value = aggregated.map(g => mapping.aggregation === "average" ? g.sum / g.n : g.sum);

    const labels = new Map(ROLE_DEFS.map(d => [d.role, d.label]));
    const roleOrder = [...used, "value" as Role];
    const cleaned: Table = {
        columns: roleOrder.map(r => ({ name: labels.get(r)!, type: r === "value" ? "number" : "text", unreadable: 0 })),
        rows: aggregated.map((_, i) => roleOrder.map(r => (columns[r]![i] as Cell)))
    };
    return { columns, warnings, notes, stats, cleaned };
}
