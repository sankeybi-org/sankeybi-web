// Simple filters and slicers over the table: pick values, or a numeric range. They trigger a recompute.

import { columnIndex, type Cell, type Table } from "./table";

export type Filter =
    | { column: string; kind: "values"; include: string[] }
    | { column: string; kind: "range"; min?: number; max?: number };

export const BLANK = "(blank)";
export const cellLabel = (cell: Cell): string => (cell === null || cell === "" ? BLANK : String(cell));

/** The distinct values of a column with how often each occurs, most common first, capped for the picker. */
export function distinctValues(table: Table, column: string, limit = 200): { value: string; count: number }[] {
    const at = columnIndex(table, column);
    if (at < 0) { return []; }
    const counts = new Map<string, number>();
    for (const row of table.rows) { const k = cellLabel(row[at]); counts.set(k, (counts.get(k) ?? 0) + 1); }
    return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)).slice(0, limit);
}

export function numericRange(table: Table, column: string): { min: number; max: number } | undefined {
    const at = columnIndex(table, column);
    if (at < 0) { return undefined; }
    let min = Infinity, max = -Infinity;
    for (const row of table.rows) { const v = row[at]; if (typeof v === "number") { min = Math.min(min, v); max = Math.max(max, v); } }
    return min <= max ? { min, max } : undefined;
}

/** Indexes of the rows that pass every filter. A filter on a column that no longer exists is ignored. */
export function passingRows(table: Table, filters: Filter[]): number[] {
    const active = filters.map(f => ({ f, at: columnIndex(table, f.column) })).filter(x => x.at >= 0);
    const sets = new Map(active.filter(x => x.f.kind === "values").map(x => [x.f, new Set((x.f as { include: string[] }).include)]));
    const out: number[] = [];
    table.rows.forEach((row, i) => {
        for (const { f, at } of active) {
            if (f.kind === "values") {
                if (!sets.get(f)!.has(cellLabel(row[at]))) { return; }
            } else {
                const v = row[at];
                if (typeof v !== "number") { return; }
                if (f.min !== undefined && v < f.min) { return; }
                if (f.max !== undefined && v > f.max) { return; }
            }
        }
        out.push(i);
    });
    return out;
}

