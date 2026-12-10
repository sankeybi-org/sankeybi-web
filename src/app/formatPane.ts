// The format pane, on the right like Power BI's: General first, then Arrange, Nodes, Flows, Node
// labels, Flow labels, Values, Legend, Background image and Tooltips. It draws the host's own
// formatting model (formatModel.ts), so card, group and setting names, order and help text are the
// Power BI visual's. A setting's description is its hover text.
//
// The visual's "buttons wearing a toggle's clothes" (Arrange nodes, the resets, Show editor…) are real
// buttons here, and work only in Edit mode, as they only persist in Power BI's edit view.

import { clear, h, icon, ICONS } from "./dom";
import { buildPane, DEFAULT_VALUES, type PaneCard, type PaneGroup, type PaneSlice } from "./formatModel";
import { markContinuous, effectiveSettings, requestArrange, requestArrangeFlows, resetNodePositions, resetRouteHandles, resetSettings, setSetting, store } from "./state";
import { removeBackground, resetFlowTypeEdits, resetNodeEdits } from "./editing";
import { focusNode, openEditor } from "./editors";
import { selectedNodeId } from "./highlight";
import { ENERGY_PALETTE } from "../web/palette";
import { togglePanel } from "./panels";

const ACTIONS: Record<string, () => void> = {
    "positions.arrangeNodes": requestArrange,
    "positions.arrangeFlows": requestArrangeFlows,
    "positions.resetNodes": resetNodePositions,
    "positions.resetRoutes": resetRouteHandles,
    "positions.layoutFile": () => openEditor("file"),
    // Opened with a node already selected: start on it (the visual does the same).
    "nodeShapes.editNodes": () => { openEditor("nodes"); const id = selectedNodeId(); if (id !== undefined) { focusNode(id); } },
    "nodeShapes.resetEdits": resetNodeEdits,
    "corridors.editFlowColours": () => openEditor("flows"),
    "corridors.resetFlowColours": resetFlowTypeEdits,
    "background.importImage": () => openEditor("background"),
    "background.remove": removeBackground
};

const FONTS: [string, string][] = [
    ["\"Inter\", sans-serif", "Inter (bundled)"], ["Arial, sans-serif", "Arial"], ["Georgia, serif", "Georgia"],
    ["\"Times New Roman\", serif", "Times New Roman"], ["\"Courier New\", monospace", "Courier New"], ["Verdana, sans-serif", "Verdana"],
    ["\"Segoe UI\", sans-serif", "Segoe UI"]
];

/** Cards that are open. None at the start: the user opens what they need, and can close it again. */
const open = new Set<string>();
let root: HTMLElement;
let skip = false;

export function mountFormat(el: HTMLElement): void {
    root = el;
    let prev = store.get();
    store.subscribe(s => {
        const p = prev; prev = s;
        const changed = s.settings !== p.settings || s.built?.stats.links !== p.built?.stats.links || s.background !== p.background || s.editing !== p.editing
            || (s.last?.flowRows?.length ?? 0) !== (p.last?.flowRows?.length ?? 0) || s.last?.baselineText !== p.last?.baselineText;
        if (!changed) { return; }
        if (skip) { skip = false; return; }
        render();
    });
    render();
}

const keyOf = (s: PaneSlice, part?: string): string => {
    const d = part ? s.control.properties[part].descriptor : s.control.properties.descriptor;
    return `${d.objectName}.${d.propertyName}`;
};

/** Sets a value; `rebuild` is false for continuous controls, so a slider being dragged is not torn down. */
function commit(key: string, value: string | number | boolean, rebuild: boolean): void {
    if (!rebuild) { skip = true; markContinuous(); }
    setSetting(key, value);
}

function render(): void {
    const s = store.get();
    const scroll = root.querySelector<HTMLElement>(".format-scroll")?.scrollTop ?? 0;
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.key;
    const settings = effectiveSettings(s);
    const cards = buildPane(s.settings, {
        background: s.background, routes: s.built?.stats.links, noFlowTypes: (s.last?.flowRows?.length ?? 0) === 0, baselineText: s.last?.baselineText
    });
    clear(root);
    root.append(h("div", { class: "format-head" }, h("h2", {}, "Format"), h("span", { class: "format-sub" }, "Visual"),
        h("button", { class: "btn quiet small", type: "button", style: "margin-left:auto", "aria-label": "Hide the format pane", title: "Hide the format pane", onClick: () => togglePanel("format") }, icon(ICONS.panelRight, 14))),
        h("div", { class: "format-scroll" }, ...cards.map(c => cardEl(c, settings, s.editing))));
    const sc = root.querySelector<HTMLElement>(".format-scroll");
    if (sc) { sc.scrollTop = scroll; }
    if (focus) { root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focus)}"]`)?.focus(); }
}

function cardEl(card: PaneCard, values: Record<string, unknown>, editing: boolean): HTMLElement {
    const id = card.uid === "general" ? "general-card-general" : `general-card-${card.displayName.toLowerCase().replace(/\W+/g, "")}`;
    const isOpen = open.has(id);
    const head = h("div", { class: "fcard-head" });
    const toggle = h("button", { class: "fcard-title", type: "button", "aria-expanded": String(isOpen), "data-key": `card:${id}`, onClick: () => { isOpen ? open.delete(id) : open.add(id); render(); } },
        icon(ICONS.chevron, 14), card.displayName);
    head.append(toggle);
    if (card.topLevelToggle) { head.append(switchEl(card.topLevelToggle, false, true)); }
    const body = h("div", { class: "fcard-body", hidden: !isOpen });
    for (const g of card.groups) { body.append(groupEl(g, editing)); }
    if (card.revertToDefaultDescriptors?.length) {
        const keys = card.revertToDefaultDescriptors.map(d => `${d.objectName}.${d.propertyName}`);
        const dirty = keys.some(k => values[k] !== DEFAULT_VALUES[k]);
        body.append(h("div", { class: "fcard-foot" }, h("button", { class: "linkish", type: "button", disabled: !dirty, onClick: () => resetSettings(keys) }, "Reset to default")));
    }
    return h("section", { class: `fcard${isOpen ? " open" : ""}` }, head, body);
}

function groupEl(group: PaneGroup, editing: boolean): HTMLElement {
    const el = h("div", { class: `fgroup${group.disabled ? " disabled" : ""}` });
    if (group.displayName || group.topLevelToggle) {
        const head = h("div", { class: "fgroup-head" }, h("span", {}, group.displayName ?? ""));
        if (group.topLevelToggle) { head.append(switchEl(group.topLevelToggle, false, true)); }
        el.append(head);
    }
    if (group.disabled && group.disabledReason) { el.append(h("div", { class: "fnote" }, group.disabledReason)); }
    for (const s of group.slices) { el.append(sliceEl(s, editing, !!group.disabled)); }
    return el;
}

function infoLabel(s: PaneSlice, forId?: string): HTMLElement {
    return h("label", { class: "flabel", for: forId, title: s.description }, s.displayName ?? "",
        s.description ? h("span", { class: "info", "aria-hidden": "true" }, "i") : null);
}

function switchEl(s: PaneSlice, rebuild: boolean, header = false): HTMLElement {
    const key = keyOf(s);
    const on = Boolean(s.control.properties.value);
    const b = h("button", { class: `switch${on ? " on" : ""}`, type: "button", role: "switch", "aria-checked": String(on), "aria-label": `${s.displayName ?? key}`, "data-key": key, title: s.description,
        onClick: () => commit(key, !on, true) }, h("span", { class: "knob" }));
    void rebuild; void header;
    return b;
}

function sliceEl(s: PaneSlice, editing: boolean, disabled: boolean): HTMLElement {
    const type = s.control.type;
    const key = type === "FontControl" ? keyOf(s, "fontFamily") : keyOf(s);
    const id = `ctl-${s.uid}`;
    const p = s.control.properties;
    const row = h("div", { class: `frow ${type}` });
    const action = ACTIONS[key];
    if (action) {
        const button = h("button", { class: "btn small fbutton", type: "button", disabled: !editing || disabled, "data-key": key, title: editing ? s.description : "Switch to Edit mode to use this.", onClick: action }, s.displayName ?? "");
        row.append(button);
        return row;
    }
    if (type === "ReadOnlyText") { row.append(h("div", { class: "fstatus" }, h("span", { class: "flabel" }, s.displayName ?? ""), h("div", { class: "fstatus-text" }, String(p.value ?? "")))); return row; }
    if (type === "ToggleSwitch") { row.append(infoLabel(s, id), switchEl(s, true)); return row; }
    row.append(infoLabel(s, id));
    if (type === "Dropdown") {
        const sel = h("select", { id, class: "select", "data-key": key }) as HTMLSelectElement;
        for (const item of p.items as { value: string; displayName: string }[]) { sel.append(h("option", { value: item.value, selected: item.value === p.value.value }, item.displayName)); }
        sel.addEventListener("change", () => commit(key, sel.value, true));
        row.append(sel);
    } else if (type === "Slider") {
        const min = p.options?.minValue?.value ?? 0, max = p.options?.maxValue?.value ?? 100;
        const range = h("input", { type: "range", min, max, step: max - min <= 20 ? "0.1" : "1", value: p.value, "aria-label": s.displayName, "data-key": key }) as HTMLInputElement;
        const num = h("input", { id, type: "number", min, max, step: "any", value: p.value, class: "num", "data-key": `${key}#n` }) as HTMLInputElement;
        range.addEventListener("input", () => { num.value = range.value; commit(key, Number(range.value), false); });
        num.addEventListener("change", () => { const v = clampTo(Number(num.value), min, max); num.value = String(v); range.value = String(v); commit(key, v, false); });
        row.append(h("div", { class: "slider" }, range, num));
    } else if (type === "NumUpDown") {
        const min = p.options?.minValue?.value, max = p.options?.maxValue?.value;
        const num = h("input", { id, type: "number", min, max, step: "any", value: p.value, class: "num wide", "data-key": key }) as HTMLInputElement;
        num.addEventListener("change", () => { const v = clampTo(Number(num.value), min ?? -Infinity, max ?? Infinity); num.value = String(v); commit(key, v, true); });
        row.append(num);
    } else if (type === "TextInput") {
        const t = h("input", { id, type: "text", class: "text", value: p.value ?? "", placeholder: p.placeholder, maxlength: "200", "data-key": key }) as HTMLInputElement;
        t.addEventListener("input", () => commit(key, t.value, false));
        row.append(t);
    } else if (type === "ColorPicker") {
        row.append(colourEl(id, key, String(p.value?.value ?? "#000000")));
    } else if (type === "FontControl") {
        row.append(fontEl(s));
    } else {
        row.append(h("span", {}, `(${type})`));
    }
    return row;
}

const clampTo = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));

function colourEl(id: string, key: string, value: string): HTMLElement {
    const hex = h("input", { id, type: "text", class: "text hex", value, maxlength: "9", spellcheck: "false", "data-key": key, "aria-label": "Hex colour" }) as HTMLInputElement;
    const pick = h("input", { type: "color", class: "swatch", value: /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000", "aria-label": "Pick a colour" }) as HTMLInputElement;
    const valid = (v: string): boolean => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);
    pick.addEventListener("input", () => { hex.value = pick.value.toUpperCase(); commit(key, hex.value, false); });
    hex.addEventListener("change", () => {
        const v = hex.value.startsWith("#") ? hex.value : `#${hex.value}`;
        if (valid(v)) { hex.value = v.toUpperCase(); if (v.length === 7) { pick.value = v; } commit(key, hex.value, false); } else { hex.value = value; }
    });
    const palette = h("div", { class: "palette", role: "group", "aria-label": "Energy palette" }, ...Object.entries(ENERGY_PALETTE).map(([name, c]) =>
        h("button", { class: "pal", type: "button", title: name, "aria-label": name, style: `background:${c}`, onClick: () => { hex.value = c; pick.value = c; commit(key, c, false); } })));
    return h("div", { class: "colour" }, h("div", { class: "colour-row" }, pick, hex), palette);
}

function fontEl(s: PaneSlice): HTMLElement {
    const p = s.control.properties;
    const famKey = keyOf(s, "fontFamily"), sizeKey = keyOf(s, "fontSize"), boldKey = keyOf(s, "bold"), italicKey = keyOf(s, "italic");
    const current = String(p.fontFamily.value);
    const list = FONTS.some(([v]) => v === current) ? FONTS : [[current, current] as [string, string], ...FONTS];
    const fam = h("select", { class: "select", "aria-label": "Font family", "data-key": famKey }, ...list.map(([v, l]) => h("option", { value: v, selected: v === current }, l))) as HTMLSelectElement;
    fam.addEventListener("change", () => commit(famKey, fam.value, true));
    const size = h("input", { type: "number", class: "num", min: p.fontSize.options?.minValue?.value ?? 4, max: p.fontSize.options?.maxValue?.value ?? 128, value: p.fontSize.value, "aria-label": "Font size", "data-key": sizeKey }) as HTMLInputElement;
    size.addEventListener("change", () => { const v = clampTo(Number(size.value), p.fontSize.options?.minValue?.value ?? 4, p.fontSize.options?.maxValue?.value ?? 128); size.value = String(v); commit(sizeKey, v, false); });
    const style = (key: string, on: boolean, label: string, glyph: string): HTMLElement =>
        h("button", { class: `fstyle${on ? " on" : ""}`, type: "button", "aria-pressed": String(on), "aria-label": label, title: label, "data-key": key, onClick: () => commit(key, !on, true) }, glyph);
    return h("div", { class: "font" }, fam, h("div", { class: "font-row" }, size, style(boldKey, Boolean(p.bold.value), "Bold", "B"), style(italicKey, Boolean(p.italic.value), "Italic", "I")),
        current.startsWith("\"Inter\"") ? null : h("div", { class: "fnote" }, "A system font: it can look different on other devices and in exports."));
}
