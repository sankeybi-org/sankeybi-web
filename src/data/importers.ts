// Entry points that turn raw input into an ImportResult: text (CSV, TSV, pasted), bytes (a file), JSON.

import { MAX_BYTES, MAX_ROWS, type ImportResult } from "./table";
import { decodeBuffer, delimiterName, detectDelimiter, parseDelimited } from "./csv";
import { detectDecimal, typeTable, type Decimal } from "./typing";
import { tableFromJson, type Json, type JsonOptions } from "./json";

export interface TextOptions {
    delimiter?: string;
    decimal?: Decimal;
    /** 0-based index of the header row; rows above it are skipped. Default 0. */
    headerRow?: number;
    /** The first row is data, not a header: columns are named Column 1, 2, ... */
    noHeader?: boolean;
    source?: "csv" | "paste";
    encoding?: string;
}

export function importText(text: string, options: TextOptions = {}): ImportResult {
    const source = options.source ?? "csv";
    const delimiter = options.delimiter ?? detectDelimiter(text);
    const parsed = parseDelimited(text, delimiter, MAX_ROWS + 2 + (options.headerRow ?? 0));
    const skip = options.headerRow ?? 0;
    const rows = parsed.rows.slice(skip);
    if (rows.length === 0) { throw new Error("There is no data in this input."); }
    const width = Math.max(...rows.slice(0, 200).map(r => r.length));
    const headers = options.noHeader ? Array.from({ length: width }, () => "") : rows[0];
    const body = (options.noHeader ? rows : rows.slice(1)).map(r => r.length >= width ? r : [...r, ...Array(width - r.length).fill("")]);
    if (body.length === 0) { throw new Error("The file has a header row but no data rows."); }

    const totalRows = parsed.totalRows - skip - (options.noHeader ? 0 : 1);
    const truncated = body.length > MAX_ROWS;
    const kept = truncated ? body.slice(0, MAX_ROWS) : body;

    const decimalCells = kept.slice(0, 3000).flatMap(r => r);
    const decimal = options.decimal ?? detectDecimal(decimalCells, delimiter);
    const table = typeTable(headers.length >= width ? headers : [...headers, ...Array(width - headers.length).fill("")], kept, decimal);

    const notes = [
        `${delimiterName(delimiter)}-separated, ${decimal === "," ? "decimal comma" : "decimal point"}${options.encoding ? `, ${options.encoding}` : ""}.`
    ];
    const warnings: string[] = [];
    if (truncated) { warnings.push(`This file has ${totalRows.toLocaleString("en")} rows. Only the first ${MAX_ROWS.toLocaleString("en")} were loaded.`); }
    for (const c of table.columns) {
        if (c.unreadable > 0) { warnings.push(`Column "${c.name}": ${c.unreadable} cell${c.unreadable === 1 ? " is" : "s are"} not readable as ${c.type === "number" ? "a number" : "a date"}.`); }
    }
    return { table, notes, warnings, detected: { delimiter, decimal, encoding: options.encoding, source }, totalRows, truncated };
}

/** A file's bytes: decoded (UTF-8 or Windows-1252), then read as JSON if it looks like JSON, else as delimited text. */
export function importBytes(buffer: ArrayBuffer, fileName: string, options: TextOptions & JsonOptions = {}): ImportResult {
    if (buffer.byteLength > MAX_BYTES) {
        throw new Error(`This file is ${(buffer.byteLength / 1048576).toFixed(0)} MB. The limit is ${MAX_BYTES / 1048576} MB.`);
    }
    const { text, encoding } = decodeBuffer(buffer);
    const trimmed = text.trimStart();
    if (/\.json$/i.test(fileName) || trimmed.startsWith("[") || trimmed.startsWith("{")) {
        try {
            const result = tableFromJson(JSON.parse(text) as Json, options);
            result.notes.unshift(`JSON, ${encoding}.`);
            return result;
        } catch (error) {
            if (/\.json$/i.test(fileName)) {
                throw error instanceof SyntaxError ? new Error(`This is not valid JSON: ${error.message}`) : error;
            }
        }
    }
    return importText(text, { ...options, encoding });
}

/** Pasted text: Excel gives tab-separated, anything else is detected like a file. */
export function importPaste(text: string): ImportResult {
    const trimmed = text.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
        try { return tableFromJson(JSON.parse(trimmed) as Json); } catch { /* fall through to text */ }
    }
    return importText(text, { source: "paste", delimiter: text.includes("\t") ? "\t" : undefined });
}
