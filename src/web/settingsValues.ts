// The format-pane model as plain data, and back.
//
// The engine's settings are class instances full of slice objects, which cannot cross to a Worker
// and are not what a saved project should contain. This is the neutral form: one flat object keyed
// "<card>.<setting>" (the names Power BI persists under), holding only JSON values. The same
// walker drives the saved config and the settings panel, so there is a single place that knows the
// model's shape.

import "./shim";
import { VisualFormattingSettingsModel } from "../engine/settings";

export type SettingValue = string | number | boolean;
export type SettingsValues = Record<string, SettingValue>;

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface SliceRef {
    card: any;
    group?: any;
    slice: any;
    /** "<card>.<setting>": the key in SettingsValues. */
    key: string;
    /** True for the switch drawn in a card's or group's header. */
    header: boolean;
}

/** Every storable slice of the model, in the order the pane draws them. Font controls are expanded. */
export function walkSlices(model: VisualFormattingSettingsModel): SliceRef[] {
    const out: SliceRef[] = [];
    const add = (card: any, group: any, slice: any, header: boolean): void => {
        if (!slice) { return; }
        if (slice.type === "FontControl") {
            for (const part of [slice.fontFamily, slice.fontSize, slice.bold, slice.italic]) { add(card, group, part, false); }
            return;
        }
        if (slice.type === "ReadOnlyText") { return; }
        out.push({ card, group, slice, key: `${card.name}.${slice.name}`, header });
    };
    for (const card of (model as any).cards) {
        add(card, undefined, card.topLevelSlice, true);
        for (const slice of card.slices ?? []) { add(card, undefined, slice, false); }
        for (const group of card.groups ?? []) {
            add(card, group, group.topLevelSlice, true);
            for (const slice of group.slices ?? []) { add(card, group, slice, false); }
        }
    }
    return out;
}

function encode(slice: any): SettingValue {
    return slice.type === "Dropdown" || slice.type === "ColorPicker" ? slice.value?.value : slice.value;
}

function decode(slice: any, value: SettingValue): void {
    if (slice.type === "Dropdown") {
        const item = slice.items.find((i: any) => i.value === value);
        if (item) { slice.value = item; }
    } else if (slice.type === "ColorPicker") {
        if (typeof value === "string") { slice.value = { value }; }
    } else if (typeof value === typeof slice.value) {
        slice.value = value;
    }
}

export function readSettings(model: VisualFormattingSettingsModel): SettingsValues {
    const out: SettingsValues = {};
    for (const ref of walkSlices(model)) { out[ref.key] = encode(ref.slice); }
    return out;
}

/** Applies stored values to a model. Unknown keys and values of the wrong type are ignored. */
export function applySettings(model: VisualFormattingSettingsModel, values: Partial<SettingsValues>): VisualFormattingSettingsModel {
    for (const ref of walkSlices(model)) {
        if (ref.key in values) { decode(ref.slice, values[ref.key] as SettingValue); }
    }
    return model;
}

/** Only the settings that differ from a fresh model: what a project file stores. */
export function changedSettings(model: VisualFormattingSettingsModel): SettingsValues {
    const base = readSettings(new VisualFormattingSettingsModel());
    const now = readSettings(model);
    return Object.fromEntries(Object.entries(now).filter(([k, v]) => base[k] !== v));
}

export function modelFrom(values: Partial<SettingsValues>): VisualFormattingSettingsModel {
    return applySettings(new VisualFormattingSettingsModel(), values);
}

/** Where the web app differs from the Power BI defaults: Inter, which is bundled, instead of Segoe UI, which cannot be. */
export const WEB_DEFAULTS: SettingsValues = {
    // Flows with no flow type: the neutral grey the visual takes from its theme (the palette's "sankeybi-corridor"), not a dark ink.
    "corridors.defaultFlowColour": "#B3B3B3",
    "labels.labelFontFamily": "\"Inter\", sans-serif",
    "flowLabels.flowLabelFontFamily": "\"Inter\", sans-serif",
    "legend.legendFontFamily": "\"Inter\", sans-serif"
};
