// Showing and hiding the two side panels (Data and fields on the left, Format on the right), so the
// diagram can have the whole window. The choice is remembered in this browser if it allows it.

export type PanelName = "side" | "format";

const KEY = "sankeybi.panels.v1";
const shown: Record<PanelName, boolean> = { side: true, format: true };
const listeners = new Set<() => void>();
let workspace: HTMLElement | undefined;

function storage(): Storage | undefined { try { return window.localStorage; } catch { return undefined; } }

function load(): void {
    try {
        const saved = JSON.parse(storage()?.getItem(KEY) ?? "null") as Partial<Record<PanelName, boolean>> | null;
        if (saved) { shown.side = saved.side !== false; shown.format = saved.format !== false; }
    } catch { /* keep the defaults */ }
}

function apply(): void {
    workspace?.classList.toggle("no-side", !shown.side);
    workspace?.classList.toggle("no-format", !shown.format);
    listeners.forEach(l => l());
}

export function mountPanels(el: HTMLElement): void {
    workspace = el;
    load();
    apply();
}

export const isShown = (name: PanelName): boolean => shown[name];

export function togglePanel(name: PanelName): void {
    shown[name] = !shown[name];
    try { storage()?.setItem(KEY, JSON.stringify(shown)); } catch { /* not remembered; still works */ }
    apply();
}

export function onPanelsChange(listener: () => void): void { listeners.add(listener); }
