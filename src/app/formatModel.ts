// The format pane's content: the Power BI visual's own formatting model (built by the same library,
// from the same settings classes, so cards, groups, names, order, descriptions, ranges, header
// switches and "disabled" notes are exactly what a Power BI user sees), with the rules the visual
// applies on top of it ported from `visual.ts` (`presentPane`), plus the web-only General card.

import "../web/shim";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { VisualFormattingSettingsModel } from "../engine/settings";
import { formatBytes, type BackgroundImage } from "../engine/background";
import { CROSSING_OFF_ABOVE_ROUTES } from "../data/safeguards";
import { modelFrom, readSettings, WEB_DEFAULTS, type SettingsValues } from "../web/settingsValues";

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface PaneSlice {
    displayName?: string;
    description?: string;
    uid: string;
    suppressDisplayName?: boolean;
    control: { type: string; properties: any };
}
export interface PaneGroup {
    displayName?: string;
    description?: string;
    uid: string;
    slices: PaneSlice[];
    topLevelToggle?: PaneSlice;
    collapsible?: boolean;
    disabled?: boolean;
    disabledReason?: string;
}
export interface PaneCard {
    displayName: string;
    description?: string;
    uid: string;
    groups: PaneGroup[];
    topLevelToggle?: PaneSlice;
    /** Which settings "Reset to default" puts back. */
    revertToDefaultDescriptors?: { objectName: string; propertyName: string }[];
}

// ---------- the web-only General card ----------

export const CANVAS_PRESETS: Record<string, { label: string; size?: [number, number] }> = {
    "16:9": { label: "Widescreen 16:9 (1280 × 720)", size: [1280, 720] },
    "4:3": { label: "Standard 4:3 (1024 × 768)", size: [1024, 768] },
    "A4L": { label: "A4 landscape (1123 × 794)", size: [1123, 794] },
    "A4P": { label: "A4 portrait (794 × 1123)", size: [794, 1123] },
    "1:1": { label: "Square (800 × 800)", size: [800, 800] },
    "Custom": { label: "Custom size" }
};

/** The diagram's own size in pixels. It does not change with the window: the page scales it to fit. */
export function canvasSize(v: SettingsValues): { width: number; height: number } {
    const preset = CANVAS_PRESETS[String(v["general.canvasPreset"])]?.size;
    if (preset) { return { width: preset[0], height: preset[1] }; }
    const clamp = (n: unknown, d: number): number => Math.min(4000, Math.max(200, Number.isFinite(Number(n)) ? Math.round(Number(n)) : d));
    return { width: clamp(v["general.canvasWidth"], 1280), height: clamp(v["general.canvasHeight"], 720) };
}

export const GENERAL_DEFAULTS: SettingsValues = {
    "general.canvasPreset": "16:9",
    "general.canvasWidth": 1280,
    "general.canvasHeight": 720,
    "general.titleShow": false,
    "general.titleText": "",
    "general.titleSize": 16,
    "general.titleColour": "#1B2733",
    "general.titleBold": true,
    "general.titleAlign": "Left",
    "general.backgroundColour": "#FFFFFF",
    "general.backgroundTransparency": 0,
    "general.borderShow": true,
    "general.borderColour": "#DDE4EA",
    "general.borderWidth": 1,
    "general.borderRadius": 8
};

/** The settings the web app starts from: the visual's defaults, Inter text, the General card. */
export const DEFAULT_VALUES: SettingsValues = { ...readSettings(new VisualFormattingSettingsModel()), ...WEB_DEFAULTS, ...GENERAL_DEFAULTS };

const slice = (name: string, displayName: string, type: string, value: unknown, extra: Record<string, unknown> = {}, description?: string): PaneSlice => ({
    displayName, description, uid: `general-${name}`,
    control: { type, properties: { descriptor: { objectName: "general", propertyName: name }, value, ...extra } }
});
const range = (min: number, max: number) => ({ options: { minValue: { value: min, type: 0 }, maxValue: { value: max, type: 1 } } });

function generalCard(v: SettingsValues): PaneCard {
    const get = <T>(name: string): T => (v[`general.${name}`] ?? GENERAL_DEFAULTS[`general.${name}`]) as T;
    const align = get<string>("titleAlign");
    return {
        displayName: "General", uid: "general",
        revertToDefaultDescriptors: Object.keys(GENERAL_DEFAULTS).map(k => ({ objectName: "general", propertyName: k.slice(8) })),
        groups: [
            {
                displayName: "Canvas", uid: "general-canvas", collapsible: true,
                slices: [
                    slice("canvasPreset", "Size", "Dropdown", { value: get<string>("canvasPreset"), displayName: CANVAS_PRESETS[get<string>("canvasPreset")]?.label ?? "" },
                        { items: Object.entries(CANVAS_PRESETS).map(([value, p]) => ({ value, displayName: p.label })) },
                        "The diagram's own size. It stays this size when the window or the panels change, and it is the size of exported images."),
                    ...(get<string>("canvasPreset") === "Custom" ? [
                        slice("canvasWidth", "Width", "NumUpDown", get("canvasWidth"), range(200, 4000), "Width in pixels."),
                        slice("canvasHeight", "Height", "NumUpDown", get("canvasHeight"), range(200, 4000), "Height in pixels.")
                    ] : [])
                ]
            },
            {
                displayName: "Title", uid: "general-title", collapsible: true,
                topLevelToggle: slice("titleShow", "Show", "ToggleSwitch", get("titleShow"), {}, "Puts a title above the diagram, in the page and in exported images."),
                slices: [
                    slice("titleText", "Text", "TextInput", get("titleText"), { placeholder: "Diagram title" }, "The title text. It is plain text, never markup."),
                    slice("titleSize", "Text size", "NumUpDown", get("titleSize"), range(8, 60)),
                    slice("titleBold", "Bold", "ToggleSwitch", get("titleBold")),
                    slice("titleColour", "Colour", "ColorPicker", { value: get("titleColour") }),
                    slice("titleAlign", "Alignment", "Dropdown", { value: align, displayName: align }, { items: ["Left", "Centre", "Right"].map(x => ({ value: x, displayName: x })) })
                ]
            },
            {
                displayName: "Background", uid: "general-background", collapsible: true,
                slices: [
                    slice("backgroundColour", "Colour", "ColorPicker", { value: get("backgroundColour") }, {}, "The colour behind the diagram."),
                    slice("backgroundTransparency", "Transparency", "Slider", get("backgroundTransparency"), range(0, 100), "100% makes the background see-through, as in a PNG with no backdrop.")
                ]
            },
            {
                displayName: "Border", uid: "general-border", collapsible: true,
                topLevelToggle: slice("borderShow", "Show", "ToggleSwitch", get("borderShow"), {}, "A line around the diagram."),
                slices: [
                    slice("borderColour", "Colour", "ColorPicker", { value: get("borderColour") }),
                    slice("borderWidth", "Width", "Slider", get("borderWidth"), range(1, 8)),
                    slice("borderRadius", "Rounded corners", "Slider", get("borderRadius"), range(0, 40))
                ]
            }
        ]
    };
}

// ---------- the visual's own cards ----------

export interface PaneContext {
    background?: BackgroundImage;
    /** No Flow type field is bound, so the Per Flow Type group says so and is greyed out. */
    noFlowTypes: boolean;
    /** Routes drawn, for the note on a setting that is held back for large diagrams. */
    routes?: number;
    /** "Current" under Fixed flow baseline: the busiest node's throughput at this selection. */
    baselineText?: string;
}

/** The rules `Visual.presentPane` applies to the model before the host builds the pane. */
function applyPaneRules(m: VisualFormattingSettingsModel, ctx: PaneContext): void {
    const bg = m.backgroundCard;
    bg.status.value = ctx.background
        ? `${ctx.background.name || "Image"} (${formatBytes(ctx.background.bytes)}). Lock grid stays on while it is set.`
        : "None. Choose Import image to add an SVG, PNG or JPEG.";
    bg.remove.visible = ctx.background !== undefined;
    const mode = String(bg.colourMode.value.value);
    bg.darkColour.visible = mode === "Tint" || mode === "Duotone";
    bg.darkColour.displayName = mode === "Tint" ? "Tint colour" : "Dark parts";
    bg.lightColour.visible = mode === "Duotone";
    m.positionsCard.lockGrid.visible = ctx.background === undefined;
    m.valuesCard.decimalPlaces.visible = !m.valuesCard.autoDecimals.value;
    const custom = (card: { colourMode: { value: { value: unknown } }; colour: { visible?: boolean } }): void => {
        card.colour.visible = String(card.colourMode.value.value) === "Custom";
    };
    custom(m.labelsCard);
    custom(m.legendCard);
    m.corridorsCard.noFlowTypes = ctx.noFlowTypes;
    if ((ctx.routes ?? 0) > CROSSING_OFF_ABOVE_ROUTES) {
        m.corridorsCard.crossingSeparation.description = `Held at 0 while the diagram has more than ${CROSSING_OFF_ABOVE_ROUTES} routes (it has ${ctx.routes}): a diagram this size would draw tens of megabytes of shapes.`;
    }
    if (ctx.baselineText !== undefined) { m.corridorsCard.baselineCurrent.value = `${ctx.baselineText} at this selection`; }
}

const service = new FormattingSettingsService();

/** General first, then the nine cards in the visual's order. */
export function buildPane(settings: SettingsValues, ctx: PaneContext): PaneCard[] {
    const model = modelFrom({ ...DEFAULT_VALUES, ...settings });
    applyPaneRules(model, ctx);
    const cards = (service.buildFormattingModel(model) as unknown as { cards: PaneCard[] }).cards;
    return [generalCard({ ...DEFAULT_VALUES, ...settings }), ...cards];
}
