import { describe, expect, it } from "vitest";
import { CROSSING_OFF_ABOVE_ROUTES, withSafeguards } from "../src/data/safeguards";
import { MAX_LINKS, MAX_NODES } from "../src/data/table";
import { importText } from "../src/data/importers";
import { suggestMapping } from "../src/data/mapping";
import { buildRoleColumns } from "../src/data/build";
import { dataViewFromRoles } from "../src/web/dataview";
import { DEFAULT_VALUES } from "../src/app/formatModel";
import { routesCsv, timeSeriesCsv, makeRoutes } from "../src/dev/synthetic";
import { createPipeline, inputFor } from "./helpers";

describe("safeguards for large diagrams", () => {
    it("change nothing for an ordinary diagram", () => {
        const out = withSafeguards({ ...DEFAULT_VALUES }, CROSSING_OFF_ABOVE_ROUTES);
        expect(out.heldCrossing).toBe(false);
        expect(out.settings["corridors.crossingSeparation"]).toBe(DEFAULT_VALUES["corridors.crossingSeparation"]);
        expect(out.notes).toEqual([]);
    });
    it("hold Where flows cross at 0 above the limit, and say so", () => {
        const out = withSafeguards({ ...DEFAULT_VALUES }, CROSSING_OFF_ABOVE_ROUTES + 1);
        expect(out.heldCrossing).toBe(true);
        expect(out.settings["corridors.crossingSeparation"]).toBe(0);
        expect(out.notes[0]).toContain(`${CROSSING_OFF_ABOVE_ROUTES + 1} routes`);
    });
    it("say nothing when it is already 0", () => {
        expect(withSafeguards({ ...DEFAULT_VALUES, "corridors.crossingSeparation": 0 }, 250).notes).toEqual([]);
    });
});

describe("the diagram limits", () => {
    it("are the measured ones", () => {
        expect(MAX_LINKS).toBe(300);
        expect(MAX_NODES).toBe(200);
    });
    it("refuse a diagram beyond them, in plain words", () => {
        const table = importText(routesCsv(MAX_LINKS + 20)).table;
        const built = buildRoleColumns(table, { mapping: suggestMapping(table).mapping });
        expect(built.blocked).toMatch(new RegExp(`limit is ${MAX_NODES} nodes and ${MAX_LINKS} routes`));
    });
});

describe("synthetic data", () => {
    it("is repeatable and has the routes it asks for", () => {
        expect(makeRoutes(60)).toEqual(makeRoutes(60));
        expect(new Set(makeRoutes(60).map(r => r.from + r.to)).size).toBe(60);
    });
    it("a time series folds many rows into few routes, and 30,000 rows import and aggregate", () => {
        const text = timeSeriesCsv(30000, 150, { swedish: true });
        const t = performance.now();
        const imported = importText(text);
        const built = buildRoleColumns(imported.table, { mapping: suggestMapping(imported.table).mapping });
        const elapsed = performance.now() - t;
        expect(imported.table.rows.length).toBe(30000);
        expect(built.stats.links).toBe(150);
        expect(built.blocked).toBeUndefined();
        expect(elapsed).toBeLessThan(3000); // measured at about 0.2 s; the margin is for a slow test machine
    });
});

describe("draft drawing", () => {
    const table = importText(routesCsv(40)).table;
    const dv = dataViewFromRoles(buildRoleColumns(table, { mapping: suggestMapping(table).mapping }).columns);

    it("skips the paint-order step, keeps the same routes, and never reuses a full result", () => {
        const pipeline = createPipeline();
        const full = pipeline.compute(inputFor(dv));
        const draft = pipeline.compute({ ...inputFor(dv), draft: true });
        expect(draft.geometry).not.toBe(full.geometry);
        expect(draft.geometry!.order).toEqual([]);
        expect(full.geometry!.order.length).toBeGreaterThan(0);
        expect(draft.bands!.length).toBe(full.bands!.length);
        // Asking for the full picture again is a cache hit on the full one, not the draft.
        expect(pipeline.compute(inputFor(dv)).geometry!.order.length).toBe(full.geometry!.order.length);
    });
});
