import { beforeEach, describe, expect, it } from "vitest";
import { importText } from "../src/data/importers";
import { suggestMapping } from "../src/data/mapping";
import { MIGRATIONS, migrate, parseProject, ProjectError, SCHEMA_VERSION, serialiseProject, type ProjectState } from "../src/project/project";
import { serialiseNodePositions } from "../src/engine/positions";
import { loadImport, store } from "../src/app/state";
import { DEFAULT_VALUES } from "../src/app/formatModel";

const csv = "From,To,Amount,Carrier\nA,B,10,Wind\nB,C,5,Solar\n";
const table = importText(csv).table;

const sample = (): ProjectState => ({
    sourceKind: "file", sourceName: "flows.csv", pollSeconds: 0, table,
    mapping: suggestMapping(table).mapping, filters: [{ column: "Carrier", kind: "values", include: ["Wind"] }],
    settings: { "corridors.routingStyle": "Smooth", "legend.show": false, "general.titleText": "Flows" },
    nodePositions: new Map([["A", { column: 1, row: 2 }], ["B", { column: 2.5, row: 1, auto: true }]]),
    routeOverrides: new Map([["A→B", { source: { column: 1.5, row: 2 } }]]),
    nodeEdits: new Map([["A", { label: "Alpha", colour: "#FF8579" }]]),
    flowTypeEdits: new Map([["Wind", { ink: "#005f73" }]]),
    gridWindow: { columnLo: 0, columnHi: 4, rowLo: 0, rowHi: 3 }
});

describe("project file", () => {
    it("round-trips everything that makes a diagram", () => {
        const s = sample();
        const text = JSON.stringify(serialiseProject(s, { embedData: true }));
        const back = parseProject(text);
        expect(back.mapping).toEqual(s.mapping);
        expect(back.filters).toEqual(s.filters);
        expect(back.settings).toEqual(s.settings);
        expect(back.nodePositions).toEqual(s.nodePositions);
        expect(back.routeOverrides).toEqual(s.routeOverrides);
        expect(back.nodeEdits).toEqual(s.nodeEdits);
        expect(back.flowTypeEdits).toEqual(s.flowTypeEdits);
        expect(back.gridWindow).toEqual(s.gridWindow);
        expect(back.table?.rows).toEqual(table.rows);
        expect(back.table?.columns.map(c => [c.name, c.type])).toEqual(table.columns.map(c => [c.name, c.type]));
    });

    it("stores positions by id, in the same form the Power BI visual stores them", () => {
        const s = sample();
        const project = serialiseProject(s, { embedData: false });
        expect(project.schemaVersion).toBe(SCHEMA_VERSION);
        expect(project.layout.nodes).toEqual({ A: [1, 2], B: [2.5, 1, 1] });
        expect(JSON.stringify(project.layout.nodes)).toBe(serialiseNodePositions(s.nodePositions));
        expect(project.source.embedded).toBeUndefined();
    });

    it("writes only changed settings", () => {
        const project = serialiseProject(sample(), { embedData: false });
        expect(Object.keys(project.settings).sort()).toEqual(["corridors.routingStyle", "general.titleText", "legend.show"]);
    });

    it("never writes a key or token from a data address", () => {
        const s = { ...sample(), sourceKind: "url" as const, url: "https://x.org/d.json?api_key=SECRET123&year=2024", pollSeconds: 30 };
        const text = JSON.stringify(serialiseProject(s, { embedData: false }));
        expect(text).not.toContain("SECRET123");
        expect(parseProject(text).source).toMatchObject({ url: "https://x.org/d.json", urlQueryDropped: true, pollSeconds: 30 });
        const plain = JSON.stringify(serialiseProject({ ...s, url: "https://x.org/d.json?year=2024" }, { embedData: false }));
        expect(parseProject(plain).source.url).toBe("https://x.org/d.json?year=2024");
    });

    it("drops settings that do not exist or have the wrong type, and invalid mappings", () => {
        const project = serialiseProject(sample(), { embedData: false }) as unknown as Record<string, any>;
        project.settings = { "corridors.routingStyle": "Smooth", "nope.nothing": 1, "legend.show": "yes", "labels.labelFontSize": "big" };
        project.mapping.roles = { source: "A", bogusRole: "B", target: 5 };
        const back = parseProject(JSON.stringify(project));
        expect(back.settings).toEqual({ "corridors.routingStyle": "Smooth" });
        expect(back.mapping.roles).toEqual({ source: "A" });
    });

    it("treats damaged layout blobs as nothing stored, not as a crash", () => {
        const project = serialiseProject(sample(), { embedData: false }) as unknown as Record<string, any>;
        project.layout = { nodes: "not an object", routes: [1, 2], grid: { columnLo: "x" }, nodeEdits: 7, flowTypes: null };
        const back = parseProject(JSON.stringify(project));
        expect(back.nodePositions.size).toBe(0);
        expect(back.routeOverrides.size).toBe(0);
        expect(back.gridWindow).toBeUndefined();
        expect(back.nodeEdits.size).toBe(0);
    });

    it("rejects files that are not projects, in plain words", () => {
        expect(() => parseProject("not json")).toThrow(/not valid JSON/);
        expect(() => parseProject("[1,2]")).toThrow(/not a SankeyBI project/);
        expect(() => parseProject("{\"a\":1}")).toThrow(/no valid schema version/);
    });

    it("keeps hostile text as data: labels and names are never markup", () => {
        const s = sample();
        s.nodeEdits = new Map([["A", { label: "<img src=x onerror=alert(1)>" }]]);
        s.sourceName = "<script>alert(1)</script>.csv";
        const back = parseProject(JSON.stringify(serialiseProject(s, { embedData: false })));
        expect(back.nodeEdits.get("A")?.label).toBe("<img src=x onerror=alert(1)>");
        expect(back.source.name).toBe("<script>alert(1)</script>.csv");
    });
});

describe("schema versions", () => {
    it("refuses a project from a newer app, and says so", () => {
        expect(() => migrate({ schemaVersion: SCHEMA_VERSION + 1 })).toThrow(ProjectError);
        expect(() => migrate({ schemaVersion: SCHEMA_VERSION + 1 })).toThrow(/newer version/);
    });

    it("walks an old project up to the latest version one step at a time", () => {
        const steps = {
            1: (p: Record<string, unknown>) => ({ ...p, renamed: p.old }),
            2: (p: Record<string, unknown>) => ({ ...p, extra: `v3(${String(p.renamed)})` })
        };
        const out = migrate({ schemaVersion: 1, old: "x" }, steps, 3);
        expect(out).toMatchObject({ schemaVersion: 3, renamed: "x", extra: "v3(x)" });
    });

    it("says when there is no way up", () => {
        expect(() => migrate({ schemaVersion: 1 }, {}, 3)).toThrow(/no way to bring it up/);
    });

    it("the current version needs no steps, and the table has none yet", () => {
        expect(migrate({ schemaVersion: SCHEMA_VERSION, a: 1 })).toMatchObject({ a: 1 });
        expect(Object.keys(MIGRATIONS)).toEqual([]);
    });
});

describe("opening a project", () => {
    beforeEach(() => { store.set({ pendingProject: undefined }); });

    it("applies it to freshly imported data by column name, keeping its layout", () => {
        const project = parseProject(JSON.stringify(serialiseProject(sample(), { embedData: false })));
        store.set({ pendingProject: project });
        // The same data with the columns in a different order.
        loadImport(importText("Carrier,Amount,To,From\nWind,10,B,A\nSolar,5,C,B\n"), { kind: "file", name: "flows.csv" });
        const s = store.get();
        expect(s.mapping).toEqual(project.mapping);
        expect(s.built?.columns.source).toEqual(["A"]); // the project's filter kept Wind only
        expect(s.nodePositions.get("A")).toEqual({ column: 1, row: 2 });
        expect(s.arrangeNext).toBe(false); // placed by hand: not re-arranged
        expect(s.settings["corridors.routingStyle"]).toBe("Smooth");
        expect(s.pendingProject).toBeUndefined();
    });

    it("flags a column the data no longer has instead of failing", () => {
        const project = parseProject(JSON.stringify(serialiseProject(sample(), { embedData: false })));
        store.set({ pendingProject: project });
        loadImport(importText("From,To,Total,Carrier\nA,B,10,Wind\n"), { kind: "file", name: "flows.csv" });
        expect(store.get().built?.blocked).toContain("Map this field again");
    });

    it("defaults are not stored: a fresh project has no changed settings", () => {
        const fresh = { ...sample(), settings: {} };
        expect(serialiseProject(fresh, { embedData: false }).settings).toEqual({});
        expect(Object.keys(DEFAULT_VALUES).length).toBeGreaterThan(100);
    });
});
