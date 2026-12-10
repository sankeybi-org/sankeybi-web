// The render Worker: runs the whole engine (layout, routing, painting to SVG text) off the page's
// thread. It has no network access of its own and loads from the same static folder as the app.

import "./shim";
import { installMiniDocument, MiniElement } from "./miniDom";
installMiniDocument();

import { createRenderCore } from "./renderCore";
import { takeDescriptors } from "./interactionRecorder";
import { loadWorkerFonts } from "./workerFonts";
import type { WorkerMessage, WorkerReply } from "./renderProtocol";

const core = createRenderCore();
const fontsReady = loadWorkerFonts();

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
    await fontsReady;
    const { id, request } = event.data;
    let response: WorkerReply["response"];
    try {
        takeDescriptors(); // discard anything left from a render that threw
        response = core.run(request, new MiniElement("svg") as unknown as SVGSVGElement, takeDescriptors);
    } catch (error) {
        response = { empty: true, warnings: [], descriptors: [], snapStep: 0, timing: { compute: 0, paint: 0 }, error: String(error) };
    }
    (self as unknown as Worker).postMessage({ id, response } satisfies WorkerReply);
};
