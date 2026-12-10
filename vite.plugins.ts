// Build-time adjustments to the engine, shared by the app build and the standalone-script build. The
// engine files are copied verbatim and never edited; these change what is built from them.

import type { Plugin } from "vite";
import { resolve } from "node:path";

// The engine's renderer attaches pointer listeners while it paints. Inside the render Worker there is
// no pointer input, and closures cannot cross to the page. This points the engine's `./interaction`
// import (engine modules only) at src/web/interactionSwitch.ts, which is the real module on the page
// and a recorder in the Worker.
const interactionSwitch = resolve(__dirname, "src/web/interactionSwitch.ts");
export function engineInteraction(): Plugin {
    return {
        name: "sankeybi-engine-interaction",
        enforce: "pre",
        resolveId(source, importer) {
            if (source === "./interaction" && importer && /[\\/]src[\\/]engine[\\/]/.test(importer)) { return interactionSwitch; }
            return null;
        }
    };
}

// The engine reserves a fixed 130 px for a side legend. The constant is made adjustable here instead
// (src/web/legendBand.ts sets it from the legend's own text). If the engine changes and this no longer
// matches, the build stops rather than quietly going back to 130.
export function legendBandWidth(): Plugin {
    const original = "export const LEGEND_BAND_WIDTH = 130;";
    return {
        name: "sankeybi-legend-band",
        enforce: "pre",
        transform(code, id) {
            if (!/[\\/]engine[\\/]layoutConstants\.ts$/.test(id)) { return null; }
            if (!code.includes(original)) { throw new Error("layoutConstants.ts no longer declares LEGEND_BAND_WIDTH = 130; update legendBandWidth() in vite.plugins.ts"); }
            return code.replace(original, "export let LEGEND_BAND_WIDTH = 130;\nexport function setLegendBandWidth(w: number): void { LEGEND_BAND_WIDTH = w; }");
        }
    };
}
