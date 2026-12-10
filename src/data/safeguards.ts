// Limits that keep a large diagram usable, applied where the diagram is drawn (the app, exports, the embed).
//
// "Where flows cross" erases a small channel in the lower flow at every crossing, and the engine writes a
// shape for each one. Measured on a synthetic diagram of five stages: 100 routes draw 1.9 MB of shapes,
// 150 routes 44 MB, 200 routes 93 MB, 250 routes 163 MB (docs/performance.md). Above this many routes it is
// held at 0 and the diagram says so; below it nothing is changed.

import type { SettingsValues } from "../web/settingsValues";

export const CROSSING_OFF_ABOVE_ROUTES = 120;

export interface Safeguarded { settings: SettingsValues; notes: string[]; heldCrossing: boolean }

export function withSafeguards(settings: SettingsValues, routes: number): Safeguarded {
    const wanted = Number(settings["corridors.crossingSeparation"] ?? 0);
    if (routes <= CROSSING_OFF_ABOVE_ROUTES || !(wanted > 0)) { return { settings, notes: [], heldCrossing: false }; }
    return {
        settings: { ...settings, "corridors.crossingSeparation": 0 },
        notes: [`This diagram has ${routes} routes. "Where flows cross" is held at 0 above ${CROSSING_OFF_ABOVE_ROUTES} routes, because with it on a diagram this size draws tens of megabytes of shapes and becomes very slow. Fewer routes turn it back on.`],
        heldCrossing: true
    };
}
