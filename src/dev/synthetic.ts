// Synthetic data for the performance pass. Deterministic (a fixed pseudo-random sequence), so a number
// measured today can be compared with one measured next month. Not part of the shipped app.

function rng(seed: number): (n: number) => number {
    let s = seed;
    // The high bits: the low bits of this generator repeat with a very short period, which clustered the routes.
    return n => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor(s / 65536) % n; };
}

const CARRIERS = ["Solar", "Wind", "Water", "Biofuel", "Nuclear", "Fossil", "Electricity", "Heat"];

/** Routes spread over `stages` columns of nodes, each from one stage to the next. */
/**
 * `dense` packs the routes between few nodes, which makes many crossings: the worst case for drawing, and what a
 * heavily interconnected energy balance looks like.
 */
export function makeRoutes(routes: number, stages = 5, seed = 7, dense = false): { from: string; to: string; carrier: string }[] {
    const next = rng(seed);
    // Enough nodes per column that the requested number of distinct routes exists (about 2.4 times as many pairs as routes).
    const perStage = dense ? Math.max(3, Math.ceil(routes / (stages - 1) / 6)) : Math.max(2, Math.ceil(Math.sqrt((routes * 2) / (stages - 1))));
    const seen = new Set<string>();
    const out: { from: string; to: string; carrier: string }[] = [];
    let guard = routes * 40;
    while (out.length < routes && guard-- > 0) {
        const s = next(stages - 1);
        const from = `S${s}N${next(perStage)}`, to = `S${s + 1}N${next(perStage)}`;
        if (seen.has(from + to)) { continue; }
        seen.add(from + to);
        out.push({ from, to, carrier: CARRIERS[next(CARRIERS.length)] });
    }
    return out;
}

export interface CsvOptions { swedish?: boolean; dense?: boolean }

/** One row per route: the shape of a typical Sankey data set. */
export function routesCsv(routes: number, options: CsvOptions = {}): string {
    const next = rng(11);
    const [d, dec] = options.swedish ? [";", ","] : [",", "."];
    const lines = [["From", "To", "Amount", "Carrier"].join(d)];
    for (const r of makeRoutes(routes, 5, 7, options.dense)) { lines.push([r.from, r.to, `${1 + next(900)}${dec}${next(10)}`, r.carrier].join(d)); }
    return lines.join("\r\n");
}

/**
 * A time series: the same routes repeated for many periods, as exported from a database, so many rows
 * fold into few routes. `rows` is the row count; `routes` how many distinct routes they come to.
 */
export function timeSeriesCsv(rows: number, routes: number, options: CsvOptions = {}): string {
    const next = rng(23);
    const base = makeRoutes(routes);
    const [d, dec] = options.swedish ? [";", ","] : [",", "."];
    const lines = [["Period", "From", "To", "Amount", "Carrier"].join(d)];
    for (let i = 0; i < rows; i++) {
        const r = base[i % base.length];
        const period = 2000 + Math.floor(i / base.length);
        lines.push([`${period}-${String(1 + (i % 12)).padStart(2, "0")}-01`, r.from, r.to, `${1 + next(900)}${dec}${next(100)}`, r.carrier].join(d));
    }
    return lines.join("\r\n");
}
