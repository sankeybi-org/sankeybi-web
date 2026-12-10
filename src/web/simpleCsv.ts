// A deliberately minimal CSV reader for the test fixtures and benchmark scripts, whose files are well formed.
// The app itself imports with src/data/csv.ts (delimiter and encoding detection, decimal commas).

import { dataViewFromRoles, Role, ROLES, RoleColumns } from "./dataview";

export function splitCsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [], cell = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === "\"" && text[i + 1] === "\"") { cell += "\""; i++; }
            else if (c === "\"") { quoted = false; } else { cell += c; }
        } else if (c === "\"") { quoted = true; }
        else if (c === ",") { row.push(cell); cell = ""; }
        else if (c === "\n" || c === "\r") {
            if (c === "\r" && text[i + 1] === "\n") { i++; }
            row.push(cell); rows.push(row); row = []; cell = "";
        } else { cell += c; }
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(v => v !== ""));
}

const NUMERIC: ReadonlySet<Role> = new Set(["value", "flowDisplayOrder", "sourceOrder", "targetOrder"]);
const norm = (h: string) => h.toLowerCase().replace(/[\s_]/g, "");

/** Headers named like the visual's data roles become those roles; everything else is ignored. */
export function dataViewFromCsvText(text: string): unknown {
    const table = splitCsv(text.replace(/^﻿/, ""));
    const header = table[0].map(norm);
    const columns: RoleColumns = {};
    for (const role of ROLES) {
        const at = header.indexOf(norm(role));
        if (at < 0) { continue; }
        columns[role] = table.slice(1).map(r => {
            const raw = (r[at] ?? "").trim();
            if (raw === "") { return null; }
            return NUMERIC.has(role) ? Number(raw) : raw;
        });
    }
    return dataViewFromRoles(columns);
}
