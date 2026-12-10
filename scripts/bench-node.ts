// Performance numbers for import, aggregation, layout and routing, in Node (no browser), so the same script can
// be run under CPU contention to stand in for a slower device.
//
//   npx vite-node scripts/bench-node.ts                 everything
//   BENCH=import  npx vite-node scripts/bench-node.ts   import and aggregation only
//   BENCH=routes  npx vite-node scripts/bench-node.ts   layout and routing against route count
//
// Layout and routing are the same code the app runs; painting needs a real browser and is measured there
// (src/dev/bench.ts). Each figure is the median of several runs, in milliseconds.

import "../tests/helpers";
import { importText } from "../src/data/importers";
import { suggestMapping } from "../src/data/mapping";
import { buildRoleColumns } from "../src/data/build";
import { dataViewFromRoles } from "../src/web/dataview";
import { createPipeline, inputFor, settingsWith } from "../tests/helpers";
import { routesCsv, timeSeriesCsv } from "../src/dev/synthetic";

const which = process.env.BENCH ?? "all";
const runs = Number(process.env.RUNS ?? 3);
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const time = <T>(f: () => T): { ms: number; value: T } => { const t = performance.now(); const value = f(); return { ms: performance.now() - t, value }; };
const pad = (v: string | number, n: number): string => String(v).padStart(n);

if (which === "all" || which === "import") {
    console.log("\nIMPORT AND AGGREGATE (Swedish CSV: semicolons, decimal commas)");
    console.log(`${pad("rows", 7)} ${pad("size", 8)} ${pad("import", 8)} ${pad("map+agg", 8)} ${pad("routes", 7)} ${pad("nodes", 6)}`);
    for (const [rows, routes] of [[1000, 40], [10000, 120], [30000, 250]] as const) {
        const text = timeSeriesCsv(rows, routes, { swedish: true });
        const imp: number[] = [], agg: number[] = [];
        let stats = { links: 0, nodes: 0 };
        for (let i = 0; i < runs; i++) {
            const a = time(() => importText(text));
            const b = time(() => { const m = suggestMapping(a.value.table).mapping; return buildRoleColumns(a.value.table, { mapping: m }); });
            imp.push(a.ms); agg.push(b.ms); stats = b.value.stats;
        }
        console.log(`${pad(rows, 7)} ${pad(Math.round(text.length / 1024) + " kB", 8)} ${pad(median(imp).toFixed(0), 8)} ${pad(median(agg).toFixed(0), 8)} ${pad(stats.links, 7)} ${pad(stats.nodes, 6)}`);
    }
}

if (which === "all" || which === "routes") {
    console.log("\nLAYOUT AND ROUTING AGAINST ROUTE COUNT (cache miss, as after a node is moved)");
    console.log(`${pad("routes", 7)} ${pad("nodes", 6)} ${pad("default", 9)} ${pad("no cross", 9)} ${pad("no avoid", 9)} ${pad("draft", 8)}`);
    const counts = (process.env.ROUTES ?? "25,50,100,150,200,300,400").split(",").map(Number);
    for (const n of counts) {
        const table = importText(routesCsv(n)).table;
        const cols = buildRoleColumns(table, { mapping: suggestMapping(table).mapping });
        const dv = dataViewFromRoles(cols.columns);
        const measure = (settings?: ReturnType<typeof settingsWith>, draft = false): number => median(Array.from({ length: runs }, () => {
            const p = createPipeline();
            return time(() => p.compute({ ...inputFor(dv, settings, { width: 1280, height: 720 }), draft })).ms;
        }));
        const base = measure();
        const noCross = settingsWith(); noCross.corridorsCard.crossingSeparation.value = 0;
        const noAvoid = settingsWith(); noAvoid.corridorsCard.avoidNodes.value = false;
        console.log(`${pad(n, 7)} ${pad(cols.stats.nodes, 6)} ${pad(base.toFixed(0), 9)} ${pad(measure(noCross).toFixed(0), 9)} ${pad(measure(noAvoid).toFixed(0), 9)} ${pad(measure(undefined, true).toFixed(0), 8)}`);
    }
}
