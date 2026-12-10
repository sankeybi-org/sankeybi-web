// Stands in for the engine's `interaction.ts` everywhere (see vite.config.ts), and picks at run time:
// on the page it is the real thing; inside the render Worker, where there is no pointer input and
// closures cannot cross to the page, it records what the real function would have been given
// (interactionRecorder.ts) for the page to replay. A run-time switch rather than a different bundle
// because the dev server shares one module graph between the page and the Worker.

import * as real from "../engine/interaction";
import * as recorder from "./interactionRecorder";

const inWorker = typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope;

export const makeNodeDraggable = (inWorker ? recorder.makeNodeDraggable : real.makeNodeDraggable) as typeof real.makeNodeDraggable;
export const makeHandleDraggable = (inWorker ? recorder.makeHandleDraggable : real.makeHandleDraggable) as typeof real.makeHandleDraggable;
export const makeCornerDraggable = (inWorker ? recorder.makeCornerDraggable : real.makeCornerDraggable) as typeof real.makeCornerDraggable;
export const consumedByDrag = real.consumedByDrag;
export const snapLeadToAngle = real.snapLeadToAngle;
export type { DragOptions, WaypointDragOptions } from "../engine/interaction";
