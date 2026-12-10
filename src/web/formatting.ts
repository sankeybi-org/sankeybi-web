// Text measuring and number formatting for the web app, with the same two exports as the Power BI
// visual's formatting.ts. Measuring uses a canvas (available on the page and in a Worker); under
// Node, where the tests run, it falls back to a fixed-width estimate so layout stays deterministic.

import type { DisplayUnits, LabelOptions } from "../engine/model";

export interface NumberContext { valueFormat?: string; locale?: string; largest?: number; }

const UNITS: Array<{ value: number; suffix: string }> = [
    { value: 1e12, suffix: "T" }, { value: 1e9, suffix: "bn" }, { value: 1e6, suffix: "M" }, { value: 1e3, suffix: "K" }
];
const FIXED: Record<string, number> = { Thousands: 1e3, Millions: 1e6, Billions: 1e9, Trillions: 1e12 };

/** Decimal places a format string like `0.00` or `#,0.0` asks for; undefined when it says nothing. */
function decimalsOf(format: string | undefined): number | undefined {
    const m = format && /\.([0#]+)/.exec(format);
    return m ? m[1].length : undefined;
}

export function valueFormatterFor(
    labels: Pick<LabelOptions, "displayUnits" | "autoDecimals" | "decimalPlaces">,
    context: NumberContext
): (value: number) => string {
    const mode = (labels.displayUnits ?? "None") as DisplayUnits;
    const reference = mode === "Auto" ? context.largest ?? 0 : FIXED[mode] ?? 0;
    const unit = mode === "Auto"
        ? UNITS.find(u => Math.abs(reference) >= u.value)
        : UNITS.find(u => u.value === FIXED[mode]);
    const fromFormat = decimalsOf(context.valueFormat);
    const percent = (context.valueFormat ?? "").includes("%");
    const decimals = labels.autoDecimals ? undefined : labels.decimalPlaces;
    return (value: number): string => {
        const scaled = (percent ? value * 100 : value) / (unit?.value ?? 1);
        const min = decimals ?? fromFormat ?? 0;
        const max = decimals ?? fromFormat ?? (unit ? 1 : 2);
        const text = new Intl.NumberFormat(context.locale || "en-US", {
            minimumFractionDigits: Math.min(min, max),
            maximumFractionDigits: max
        }).format(scaled);
        return `${text}${unit?.suffix ?? ""}${percent ? "%" : ""}`;
    };
}

type Measure = (text: string, fontSize: number, bold: boolean, family?: string) => number;

export function textMeasurerFor(fallbackFamily: string): Measure {
    let ctx: { font: string; measureText(t: string): { width: number } } | undefined;
    try {
        const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(1, 1)
            : typeof document !== "undefined" ? document.createElement("canvas") : undefined;
        ctx = canvas?.getContext("2d") as typeof ctx;
    } catch { ctx = undefined; }
    const cache = new Map<string, number>();
    return (text, fontSize, bold, family) => {
        const font = `${bold ? "bold " : ""}${fontSize}px ${family || fallbackFamily}`;
        const key = `${font}|${text}`;
        let width = cache.get(key);
        if (width === undefined) {
            if (ctx) { ctx.font = font; width = ctx.measureText(text).width; }
            else { width = text.length * fontSize * (bold ? 0.58 : 0.54); }
            if (cache.size > 20000) { cache.clear(); }
            cache.set(key, width);
        }
        return width;
    };
}
