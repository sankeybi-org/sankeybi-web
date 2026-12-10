// The data preview table, shared by the import dialog and the Data tab.

import { toCsv } from "../data/exportCsv";
import type { Table, ColumnType } from "../data/table";
import { h, icon, ICONS } from "./dom";

export const TYPE_LABEL: Record<ColumnType, string> = { text: "Text", number: "Number", date: "Date" };

export function typeBadge(type: ColumnType): HTMLElement {
    const glyph = type === "text" ? "Abc" : type === "number" ? "123" : "";
    const b = h("span", { class: `badge ${type}`, title: TYPE_LABEL[type] }, glyph);
    if (type === "date") { b.append(icon(ICONS.calendar, 12)); }
    return b;
}

/** A grid of the first `maxRows` rows. Cells are text nodes; a cell a number column could not read is flagged. */
export function renderGrid(table: Table, maxRows = 200): HTMLElement {
    const head = h("tr", {}, h("th", { class: "rownum" }, "#"),
        ...table.columns.map(c => h("th", { title: `${c.name} (${TYPE_LABEL[c.type]})` }, typeBadge(c.type), c.name)));
    const body = table.rows.slice(0, maxRows).map((row, i) => h("tr", {},
        h("td", { class: "rownum" }, i + 1),
        ...row.map((cell, c) => {
            const col = table.columns[c];
            const unreadable = typeof cell === "string" && col.type !== "text";
            const shown = cell === null ? "" : typeof cell === "number" ? cell.toLocaleString("en", { maximumFractionDigits: 6 }) : cell;
            return h("td", { class: `${col.type === "number" && !unreadable ? "num" : ""} ${unreadable ? "bad" : ""}`.trim(), title: unreadable ? `Not readable as ${col.type}` : undefined }, shown);
        })));
    return h("table", { class: "grid" }, h("thead", {}, head), h("tbody", {}, ...body));
}

export function download(name: string, text: string | Blob, type: string): void {
    const url = URL.createObjectURL(text instanceof Blob ? text : new Blob([text], { type }));
    const a = h("a", { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportCleaned(table: Table, baseName: string): void {
    download(`${baseName.replace(/\.[^.]+$/, "")}-cleaned.csv`, toCsv(table), "text/csv;charset=utf-8");
}
