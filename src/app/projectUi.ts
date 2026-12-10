// Save and open a project, and the optional "remember my last session" in this browser.
//
// A project file is the whole diagram without the data, unless you tick "Include the data". Opening
// one whose data is not in it asks you to import the data again (any file with the same column names
// works), or, for a data URL, asks before fetching it. Nothing is ever fetched without that click.

import { fetchData, FetchProblem, urlLooksSecret } from "../data/url";
import { parseProject, serialiseProject, ProjectError, type LoadedProject, type ProjectState } from "../project/project";
import type { ImportResult } from "../data/table";
import { loadImport, store, type AppState } from "./state";
import { startPolling, stopPolling } from "./refresh";
import { download } from "./dataPreview";
import { openImport } from "./importDialog";
import { h } from "./dom";

const EMBED_BY_DEFAULT_UNDER = 2000;
const SESSION_KEY = "sankeybi.session.v1";

export const toProjectState = (s: AppState): ProjectState => ({
    sourceKind: s.sourceKind, sourceName: s.sourceName, url: s.url, pollSeconds: s.pollSeconds, parseOptions: s.parseOptions,
    table: s.imported?.table, mapping: s.mapping, filters: s.filters, settings: s.settings,
    nodePositions: s.nodePositions, routeOverrides: s.routeOverrides, nodeEdits: s.nodeEdits, flowTypeEdits: s.flowTypeEdits,
    gridWindow: s.gridWindow, background: s.background
});

// ---------- a small modal ----------

function modal(title: string, body: Node[], buttons: { label: string; primary?: boolean; run: () => void }[]): void {
    const dlg = h("dialog", { "aria-label": title });
    const close = (): void => { dlg.close(); dlg.remove(); };
    dlg.append(h("div", { class: "dlg" },
        h("header", {}, h("h2", {}, title)),
        h("div", { class: "content" }, ...body),
        h("footer", {}, ...buttons.map(b => h("button", { class: `btn${b.primary ? " primary" : ""}`, type: "button", onClick: () => { close(); b.run(); } }, b.label)))));
    dlg.addEventListener("cancel", () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
}

// ---------- save ----------

export function saveProject(): void {
    const s = store.get();
    if (!s.imported) { return; }
    const rows = s.imported.table.rows.length;
    const embed = h("input", { type: "checkbox", id: "embed", checked: rows <= EMBED_BY_DEFAULT_UNDER }) as HTMLInputElement;
    const body: Node[] = [
        h("p", {}, "A project holds the field mapping, filters, settings and where you put nodes and routes. It does not have to hold your data."),
        h("label", { class: "form-row", style: "margin-top:0" }, embed, `Include the data (${rows.toLocaleString("en")} rows)`),
        h("p", { class: "help" }, "With the data, the project opens on its own. Without it, you import the data again and the project is applied by column name.")
    ];
    if (s.url && urlLooksSecret(s.url)) { body.push(h("div", { class: "notice" }, "The data address looks like it carries a key or token. The address is saved without its query, so the key is not written to the file.")); }
    modal("Save project", body, [
        { label: "Cancel", run: () => undefined },
        { label: "Save project", primary: true, run: () => {
            const project = serialiseProject(toProjectState(store.get()), { embedData: embed.checked });
            const base = (s.sourceName ?? "diagram").replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "diagram";
            download(`${base}.sankeybi.json`, `${JSON.stringify(project, null, 2)}\n`, "application/json");
        } }
    ]);
}

// ---------- open ----------

function asImport(p: LoadedProject): ImportResult {
    return { table: p.table!, notes: ["From the project file."], warnings: [], detected: { source: "paste" }, totalRows: p.table!.rows.length, truncated: false };
}

export async function applyLoaded(p: LoadedProject): Promise<void> {
    stopPolling();
    if (p.table) {
        store.set({ pendingProject: p });
        loadImport(asImport(p), { kind: p.source.kind, name: p.source.name ?? "Project data", url: p.source.url, pollSeconds: p.source.pollSeconds, parse: p.source.parse });
        return;
    }
    store.set({ pendingProject: p });
    const url = p.source.url;
    if (url && !p.source.urlQueryDropped) {
        modal("Fetch the project's data?", [
            h("p", {}, "This project reads its data from:"),
            h("p", {}, h("code", {}, url)),
            h("p", { class: "help" }, "Your browser will request that address directly. Nothing goes through SankeyBI. Nothing is fetched unless you choose Fetch.")
        ], [
            { label: "Choose other data", run: () => openImport({ tab: "file" }) },
            { label: "Fetch", primary: true, run: () => void fetchFor(p, url) }
        ]);
        return;
    }
    modal("This project needs its data", [
        h("p", {}, p.source.name ? `It was made from "${p.source.name}".` : "The data was not saved in the project."),
        h("p", {}, p.source.urlQueryDropped
            ? "The address had a key or token in it, which is never saved. Type the full address again."
            : "Import that file again, or any file with the same column names. The mapping, filters, settings and layout are applied to it by column name.")
    ], [{ label: "Import data", primary: true, run: () => openImport(p.source.urlQueryDropped && url ? { tab: "url", url } : { tab: p.source.kind === "paste" ? "paste" : "file" }) }]);
}

async function fetchFor(p: LoadedProject, url: string): Promise<void> {
    try {
        const result = await fetchData(url, p.source.parse);
        loadImport(result, { kind: "url", name: p.source.name ?? new URL(url).host, url, pollSeconds: p.source.pollSeconds, parse: p.source.parse });
        if (p.source.pollSeconds) { startPolling(url, p.source.pollSeconds); }
    } catch (error) {
        const message = error instanceof FetchProblem || error instanceof Error ? error.message : "The data could not be fetched.";
        modal("The data could not be fetched", [h("p", {}, message)], [{ label: "Import a file instead", primary: true, run: () => openImport({ tab: "file" }) }]);
    }
}

export async function openProjectFile(file: File): Promise<void> {
    try {
        await applyLoaded(parseProject(await file.text()));
    } catch (error) {
        const message = error instanceof ProjectError ? error.message : "That file could not be read as a project.";
        modal("Could not open the project", [h("p", {}, message)], [{ label: "OK", primary: true, run: () => undefined }]);
    }
}

// ---------- remember the last session (optional, this browser only) ----------

/** Wrapped in try/catch everywhere: private windows and blocked storage must never break the app. */
function storage(): Storage | undefined { try { return window.localStorage; } catch { return undefined; } }

export function startRemembering(): void {
    let timer: number | undefined;
    store.subscribe((s, p) => {
        if (s.imported === undefined && s.pendingProject === undefined) { return; }
        const changed = s.imported !== p.imported || s.mapping !== p.mapping || s.filters !== p.filters || s.settings !== p.settings
            || s.nodePositions !== p.nodePositions || s.routeOverrides !== p.routeOverrides || s.nodeEdits !== p.nodeEdits
            || s.flowTypeEdits !== p.flowTypeEdits || s.gridWindow !== p.gridWindow || s.background !== p.background;
        if (!changed) { return; }
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
            try {
                const st = store.get();
                if (!st.imported) { return; }
                const small = st.imported.table.rows.length <= EMBED_BY_DEFAULT_UNDER;
                const text = JSON.stringify(serialiseProject(toProjectState(st), { embedData: small }));
                if (text.length < 4_000_000) { storage()?.setItem(SESSION_KEY, text); }
            } catch { /* storage full or blocked: the session is simply not remembered */ }
        }, 800);
    });
}

export function rememberedSession(): { text: string; name: string; at?: string } | undefined {
    try {
        const text = storage()?.getItem(SESSION_KEY);
        if (!text) { return undefined; }
        const p = JSON.parse(text) as { source?: { name?: string }; savedAt?: string };
        return { text, name: p.source?.name ?? "your last diagram", at: p.savedAt };
    } catch { return undefined; }
}

export function forgetSession(): void { try { storage()?.removeItem(SESSION_KEY); } catch { /* nothing to forget */ } }

export async function restoreSession(text: string): Promise<void> {
    try { await applyLoaded(parseProject(text)); } catch { forgetSession(); }
}
