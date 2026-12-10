import { describe, expect, it } from "vitest";
import { canvasSize, CANVAS_PRESETS, DEFAULT_VALUES } from "../src/app/formatModel";

describe("the diagram's own size", () => {
    it("defaults to a 1280 x 720 page", () => {
        expect(canvasSize(DEFAULT_VALUES)).toEqual({ width: 1280, height: 720 });
    });
    it("follows the chosen preset, whatever the custom numbers say", () => {
        expect(canvasSize({ ...DEFAULT_VALUES, "general.canvasPreset": "4:3", "general.canvasWidth": 999 })).toEqual({ width: 1024, height: 768 });
        expect(Object.keys(CANVAS_PRESETS)).toContain("Custom");
    });
    it("uses and limits the custom size", () => {
        const custom = { ...DEFAULT_VALUES, "general.canvasPreset": "Custom" };
        expect(canvasSize({ ...custom, "general.canvasWidth": 1600, "general.canvasHeight": 900 })).toEqual({ width: 1600, height: 900 });
        expect(canvasSize({ ...custom, "general.canvasWidth": 5, "general.canvasHeight": 99999 })).toEqual({ width: 200, height: 4000 });
    });
});
