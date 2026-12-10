// Page side of rendering. Sends requests to the Worker, keeps at most one in flight and one waiting
// (a newer request replaces the waiting one, so a slider drag never builds a queue), turns the
// returned SVG text into live elements, and hands the drag descriptors to the engine's real drag
// code. If Workers or OffscreenCanvas are missing it renders on the page with the same code.

import { createRenderCore } from "./renderCore";
import { attachInteraction, DragSetup } from "./attachInteraction";
import type { RenderRequest, RenderResponse, WorkerReply } from "./renderProtocol";

export interface RenderOutcome extends RenderResponse {
    /** The live diagram, ready to put in the page; absent when the data is empty. */
    svg?: SVGSVGElement;
    /** "superseded" means a newer request replaced this one before it started; ignore it. */
    superseded?: boolean;
    mode: "worker" | "main";
}

export interface Renderer {
    readonly mode: "worker" | "main";
    render(request: RenderRequest, callbacks: DragSetup["callbacks"]): Promise<RenderOutcome>;
    dispose(): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function parseSvg(markup: string): SVGSVGElement {
    const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
    if (doc.getElementsByTagName("parsererror").length > 0) { throw new Error("The diagram could not be read back from the Worker."); }
    return document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
}

function workerSupported(): boolean {
    try { return typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined" && !!new OffscreenCanvas(1, 1).getContext("2d"); }
    catch { return false; }
}

export function createRenderer(prefer: "worker" | "main" | "auto" = "auto"): Renderer {
    if (prefer === "auto") { return createAutoRenderer(); }
    return prefer === "worker" && workerSupported() ? createWorkerRenderer() : createMainRenderer();
}

/** Layout slower than this on the page moves rendering into the Worker; much faster moves it back. */
export const WORKER_THRESHOLD_MS = 150;

/**
 * Renders on the page, which is fastest for realistic diagrams, and hands over to the Worker once a
 * diagram's own layout and painting take longer than the threshold, so a heavy diagram never freezes
 * the page. Each side keeps its own geometry cache, so a hand-over costs one fresh layout.
 */
function createAutoRenderer(threshold = WORKER_THRESHOLD_MS): Renderer {
    const page = createMainRenderer();
    let worker: Renderer | undefined;
    let inWorker = false;
    let quick = 0;
    return {
        get mode() { return inWorker ? "worker" : "main"; },
        async render(request, callbacks) {
            const out = await (inWorker && worker ? worker : page).render(request, callbacks);
            if (out.superseded || out.error) { return out; }
            const ms = out.timing.compute + out.timing.paint;
            if (!inWorker && ms > threshold && workerSupported()) { worker ??= createWorkerRenderer(); inWorker = true; quick = 0; }
            else if (inWorker && ms < threshold / 3 && ++quick >= 2) { inWorker = false; quick = 0; }
            else if (inWorker && ms >= threshold / 3) { quick = 0; }
            return out;
        },
        dispose() { worker?.dispose(); page.dispose(); }
    };
}

function createMainRenderer(): Renderer {
    const core = createRenderCore();
    return {
        mode: "main",
        render(request, callbacks) {
            const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
            // On the page the engine attaches the real drag handlers itself, reporting to `callbacks`.
            const response = core.run(request, svg, undefined, callbacks);
            return Promise.resolve({ ...response, svg: response.empty ? undefined : svg, mode: "main" as const });
        },
        dispose() { /* nothing to release */ }
    };
}

function createWorkerRenderer(): Renderer {
    const worker = new Worker(new URL("./render.worker.ts", import.meta.url), { type: "module" });
    let nextId = 1;
    let inFlight: { id: number; settle: (r: RenderOutcome) => void; callbacks: DragSetup["callbacks"]; request: RenderRequest } | undefined;
    let waiting: { request: RenderRequest; callbacks: DragSetup["callbacks"]; settle: (r: RenderOutcome) => void } | undefined;

    const send = (request: RenderRequest, callbacks: DragSetup["callbacks"], settle: (r: RenderOutcome) => void): void => {
        const id = nextId++;
        inFlight = { id, settle, callbacks, request };
        worker.postMessage({ id, request });
    };

    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
        const current = inFlight;
        if (!current || event.data.id !== current.id) { return; }
        inFlight = undefined;
        const response = event.data.response;
        let outcome: RenderOutcome;
        try {
            if (response.error) { throw new Error(response.error); }
            const svg = response.markup ? parseSvg(response.markup) : undefined;
            if (svg && response.grid && current.request.editing) {
                attachInteraction(svg, response.descriptors, {
                    grid: response.grid, snapStep: response.snapStep,
                    viewport: { width: current.request.width, height: current.request.height },
                    callbacks: current.callbacks
                });
            }
            outcome = { ...response, svg, mode: "worker" };
        } catch (error) {
            outcome = { ...response, empty: true, error: String(error), mode: "worker" };
        }
        current.settle(outcome);
        if (waiting) { const next = waiting; waiting = undefined; send(next.request, next.callbacks, next.settle); }
    };

    return {
        mode: "worker",
        render(request, callbacks) {
            return new Promise(resolve => {
                if (!inFlight) { send(request, callbacks, resolve); return; }
                // Replace whatever was waiting; its caller is told it was superseded.
                waiting?.settle({ empty: true, warnings: [], descriptors: [], snapStep: 0, timing: { compute: 0, paint: 0 }, superseded: true, mode: "worker" });
                waiting = { request, callbacks, settle: resolve };
            });
        },
        dispose() { worker.terminate(); }
    };
}
