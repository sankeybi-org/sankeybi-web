# SankeyBI web

SankeyBI as a web app: import data, map fields, design the diagram, export. It runs entirely in the
browser, makes no network requests of its own, and is a pure static site served under `/app`.

Features: data import (CSV, JSON, paste, data URL), field wells, the full format pane and editors, a project file,
and exports (SVG, PNG, an embeddable standalone script). Docs: [data and fields](docs/data-and-fields.md), [format pane and editing](docs/format-pane-and-editing.md),
[the project file](docs/project-file.md), [exports](docs/exports.md), [performance](docs/performance.md),
[licences of everything it contains](THIRD_PARTY_NOTICES.md). Open items: [TODO.md](TODO.md).

## How to run it

```powershell
npm install           # once
npm run dev           # dev server with hot reload: http://localhost:5173/app/
npm run build         # production build into dist/ (deploy that folder under /app)
npm run preview       # serve the production build locally
npm test              # unit and golden tests (headless, no browser needed)
npm run typecheck     # TypeScript
npm run check-engine  # verify src/engine/ still matches the Power BI repo it was copied from
npm run build:embed   # build the standalone script (dist-embed/sankeybi-embed.js); npm run build does this too
npm run test:embed    # try the standalone script on a clean page under a strict policy: http://localhost:4180/
```

Needs Node 20 or newer (developed on Node 24).

## Layout

| Path | What it is |
|---|---|
| `src/engine/` | The SankeyBI engine and format-pane model, **copied verbatim** from `sankeybi/src`. Never edit by hand. |
| `src/web/` | The engine runner: pipeline (no Power BI host), Worker and page rendering, palette, number and text formatting, dataView adapter. |
| `src/data/` | Data import (CSV, JSON, paste, URL), typing, field mapping, aggregation, filters, cleaned-data export. Pure functions, no DOM. |
| `src/app/` | The page: store, import dialog, field wells, filters, data preview, diagram panel, format pane, editors, highlight. |
| `src/export/` | Exports: the page frame, SVG and PNG, the standalone-script pieces (snippets, config, one-file page). |
| `src/embed/` | The standalone script: draws saved diagrams in a Shadow DOM, with no network of its own. |
| `src/project/` | The project file: versioned schema, migrations, reading with validation. |
| `scripts/sync-engine.mjs` | Copies the engine from `sankeybi` and records its commit and file hashes. |
| `src/web/render.worker.ts` | The render Worker: runs the whole engine (layout, routing, painting to SVG text) off the page thread. |
| `src/web/renderClient.ts` | Page side: latest-wins request queue, SVG text to live elements, main-thread fallback. |
| `src/web/miniDom.ts` | The tiny DOM the renderer paints into inside the Worker; escapes all text. |
| `src/web/interactionSwitch.ts` | Records drag handles in the Worker; the page replays them through the engine's real drag code. |
| `src/web/settingsValues.ts` | The settings model as plain JSON values and back (Worker messages, project file). |
| `tests/` | Vitest tests, fixtures (`tests/data`) and golden SVG hashes (`tests/golden`). |

## Keeping the engine in step with the Power BI visual

The engine is shared by copy, with a script, so the two repos stay independent.

```powershell
npm run sync-engine   # copy src from sankeybi (default: ..\sankeybi, or set SANKEYBI_REPO)
npm test              # the golden hashes tell you if the drawing changed
```

If the change was intended, regenerate the golden hashes with `$env:UPDATE_GOLDEN=1; npm test`
and review the diff. `npm run check-engine` fails if a copied file was edited locally, and prints
which `sankeybi` commit the copy came from. Fixes to the engine belong in `sankeybi`.

Not copied: `visual.ts` (the Power BI entry point) and `formatting.ts` (wraps Power BI's text and
number utilities; `src/web/formatting.ts` replaces it with the same exports).

## Licence

MIT. See [LICENSE](LICENSE). The engine and format-pane model are from SankeyBI for Power BI (MIT).
Runtime dependency: `powerbi-visuals-utils-formattingmodel` (MIT), used for the settings model. The Inter font
is SIL OFL 1.1 (its text ships with the app and sits in the header of the standalone script). The full report,
including build-only tools under Apache-2.0, ISC and BSD: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Nothing in it
is incompatible with MIT.
