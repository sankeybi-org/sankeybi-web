// Sample data bundled with the app, so a first visit can show a diagram without a file. Two kinds: raw data
// (a table to map and design yourself) and finished designs (a table with a saved layout, as a starting point).

import { importText } from "../data/importers";
import type { Filter } from "../data/filters";
import { parseLayoutFile } from "../engine/layoutFile";
import { loadImport, setFilters, store } from "./state";

const files = import.meta.glob("./samples/*.csv", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const layouts = import.meta.glob("./samples/*.layout.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export type SampleKind = "raw" | "design";

export interface Sample {
    id: string; kind: SampleKind; title: string; about: string; csv: string;
    filters?: Filter[];
    /** A layout file (the text the "Show layout file" panel gives): where the nodes and routes sit. */
    layout?: string;
    /** Format settings that differ from the defaults, by `card.setting` key. */
    settings?: Record<string, string | number | boolean>;
}

const fileText = (all: Record<string, string>, name: string): string => {
    const hit = Object.entries(all).find(([path]) => path.endsWith(`/${name}`));
    if (!hit) { throw new Error(`Sample file ${name} is missing.`); }
    return hit[1];
};

const BASELINE: Filter[] = [{ column: "Scenario", kind: "values", include: ["Baseline"] }];

// One finished look, shared by the energy designs (the two data sets have the same nodes and routes).
const DESIGN_LAYOUT = fileText(layouts, "SankeyBIExampleDesign.layout.json");
const DESIGN_SETTINGS: Record<string, string | number | boolean> = {
    "legend.position": "Left", "numbers.units": "TWh", "numbers.autoDecimals": false,
    "labels.terminalLabelsOnly": true, "labels.showNodeTotals": true,
    "nodeShapes.showArrows": true, "nodeShapes.heads": true, "nodeShapes.tails": true,
    "nodeShapes.shape": "None", "nodeShapes.showShapes": false, "nodeShapes.minWidth": 6, "nodeShapes.minHeight": 9,
    "corridors.straighten": 100
};

export const SAMPLES: Sample[] = [
    {
        id: "SankeyBIExampleData", kind: "raw", title: "Energy system, two scenarios",
        about: "Detailed fuel types, ports and ordering set in the data. Starts on the Baseline scenario; change the Scenario filter to compare.",
        csv: fileText(files, "SankeyBIExampleData.csv"), filters: BASELINE
    },
    {
        id: "SankeyBIExampleDataSimple", kind: "raw", title: "Energy system, one scenario",
        about: "A national energy flow with a loop: electricity from combined heat and power back into the grid.",
        csv: fileText(files, "SankeyBIExampleDataSimple.csv")
    },
    {
        id: "SankeyBIExampleDataStarter", kind: "raw", title: "Starter: fruit supply chain",
        about: "A small example to learn the fields: an orchard and a plantation supply a shop and a warehouse.",
        csv: fileText(files, "SankeyBIExampleDataStarter.csv")
    },
    {
        id: "SankeyBIExampleDesignSimple", kind: "design", title: "Energy system, one scenario, finished design",
        about: "The one-scenario energy data with every node and route placed by hand. Switch to Edit to move things.",
        csv: fileText(files, "SankeyBIExampleDataSimple.csv"), layout: DESIGN_LAYOUT, settings: DESIGN_SETTINGS
    },
    {
        id: "SankeyBIExampleDesignComplex", kind: "design", title: "Energy system, two scenarios, finished design",
        about: "The detailed fuel types with the same layout and look. Starts on the Baseline scenario; change the Scenario filter to compare.",
        csv: fileText(files, "SankeyBIExampleData.csv"), filters: BASELINE, layout: DESIGN_LAYOUT, settings: DESIGN_SETTINGS
    }
];

/** Opens a sample as the current data, with the filters and layout it starts with. */
export function loadSample(sample: Sample): void {
    loadImport(importText(sample.csv), { kind: "sample", name: sample.title });
    if (sample.filters) { setFilters(sample.filters); }
    if (sample.settings) { store.set({ settings: { ...sample.settings } }); }
    if (sample.layout) {
        const read = parseLayoutFile(sample.layout);
        if (read.contents) {
            const { nodes, routes, grid, edits } = read.contents;
            store.set({ nodePositions: nodes, routeOverrides: routes, gridWindow: grid, nodeEdits: edits, arrangeNext: false });
        }
    }
}
