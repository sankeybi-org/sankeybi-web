// The centre of the page: toolbar, data-quality banner, the diagram (rendered by the engine, in a
// Worker when it is heavy) and the data preview. Rendering is requested whenever something the
// diagram depends on changes, coalesced to one request per frame, and only the latest result is shown.

import { summariseWarnings } from "../engine/warnings";
import { createRenderer } from "../web/renderClient";
import type { RenderRequest } from "../web/renderProtocol";
import { dataViewFromRoles } from "../web/dataview";
import { clear, h, icon, ICONS } from "./dom";
import { openImport } from "./importDialog";
import { exportCleaned, renderGrid } from "./dataPreview";
import { canvasSize } from "./formatModel";
import { titleHeight } from "../export/frame";
import { arranged, effectiveSettings, requestArrange, store, type AppState } from "./state";
import { dragCallbacks, holdGrid } from "./editing";
import { applyHighlight, attachHighlight, clearHighlight } from "./highlight";
import { focusNode, mountEditors } from "./editors";
import { SAMPLES } from "./samples";
import { importText } from "../data/importers";
import { loadImport } from "./state";
import { createTooltips, installTipStyles } from "./tooltip";
import { withSafeguards } from "../data/safeguards";
import { forgetSession, rememberedSession, restoreSession } from "./projectUi";

const renderer = createRenderer("auto");

let stage: HTMLElement;
let emptyEl: HTMLElement;
let bannerEl: HTMLElement;
let previewEl: HTMLElement;
let canvasWrap: HTMLElement;
let areaEl: HTMLElement;
let sizerEl: HTMLElement;
let frameEl: HTMLElement;
let titleEl: HTMLElement;
let scheduled = false;
let selfUpdate = false;
/** How long the last full (not draft) drawing took, to decide whether a draft is worth showing while a slider moves. */
let lastFullMs = 0;
const DRAFT_IF_SLOWER_THAN_MS = 120;
let tooltips: ReturnType<typeof createTooltips>;
let generation = 0;

export function mountMain(root: HTMLElement): void {
    const tabs = h("div", { class: "tabs", role: "tablist" });
    bannerEl = h("div", { hidden: true });
    titleEl = h("div", { class: "diagram-title", hidden: true });
    stage = h("div", { id: "stage" });
    emptyEl = h("div", { class: "empty" });
    frameEl = h("div", { class: "frame-border" });
    canvasWrap = h("div", { class: "canvas-wrap" }, titleEl, stage, frameEl);
    sizerEl = h("div", { class: "canvas-sizer" }, canvasWrap);
    areaEl = h("div", { class: "canvas-area" }, sizerEl, emptyEl, h("div", { class: "drop-hint" }, "Drop a file to import it"));
    previewEl = h("div", { class: "preview", hidden: true });
    root.append(tabs, bannerEl, areaEl, previewEl);
    mountEditors(areaEl);
    installTipStyles();
    tooltips = createTooltips(document.body);

    const drawTabs = (s: AppState): void => {
        clear(tabs);
        const tab = (id: "diagram" | "data", label: string): HTMLElement =>
            h("button", { class: "tab", role: "tab", type: "button", "aria-selected": String(s.tab === id), onClick: () => store.set({ tab: id }) }, label);
        const zoom = h("select", { class: "zoom-select", "aria-label": "Zoom", title: "Zoom. The diagram keeps its own size and is scaled to fit." },
            ...([["fit", "Fit"], ["0.5", "50%"], ["0.75", "75%"], ["1", "100%"], ["1.5", "150%"], ["2", "200%"]] as const).map(([v, l]) =>
                h("option", { value: v, selected: String(s.zoom) === v }, l))) as HTMLSelectElement;
        zoom.addEventListener("change", () => store.set({ zoom: zoom.value === "fit" ? "fit" : Number(zoom.value) }));
        tabs.append(tab("diagram", "Diagram"), tab("data", "Data"), h("span", { class: "grow" }), zoom,
            h("button", { class: "btn small", type: "button", disabled: !s.built || !!s.built.blocked || !s.editing, title: "Arrange nodes and flows. Nodes and routes you placed by hand stay.", onClick: requestArrange }, "Auto layout"),
            h("div", { class: "segmented", role: "group", "aria-label": "Mode" },
                h("button", { type: "button", "aria-pressed": String(s.editing), onClick: () => store.set({ editing: true }), title: "Drag nodes and route handles; use the editors and buttons" }, "Edit"),
                h("button", { type: "button", "aria-pressed": String(!s.editing), onClick: () => store.set({ editing: false }), title: "A clean view: click to highlight, hover for details" }, "View")));
    };

    store.subscribe((s, p) => {
        if (s.tab !== p.tab || s.built !== p.built || s.editing !== p.editing || s.zoom !== p.zoom) { drawTabs(s); }
        if (s.zoom !== p.zoom || s.tab !== p.tab) { layoutCanvas(); }
        if (s.tab !== p.tab) { showTab(s); }
        if (s.built !== p.built || s.tab !== p.tab) { drawPreview(s); drawEmpty(s); }
        if (s.settings !== p.settings) { drawFrame(); }
        if (selfUpdate) { selfUpdate = false; return; }
        if (s.built !== p.built || s.settings !== p.settings || s.nodePositions !== p.nodePositions || s.routeOverrides !== p.routeOverrides
            || s.nodeEdits !== p.nodeEdits || s.flowTypeEdits !== p.flowTypeEdits || s.gridWindow !== p.gridWindow || s.background !== p.background
            || s.editing !== p.editing || s.arrangeNext !== p.arrangeNext || s.tab !== p.tab || s.draftUntil !== p.draftUntil) { schedule(); }
    });

    // The window or the panels changing only rescales the page; the diagram itself is not redrawn or re-proportioned.
    new ResizeObserver(() => layoutCanvas()).observe(areaEl);
    new ResizeObserver(() => schedule()).observe(stage);
    window.addEventListener("keydown", e => { if (e.key === "Escape") { clearHighlight(stage.querySelector("svg")); } });
    const s = store.get();
    drawTabs(s); showTab(s); drawEmpty(s); drawPreview(s); drawFrame();

    // Dropping a file anywhere opens the import dialog with it.
    let depth = 0;
    window.addEventListener("dragenter", e => { if (e.dataTransfer?.types.includes("Files")) { depth++; document.body.classList.add("dragging-file"); } });
    window.addEventListener("dragleave", () => { depth = Math.max(0, depth - 1); if (depth === 0) { document.body.classList.remove("dragging-file"); } });
    window.addEventListener("dragover", e => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); } });
    window.addEventListener("drop", e => {
        depth = 0; document.body.classList.remove("dragging-file");
        const file = e.dataTransfer?.files[0];
        if (file && !(e.target as HTMLElement).closest?.(".dropzone")) { e.preventDefault(); openImport({ file }); }
    });
}

/** General card: the title above the diagram, its background and its border. */
function drawFrame(): void {
    const v = effectiveSettings();
    const alpha = 1 - Number(v["general.backgroundTransparency"]) / 100;
    canvasWrap.style.backgroundColor = rgba(String(v["general.backgroundColour"]), alpha);
    canvasWrap.style.borderRadius = `${Number(v["general.borderRadius"])}px`;
    // The border is drawn over the page, not around it, so it never changes the diagram's size.
    frameEl.style.borderRadius = canvasWrap.style.borderRadius;
    frameEl.style.border = v["general.borderShow"] ? `${Number(v["general.borderWidth"])}px solid ${String(v["general.borderColour"])}` : "none";
    const show = Boolean(v["general.titleShow"]) && String(v["general.titleText"]).trim() !== "";
    titleEl.hidden = !show;
    titleEl.textContent = show ? String(v["general.titleText"]) : "";
    titleEl.style.fontSize = `${Number(v["general.titleSize"])}px`;
    titleEl.style.fontWeight = v["general.titleBold"] ? "700" : "400";
    titleEl.style.color = String(v["general.titleColour"]);
    titleEl.style.textAlign = ({ Left: "left", Centre: "center", Right: "right" } as Record<string, string>)[String(v["general.titleAlign"])] ?? "left";
    // The diagram gets the room under the title, so the two never overlap.
    stage.style.top = `${titleHeight(v)}px`;
    layoutCanvas();
}

/** Gives the page its fixed size and scales it to fit the room (or to the chosen zoom). */
function layoutCanvas(): void {
    const { width, height } = canvasSize(effectiveSettings());
    canvasWrap.style.width = `${width}px`;
    canvasWrap.style.height = `${height}px`;
    const room = { w: areaEl.clientWidth - 40, h: areaEl.clientHeight - 40 };
    if (room.w <= 0 || room.h <= 0) { return; }
    const z = store.get().zoom;
    const k = z === "fit" ? Math.min(room.w / width, room.h / height, 2) : z;
    sizerEl.style.width = `${Math.round(width * k)}px`;
    sizerEl.style.height = `${Math.round(height * k)}px`;
    canvasWrap.style.transform = `scale(${k})`;
}

export function rgba(hex: string, alpha: number): string {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
    if (!m) { return `rgba(255,255,255,${alpha})`; }
    const full = m[1].length === 3 ? m[1].split("").map(c => c + c).join("") : m[1];
    return `rgba(${parseInt(full.slice(0, 2), 16)},${parseInt(full.slice(2, 4), 16)},${parseInt(full.slice(4, 6), 16)},${alpha})`;
}

function showTab(s: AppState): void {
    areaEl.hidden = s.tab !== "diagram";
    previewEl.hidden = s.tab !== "data";
    bannerEl.hidden = s.tab !== "diagram" || bannerEl.childElementCount === 0;
}

function drawEmpty(s: AppState): void {
    clear(emptyEl);
    if (s.built && !s.built.blocked) { emptyEl.hidden = true; areaEl.classList.remove("is-empty"); return; }
    emptyEl.hidden = false;
    // With nothing to draw there is no page to show: the message is a card that fits its own text.
    areaEl.classList.add("is-empty");
    if (!s.imported) {
        const sample = SAMPLES[0];
        emptyEl.append(h("div", { class: "box" },
            h("h1", {}, "Draw a flow diagram from your data"),
            h("p", {}, "Import a file, paste cells from Excel, or point to a data URL. Then map your columns to Source, Target and Value. Everything stays in your browser."),
            h("div", { class: "actions" },
                h("button", { class: "btn primary", type: "button", onClick: () => openImport({ tab: "file" }) }, icon(ICONS.upload, 14), "Import a file"),
                h("button", { class: "btn", type: "button", onClick: () => openImport({ tab: "paste" }) }, icon(ICONS.paste, 14), "Paste data"),
                h("button", { class: "btn", type: "button", onClick: () => openImport({ tab: "url" }) }, icon(ICONS.link, 14), "Data URL"),
                h("button", { class: "btn", type: "button", onClick: () => openImport({ tab: "project" }) }, icon(ICONS.save, 14), "Open a project"),
                sample ? h("button", { class: "btn", type: "button", onClick: () => loadImport(importText(sample.csv), { kind: "sample", name: sample.title }) }, "Try a sample") : null),
            restoreOffer()));
    } else {
        emptyEl.append(h("div", { class: "box" }, h("h1", {}, "Nothing to draw yet"), h("p", {}, s.built?.blocked ?? "")));
    }
}

/** "Restore your last session", offered once, if this browser remembers one (never automatic). */
function restoreOffer(): HTMLElement | null {
    const r = rememberedSession();
    if (!r) { return null; }
    return h("div", { class: "notice", style: "margin-top:16px" },
        `This browser remembers your last session (${r.name}). It is stored only on this device. `,
        h("button", { class: "linkish", type: "button", onClick: () => void restoreSession(r.text) }, "Restore it"), " or ",
        h("button", { class: "linkish", type: "button", onClick: () => { forgetSession(); drawEmpty(store.get()); } }, "forget it"), ".");
}

function drawPreview(s: AppState): void {
    clear(previewEl);
    if (s.tab !== "data") { return; }
    if (!s.imported) { previewEl.append(h("div", { class: "empty" }, h("div", { class: "box" }, h("p", {}, "No data imported yet.")))); return; }
    const st = s.built?.stats;
    previewEl.append(h("div", { class: "bar" },
        h("span", {}, `${s.imported.table.rows.length.toLocaleString("en")} rows in the table`
            + (st && !s.built?.blocked ? `, ${st.rowsAfterFilter.toLocaleString("en")} after filters, ${st.rowsSkipped} skipped, ${st.links} routes, ${st.nodes} nodes. ${s.built?.notes.join(" ") ?? ""}` : "")),
        h("span", { class: "grow" }),
        h("button", { class: "btn small", type: "button", disabled: !s.built?.cleaned, title: "The combined, validated routes the diagram is drawn from",
            onClick: () => s.built?.cleaned && exportCleaned(s.built.cleaned, s.sourceName ?? "data") }, icon(ICONS.save, 14), "Export cleaned data (CSV)")),
        h("div", { class: "scroll" }, renderGrid(s.imported.table, 300)),
        ...(s.imported.table.rows.length > 300 ? [h("div", { class: "bar" }, "Showing the first 300 rows.")] : []));
}

function schedule(): void {
    if (scheduled) { return; }
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; void run(); });
}

function showBanner(lines: string[], error?: string): void {
    clear(bannerEl);
    const summary = summariseWarnings(lines);
    if (error) {
        bannerEl.className = "banner error";
        bannerEl.append(icon(ICONS.warn), h("div", { class: "text" }, error));
    } else if (summary) {
        bannerEl.className = "banner";
        const detail = h("pre", { hidden: true }, summary.detail);
        const toggle = h("button", { class: "btn small quiet", type: "button", "aria-expanded": "false", onClick: () => {
            detail.hidden = !detail.hidden; toggle.setAttribute("aria-expanded", String(!detail.hidden)); toggle.textContent = detail.hidden ? "Details" : "Hide details";
        } }, "Details");
        bannerEl.append(icon(ICONS.warn), h("div", { class: "text" }, summary.hover, detail), toggle);
    }
    bannerEl.hidden = store.get().tab !== "diagram" || bannerEl.childElementCount === 0;
}

async function run(): Promise<void> {
    const s = store.get();
    if (s.tab !== "diagram") { return; }
    const built = s.built;
    if (!built || built.blocked) { clear(stage); showBanner(built?.warnings ?? []); return; }
    // The diagram is drawn at its own fixed size, whatever the window is doing.
    const width = stage.clientWidth, height = stage.clientHeight;
    if (width < 40 || height < 40) { return; }
    const mine = ++generation;
    // Large diagrams hold "Where flows cross" at 0 (safeguards.ts); the diagram says so.
    const guarded = withSafeguards(effectiveSettings(s), built.stats.links);
    // While a slider is being dragged, a quick draft, if full drawings are slow; the full picture follows when it stops.
    const draft = Date.now() < s.draftUntil && lastFullMs > DRAFT_IF_SLOWER_THAN_MS;
    const request: RenderRequest = {
        dataView: dataViewFromRoles(built.columns), settings: guarded.settings, width, height,
        nodePositions: s.nodePositions, routeOverrides: s.routeOverrides, nodeEdits: s.nodeEdits, flowTypeEdits: s.flowTypeEdits,
        gridWindow: s.gridWindow, background: s.background, editing: s.editing, arrange: s.arrangeNext || undefined, draft
    };
    const out = await renderer.render(request, dragCallbacks);
    if (out.superseded || mine !== generation) { return; }
    if (out.error) { showBanner([], `The diagram could not be drawn: ${out.error}`); return; }
    if (out.svg) {
        stage.replaceChildren(out.svg);
        tooltips.hide();
        tooltips.attach(out.svg);
        attachHighlight(out.svg, out.relations ?? [], id => focusNode(id));
    } else { clear(stage); }
    if (!draft) { lastFullMs = out.timing.compute + out.timing.paint; }
    showBanner([...built.warnings, ...guarded.notes, ...out.warnings]);
    store.set({ last: {
        grid: out.grid, handleFacts: out.handleFacts, relations: out.relations, nodeFacts: out.nodeFacts, flowRows: out.flowRows,
        defaultPorts: out.defaultPorts, chromeFrame: out.chromeFrame, snapStep: out.snapStep, baselineText: out.baselineText
    } });
    if (out.arranged) { selfUpdate = true; arranged(out.arranged.nodePositions, out.arranged.routeOverrides); }
    if (out.capturedGrid) { holdGrid(out.capturedGrid); }
    if (out.svg) { applyHighlight(out.svg); }
}
