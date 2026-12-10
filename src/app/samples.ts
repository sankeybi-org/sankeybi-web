// Sample data bundled with the app, so a first visit can show a diagram without a file.

const files = import.meta.glob("./samples/*.csv", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const ABOUT: Record<string, { title: string; about: string; order: number }> = {
    Energy_example: { title: "Energy system (English)", about: "Six sources, a grid, heat and hydrogen, coloured with the energy palette.", order: 0 },
    Swedish_electricity: { title: "Swedish electricity", about: "Production to use, with semicolons and Swedish names.", order: 1 },
    Water: { title: "Water use", about: "Abstraction, supply and use, with ports and ordering set in the data.", order: 2 },
    Forest_biomass_Swedish: { title: "Forest biomass", about: "A dense diagram with hand-set ports.", order: 3 }
};

export interface Sample { id: string; title: string; about: string; csv: string }

export const SAMPLES: Sample[] = Object.entries(files)
    .map(([path, csv]) => {
        const id = path.split("/").pop()!.replace(/\.csv$/, "");
        const meta = ABOUT[id] ?? { title: id.replace(/_/g, " "), about: "", order: 99 };
        return { id, title: meta.title, about: meta.about, csv, order: meta.order };
    })
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...rest }) => rest);
