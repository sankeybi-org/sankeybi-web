// The one internal table every input is converted into: named, typed columns and rows of cells.

/** Row limit of the Power BI visual (its data window). Rows beyond it are dropped with a warning. */
export const MAX_ROWS = 30000;
/**
 * A diagram beyond these is refused. Measured (docs/performance.md): layout and routing take under 1 s on a desktop
 * and about 3 s on a CPU four times slower at 300 routes, and grow faster than the route count. Above
 * `CROSSING_OFF_ABOVE_ROUTES` the app also holds "Where flows cross" at 0 (safeguards.ts).
 */
export const MAX_NODES = 200;
export const MAX_LINKS = 300;
/** Largest file or fetched response that is read at all. */
export const MAX_BYTES = 25 * 1024 * 1024;
export const MAX_FETCH_BYTES = 5 * 1024 * 1024;

export type ColumnType = "text" | "number" | "date";

/** A number column keeps an unreadable cell as its original string, so it can be reported, not lost. */
export type Cell = string | number | null;

export interface Column {
    name: string;
    type: ColumnType;
    /** Cells in a number or date column that could not be read as that type. */
    unreadable: number;
}

export interface Table {
    columns: Column[];
    rows: Cell[][];
}

export interface ImportResult {
    table: Table;
    /** What was detected, in plain words, for the import summary. */
    notes: string[];
    /** Problems that cost data: truncated rows, unreadable cells. */
    warnings: string[];
    detected: {
        delimiter?: string; decimal?: "." | ","; encoding?: string; source: "csv" | "json" | "paste" | "url";
        /** JSON only: every list of records in the document, and the one used. */
        jsonPaths?: { path: string; length: number }[]; jsonPath?: string;
    };
    totalRows: number;
    truncated: boolean;
}

export const columnIndex = (table: Table, name: string): number => table.columns.findIndex(c => c.name === name);
