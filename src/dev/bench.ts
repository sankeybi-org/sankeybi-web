// Browser-side performance measurements, run from the console in development:
//
//   await __sankeybi.bench.run([25, 50, 100, 150, 200, 300])
//
// For each route count: layout and routing with painting into the real DOM (full and draft), what it costs the
// browser to lay out and paint the result, the cost of putting a node somewhere else (a cache miss, as after a
// drop), how long one pointer move of a drag takes, and the same render in the Worker. Not part of the shipped app.

import "../web/shim";
import { importText } from "../data/importers";
import { buildRoleColumns } from "../data/build";
import { suggestMapping } from "../data/mapping";
import { dataViewFromRoles } from "../web/dataview";
import { createRenderCore } from "../web/renderCore";
import { createRenderer } from "../web/renderClient";
import type { RenderRequest } from "../web/renderProtocol";
import { DEFAULT_VALUES } from "../app/formatModel";
import { routesCsv } from "./synthetic";

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const frame = (): Promise<void> => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
const ms = (n: number): number => Math.round(n);

export interface BenchRow {
    routes: number; nodes: number; elements: number;
    fullMs: number; draftMs: number; paintFrameMs: number; moveMs: number; dragMoveMs: number; workerMs: number; svgKB: number;
}

export async function run(sizes: number[], runs = 3, overrides: Record<string, string | number | boolean> = {}, dense = false): Promise<BenchRow[]> {
    const rows: BenchRow[] = [];
    const stage = document.createElement("div");
    stage.style.cssText = "position:fixed;left:0;top:0;width:1280px;height:720px;background:#fff;z-index:99998;overflow:hidden";
    document.body.append(stage);
    const settings = { ...DEFAULT_VALUES, ...overrides };
    try {
        for (const n of sizes) {
            const table = importText(routesCsv(n, { dense })).table;
            const built = buildRoleColumns(table, { mapping: suggestMapping(table).mapping });
            const base: RenderRequest = {
                dataView: dataViewFromRoles(built.columns), settings, width: 1280, height: 720,
                nodePositions: new Map(), routeOverrides: new Map(), nodeEdits: new Map(), flowTypeEdits: new Map(), editing: true
            };
            const draw = (core = createRenderCore(), request = base): { svg: SVGSVGElement; ms: number; response: ReturnType<typeof core.run> } => {
                const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg") as SVGSVGElement;
                const t = performance.now();
                const response = core.run(request, svg);
                return { svg, ms: performance.now() - t, response };
            };

            const full: number[] = [], draft: number[] = [], frames: number[] = [], moves: number[] = [];
            let elements = 0, svgKB = 0, nodes = built.stats.nodes, firstSvg: SVGSVGElement | undefined;
            for (let i = 0; i < runs; i++) {
                const a = draw();
                full.push(a.ms);
                elements = a.svg.querySelectorAll("*").length;
                svgKB = Math.round(new XMLSerializer().serializeToString(a.svg).length / 1024);
                // What the browser then spends laying out and painting it.
                stage.replaceChildren(a.svg);
                const t = performance.now();
                await frame();
                frames.push(performance.now() - t);
                firstSvg = a.svg;
                draft.push(draw(createRenderCore(), { ...base, draft: true }).ms);
                // A node moved: the same pipeline, a different layout (a cache miss), as after a drop.
                const core = createRenderCore();
                draw(core);
                const first = [...(a.response.nodeFacts ?? [])][0];
                const moved: RenderRequest = { ...base, nodePositions: new Map([[first?.id ?? "x", { column: 1.5, row: 2.5 }]]) };
                moves.push(draw(core, moved).ms);
            }

            // One pointer move of a drag: the engine's ghost follows the pointer (no layout, no routing).
            let dragMoveMs = 0;
            const handle = firstSvg ? [...firstSvg.querySelectorAll<SVGElement>("rect")].find(r => r.style.cursor === "move") : undefined;
            if (handle) {
                (handle as unknown as { setPointerCapture: () => void }).setPointerCapture = () => undefined;
                const r = handle.getBoundingClientRect();
                const fire = (t: string, x: number, y: number): void => { handle.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 1, clientX: x, clientY: y, button: 0, isPrimary: true })); };
                fire("pointerdown", r.x + 2, r.y + 2);
                const t = performance.now();
                for (let k = 1; k <= 40; k++) { fire("pointermove", r.x + 2 + k * 3, r.y + 2 + k * 2); }
                dragMoveMs = (performance.now() - t) / 40;
                fire("pointerup", r.x + 120, r.y + 80);
            }

            // The same request through the Worker, as the Auto mode does for a heavy diagram.
            const worker = createRenderer("worker");
            await worker.render(base, { onCommit: () => undefined, onMoveHandle: () => undefined, onResetHandle: () => undefined, onResizeCorner: () => undefined });
            const w: number[] = [];
            for (let i = 0; i < runs; i++) {
                const wr = { ...base, nodePositions: new Map([["S0N0", { column: 1 + i * 0.1, row: 2 }]]) };
                const t = performance.now();
                await worker.render(wr, { onCommit: () => undefined, onMoveHandle: () => undefined, onResetHandle: () => undefined, onResizeCorner: () => undefined });
                w.push(performance.now() - t);
            }
            worker.dispose();
            stage.replaceChildren();
            rows.push({ routes: n, nodes, elements, fullMs: ms(median(full)), draftMs: ms(median(draft)), paintFrameMs: ms(median(frames)), moveMs: ms(median(moves)), dragMoveMs: Math.round(dragMoveMs * 10) / 10, workerMs: ms(median(w)), svgKB });
        }
    } finally {
        stage.remove();
    }
    return rows;
}
