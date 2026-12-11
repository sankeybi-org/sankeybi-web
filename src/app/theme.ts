// Light or dark chrome. The choice is shared with the website (same key, same origin), and follows the
// browser's setting until someone makes one. The diagram sheet is not themed: it is drawn, and exported, as set.
const KEY = "sankeybi-theme";
export type Theme = "light" | "dark";

function storage(): Storage | undefined { try { return window.localStorage; } catch { return undefined; } }

function saved(): Theme | undefined {
    const v = storage()?.getItem(KEY);
    return v === "light" || v === "dark" ? v : undefined;
}

function preferred(): Theme {
    return saved() ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}

export function applyTheme(): void {
    document.documentElement.setAttribute("data-theme", preferred());
}

export function toggleTheme(): void {
    const next: Theme = preferred() === "dark" ? "light" : "dark";
    try { storage()?.setItem(KEY, next); } catch { /* the choice just lasts until the page closes */ }
    document.documentElement.setAttribute("data-theme", next);
}

/** Follow the browser while no choice has been made, and the website when it changes the choice in another tab. */
export function watchTheme(): void {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
    window.addEventListener("storage", e => { if (e.key === KEY) { applyTheme(); } });
}
