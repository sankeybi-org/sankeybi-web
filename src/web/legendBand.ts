// The width a Left or Right legend takes. The engine reserves a fixed 130 px for it however short
// the entries are, which on a diagram with short flow-type names is mostly empty space. The web app
// fits the band to the legend's own text instead.
//
// The engine files are copied verbatim, so the one constant is made adjustable at build time
// (vite.config.ts, `legendBandWidth`) rather than edited. If the engine changes so that patch no longer
// applies, the build fails instead of silently going back to 130.

import * as constants from "../engine/layoutConstants";
import { MARGIN } from "../engine/layoutConstants";
import { DEFAULT_LEGEND_SIZE, type FontSpec } from "../engine/model";
import type { LegendPosition } from "../engine/layoutConstants";

const SWATCH = 10;
const SWATCH_GAP = 5;
/** Space kept between the legend and the diagram (Left) or the page edge (Right). */
const GAP = 12;

export const DEFAULT_BAND = 130;

export function setLegendBandWidth(width: number): void {
    (constants as unknown as { setLegendBandWidth?: (w: number) => void }).setLegendBandWidth?.(width);
}

export interface LegendFit {
    position: LegendPosition;
    labels: string[];
    title: string;
    font: FontSpec;
    measure: (text: string, size: number, bold: boolean, family?: string) => number;
}

/** The band a side legend needs, from its measured text; the engine's own 130 for Top and Bottom, which do not use it. */
export function legendBandWidth(fit: LegendFit): number {
    if (fit.position !== "Left" && fit.position !== "Right") { return DEFAULT_BAND; }
    const label = Math.max(0, ...fit.labels.map(l => fit.measure(l, fit.font.size, fit.font.bold, fit.font.family)));
    const title = fit.title === "" ? 0 : fit.measure(fit.title, fit.font.size, true, fit.font.family);
    const content = Math.ceil(Math.max(title, SWATCH + SWATCH_GAP + label));
    // Left: the legend starts at the margin and the diagram's own room (with its label space) starts right after
    // the band, so the band is just the legend. Right: the legend starts MARGIN inside the band, so the band also
    // holds that margin and the space left to the page edge.
    return Math.max(48, content + (fit.position === "Right" ? MARGIN + GAP : 0));
}

export { DEFAULT_LEGEND_SIZE };
