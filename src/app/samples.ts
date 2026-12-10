// Sample data bundled with the app, so a first visit can show a diagram without a file.

import { importText } from "../data/importers";
import type { Filter } from "../data/filters";
import { loadImport, setFilters } from "./state";

const files = import.meta.glob("./samples/*.csv", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

interface About { title: string; about: string; order: number; filters?: Filter[] }

const ABOUT: Record<string, About> = {
    SankeyBIExampleData: {
        title: "Energy system, two scenarios", order: 0,
        about: "Detailed fuel types, ports and ordering set in the data. Starts on the Baseline scenario; change the Scenario filter to compare.",
        filters: [{ column: "Scenario", kind: "values", include: ["Baseline"] }]
    },
    SankeyBIExampleDataSimple: { title: "Energy system, one scenario", about: "A national energy flow with a loop: electricity from combined heat and power back into the grid.", order: 1 },
    SankeyBIExampleDataStarter: { title: "Starter: fruit supply chain", about: "A small example to learn the fields: an orchard and a plantation supply a shop and a warehouse.", order: 2 }
};

export interface Sample { id: string; title: string; about: string; csv: string; filters?: Filter[] }

export const SAMPLES: Sample[] = Object.entries(files)
    .map(([path, csv]) => {
        const id = path.split("/").pop()!.replace(/\.csv$/, "");
        const meta = ABOUT[id] ?? { title: id.replace(/_/g, " "), about: "", order: 99 };
        return { id, title: meta.title, about: meta.about, csv, filters: meta.filters, order: meta.order };
    })
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...rest }) => rest);

/** Opens a sample as the current data, with the filters it starts with. */
export function loadSample(sample: Sample): void {
    loadImport(importText(sample.csv), { kind: "sample", name: sample.title });
    if (sample.filters) { setFilters(sample.filters); }
}
