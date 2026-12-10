import { describe, expect, it, vi } from "vitest";
import { decodeBuffer, detectDelimiter, parseDelimited } from "../src/data/csv";
import { importBytes, importPaste, importText } from "../src/data/importers";
import { findRecordPaths, tableFromJson } from "../src/data/json";
import { dateFromSerial, parseDate, parseNumber } from "../src/data/typing";
import { MAX_LINKS, MAX_ROWS, type Table } from "../src/data/table";
import { assignRole, emptyMapping, mappingReady, missingColumns, suggestMapping, type Mapping } from "../src/data/mapping";
import { buildRoleColumns } from "../src/data/build";
import { distinctValues, numericRange, passingRows } from "../src/data/filters";
import { toCsv } from "../src/data/exportCsv";
import { checkUrl, fetchData, FetchProblem, pollData, urlLooksSecret, withoutQuery } from "../src/data/url";
import { dataViewFromRoles } from "../src/web/dataview";
import { createPipeline, inputFor } from "./helpers";

const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
const latin1 = (s: string) => Uint8Array.from([...s].map(c => c.charCodeAt(0))).buffer as ArrayBuffer;

describe("CSV: Swedish and other real-world files", () => {
    it("reads a semicolon file with decimal commas", () => {
        const r = importText("Källa;Mål;Värde\nVattenkraft;Nät;67,5\nVindkraft;Nät;47,25\n");
        expect(r.detected.delimiter).toBe(";");
        expect(r.detected.decimal).toBe(",");
        expect(r.table.columns.map(c => [c.name, c.type])).toEqual([["Källa", "text"], ["Mål", "text"], ["Värde", "number"]]);
        expect(r.table.rows.map(x => x[2])).toEqual([67.5, 47.25]);
    });

    it("reads thousands separators: spaces, non-breaking spaces and dots", () => {
        const r = importText("a;b;v\nx;y;1 234,5\nx;z;1 000,25\nx;w;2.500,75\n");
        expect(r.table.rows.map(x => x[2])).toEqual([1234.5, 1000.25, 2500.75]);
    });

    it("reads a comma file with decimal points and thousands commas", () => {
        const r = importText("a,b,v\nx,y,\"1,234.5\"\nx,z,3.25\n");
        expect(r.detected.delimiter).toBe(",");
        expect(r.detected.decimal).toBe(".");
        expect(r.table.rows.map(x => x[2])).toEqual([1234.5, 3.25]);
    });

    it("does not mistake the decimal comma for the delimiter", () => {
        expect(detectDelimiter("a;b;c\nx;y;1,5\nx;z;2,5\n")).toBe(";");
        expect(detectDelimiter("a\tb\tc\n1\t2\t3\n")).toBe("\t");
        expect(detectDelimiter("a,b,c\n1,2,3\n")).toBe(",");
    });

    it("decodes UTF-8, UTF-8 with a BOM, and Windows-1252", () => {
        expect(decodeBuffer(enc("Källa;Mål")).encoding).toBe("UTF-8");
        expect(decodeBuffer(new Uint8Array([0xEF, 0xBB, 0xBF, 0x41]).buffer as ArrayBuffer).text).toBe("A");
        const w = decodeBuffer(latin1("K\xE4lla;M\xE5l;V\xE4rde\nB\xF6rje;Nt;1,5"));
        expect(w.encoding).toBe("Windows-1252");
        expect(w.text).toContain("Källa;Mål;Värde");
        const r = importBytes(latin1("K\xE4lla;M\xE5l;V\xE4rde\nB\xF6rje;Nt;1,5"), "x.csv");
        expect(r.table.columns[0].name).toBe("Källa");
        expect(r.table.rows[0][0]).toBe("Börje");
    });

    it("handles quotes, doubled quotes, embedded delimiters and line breaks", () => {
        const { rows } = parseDelimited("a,b\n\"x, y\",\"he said \"\"hi\"\"\"\n\"line1\nline2\",z\r\nlast,row", ",");
        expect(rows).toEqual([["a", "b"], ["x, y", "he said \"hi\""], ["line1\nline2", "z"], ["last", "row"]]);
    });

    it("uses a header that is not on row 1, and files with no header", () => {
        const r = importText("Report 2024\n\nSource,Target,Value\nA,B,1\nB,C,2", { headerRow: 1 });
        expect(r.table.columns.map(c => c.name)).toEqual(["Source", "Target", "Value"]);
        const n = importText("A,B,1\nB,C,2", { noHeader: true });
        expect(n.table.columns.map(c => c.name)).toEqual(["Column 1", "Column 2", "Column 3"]);
        expect(n.table.rows.length).toBe(2);
    });

    it("names blank and repeated headers", () => {
        const r = importText("a,,a\n1,2,3");
        expect(r.table.columns.map(c => c.name)).toEqual(["a", "Column 2", "a (2)"]);
    });

    it("keeps an unreadable cell in a number column and reports it", () => {
        const rows = Array.from({ length: 40 }, (_, i) => `n${i};${i + 1}`).join("\n");
        const r = importText(`name;v\n${rows}\nbad;abc`);
        expect(r.table.columns[1].type).toBe("number");
        expect(r.table.rows[40][1]).toBe("abc");
        expect(r.warnings.join(" ")).toContain("not readable as a number");
    });

    it("limits rows with a clear warning", () => {
        const body = Array.from({ length: MAX_ROWS + 5 }, (_, i) => `a${i},b${i},1`).join("\n");
        const r = importText(`s,t,v\n${body}`);
        expect(r.table.rows.length).toBe(MAX_ROWS);
        expect(r.truncated).toBe(true);
        expect(r.warnings[0]).toContain(`first ${MAX_ROWS.toLocaleString("en")}`);
    });

    it("rejects empty input and header-only files plainly", () => {
        expect(() => importText("")).toThrow(/no data/i);
        expect(() => importText("a,b,c")).toThrow(/no data rows/i);
    });
});

describe("numbers and dates", () => {
    it("parses numbers both ways and rejects look-alikes", () => {
        expect(parseNumber("1.234,56", ",")).toBe(1234.56);
        expect(parseNumber("1,234.56", ".")).toBe(1234.56);
        expect(parseNumber("−5", ".")).toBe(-5);
        expect(parseNumber("1,5", ".")).toBeNull();
        expect(parseNumber("12abc", ".")).toBeNull();
        expect(parseNumber("", ".")).toBeNull();
    });
    it("parses common date forms to ISO", () => {
        expect(parseDate("2024-03-31")).toBe("2024-03-31");
        expect(parseDate("31.03.2024")).toBe("2024-03-31");
        expect(parseDate("31/3/2024")).toBe("2024-03-31");
        expect(parseDate("20240331")).toBe("2024-03-31");
        expect(parseDate("31 Mar 2024")).toBe("2024-03-31");
        expect(parseDate("2024-02-30")).toBeNull();
        expect(parseDate("hello")).toBeNull();
    });
    it("converts spreadsheet date serials", () => {
        expect(dateFromSerial(45382)).toBe("2024-03-31");
        expect(dateFromSerial(-3)).toBeNull();
    });
    it("types a date column", () => {
        const r = importText("when;v\n31.03.2024;1\n01.04.2024;2\n");
        expect(r.table.columns[0].type).toBe("date");
        expect(r.table.rows[0][0]).toBe("2024-03-31");
    });
});

describe("JSON", () => {
    const flows = [{ from: "A", to: "B", value: 1 }, { from: "B", to: "C", value: 2 }];
    it("reads a plain array of objects", () => {
        const r = tableFromJson(flows);
        expect(r.table.columns.map(c => [c.name, c.type])).toEqual([["from", "text"], ["to", "text"], ["value", "number"]]);
    });
    it("finds a nested array and offers the path", () => {
        const doc = { meta: { n: 2 }, data: { flows } };
        expect(findRecordPaths(doc)).toEqual([{ path: "data.flows", length: 2 }]);
        expect(tableFromJson(doc).table.rows.length).toBe(2);
        expect(tableFromJson(doc, { path: "data.flows" }).table.rows.length).toBe(2);
    });
    it("flattens nested fields to a.b.c, or leaves them as text", () => {
        const doc = [{ from: "A", meta: { unit: "GWh", deep: { x: 1 } }, value: 1 }];
        expect(tableFromJson(doc).table.columns.map(c => c.name)).toEqual(["from", "meta.unit", "meta.deep.x", "value"]);
        const flat = tableFromJson(doc, { flatten: false });
        expect(flat.table.columns.map(c => c.name)).toEqual(["from", "meta", "value"]);
        expect(flat.table.rows[0][1]).toBe("{\"unit\":\"GWh\",\"deep\":{\"x\":1}}");
    });
    it("explains when there is no table", () => {
        expect(() => tableFromJson({ a: 1 })).toThrow(/array of objects/);
        expect(() => tableFromJson({ data: { flows } }, { path: "nope" })).toThrow(/data\.flows/);
    });
    it("reads JSON from a file and reports invalid JSON", () => {
        expect(importBytes(enc(JSON.stringify(flows)), "x.json").table.rows.length).toBe(2);
        expect(() => importBytes(enc("{oops"), "x.json")).toThrow(/not valid JSON/);
    });
});

describe("paste", () => {
    it("reads tab-separated text from Excel", () => {
        const r = importPaste("Source\tTarget\tValue\nA\tB\t1,5\nB\tC\t2,5");
        expect(r.detected.delimiter).toBe("\t");
        expect(r.table.rows.map(x => x[2])).toEqual([1.5, 2.5]);
    });
    it("reads pasted CSV and pasted JSON", () => {
        expect(importPaste("a;b;c\n1;2;3").table.columns.length).toBe(3);
        expect(importPaste("[{\"a\":1}]").table.rows.length).toBe(1);
    });
});

describe("mapping suggestions", () => {
    const table = (csv: string): Table => importText(csv).table;
    it("matches English headers", () => {
        const s = suggestMapping(table("From,To,Amount,Carrier\nA,B,1,Wind\nB,C,2,Solar\nC,D,3,Wind"));
        expect(s.mapping.roles).toEqual({ source: "From", target: "To", value: "Amount", flowType: "Carrier" });
        expect(s.confidence.source).toBe("name");
    });
    it("matches Swedish headers with and without diacritics", () => {
        const s = suggestMapping(table("Källa;Mål;Värde;Energislag\nA;B;1;El\nB;C;2;Värme\nC;D;3;El"));
        expect(s.mapping.roles).toEqual({ source: "Källa", target: "Mål", value: "Värde", flowType: "Energislag" });
        const s2 = suggestMapping(table("Fran;Till;Mangd\nA;B;1\nB;C;2\nC;D;3"));
        expect(s2.mapping.roles).toEqual({ source: "Fran", target: "Till", value: "Mangd" });
    });
    it("matches the visual's own role names", () => {
        const s = suggestMapping(table("Source,Target,Value,FlowType,SourcePort,TargetPort,FlowColour\nA,B,1,t,East,West,#fff\nB,C,2,t,East,West,#fff\nC,D,3,t,East,West,#fff"));
        expect(s.mapping.roles).toEqual({
            source: "Source", target: "Target", value: "Value", flowType: "FlowType",
            sourcePort: "SourcePort", targetPort: "TargetPort", flowColour: "FlowColour"
        });
    });
    it("falls back to position for unnamed columns and says it guessed", () => {
        const s = suggestMapping(table("x,y,z\nA,B,1\nB,C,2\nC,D,3"));
        expect(s.mapping.roles).toEqual({ source: "x", target: "y", value: "z" });
        expect(s.confidence.value).toBe("guess");
    });
    it("keeps one column in one well", () => {
        let m = emptyMapping();
        m = assignRole(m, "source", "A");
        m = assignRole(m, "target", "A");
        expect(m.roles).toEqual({ target: "A" });
    });
    it("stores names, so a missing column is reported rather than failing", () => {
        const t = table("From,To,Amount\nA,B,1");
        const m: Mapping = { ...emptyMapping(), roles: { source: "From", target: "To", value: "Gone" } };
        expect(missingColumns(t, m)).toEqual([{ role: "value", column: "Gone", message: expect.stringContaining("Map this field again") }]);
        expect(mappingReady(t, m)).toBe(false);
        const built = buildRoleColumns(t, { mapping: m });
        expect(built.blocked).toContain("Map this field again");
    });
    it("reorders columns without breaking the mapping", () => {
        const a = table("From,To,Amount\nA,B,1");
        const b = table("Amount,To,From\n1,B,A");
        const m = suggestMapping(a).mapping;
        expect(buildRoleColumns(b, { mapping: m }).columns).toEqual(buildRoleColumns(a, { mapping: m }).columns);
    });
});

const links = (csv: string, mapping?: Partial<Mapping>) => {
    const table = importText(csv).table;
    return buildRoleColumns(table, { mapping: { ...suggestMapping(table).mapping, ...mapping } });
};

describe("aggregation, invalid rows and caps", () => {
    const csv = "From,To,Amount\nA,B,10\nA,B,30\nB,C,5\n";
    it("sums duplicate routes by default", () => {
        const r = links(csv);
        expect(r.columns.value).toEqual([40, 5]);
        expect(r.notes.join(" ")).toContain("3 rows were combined into 2 routes (summed)");
        expect(r.warnings).toEqual([]);
    });
    it("can average and count", () => {
        expect(links(csv, { aggregation: "average" }).columns.value).toEqual([20, 5]);
        expect(links(csv, { aggregation: "count" }).columns.value).toEqual([2, 1]);
    });
    it("counts without a value column", () => {
        const t = importText("From,To\nA,B\nA,B\nB,C").table;
        const m: Mapping = { ...emptyMapping(), roles: { source: "From", target: "To" }, aggregation: "count" };
        expect(buildRoleColumns(t, { mapping: m }).columns.value).toEqual([2, 1]);
    });
    it("skips and says why: missing, non-numeric and negative", () => {
        const rows = Array.from({ length: 30 }, (_, i) => `n${i},m${i},${i + 1}`).join("\n");
        const r = links(`From,To,Amount\n${rows}\n,Z,5\nQ,,5\nR,S,-3\nT,U,\nV,W,oops`);
        expect(r.stats.skippedBy).toEqual({ "missing Source": 1, "missing Target": 1, "negative Value": 1, "non-numeric Value": 2 });
        expect(r.warnings).toContain("Row 31: missing Source — skipped.");
        expect(r.columns.source!.length).toBe(30);
        expect(r.stats.rowsSkipped).toBe(5);
    });
    it("keeps cycles and self-loops: the engine draws them, as the Power BI visual does", () => {
        const r = links("From,To,Amount\nA,B,5\nB,C,5\nC,A,5\nA,D,3\nD,D,1");
        expect(r.stats.rowsSkipped).toBe(0);
        const computed = createPipeline().compute(inputFor(dataViewFromRoles(r.columns)));
        expect(computed.empty).toBe(false);
        expect(computed.corridors.length).toBe(5);
    });
    it("refuses a diagram beyond the link cap, in plain words", () => {
        const rows = Array.from({ length: MAX_LINKS + 10 }, (_, i) => `a${i},b${i},1`).join("\n");
        const r = links(`From,To,Amount\n${rows}`);
        expect(r.blocked).toMatch(/limit is \d+ nodes and \d+ routes/);
    });
    it("explains an unfilled well", () => {
        const t = importText("a,b\n1,2").table;
        expect(buildRoleColumns(t, { mapping: emptyMapping() }).blocked).toContain("Source, Target and Value");
    });
});

describe("filters", () => {
    const t = importText("From,To,Amount,Year\nA,B,10,2022\nA,C,20,2023\nB,C,30,2023\n").table;
    const m = suggestMapping(t).mapping;
    it("lists values and ranges", () => {
        expect(distinctValues(t, "Year")[0]).toEqual({ value: "2023", count: 2 });
        expect(numericRange(t, "Amount")).toEqual({ min: 10, max: 30 });
    });
    it("filters by values and by range, and recomputes", () => {
        expect(passingRows(t, [{ column: "From", kind: "values", include: ["A"] }])).toEqual([0, 1]);
        expect(passingRows(t, [{ column: "Amount", kind: "range", min: 15 }])).toEqual([1, 2]);
        expect(passingRows(t, [{ column: "Amount", kind: "range", max: 25 }, { column: "From", kind: "values", include: ["B"] }])).toEqual([]);
        expect(buildRoleColumns(t, { mapping: m, filters: [{ column: "Amount", kind: "range", min: 15 }] }).columns.value).toEqual([20, 30]);
    });
    it("ignores a filter on a column that is gone", () => {
        expect(passingRows(t, [{ column: "Nope", kind: "values", include: [] }])).toEqual([0, 1, 2]);
    });
});

describe("export cleaned data", () => {
    it("writes CSV with quoting, a BOM, and no spreadsheet formulas", () => {
        const t: Table = {
            columns: [{ name: "Source", type: "text", unreadable: 0 }, { name: "Value", type: "number", unreadable: 0 }],
            rows: [["=HYPERLINK(\"x\")", 1.5], ["a, b", -2], ["say \"hi\"", 3]]
        };
        const csv = toCsv(t);
        expect(csv.startsWith("﻿Source,Value\r\n")).toBe(true);
        expect(csv).toContain("'=HYPERLINK(\"\"x\"\")");
        expect(csv).toContain("\"a, b\",-2");
        expect(csv).toContain("\"say \"\"hi\"\"\",3");
    });
});

describe("fetching a data URL", () => {
    const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" }, ...init });
    const ok = [{ from: "A", to: "B", value: 1 }];

    it("accepts https, rejects other schemes, credentials and mixed content", () => {
        expect(checkUrl("https://example.org/data.json", "https:").host).toBe("example.org");
        expect(() => checkUrl("ftp://x/y", "https:")).toThrow(/http and https/);
        expect(() => checkUrl("https://user:pw@x.org/", "https:")).toThrow(/user name or password/);
        expect(() => checkUrl("nonsense", "https:")).toThrow(/not a web address/);
        expect(() => checkUrl("http://example.org/data.json", "https:")).toThrow(/https/);
        expect(checkUrl("http://example.org/data.json", "http:").protocol).toBe("http:");
        expect(checkUrl("http://localhost:8000/d.json", "https:").hostname).toBe("localhost");
    });
    it("recognises URLs that carry a secret and strips the query for saving", () => {
        expect(urlLooksSecret("https://x.org/d?api_key=abc")).toBe(true);
        expect(urlLooksSecret("https://x.org/d?token=abc&y=1")).toBe(true);
        expect(urlLooksSecret("https://x.org/d?year=2024")).toBe(false);
        expect(withoutQuery("https://x.org/d.json?api_key=abc")).toBe("https://x.org/d.json");
    });
    it("fetches JSON with no credentials, referrer or cache", async () => {
        const fetchImpl = vi.fn(async () => json(ok));
        const r = await fetchData("https://x.org/d.json", { fetchImpl: fetchImpl as never, pageProtocol: "https:" });
        expect(r.table.rows.length).toBe(1);
        expect(r.detected.source).toBe("url");
        const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
        expect(init).toMatchObject({ method: "GET", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
        expect(init.headers).toBeUndefined();
    });
    it("reads CSV served as text", async () => {
        const fetchImpl = async () => new Response("a;b;c\nx;y;1,5", { headers: { "content-type": "text/csv" } });
        const r = await fetchData("https://x.org/d.csv", { fetchImpl: fetchImpl as never, pageProtocol: "https:" });
        expect(r.table.rows[0][2]).toBe(1.5);
    });
    it("explains a network or CORS failure in plain language", async () => {
        const fetchImpl = async () => { throw new TypeError("Failed to fetch"); };
        const p = await fetchData("https://x.org/d.json", { fetchImpl: fetchImpl as never, pageProtocol: "https:" }).catch(e => e);
        expect(p).toBeInstanceOf(FetchProblem);
        expect(p.kind).toBe("network");
        expect(p.message).toMatch(/CORS/);
        expect(p.message).toMatch(/download the file/);
    });
    it("caps the size, by header and while streaming", async () => {
        const big = async () => new Response("x".repeat(100), { headers: { "content-length": "999999999", "content-type": "application/json" } });
        const a = await fetchData("https://x.org/d", { fetchImpl: big as never, pageProtocol: "https:", maxBytes: 1000 }).catch(e => e);
        expect(a.kind).toBe("size");
        const stream = async () => new Response("[" + "1,".repeat(2000) + "1]", { headers: { "content-type": "application/json" } });
        const b = await fetchData("https://x.org/d", { fetchImpl: stream as never, pageProtocol: "https:", maxBytes: 1000 }).catch(e => e);
        expect(b.kind).toBe("size");
    });
    it("reports HTTP errors, wrong formats and bad JSON", async () => {
        const e404 = await fetchData("https://x.org/d", { fetchImpl: (async () => new Response("no", { status: 404, statusText: "Not Found" })) as never, pageProtocol: "https:" }).catch(e => e);
        expect(e404.message).toContain("404");
        const html = await fetchData("https://x.org/d", { fetchImpl: (async () => new Response("<html>", { headers: { "content-type": "text/html" } })) as never, pageProtocol: "https:" }).catch(e => e);
        expect(html.kind).toBe("format");
        const bad = await fetchData("https://x.org/d", { fetchImpl: (async () => new Response("{oops", { headers: { "content-type": "application/json" } })) as never, pageProtocol: "https:" }).catch(e => e);
        expect(bad.message).toMatch(/not valid JSON/);
    });
    it("never treats fetched text as markup: labels stay plain text", async () => {
        const evil = [{ from: "<img src=x onerror=alert(1)>", to: "B", value: 1 }];
        const r = await fetchData("https://x.org/d.json", { fetchImpl: (async () => json(evil)) as never, pageProtocol: "https:" });
        expect(r.table.rows[0][0]).toBe("<img src=x onerror=alert(1)>");
    });
    it("polling keeps the last good data when a refresh fails", async () => {
        vi.useFakeTimers();
        let calls = 0;
        const fetchImpl = async () => { calls++; if (calls === 2) { throw new TypeError("offline"); } return json(ok); };
        const data = vi.fn(), error = vi.fn();
        const h = pollData("https://x.org/d.json", 10, data, error, { fetchImpl: fetchImpl as never, pageProtocol: "https:" });
        await vi.advanceTimersByTimeAsync(10000);
        await vi.advanceTimersByTimeAsync(10000);
        await vi.advanceTimersByTimeAsync(10000);
        h.stop();
        vi.useRealTimers();
        expect(data).toHaveBeenCalledTimes(2);
        expect(error).toHaveBeenCalledTimes(1);
        expect(error.mock.calls[0][0].kind).toBe("network");
    });
});
