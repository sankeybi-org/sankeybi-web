// JSON input: a plain array of objects, or an array nested somewhere in the document (picked by a
// path like `data.flows`), with nested fields optionally flattened to `a.b.c`.

import { MAX_ROWS, type Cell, type Column, type ImportResult, type Table } from "./table";
import { cleanHeaders, parseDate } from "./typing";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const isObject = (v: Json | undefined): v is { [key: string]: Json } => typeof v === "object" && v !== null && !Array.isArray(v);
const isRecordArray = (v: Json | undefined): v is Json[] => Array.isArray(v) && v.length > 0 && v.slice(0, 20).every(isObject);

/** Every place in the document that holds an array of objects, as dotted paths ("" is the root). */
export function findRecordPaths(root: Json, maxDepth = 5): { path: string; length: number }[] {
    const found: { path: string; length: number }[] = [];
    const walk = (value: Json, path: string, depth: number): void => {
        if (isRecordArray(value)) { found.push({ path, length: value.length }); return; }
        if (depth >= maxDepth || !isObject(value)) { return; }
        for (const key of Object.keys(value)) { walk(value[key], path ? `${path}.${key}` : key, depth + 1); }
    };
    walk(root, "", 0);
    return found.sort((a, b) => b.length - a.length);
}

export function valueAtPath(root: Json, path: string): Json | undefined {
    if (path === "") { return root; }
    let cur: Json | undefined = root;
    for (const key of path.split(".")) {
        if (!isObject(cur) || !(key in cur)) { return undefined; }
        cur = cur[key];
    }
    return cur;
}

/** `{a:{b:1}}` becomes `{ "a.b": 1 }`; arrays are kept as JSON text so no value is silently lost. */
export function flattenRecord(record: { [key: string]: Json }, flatten: boolean, prefix = "", out: Record<string, Json> = {}): Record<string, Json> {
    for (const key of Object.keys(record)) {
        const name = prefix ? `${prefix}.${key}` : key;
        const v = record[key];
        if (flatten && isObject(v)) { flattenRecord(v, true, name, out); }
        else { out[name] = Array.isArray(v) || isObject(v) ? JSON.stringify(v) : v; }
    }
    return out;
}

export interface JsonOptions { path?: string; flatten?: boolean }

/** Turns parsed JSON into a typed table. Throws a plain-language Error when there is no table in it. */
export function tableFromJson(root: Json, options: JsonOptions = {}): ImportResult {
    const paths = findRecordPaths(root);
    const path = options.path ?? (isRecordArray(root) ? "" : paths[0]?.path);
    const target = path === undefined ? undefined : valueAtPath(root, path);
    if (!Array.isArray(target) || target.length === 0) {
        throw new Error(paths.length === 0
            ? "No list of records was found in this JSON. It needs an array of objects, such as [{\"from\":\"A\",\"to\":\"B\",\"value\":1}]."
            : `Nothing was found at "${options.path}". Lists in this file: ${paths.map(p => p.path || "(top level)").join(", ")}.`);
    }
    const flatten = options.flatten ?? true;
    const warnings: string[] = [];
    const totalRows = target.length;
    const kept = target.slice(0, MAX_ROWS);
    if (totalRows > MAX_ROWS) { warnings.push(`Only the first ${MAX_ROWS.toLocaleString("en")} of ${totalRows.toLocaleString("en")} rows were loaded.`); }

    const records = kept.filter(isObject).map(r => flattenRecord(r, flatten));
    if (records.length < kept.length) { warnings.push(`${kept.length - records.length} items in the list were not objects and were skipped.`); }
    const names: string[] = [];
    const seen = new Set<string>();
    for (const r of records) { for (const k of Object.keys(r)) { if (!seen.has(k)) { seen.add(k); names.push(k); } } }

    const clean = cleanHeaders(names);
    const columns: Column[] = clean.map(name => ({ name, type: "text", unreadable: 0 }));
    const rows: Cell[][] = records.map(r => names.map(k => {
        const v = r[k];
        return v === undefined || v === null ? null : typeof v === "boolean" ? String(v) : (v as Cell);
    }));
    // Column types come from what the JSON said: numbers stay numbers; a text column is a date when it reads as one.
    columns.forEach((col, c) => {
        const cells = rows.map(r => r[c]).filter(v => v !== null);
        if (cells.length === 0) { return; }
        if (cells.every(v => typeof v === "number")) { col.type = "number"; return; }
        if (cells.every(v => typeof v === "string" && parseDate(v) !== null)) { col.type = "date"; return; }
        // Mixed numbers and text: keep as text, and leave numeric-looking strings for the user to see.
        rows.forEach(r => { if (typeof r[c] === "number") { r[c] = String(r[c]); } });
    });
    const table: Table = { columns, rows };
    const notes = [`${records.length.toLocaleString("en")} records${path ? ` from "${path}"` : ""}.`];
    if (paths.length > 1) { notes.push(`Other lists in this file: ${paths.filter(p => p.path !== path).map(p => p.path || "(top level)").join(", ")}.`); }
    return { table, notes, warnings, detected: { source: "json", jsonPaths: paths, jsonPath: path }, totalRows, truncated: totalRows > MAX_ROWS };
}
