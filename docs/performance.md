# Performance

What was measured, what is slow, and what the app does about it. All numbers are medians in milliseconds on one
development machine (4 logical processors, Windows, Node 24 and Chromium). Absolute figures differ per machine;
the **shape** (what grows fast, what does not) is what to rely on.

Reproduce:

```powershell
npx vite-node scripts/bench-node.ts                       # import, layout and routing, in Node
$env:BENCH="import"; npx vite-node scripts/bench-node.ts  # import only
$env:ROUTES="100,200,300"; $env:RUNS="1"; npx vite-node scripts/bench-node.ts
```

In the browser (dev server), from the console: `await __sankeybi.bench.run([25, 50, 100, 200, 300])`. It also
reports painting, a drag move and the Worker. The synthetic data is deterministic (`src/dev/synthetic.ts`).

"4× slower" figures: the same script run on one CPU core shared with 3 busy loops (calibrated: about 3.9× slower). It models a slower CPU, not memory limits or a mobile browser.

## Where the time goes

1. **Import** (read, detect delimiter and decimal, type columns) is linear in file size. Parsing runs in a Worker
   (`parse.worker.ts`), so the page stays responsive however large the file.
2. **Mapping and aggregation** (rows to routes) is linear in rows.
3. **Layout and routing** is what dominates, and it is not linear. Within it the largest part is the engine's
   crossing detection (`src/engine/layers.ts`), which compares routes pairwise: about quadratic in routes. The default
   "Where flows cross" setting then also multiplies the amount of SVG (bands are cut into pieces at crossings).
4. **Painting** the SVG in the browser grows with the number of elements.
5. **Dragging itself is cheap**: one pointer move costs about 1.6 ms or less at every size (the engine only
   moves a ghost; there is no layout while dragging). The cost is the **drop**, which re-lays-out and routes, and
   **sliders**, which do that on every step.

## Import: rows (Swedish-format CSV: semicolons, decimal commas)

Parse and type the file ("Import"), then map fields and aggregate rows to routes ("Aggregate"). The row limit is 30,000.

| Rows | File | Routes | Import 1× | Aggregate 1× | Import 4× slower | Aggregate 4× slower |
|---|---|---|---|---|---|---|
| 1,000 | 35 kB | 40 | 21 | 6 | 21 | 14 |
| 10,000 | 347 kB | 120 | 98 | 62 | 308 | 184 |
| 30,000 | 1,068 kB | 250 | 140 | 78 | 508 | 333 |

Even at the row limit on a 4× slower CPU, import plus aggregation takes under a second, and the parsing part runs off the
page thread. Import is not a bottleneck.

## Layout and routing against route count (cache miss, as after a drop)

| Routes | Nodes | 1× default | 1× draft | 4× default | 4× draft |
|---|---|---|---|---|---|
| 100 | 40 | 349 | 100 | 892 | 290 |
| 200 | 50 | 447 | 170 | 1,467 | 692 |
| 300 | 65 | 835 | 256 | 3,167 | 954 |

Reading it: at 300 routes a desktop needs about 0.8 s for each re-layout and a phone-class CPU about 3 s. **Draft**
(the same layout without the crossing detection) is 3 to 4 times cheaper. Switching off node avoidance or flow-crossing
separation alone changes the total little at these sizes, which is why the safeguard below is about the pairwise
crossing detection and the SVG size, not about those settings. Cost depends on how interconnected the routes are as much
as on their number: a dense balance (few nodes, many routes) is the worst case, and the limits are set from it.

Not measured: an 8× slower run was tried and **discarded**. Its figures came out no slower than the unthrottled run, so the
process was not actually being held back; do not quote them. Painting in the browser under CPU throttling could not be
measured with the tools available either; `__sankeybi.bench.run` measures painting unthrottled, and Chrome DevTools
(Performance, CPU 4× or 6× slowdown) is the way to check it on a real build.
## Where dragging and slider changes get slow

| What | Cost | Verdict |
|---|---|---|
| One pointer move while dragging a node | ≤ 1.6 ms at 300 routes | always smooth |
| Dropping a node (re-layout and routing) | grows about quadratically with routes | smooth to about 100 routes, a visible pause beyond |
| Moving a slider (every step re-lays-out) | same as a drop, on every step | janky above about 120 routes without mitigation |
| Painting the new SVG | grows with elements | small next to layout under 300 routes |

## Mitigations in the app

- **Worker, Auto mode**: layout, routing and painting to SVG text run in a Worker once a diagram takes more than
  150 ms, so the page never freezes; requests are latest-wins (a slider that moves faster than rendering skips
  the steps in between). Small diagrams stay on the page thread, where they are quicker end to end.
- **Geometry cache**: the layout is cached on everything that affects geometry, so a change to colours, labels or
  fonts costs only painting.
- **Draft mode** (`draft` in the render request): while a slider or other continuous control is being dragged, and the
  last full render took more than 120 ms, the app renders without crossing detection and then finishes with a full
  render when the control is released. Heavy diagrams therefore stay responsive while being adjusted, and the final
  picture is always the full one.
- **Safeguard above 120 routes**: "Where flows cross" is held at 0 (the setting keeps its value, the engine is
  told 0), with a note in the banner and in the pane. This is where the pairwise cost and the SVG size grow
  fastest, and the visible difference is small in a diagram that dense.
- **Limits**: at most 200 nodes and 300 routes are drawn, 30,000 rows read, 25 MB per file and 5 MB per fetched
  response. Beyond that the import says plainly what was dropped or refused. The 300-route limit comes from the
  measurements above; a phone is several times slower than the figures for the reference machine.

## For the upstream engine

The crossing detection in `layers.ts` compares every pair of routes. Bucketing routes by the grid cells they pass
through would make it close to linear for typical diagrams and remove the need for the safeguard and the low route
limit. The engine is copied verbatim and never edited here, so this belongs in `sankeybi` and arrives with the
next `npm run sync-engine`. Noted in `TODO.md`.

## Bundle sizes (production build)

| File | Raw | Gzipped | Loaded |
|---|---|---|---|
| `index-*.js` (app) | 399 kB | 132 kB | at start |
| `index-*.css` | 25 kB | 6 kB | at start |
| Inter, Latin (`woff2`) | 48 kB | (already compressed) | at start |
| Inter, Latin extended (`woff2`) | 85 kB | | only if a character needs it |
| `render.worker-*.js` | 250 kB | 83 kB | when a diagram is heavy |
| `parse.worker-*.js` | 8 kB | 3.5 kB | on import |
| `exports-*.js` (export code, PNG, the script as data) | 262 kB | 195 kB | when Export is opened |
| **Standalone script** `sankeybi-embed.js` | 351 kB | 144 kB | by the page that embeds it |

First load is about 190 kB gzipped plus the font. The whole `dist/` is about 1.1 MB. The standalone script
includes the engine, the Inter font as bytes and the full licence text of the font; it makes no network request of its own.
