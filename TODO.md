# Notes and open items

## SVG size (engine, for sankeybi)

The engine writes very large SVG for diagrams with many crossings: about 1.6 MB for 47 flows and
3.2 MB for 124 flows with the default Crossing separation, 1.4 MB with it off. The cost is one
outline per crossing. It slows everything that touches the SVG text (Worker to page, SVG export, the
standalone script). The fix belongs in `sankeybi` (the engine here is a verbatim copy), so it
is noted rather than patched: shrink what Crossing separation writes, then run
`npm run sync-engine` and regenerate the golden hashes on purpose.

## Crossing detection is quadratic (engine, for sankeybi)

`layers.ts` (`paintLayering`) compares every pair of routes, and is the largest single cost of a layout
(docs/performance.md). Bucketing routes by the grid cells they pass through would make it close to linear
for typical diagrams. Until then the web app works around it: draft mode while a slider moves, "Where flows
cross" held at 0 above 120 routes (`src/data/safeguards.ts`), and caps of 200 nodes and 300 routes. After a
fix lands, `npm run sync-engine`, re-measure with `scripts/bench-node.ts`, and raise the limits.

## Side legend width (engine, for sankeybi)

The engine reserves a fixed 130 px for a Left or Right legend (`LEGEND_BAND_WIDTH` in `layoutConstants.ts`),
however short the entries. The web app fits it to the legend's measured text instead, by making that one
constant adjustable at build time (`legendBandWidth()` in `vite.plugins.ts`, `src/web/legendBand.ts`); the engine
files stay verbatim and the build stops if the constant changes. The Power BI visual still reserves 130 px. If
you want it fitted there too, the same calculation belongs in `layout.ts` and `renderLegend.ts`.

## Render mode

Auto: render on the page by default (fastest for realistic diagrams); switch to the Worker once the
last layout took more than about 150 ms. Both paths exist (`renderClient.ts`). Not yet measured: painting under
a throttled CPU in a real browser (DevTools, CPU slowdown); the Node figures are in docs/performance.md.

## Exports

- There is no PDF export; the SVG is the vector route.
- The standalone script carries Inter Latin only; Latin Extended text (Polish, Czech, Turkish…) uses the visitor's system
  font. Adding it is a second font file appended at export time when the text needs it.
- The SVG and PNG are as large as the engine's SVG (see the SVG size note above): about 350 kB for a 16-route diagram.

## Later

- Arrange nodes with Lock grid on: the visual fits the arrangement into the held window (`fitIntoWindow`); here it
  arranges as if unlocked. Needs the layout chrome factored out of `compute`.
- Tab order and screen-reader review of the format pane controls, and a high-contrast pass.

- Unpivot option for matrix data: the hook is `TableTransform` in `src/data/build.ts`.
