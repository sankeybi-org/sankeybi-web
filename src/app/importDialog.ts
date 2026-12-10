// The import dialog: file, paste, data URL, or a sample. Every route ends in one ImportResult that is
// shown (what was detected, what was skipped, the first rows) before the user accepts it.

import type { ImportResult } from "../data/table";
import { importPaste, importText } from "../data/importers";
import { parseFile } from "../data/parseClient";
import { FetchProblem, fetchText, importFetched, urlLooksSecret, MIN_POLL_SECONDS, type Fetched } from "../data/url";
import { loadImport, replaceImport, store } from "./state";
import { forgetSession, openProjectFile, rememberedSession, restoreSession } from "./projectUi";
import { startPolling, stopPolling } from "./refresh";
import { clear, h, icon, ICONS } from "./dom";
import { renderGrid } from "./dataPreview";
import { SAMPLES, loadSample } from "./samples";

type Tab = "file" | "paste" | "url" | "samples" | "project";

interface Options { delimiter?: string; decimal?: "." | ","; headerRow?: number; noHeader?: boolean; path?: string; flatten?: boolean }

interface Pending {
    kind: "file" | "paste" | "url";
    name: string;
    buffer?: ArrayBuffer;
    text?: string;
    fetched?: Fetched;
    url?: string;
}

let dialog: HTMLDialogElement | undefined;
let tab: Tab = "file";
let pending: Pending | undefined;
let options: Options = {};
let result: ImportResult | undefined;
let problem: string | undefined;
let busy = false;
let pollSeconds = 0;
let render: () => void = () => undefined;

const TABS: [Tab, string, string][] = [["file", "File", ICONS.upload], ["paste", "Paste", ICONS.paste], ["url", "Data URL", ICONS.link], ["samples", "Samples", ICONS.table], ["project", "Project", ICONS.save]];

export function openImport(initial?: { tab?: Tab; file?: File; url?: string }): void {
    if (!dialog) { dialog = build(); document.body.append(dialog); }
    tab = initial?.tab ?? "file";
    pending = initial?.url ? { kind: "url", name: "", url: initial.url } : undefined;
    result = undefined; problem = undefined; options = {}; busy = false; pollSeconds = 0;
    render();
    if (!dialog.open) { dialog.showModal(); }
    if (initial?.file) { void takeFile(initial.file); }
}

/** A project file is told apart from a data file by its name, or by the keys a project always has. */
export function looksLikeProject(name: string, head: string): boolean {
    return /\.sankeybi\.json$/i.test(name) || (/\.json$/i.test(name) && /"schemaVersion"\s*:/.test(head) && /"mapping"\s*:/.test(head));
}

function projectPanel(): HTMLElement {
    const input = h("input", { type: "file", class: "visually-hidden", accept: ".json,application/json", id: "import-project" }) as HTMLInputElement;
    input.addEventListener("change", () => { const f = input.files?.[0]; if (f) { dialog?.close(); void openProjectFile(f); } });
    const zone = h("label", { class: "dropzone", for: "import-project" }, icon(ICONS.upload, 24),
        h("div", {}, h("strong", {}, "Choose a project file"), " or drop it here"),
        h("div", {}, "A .sankeybi.json file saved with Export. The mapping, filters, settings and layout come back; the data too, if it was saved with it."));
    zone.addEventListener("dragover", e => { e.preventDefault(); zone.classList.add("over"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("over"));
    zone.addEventListener("drop", e => { e.preventDefault(); zone.classList.remove("over"); const f = e.dataTransfer?.files[0]; if (f) { dialog?.close(); void openProjectFile(f); } });
    const remembered = rememberedSession();
    return h("div", {}, input, zone, remembered
        ? h("div", { class: "notice", style: "margin-top:12px" }, `This browser remembers your last session (${remembered.name}). It is stored only on this device. `,
            h("button", { class: "linkish", type: "button", onClick: () => { dialog?.close(); void restoreSession(remembered.text); } }, "Restore it"), " or ",
            h("button", { class: "linkish", type: "button", onClick: () => { forgetSession(); render(); } }, "forget it"), ".") : null);
}

async function takeFile(file: File): Promise<void> {
    // Dropping a project file anywhere opens it as a project, not as data.
    try {
        const head = new TextDecoder().decode(new Uint8Array(await file.slice(0, 4096).arrayBuffer()));
        if (looksLikeProject(file.name, head)) { dialog?.close(); await openProjectFile(file); return; }
    } catch { /* read it as data, and say what is wrong if it is not */ }
    tab = "file"; options = {}; busy = true; problem = undefined; result = undefined; render();
    try {
        pending = { kind: "file", name: file.name, buffer: await file.arrayBuffer() };
        await reparse();
    } catch (error) { problem = (error as Error).message; busy = false; render(); }
}

async function reparse(): Promise<void> {
    if (!pending) { return; }
    busy = true; problem = undefined; render();
    try {
        const o = { delimiter: options.delimiter, decimal: options.decimal, headerRow: options.headerRow, noHeader: options.noHeader, path: options.path, flatten: options.flatten };
        if (pending.kind === "file") { result = await parseFile(pending.buffer!, pending.name, o); }
        else if (pending.kind === "paste") {
            const text = pending.text ?? "";
            result = options.delimiter || options.decimal || options.headerRow || options.noHeader || options.path !== undefined || options.flatten !== undefined
                ? (text.trimStart().startsWith("[") || text.trimStart().startsWith("{") ? importPaste(text) : importText(text, { ...o, source: "paste" }))
                : importPaste(text);
        } else if (pending.fetched) { result = importFetched(pending.fetched, o); }
    } catch (error) {
        result = undefined;
        problem = (error as Error).message;
    }
    busy = false;
    render();
}

function accept(keepLayout = false): void {
    if (!result || !pending) { return; }
    stopPolling();
    const url = pending.kind === "url" ? pending.url : undefined;
    const source = { kind: pending.kind, name: pending.name, url, pollSeconds: url ? pollSeconds : 0, parse: { ...options } };
    if (keepLayout) { replaceImport(result, source); } else { loadImport(result, source); }
    if (url && pollSeconds > 0) { startPolling(url, pollSeconds); }
    dialog?.close();
}

function build(): HTMLDialogElement {
    const dlg = h("dialog", { "aria-labelledby": "import-title" });
    const body = h("div", { class: "dlg" });
    dlg.append(body);
    dlg.addEventListener("click", e => { if (e.target === dlg) { dlg.close(); } });
    render = () => {
        clear(body);
        const tabs = h("div", { class: "tabs", role: "tablist" }, ...TABS.map(([id, label, path]) =>
            h("button", {
                class: "tab", role: "tab", "aria-selected": String(tab === id), type: "button",
                onClick: () => { tab = id; pending = undefined; result = undefined; problem = undefined; options = {}; render(); }
            }, h("span", { style: "display:inline-flex;gap:6px;align-items:center" }, icon(path), label))));
        body.append(
            h("header", {}, h("h2", { id: "import-title" }, "Import"),
                h("button", { class: "btn quiet small", type: "button", "aria-label": "Close", onClick: () => dlg.close() }, icon(ICONS.close))),
            h("div", { class: "content" }, tabs, panel(), summary()),
            h("footer", {},
                h("button", { class: "btn", type: "button", onClick: () => dlg.close() }, "Cancel"),
                ...(tab === "samples" || tab === "project" ? []
                    : [
                        // With data already open, the same file can instead replace it and keep the mapping, filters and layout.
                        store.get().imported
                            ? h("button", { class: "btn", type: "button", disabled: !result || busy, title: "Keep the field mapping, filters, settings and where you placed nodes. Nodes are matched by name.", onClick: () => accept(true) }, "Replace data, keep layout")
                            : null,
                        h("button", { class: "btn primary", type: "button", disabled: !result || busy, onClick: () => accept() }, store.get().imported ? "Use as new data" : "Use this data")
                    ])));
    };
    return dlg;
}

function panel(): HTMLElement {
    if (tab === "file") { return filePanel(); }
    if (tab === "paste") { return pastePanel(); }
    if (tab === "url") { return urlPanel(); }
    if (tab === "project") { return projectPanel(); }
    const group = (title: string, note: string, kind: "raw" | "design"): HTMLElement => h("section", { class: "sample-group" },
        h("h3", {}, title), h("p", { class: "help" }, note),
        h("div", { class: "samples" }, ...SAMPLES.filter(s => s.kind === kind).map(s =>
            h("button", {
                class: "sample", type: "button", onClick: () => {
                    stopPolling();
                    loadSample(s);
                    dialog?.close();
                }
            }, h("b", {}, s.title), h("span", {}, s.about)))));
    return h("div", {},
        group("Raw data", "Just the table. Map the fields and design the diagram yourself.", "raw"),
        group("Finished designs", "The same kind of data with the layout already done, to see what a finished diagram looks like.", "design"));
}

function filePanel(): HTMLElement {
    const input = h("input", { type: "file", class: "visually-hidden", accept: ".csv,.tsv,.txt,.json,text/csv,application/json", id: "import-file" }) as HTMLInputElement;
    input.addEventListener("change", () => { if (input.files?.[0]) { void takeFile(input.files[0]); } });
    const zone = h("label", { class: "dropzone", for: "import-file" },
        icon(ICONS.upload, 24),
        h("div", {}, h("strong", {}, "Choose a file"), " or drop it here"),
        h("div", {}, "CSV, TSV, text or JSON. The file stays on this device."),
        pending?.kind === "file" ? h("div", {}, `Selected: ${pending.name}`) : null);
    zone.addEventListener("dragover", e => { e.preventDefault(); zone.classList.add("over"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("over"));
    zone.addEventListener("drop", e => { e.preventDefault(); zone.classList.remove("over"); const f = e.dataTransfer?.files[0]; if (f) { void takeFile(f); } });
    return h("div", {}, input, zone, optionsRow());
}

function pastePanel(): HTMLElement {
    const area = h("textarea", { class: "paste", placeholder: "Paste cells copied from Excel, or CSV or JSON text here", "aria-label": "Pasted data" }) as HTMLTextAreaElement;
    area.value = pending?.kind === "paste" ? pending.text ?? "" : "";
    let timer: number | undefined;
    area.addEventListener("input", () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
            if (area.value.trim() === "") { pending = undefined; result = undefined; problem = undefined; render(); return; }
            pending = { kind: "paste", name: "Pasted data", text: area.value };
            void reparse().then(() => area.focus());
        }, 250);
    });
    return h("div", {}, area, optionsRow());
}

function urlPanel(): HTMLElement {
    const input = h("input", { class: "text", type: "url", placeholder: "https://example.org/energy-flows.json", "aria-label": "Data URL", spellcheck: "false", autocomplete: "off" }) as HTMLInputElement;
    input.value = pending?.url ?? "";
    const go = async (): Promise<void> => {
        const url = input.value.trim();
        if (!url) { return; }
        busy = true; problem = undefined; result = undefined; render();
        try {
            const fetched = await fetchText(url);
            pending = { kind: "url", name: new URL(url).host + new URL(url).pathname, fetched, url };
            options = {};
            await reparse();
        } catch (error) {
            problem = error instanceof FetchProblem || error instanceof Error ? error.message : "The data could not be fetched.";
            busy = false; render();
        }
    };
    input.addEventListener("keydown", e => { if (e.key === "Enter") { void go(); } });
    const every = h("select", { class: "select", "aria-label": "Refresh interval" },
        ...[["0", "Do not refresh"], ["10", "Every 10 seconds"], ["30", "Every 30 seconds"], ["60", "Every minute"], ["300", "Every 5 minutes"]]
            .map(([v, label]) => h("option", { value: v, selected: String(pollSeconds) === v }, label))) as HTMLSelectElement;
    every.addEventListener("change", () => { pollSeconds = Math.max(Number(every.value) ? MIN_POLL_SECONDS : 0, Number(every.value)); });
    return h("div", {},
        h("div", { class: "form-row", style: "margin-top:0" }, input,
            h("button", { class: "btn primary", type: "button", disabled: busy, onClick: () => void go() }, "Fetch")),
        h("div", { class: "form-row" }, h("label", {}, "Refresh", every)),
        h("p", { class: "help" }, "The browser fetches this address directly, with no cookies or keys. Nothing is sent to SankeyBI. The server must allow other websites to read it (CORS)."),
        pending?.url && urlLooksSecret(pending.url)
            ? h("div", { class: "notice" }, "This address looks like it carries a key or token. It is used now but is never saved in a project file.") : null,
        optionsRow());
}

function optionsRow(): HTMLElement {
    if (!result) { return h("div"); }
    const d = result.detected;
    if (d.source === "json" || (d.jsonPaths && d.jsonPaths.length > 0)) {
        const paths = d.jsonPaths ?? [];
        const sel = h("select", { class: "select", "aria-label": "List in the JSON" },
            ...paths.map(p => h("option", { value: p.path, selected: p.path === d.jsonPath }, `${p.path || "(top level)"} (${p.length} items)`))) as HTMLSelectElement;
        sel.addEventListener("change", () => { options = { ...options, path: sel.value }; void reparse(); });
        const flat = h("input", { type: "checkbox", checked: options.flatten ?? true }) as HTMLInputElement;
        flat.addEventListener("change", () => { options = { ...options, flatten: flat.checked }; void reparse(); });
        return h("div", { class: "form-row" }, paths.length > 1 || (paths[0] && paths[0].path !== "") ? h("label", {}, "List", sel) : null,
            h("label", {}, flat, "Flatten nested fields as a.b.c"));
    }
    const delim = h("select", { class: "select", "aria-label": "Delimiter" },
        ...[["", "Auto"], [",", "Comma"], [";", "Semicolon"], ["\t", "Tab"], ["|", "Pipe"]].map(([v, l]) => h("option", { value: v, selected: (options.delimiter ?? "") === v }, l))) as HTMLSelectElement;
    delim.addEventListener("change", () => { options = { ...options, delimiter: delim.value || undefined }; void reparse(); });
    const dec = h("select", { class: "select", "aria-label": "Decimal mark" },
        ...[["", "Auto"], [".", "Point (1.5)"], [",", "Comma (1,5)"]].map(([v, l]) => h("option", { value: v, selected: (options.decimal ?? "") === v }, l))) as HTMLSelectElement;
    dec.addEventListener("change", () => { options = { ...options, decimal: (dec.value || undefined) as "." | "," | undefined }; void reparse(); });
    const header = h("input", { type: "number", min: "1", value: String((options.headerRow ?? 0) + 1), class: "select", style: "width:64px", "aria-label": "Header row" }) as HTMLInputElement;
    header.addEventListener("change", () => { options = { ...options, headerRow: Math.max(0, Math.floor(Number(header.value) || 1) - 1) }; void reparse(); });
    const none = h("input", { type: "checkbox", checked: options.noHeader ?? false }) as HTMLInputElement;
    none.addEventListener("change", () => { options = { ...options, noHeader: none.checked }; void reparse(); });
    return h("div", { class: "form-row" }, h("label", {}, "Delimiter", delim), h("label", {}, "Decimal", dec),
        h("label", {}, "Header row", header), h("label", {}, none, "First row is data"));
}

function summary(): HTMLElement {
    if (busy) { return h("div", { class: "summary" }, "Reading…"); }
    if (problem) { return h("div", { class: "summary" }, h("div", { class: "err" }, problem)); }
    if (!result) { return h("div"); }
    return h("div", { class: "summary" },
        h("div", { class: "ok" }, `${result.table.rows.length.toLocaleString("en")} rows, ${result.table.columns.length} columns`),
        h("ul", {}, ...result.notes.map(n => h("li", {}, n)), ...result.warnings.map(w => h("li", { class: "warn" }, w))),
        h("div", { style: "max-height:190px;overflow:auto;margin-top:10px;border:1px solid var(--line-soft);border-radius:6px" }, renderGrid(result.table, 6)));
}
