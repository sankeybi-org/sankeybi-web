// The colour source the engine asks for, in the shape Power BI's palette has. It stands in for the
// host theme: flow types named after an energy source get that source's colour, everything else
// takes the next unused colour of the energy palette. The user's own colours (flow type editor,
// format pane) are applied on top by the engine, exactly as in Power BI.

export const ENERGY_PALETTE: Readonly<Record<string, string>> = {
    Solar: "#FFE066", Wind: "#A5D8FF", Water: "#005F73", Biofuel: "#B2F2BB", RFNBO: "#2AA7A3",
    Nuclear: "#7950F2", Fossil: "#343A40", Electricity: "#FF8579", Heat: "#B5231F"
};

const ORDER = Object.keys(ENERGY_PALETTE);
const byName = new Map(ORDER.map(name => [name.toLowerCase(), ENERGY_PALETTE[name]]));

export interface WebPalette {
    foreground: { value: string };
    background: { value: string };
    foregroundNeutralSecondary: { value: string };
    negative: { value: string };
    isHighContrast: boolean;
    getColor(key: string): { value: string };
    [other: string]: unknown;
}

/** One palette per diagram: colours are handed out per key, first come first served, like the host. */
export function makePalette(): WebPalette {
    const given = new Map<string, string>();
    const used = new Set<string>();
    const fixed: WebPalette = {
        foreground: { value: "#252423" },
        background: { value: "#FFFFFF" },
        foregroundNeutralSecondary: { value: "#605E5C" },
        negative: { value: "#A4262C" },
        isHighContrast: false,
        getColor(key: string) {
            if (key === "sankeybi-corridor") { return { value: "#B3B3B3" }; }
            let colour = given.get(key);
            if (colour === undefined) {
                colour = byName.get(key.trim().toLowerCase());
                if (colour === undefined) {
                    colour = ORDER.map(n => ENERGY_PALETTE[n]).find(c => !used.has(c))
                        ?? ENERGY_PALETTE[ORDER[given.size % ORDER.length]];
                }
                used.add(colour);
                given.set(key, colour);
            }
            return { value: colour };
        }
    };
    // Any other theme colour the renderer asks for gets a neutral grey rather than undefined.
    return new Proxy(fixed, {
        get: (target, prop) => (prop in target ? target[prop as string] : { value: "#605E5C" })
    });
}
