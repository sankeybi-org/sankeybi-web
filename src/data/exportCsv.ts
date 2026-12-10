// "Export cleaned data": the aggregated, validated rows the diagram was drawn from, as CSV.

import type { Cell, Table } from "./table";

/** A text cell that a spreadsheet would run as a formula gets a leading apostrophe. Numbers are left alone. */
function safe(cell: Cell): string {
    if (cell === null) { return ""; }
    if (typeof cell === "number") { return String(cell); }
    return /^[=+\-@\t\r]/.test(cell) && !/^-?\d+([.,]\d+)?$/.test(cell) ? `'${cell}` : cell;
}

const quote = (s: string, delimiter: string): string =>
    s.includes(delimiter) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, "\"\"")}"` : s;

/** UTF-8 CSV with a byte-order mark and CRLF line ends, which is what Excel opens correctly. */
export function toCsv(table: Table, delimiter = ","): string {
    const lines = [table.columns.map(c => quote(c.name, delimiter)).join(delimiter)];
    for (const row of table.rows) { lines.push(row.map(c => quote(safe(c), delimiter)).join(delimiter)); }
    return `﻿${lines.join("\r\n")}\r\n`;
}
