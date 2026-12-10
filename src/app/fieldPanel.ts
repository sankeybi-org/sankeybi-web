// The left panel: source summary, the field list, the field wells (Power BI style) and the filters.
//
// A column can be put in a well three ways, so nobody is forced to drag: drag it there (mouse or
// touch), click it and then click the well, or use the well's own drop-down (keyboard and screen
// readers). Mappings store column names, so a column that disappears is shown as a problem on its
// well, with "map this field again", never as an error.

import { distinctValues, numericRange, type Filter } from "../data/filters";
import {
    ROLE_DEFS, assignRole, missingColumns, type Aggregation, type Mapping, type Role, type RoleDef
} from "../data/mapping";
import { columnIndex, type Column, type Table } from "../data/table";
import { clear, h, icon, ICONS } from "./dom";
import { openImport } from "./importDialog";
import { typeBadge, TYPE_LABEL } from "./dataPreview";
import { setFilters, setMapping, store, type AppState } from "./state";
import { stopPolling } from "./refresh";
import { togglePanel } from "./panels";

const MAX_LISTED_VALUES = 500;
let message: { key: string; text: string } | undefined;
const folded = new Set<string>();

/** A section heading that folds its section away. Everything after the heading in the section is hidden when folded. */
function foldTitle(id: string, text: string, ...extra: (Node | null)[]): HTMLElement {
    const shut = folded.has(id);
    const toggle = h("button", {
        class: "fold-title", type: "button", "aria-expanded": String(!shut), "data-key": `fold:${id}`,
        onClick: () => { folded.has(id) ? folded.delete(id) : folded.add(id); render(); }
    }, icon(ICONS.chevron, 14), text);
    return h("h2", {}, toggle, ...extra);
}
let root: HTMLElement;

export function mountSide(el: HTMLElement): void {
    root = el;
    store.subscribe((s, p) => {
        if (s.imported !== p.imported || s.mapping !== p.mapping || s.filters !== p.filters || s.armedField !== p.armedField
            || s.pendingProject !== p.pendingProject || s.refreshError !== p.refreshError || s.refreshedAt !== p.refreshedAt || s.sourceName !== p.sourceName) { render(); }
    });
    render();
}

function render(): void {
    const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.key;
    const scroll = root.scrollTop;
    const s = store.get();
    clear(root);
    root.append(sourceSection(s));
    if (s.imported) {
        root.append(fieldsSection(s, s.imported.table), wellsSection(s, s.imported.table), filtersSection(s, s.imported.table));
    }
    // Each section can be folded away; they fold independently, so Fields and the wells can both stay open.
    root.querySelectorAll<HTMLElement>("section[data-fold]").forEach(sec => {
        const shut = folded.has(sec.dataset.fold!);
        sec.classList.toggle("folded", shut);
        for (const child of Array.from(sec.children)) { if (child.tagName !== "H2") { (child as HTMLElement).hidden = shut; } }
    });
    root.scrollTop = scroll;
    if (focusKey) { (root.querySelector(`[data-key="${CSS.escape(focusKey)}"]`) as HTMLElement | null)?.focus(); }
}

// ---------- source ----------

function sourceSection(s: AppState): HTMLElement {
    const sec = h("section", { class: "section", "data-fold": "data" }, foldTitle("data", "Data", h("button", { class: "btn quiet small", type: "button", "aria-label": "Hide this panel", title: "Hide this panel", onClick: () => togglePanel("side") }, icon(ICONS.panelLeft, 14))));
    const box = h("div", { class: "source" });
    if (s.pendingProject) {
        box.append(h("div", { class: "notice" }, s.pendingProject.source.name ? `The project is waiting for its data (${s.pendingProject.source.name}).` : "The project is waiting for its data."));
    }
    if (!s.imported) {
        box.append(h("div", { class: "meta" }, "No data yet."));
    } else {
        const t = s.imported.table;
        box.append(h("div", { class: "name" }, s.sourceName ?? "Data"),
            h("div", { class: "meta" }, `${t.rows.length.toLocaleString("en")} rows, ${t.columns.length} columns`));
        if (s.url && s.pollSeconds > 0) {
            const at = s.refreshedAt ? new Date(s.refreshedAt).toLocaleTimeString("en-GB") : "";
            box.append(s.refreshError
                ? h("div", { class: "live bad" }, h("span", { class: "dot bad" }), `Refresh failed. Showing data from ${at}. ${s.refreshError}`)
                : h("div", { class: "live" }, h("span", { class: "dot" }), `Live, every ${s.pollSeconds} s. Updated ${at}.`),
                h("button", { class: "btn small quiet", type: "button", onClick: () => { stopPolling(); store.set({ pollSeconds: 0, refreshError: undefined }); } }, "Stop refreshing"));
        }
    }
    box.append(h("div", {}, h("button", { class: "btn small", type: "button", onClick: () => openImport() }, icon(ICONS.upload, 14), s.imported ? "Change data" : "Import data")));
    sec.append(box);
    return sec;
}

// ---------- fields ----------

function fieldsSection(s: AppState, table: Table): HTMLElement {
    const used = usedColumns(s.mapping);
    const sec = h("section", { class: "section", "data-fold": "fields" }, foldTitle("fields", "Fields"));
    const list = h("div", { class: "fields", role: "group", "aria-label": "Fields in the data" });
    for (const col of table.columns) { list.append(chip(col, used.has(col.name), s.armedField === col.name)); }
    sec.append(list, h("p", { class: "help" }, "Drag a field into a well below, or click a field and then a well."));
    return sec;
}

const usedColumns = (m: Mapping): Set<string> => new Set(Object.values(m.roles));

let suppressClick = false;

function chip(col: Column, used: boolean, armed: boolean): HTMLElement {
    const el = h("button", {
        class: `chip${used ? " used" : ""}`, type: "button", "aria-pressed": String(armed), "data-key": `chip:${col.name}`,
        title: `${col.name} (${TYPE_LABEL[col.type]})`
    }, typeBadge(col.type), h("span", { class: "label" }, col.name));
    el.addEventListener("click", () => {
        if (suppressClick) { suppressClick = false; return; }
        store.set(st => ({ armedField: st.armedField === col.name ? undefined : col.name }));
    });
    enableDrag(el, col);
    return el;
}

function wellAt(x: number, y: number): HTMLElement | null {
    return (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-well]") ?? null;
}

/** Pointer drag for mouse and touch: a ghost follows the pointer and the well under it lights up. */
function enableDrag(el: HTMLElement, col: Column): void {
    let start: { x: number; y: number } | undefined;
    let ghost: HTMLElement | undefined;
    let over: HTMLElement | null = null;
    const end = (): void => { ghost?.remove(); ghost = undefined; over?.classList.remove("over"); over = null; el.classList.remove("dragging"); start = undefined; };
    el.addEventListener("pointerdown", e => {
        if (e.button !== 0) { return; }
        start = { x: e.clientX, y: e.clientY };
        el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", e => {
        if (!start) { return; }
        if (!ghost) {
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) { return; }
            ghost = el.cloneNode(true) as HTMLElement;
            ghost.classList.add("drag-ghost");
            ghost.removeAttribute("data-key");
            document.body.append(ghost);
            el.classList.add("dragging");
        }
        ghost.style.left = `${e.clientX + 10}px`;
        ghost.style.top = `${e.clientY + 10}px`;
        const w = wellAt(e.clientX, e.clientY);
        if (w !== over) { over?.classList.remove("over"); over = w; over?.classList.add("over"); }
    });
    el.addEventListener("pointerup", e => {
        if (ghost) {
            suppressClick = true;
            const w = wellAt(e.clientX, e.clientY);
            end();
            if (w) { dropOn(w, col); }
            setTimeout(() => { suppressClick = false; }, 0);
        } else { end(); }
    });
    el.addEventListener("pointercancel", end);
    el.addEventListener("lostpointercapture", () => { if (ghost) { end(); } });
}

function dropOn(well: HTMLElement, col: Column): void {
    const target = well.dataset.well!;
    placeInRole(target as Role, col.name);
}

// ---------- wells ----------

function accepts(def: RoleDef, col: Column | undefined): boolean { return !col || def.accepts.includes(col.type); }

function placeInRole(role: Role, column: string | undefined): void {
    const s = store.get();
    const def = ROLE_DEFS.find(d => d.role === role)!;
    const col = s.imported?.table.columns.find(c => c.name === column);
    if (column !== undefined && !accepts(def, col)) {
        message = { key: role, text: `${def.label} needs a ${def.accepts.map(t => TYPE_LABEL[t].toLowerCase()).join(" or ")} field.` };
        store.set({ armedField: undefined });
        render();
        return;
    }
    message = undefined;
    setMapping(assignRole(s.mapping, role, column));
}

function wellsSection(s: AppState, table: Table): HTMLElement {
    const sec = h("section", { class: "section", "data-fold": "wells" }, foldTitle("wells", "Field wells"));
    const wells = h("div", { class: "wells" });
    const problems = missingColumns(table, s.mapping);
    wells.append(h("div", { class: "group-title" }, "Required"));
    for (const def of ROLE_DEFS.filter(d => d.required)) { wells.append(roleWell(def, s, table, problems.some(p => p.role === def.role))); }
    wells.append(h("div", { class: "group-title" }, "Optional"));
    for (const def of ROLE_DEFS.filter(d => !d.required)) { wells.append(roleWell(def, s, table, problems.some(p => p.role === def.role))); }
    sec.append(wells, aggregationRow(s));
    return sec;
}

function columnSelect(table: Table, current: string | undefined, allowed: (c: Column) => boolean, label: string, key: string, onPick: (name: string | undefined) => void): HTMLSelectElement {
    const gone = current !== undefined && columnIndex(table, current) < 0;
    const sel = h("select", { "aria-label": label, "data-key": key }) as HTMLSelectElement;
    sel.append(h("option", { value: "" }, gone ? `Missing: ${current}. Map this field again` : "Add a field here"));
    for (const c of table.columns) {
        if (allowed(c) || c.name === current) { sel.append(h("option", { value: c.name, selected: c.name === current }, c.name)); }
    }
    if (!gone && current === undefined) { sel.value = ""; }
    sel.addEventListener("change", () => onPick(sel.value || undefined));
    sel.addEventListener("keydown", e => {
        const armed = store.get().armedField;
        if (armed && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onPick(armed); }
    });
    return sel;
}

function slot(wellId: string, children: (Node | null)[], filled: boolean, problem: boolean, onArmedClick: (field: string) => void): HTMLElement {
    const armed = store.get().armedField;
    const el = h("div", { class: `slot${filled ? " filled" : ""}${problem ? " problem" : ""}${armed ? " armed" : ""}`, "data-well": wellId }, ...children);
    el.addEventListener("click", e => {
        const field = store.get().armedField;
        if (field) { e.preventDefault(); e.stopPropagation(); onArmedClick(field); }
    }, true);
    return el;
}

function roleWell(def: RoleDef, s: AppState, table: Table, problem: boolean): HTMLElement {
    const current = s.mapping.roles[def.role];
    const col = table.columns.find(c => c.name === current);
    const id = `well-${def.role}`;
    const sel = columnSelect(table, current, c => def.accepts.includes(c.type), `${def.label} field`, `well:${def.role}`, name => placeInRole(def.role, name));
    sel.id = id;
    const clear_ = current !== undefined
        ? h("button", { class: "clear", type: "button", "aria-label": `Remove ${current} from ${def.label}`, onClick: () => placeInRole(def.role, undefined) }, icon(ICONS.close, 12)) : null;
    const msg = message?.key === def.role ? message.text : undefined;
    const needsCount = def.role === "value" && s.mapping.aggregation === "count";
    return h("div", { class: "well" },
        h("label", { for: id, title: def.hint }, def.label, def.required && !needsCount ? h("span", { class: "req", "aria-label": "required" }, "*") : null),
        slot(def.role, [col ? typeBadge(col.type) : null, sel, clear_], current !== undefined && !problem, problem, field => placeInRole(def.role, field)),
        msg ? h("div", { class: "note bad", role: "alert" }, msg) : problem ? h("div", { class: "note bad" }, "This column is not in the data any more.") : null,
        needsCount ? h("div", { class: "note" }, "Not needed: routes are counted.") : null);
}

function aggregationRow(s: AppState): HTMLElement {
    const sel = h("select", { class: "select", "aria-label": "Combine duplicate routes", "data-key": "aggregation" },
        ...([["sum", "Sum"], ["average", "Average"], ["count", "Count rows"]] as const).map(([v, l]) => h("option", { value: v, selected: s.mapping.aggregation === v }, l))) as HTMLSelectElement;
    sel.addEventListener("change", () => setMapping({ ...store.get().mapping, aggregation: sel.value as Aggregation }));
    return h("div", { style: "margin-top:12px" }, h("div", { class: "field-row" }, h("label", { for: "agg" }, "Duplicate routes"), sel),
        h("p", { class: "help" }, "Rows with the same source and target (and other fields) are combined into one route."));
}

// ---------- filters ----------

function filtersSection(s: AppState, table: Table): HTMLElement {
    const sec = h("section", { class: "section", "data-fold": "filters" }, foldTitle("filters", "Filters"));
    const missing = new Set(s.filters.filter(f => columnIndex(table, f.column) < 0).map(f => f.column));
    s.filters.forEach((f, i) => sec.append(filterCard(f, i, table, missing.has(f.column), s.filters)));
    const free = table.columns.filter(c => !s.filters.some(f => f.column === c.name));
    const add = h("select", { class: "select", "aria-label": "Add a filter", "data-key": "filter:add" },
        h("option", { value: "" }, "Add a filter on…"),
        ...free.map(c => {
            const many = c.type !== "number" && distinctValues(table, c.name, MAX_LISTED_VALUES + 1).length > MAX_LISTED_VALUES;
            return h("option", { value: c.name, disabled: many }, many ? `${c.name} (too many values)` : c.name);
        })) as HTMLSelectElement;
    add.addEventListener("change", () => {
        const col = table.columns.find(c => c.name === add.value);
        if (!col) { return; }
        const f: Filter = col.type === "number"
            ? { column: col.name, kind: "range" }
            : { column: col.name, kind: "values", include: distinctValues(table, col.name, MAX_LISTED_VALUES).map(v => v.value) };
        setFilters([...store.get().filters, f]);
    });
    sec.append(add);
    return sec;
}

function filterCard(f: Filter, index: number, table: Table, gone: boolean, all: Filter[]): HTMLElement {
    const replace = (next: Filter): void => setFilters(all.map((x, i) => i === index ? next : x));
    const remove = h("button", { class: "clear btn quiet small", type: "button", "aria-label": `Remove filter on ${f.column}`, onClick: () => setFilters(all.filter((_, i) => i !== index)) }, icon(ICONS.close, 12));
    const card = h("div", { class: "filter" }, h("header", {}, icon(ICONS.filter, 14), h("span", { title: f.column }, f.column), remove));
    const body = h("div", { class: "body" });
    if (gone) {
        body.append(h("div", { class: "note bad" }, "This column is not in the data any more. The filter is ignored. Remove it or map the column again."));
    } else if (f.kind === "range") {
        const range = numericRange(table, f.column);
        const min = h("input", { type: "number", step: "any", placeholder: range ? String(range.min) : "min", "aria-label": `${f.column} minimum`, value: f.min ?? "" }) as HTMLInputElement;
        const max = h("input", { type: "number", step: "any", placeholder: range ? String(range.max) : "max", "aria-label": `${f.column} maximum`, value: f.max ?? "" }) as HTMLInputElement;
        const commit = (): void => replace({ column: f.column, kind: "range", min: min.value === "" ? undefined : Number(min.value), max: max.value === "" ? undefined : Number(max.value) });
        min.addEventListener("change", commit); max.addEventListener("change", commit);
        body.append(h("div", { class: "range" }, min, "to", max));
    } else {
        const values = distinctValues(table, f.column, MAX_LISTED_VALUES);
        const chosen = new Set(f.include);
        const toggle = (v: string, on: boolean): void => { on ? chosen.add(v) : chosen.delete(v); replace({ column: f.column, kind: "values", include: [...chosen] }); };
        const search = h("input", { type: "search", placeholder: "Search values", "aria-label": `Search ${f.column} values` }) as HTMLInputElement;
        const list = h("div", { class: "values", role: "group", "aria-label": `${f.column} values` });
        const rows = values.map(v => {
            const box = h("input", { type: "checkbox", checked: chosen.has(v.value) }) as HTMLInputElement;
            box.addEventListener("change", () => toggle(v.value, box.checked));
            return { v, el: h("label", {}, box, h("span", {}, v.value), h("span", { class: "count" }, v.count)) };
        });
        rows.forEach(r => list.append(r.el));
        search.addEventListener("input", () => { const q = search.value.toLowerCase(); rows.forEach(r => { r.el.hidden = !r.v.value.toLowerCase().includes(q); }); });
        body.append(h("div", { class: "field-row" },
            h("button", { class: "btn small", type: "button", onClick: () => replace({ column: f.column, kind: "values", include: values.map(v => v.value) }) }, "All"),
            h("button", { class: "btn small", type: "button", onClick: () => replace({ column: f.column, kind: "values", include: [] }) }, "None"),
            h("span", { class: "help", style: "margin:0" }, `${chosen.size} of ${values.length}`)), values.length > 8 ? search : null, list);
    }
    card.append(body);
    return card;
}
