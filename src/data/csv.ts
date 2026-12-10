// CSV reading: encoding, delimiter, and a proper quote-aware parser. No dependencies.

export interface Decoded { text: string; encoding: string }

/** Decodes file bytes: byte-order marks first, then strict UTF-8, then Windows-1252 (Swedish exports). */
export function decodeBuffer(buffer: ArrayBuffer): Decoded {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
        return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "UTF-8" };
    }
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) { return { text: new TextDecoder("utf-16le").decode(bytes.subarray(2)), encoding: "UTF-16 LE" }; }
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) { return { text: new TextDecoder("utf-16be").decode(bytes.subarray(2)), encoding: "UTF-16 BE" }; }
    try {
        return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "UTF-8" };
    } catch {
        return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "Windows-1252" };
    }
}

const CANDIDATES = [",", ";", "\t", "|"] as const;
export type Delimiter = typeof CANDIDATES[number];
export const delimiterName = (d: string): string => d === "\t" ? "tab" : d === ";" ? "semicolon" : d === "," ? "comma" : d === "|" ? "pipe" : d;

function countOutsideQuotes(line: string, ch: string): number {
    let quoted = false, n = 0;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === "\"") { quoted = !quoted; } else if (!quoted && c === ch) { n++; }
    }
    return n;
}

/**
 * The delimiter that splits the first lines into the same number of cells most consistently. A
 * decimal comma inside a semicolon file varies from line to line, so it loses to the semicolon;
 * where two tie, the one with more cells wins.
 */
export function detectDelimiter(text: string): Delimiter {
    const lines = text.split(/\r\n|\n|\r/).filter(l => l.trim() !== "").slice(0, 60);
    if (lines.length === 0) { return ","; }
    let best: Delimiter = ",", bestScore = -1, bestCount = 0;
    for (const d of CANDIDATES) {
        const counts = lines.map(l => countOutsideQuotes(l, d));
        const tally = new Map<number, number>();
        counts.forEach(c => tally.set(c, (tally.get(c) ?? 0) + 1));
        let modal = 0, frequency = 0;
        tally.forEach((f, c) => { if (c > 0 && (f > frequency || (f === frequency && c > modal))) { modal = c; frequency = f; } });
        const score = frequency / lines.length;
        if (modal > 0 && (score > bestScore + 1e-9 || (Math.abs(score - bestScore) < 1e-9 && modal > bestCount))) {
            best = d; bestScore = score; bestCount = modal;
        }
    }
    return best;
}

export interface Parsed { rows: string[][]; totalRows: number }

/**
 * Splits delimited text into rows of strings. Handles quoted cells, doubled quotes, embedded line
 * breaks and CRLF. Stores at most `limit` rows but keeps counting, so the caller can say how many
 * were left out. Blank rows are skipped.
 */
export function parseDelimited(text: string, delimiter: string, limit = Infinity): Parsed {
    const rows: string[][] = [];
    let total = 0;
    let row: string[] = [];
    let cell = "";
    let quoted = false;
    let started = false;

    const endRow = (): void => {
        row.push(cell);
        cell = "";
        if (row.some(v => v.trim() !== "")) {
            total++;
            if (rows.length < limit) { rows.push(row); }
        }
        row = [];
        started = false;
    };

    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === "\"") {
                if (text[i + 1] === "\"") { cell += "\""; i++; } else { quoted = false; }
            } else { cell += c; }
            continue;
        }
        if (c === "\"" && cell === "") { quoted = true; started = true; }
        else if (c === delimiter) { row.push(cell); cell = ""; started = true; }
        else if (c === "\n" || c === "\r") {
            if (c === "\r" && text[i + 1] === "\n") { i++; }
            endRow();
        } else { cell += c; started = true; }
    }
    if (started || cell !== "" || row.length > 0) { endRow(); }
    return { rows, totalRows: total };
}
