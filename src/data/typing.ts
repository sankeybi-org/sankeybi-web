// Turning text cells into typed cells: numbers (decimal point or decimal comma), dates, text.

import type { Cell, Column, ColumnType, Table } from "./table";

export type Decimal = "." | ",";

const INVISIBLE_SPACE = /[   \s]/g;
const clean = (raw: string): string => raw.trim().replace(/−/g, "-").replace(INVISIBLE_SPACE, "").replace(/^\+/, "");

const NUMBER_COMMA = /^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?([eE][-+]?\d+)?$/;
const NUMBER_DOT = /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?([eE][-+]?\d+)?$/;

/** Reads a number written with the given decimal mark and optional thousands separators; null if it is not one. */
export function parseNumber(raw: string, decimal: Decimal): number | null {
    const s = clean(raw);
    if (s === "") { return null; }
    if (decimal === ",") {
        if (!NUMBER_COMMA.test(s)) { return null; }
        return Number(s.replace(/\./g, "").replace(",", "."));
    }
    if (!NUMBER_DOT.test(s)) { return null; }
    return Number(s.replace(/,/g, ""));
}

/**
 * Which decimal mark the file uses, by evidence: a comma before one or two digits at the end (or a
 * dot-grouped number with a comma fraction) says comma; the same with a dot says point. A three-digit
 * group like "1,234" is ambiguous and counts for neither. A tie goes to the delimiter: semicolon files
 * are Swedish exports, so comma.
 */
export function detectDecimal(cells: string[], delimiter?: string): Decimal {
    let comma = 0, dot = 0;
    for (const raw of cells) {
        const s = clean(raw);
        if (/^-?\d+,\d{1,2}$/.test(s) || /^-?\d{1,3}(\.\d{3})+,\d+$/.test(s) || /^-?\d+,\d{4,}$/.test(s)) { comma++; }
        else if (/^-?\d+\.\d{1,2}$/.test(s) || /^-?\d{1,3}(,\d{3})+\.\d+$/.test(s) || /^-?\d+\.\d{4,}$/.test(s)) { dot++; }
    }
    if (comma !== dot) { return comma > dot ? "," : "."; }
    return delimiter === ";" ? "," : ".";
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/;
const DMY = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/;
const YMD_COMPACT = /^(\d{4})(\d{2})(\d{2})$/;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const valid = (y: number, m: number, d: number): boolean => {
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};
const pad = (n: number): string => String(n).padStart(2, "0");

/** A date written ISO, day-first (31.12.2024, 31/12/2024), compact (20241231) or with an English month; as ISO text, else null. */
export function parseDate(raw: string): string | null {
    const s = raw.trim();
    let m = ISO_DATE.exec(s);
    if (m && valid(+m[1], +m[2], +m[3])) {
        return m[4] ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}${m[6] ? `:${m[6]}` : ""}` : `${m[1]}-${m[2]}-${m[3]}`;
    }
    m = DMY.exec(s);
    if (m && valid(+m[3], +m[2], +m[1])) { return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`; }
    m = YMD_COMPACT.exec(s);
    if (m && +m[1] >= 1900 && +m[1] <= 2100 && valid(+m[1], +m[2], +m[3])) { return `${m[1]}-${m[2]}-${m[3]}`; }
    m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]*(\d{4})$/.exec(s);
    if (m) {
        const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
        if (month > 0 && valid(+m[3], month, +m[1])) { return `${m[3]}-${pad(month)}-${pad(+m[1])}`; }
    }
    return null;
}

/** A spreadsheet date serial (days since 1899-12-30) as ISO text; used for dates that arrive as numbers. */
export function dateFromSerial(serial: number): string | null {
    if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) { return null; }
    const ms = Math.round((serial - 25569) * 86400000);
    return new Date(ms).toISOString().slice(0, 10);
}

const SHARE_TO_CALL_TYPED = 0.95;

export function detectType(cells: string[], decimal: Decimal): ColumnType {
    const filled = cells.map(c => c.trim()).filter(c => c !== "");
    if (filled.length === 0) { return "text"; }
    const sample = filled.length > 3000 ? filled.filter((_, i) => i % Math.ceil(filled.length / 3000) === 0) : filled;
    const numbers = sample.filter(c => parseNumber(c, decimal) !== null).length;
    if (numbers / sample.length >= SHARE_TO_CALL_TYPED) { return "number"; }
    const dates = sample.filter(c => parseDate(c) !== null).length;
    if (dates / sample.length >= SHARE_TO_CALL_TYPED) { return "date"; }
    return "text";
}

/** Makes names unique and non-empty: blank headers become "Column N", repeats get " (2)". */
export function cleanHeaders(headers: string[]): string[] {
    const seen = new Map<string, number>();
    return headers.map((h, i) => {
        let name = h.replace(/^﻿/, "").trim() || `Column ${i + 1}`;
        const n = (seen.get(name.toLowerCase()) ?? 0) + 1;
        seen.set(name.toLowerCase(), n);
        if (n > 1) { name = `${name} (${n})`; }
        return name;
    });
}

/** Builds the typed table from header names and rows of text cells. */
export function typeTable(headers: string[], rows: string[][], decimal: Decimal): Table {
    const names = cleanHeaders(headers);
    const columns: Column[] = names.map((name, c) => ({
        name, unreadable: 0,
        type: detectType(rows.map(r => r[c] ?? ""), decimal)
    }));
    const typed: Cell[][] = rows.map(r => columns.map((col, c) => {
        const raw = (r[c] ?? "").trim();
        if (raw === "") { return null; }
        if (col.type === "number") {
            const n = parseNumber(raw, decimal);
            if (n === null) { col.unreadable++; return raw; }
            return n;
        }
        if (col.type === "date") {
            const d = parseDate(raw);
            if (d === null) { col.unreadable++; return raw; }
            return d;
        }
        return raw;
    }));
    return { columns, rows: typed };
}
