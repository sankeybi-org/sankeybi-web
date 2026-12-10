import { describe, expect, it } from "vitest";
import { DEFAULT_BAND, legendBandWidth } from "../src/web/legendBand";

const font = { family: "Inter", size: 11, bold: false, italic: false } as never;
const measure = (text: string, size: number, bold: boolean) => text.length * size * (bold ? 0.6 : 0.5);

describe("side legend width", () => {
    const base = { labels: ["Solar", "Electricity", "Wind"], title: "", font, measure };
    it("keeps the engine's width for a top or bottom legend, which does not use it", () => {
        expect(legendBandWidth({ ...base, position: "Bottom" })).toBe(DEFAULT_BAND);
        expect(legendBandWidth({ ...base, position: "Top" })).toBe(DEFAULT_BAND);
    });
    it("fits a left legend to its longest label plus the swatch", () => {
        // 11 characters * 5.5 = 60.5 -> 61, plus swatch 10 and gap 5
        expect(legendBandWidth({ ...base, position: "Left" })).toBe(76);
    });
    it("a right legend also holds its margin and the space to the page edge", () => {
        expect(legendBandWidth({ ...base, position: "Right" })).toBe(76 + 24 + 12);
    });
    it("is wide enough for a long title and never collapses", () => {
        expect(legendBandWidth({ ...base, position: "Left", title: "Energy carriers in the national system" })).toBeGreaterThan(200);
        expect(legendBandWidth({ ...base, position: "Left", labels: [] })).toBe(48);
    });
});
