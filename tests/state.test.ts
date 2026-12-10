import { beforeEach, describe, expect, it } from "vitest";
import { importText } from "../src/data/importers";
import { arranged, loadImport, refreshFailed, refreshImport, replaceImport, setFilters, setMapping, store } from "../src/app/state";
import { assignRole } from "../src/data/mapping";
import { createStore } from "../src/app/store";

const csv = "From,To,Amount,Year\nA,B,10,2022\nB,C,5,2023\nA,C,7,2023\n";
const tick = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => {
    loadImport(importText(csv), { kind: "paste", name: "test" });
    store.set({ arrangeNext: false });
});

describe("app state", () => {
    it("replace data keeps mapping, filters and placement, matching nodes by name, and takes the new source", () => {
        setFilters([{ column: "Year", kind: "values", include: ["2023"] }]);
        store.set({ arrangeNext: "all" });
        arranged(new Map([["A", { column: 1, row: 1 }], ["C", { column: 3, row: 2 }]]), new Map());
        replaceImport(importText("From,To,Amount,Year\nA,C,4,2023\nA,D,9,2023\n"), { kind: "file", name: "next.csv" });
        const s = store.get();
        expect(s.sourceName).toBe("next.csv");
        expect(s.filters).toHaveLength(1);
        expect(s.mapping.roles).toMatchObject({ source: "From", target: "To", value: "Amount" });
        expect([...s.nodePositions.keys()]).toEqual(["A", "C"]);
        expect(s.built?.columns.target).toEqual(["C", "D"]);
        expect(s.arrangeNext).toBe(false);
    });

    it("suggests a mapping and builds on import, and asks for an arrangement", () => {
        loadImport(importText(csv), { kind: "paste", name: "test" });
        const s = store.get();
        expect(s.mapping.roles).toMatchObject({ source: "From", target: "To", value: "Amount" });
        expect(s.built?.columns.source).toEqual(["A", "B", "A"]);
        expect(s.arrangeNext).toBe("all");
    });

    it("re-arranges when the fields that shape the diagram change, not for a filter", () => {
        setFilters([{ column: "Year", kind: "values", include: ["2023"] }]);
        expect(store.get().arrangeNext).toBe(false);
        expect(store.get().built?.columns.source).toEqual(["B", "A"]);
        setMapping(assignRole(store.get().mapping, "source", "To"));
        expect(store.get().arrangeNext).toBe("all");
    });

    it("keeps the arrangement the renderer chose and stops asking", () => {
        store.set({ arrangeNext: "all" });
        arranged(new Map([["A", { column: 1, row: 1 }]]), new Map());
        expect(store.get().arrangeNext).toBe(false);
        expect(store.get().nodePositions.size).toBe(1);
    });

    it("a refresh keeps mapping, filters and placement; a vanished column is reported, not fatal", () => {
        setFilters([{ column: "Year", kind: "values", include: ["2023"] }]);
        store.set({ nodePositions: new Map([["A", { column: 2, row: 2 }]]) });
        refreshImport(importText("From,To,Amount,Year\nA,B,99,2023\n"));
        let s = store.get();
        expect(s.nodePositions.size).toBe(1);
        expect(s.filters).toHaveLength(1);
        expect(s.built?.columns.value).toEqual([99]);

        refreshImport(importText("From,To,Total,Year\nA,B,99,2023\n"));
        s = store.get();
        expect(s.mapping.roles.value).toBe("Amount");
        expect(s.built?.blocked).toContain("Map this field again");
    });

    it("a failed refresh leaves the last good data and says why", () => {
        const before = store.get().built;
        refreshFailed("The server answered 500.");
        expect(store.get().built).toBe(before);
        expect(store.get().imported).toBeDefined();
        expect(store.get().refreshError).toContain("500");
    });
});

describe("store", () => {
    it("notifies once per tick with the previous state", async () => {
        const s = createStore({ a: 1, b: 1 });
        const calls: [number, number][] = [];
        s.subscribe((now, before) => calls.push([now.a, before.a]));
        s.set({ a: 2 });
        s.set(x => ({ a: x.a + 1 }));
        expect(calls).toEqual([]);
        await tick();
        expect(calls).toEqual([[3, 1]]);
    });
});

import { derivedChanges, effectiveSettings, setSetting } from "../src/app/state";
import { withRouteRadius, type RouteOverrides } from "../src/engine/positions";
import { parseProject, serialiseProject } from "../src/project/project";

describe("derived header switches (the visual's own behaviour)", () => {
    beforeEach(() => { store.set({ settings: {} }); });
    const eff = (k: string) => effectiveSettings()[k];

    it("turning Show arrows on switches arrow heads and tails on, and off switches both off", () => {
        setSetting("nodeShapes.showArrows", true);
        expect([eff("nodeShapes.showArrows"), eff("nodeShapes.heads"), eff("nodeShapes.tails")]).toEqual([true, true, true]);
        setSetting("nodeShapes.showArrows", false);
        expect([eff("nodeShapes.showArrows"), eff("nodeShapes.heads"), eff("nodeShapes.tails")]).toEqual([false, false, false]);
    });

    it("the arrows header follows its children: on while either is on, off when both are off", () => {
        setSetting("nodeShapes.heads", true);
        expect(eff("nodeShapes.showArrows")).toBe(true);
        setSetting("nodeShapes.tails", true);
        setSetting("nodeShapes.heads", false);
        expect(eff("nodeShapes.showArrows")).toBe(true);
        setSetting("nodeShapes.tails", false);
        expect(eff("nodeShapes.showArrows")).toBe(false);
    });

    it("turning Show shapes off sets the shape to None, and back on restores the shape that was there", () => {
        setSetting("nodeShapes.shape", "Circle");
        setSetting("nodeShapes.showShapes", false);
        expect([eff("nodeShapes.showShapes"), eff("nodeShapes.shape")]).toEqual([false, "None"]);
        setSetting("nodeShapes.showShapes", true);
        expect([eff("nodeShapes.showShapes"), eff("nodeShapes.shape")]).toEqual([true, "Circle"]);
    });

    it("with nothing remembered, shapes come back as Rectangle; choosing None turns the header off", () => {
        setSetting("nodeShapes.shape", "Rectangle");
        setSetting("nodeShapes.shape", "None");
        expect(eff("nodeShapes.showShapes")).toBe(false);
        setSetting("nodeShapes.showShapes", true);
        expect(eff("nodeShapes.shape")).toBe("Rectangle");
    });

    it("stores only what differs from the defaults", () => {
        setSetting("nodeShapes.showArrows", true);
        expect(Object.keys(store.get().settings).sort()).toEqual(["nodeShapes.heads", "nodeShapes.showArrows", "nodeShapes.tails"]);
        setSetting("nodeShapes.showArrows", false);
        expect(store.get().settings).toEqual({});
    });

    it("a loaded project cannot leave a header out of step with its children", () => {
        const base = { sourceKind: "file" as const, pollSeconds: 0, mapping: store.get().mapping, filters: [], nodePositions: new Map(), routeOverrides: new Map(), nodeEdits: new Map(), flowTypeEdits: new Map() };
        const project = serialiseProject({ ...base, settings: {} }, { embedData: false }) as unknown as Record<string, any>;
        project.settings = { "nodeShapes.heads": true, "nodeShapes.shape": "None" };
        const back = parseProject(JSON.stringify(project)).settings;
        expect(back["nodeShapes.showArrows"]).toBe(true);
        expect(back["nodeShapes.showShapes"]).toBe(false);
    });

    it("derivedChanges is pure", () => {
        const e = effectiveSettings();
        expect(derivedChanges(e, "nodeShapes.showArrows", true)).toEqual({ "nodeShapes.showArrows": true, "nodeShapes.heads": true, "nodeShapes.tails": true });
        void (withRouteRadius as unknown as (o: RouteOverrides) => void);
    });
});
