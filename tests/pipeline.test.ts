import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createPipeline, draw, inputFor, loadFixture, settingsWith } from "./helpers";

const FIXTURES = ["Water_Test.csv", "ElProg_Test.csv", "Routing_Mix_Test.csv", "Svebio_Test.csv"];
const STYLES = ["Polyline", "Octilinear", "Orthogonal", "Smooth"];
const GOLDEN = join(__dirname, "golden", "svg-hashes.json");
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

// A golden file of SVG hashes guards the vendored engine and the web pipeline against silent change.
// Regenerate on purpose with: UPDATE_GOLDEN=1 npm test
const golden: Record<string, { hash: string; length: number }> = existsSync(GOLDEN)
    ? JSON.parse(readFileSync(GOLDEN, "utf8")) : {};
const seen: typeof golden = {};

describe("headless pipeline", () => {
    for (const fixture of FIXTURES) {
        for (const style of STYLES) {
            it(`${fixture} / ${style}`, () => {
                const input = inputFor(loadFixture(fixture), settingsWith({ style }));
                const { markup, computed } = draw(createPipeline(), input);
                expect(computed.empty).toBe(false);
                expect(markup.length).toBeGreaterThan(2000);
                // Every drawn coordinate is a finite number.
                expect(markup).not.toMatch(/NaN|Infinity|undefined/);
                // Same inputs, same picture, from a fresh pipeline.
                const again = draw(createPipeline(), inputFor(loadFixture(fixture), settingsWith({ style }))).markup;
                expect(again).toBe(markup);
                const key = `${fixture}|${style}`;
                seen[key] = { hash: hash(markup), length: markup.length };
                if (!process.env.UPDATE_GOLDEN) {
                    expect(golden[key], "no golden entry; run UPDATE_GOLDEN=1 npm test").toBeDefined();
                    expect(seen[key]).toEqual(golden[key]);
                }
            });
        }
    }

    it("flow directions all draw", () => {
        for (const direction of ["LeftToRight", "RightToLeft", "TopToBottom", "BottomToTop"]) {
            const { markup, computed } = draw(createPipeline(),
                inputFor(loadFixture("Water_Test.csv"), settingsWith({ direction })));
            expect(computed.empty).toBe(false);
            expect(markup).not.toMatch(/NaN/);
        }
    });

    it("reuses geometry when only paint changes, and recomputes when geometry does", () => {
        const pipeline = createPipeline();
        const input = inputFor(loadFixture("Water_Test.csv"));
        const first = pipeline.compute(input).geometry!;
        input.settings.legendCard.show.value = input.settings.legendCard.show.value; // no-op
        expect(pipeline.compute(input).geometry).toBe(first);
        const wider = pipeline.compute({ ...input, width: 1000 }).geometry!;
        expect(wider).not.toBe(first);
    });

    it("skips invalid rows with a warning, like the Power BI visual", () => {
        const dv = loadFixture("Routing_Mix_Test.csv") as { categorical: { values: { values: unknown[] }[] } };
        dv.categorical.values[0].values[0] = -5;
        const { computed } = draw(createPipeline(), inputFor(dv));
        expect(computed.warnings.length).toBeGreaterThan(0);
    });

    it("an empty table is reported as empty, not drawn", () => {
        const { computed } = draw(createPipeline(), inputFor({ categorical: { categories: [], values: [] } }));
        expect(computed.empty).toBe(true);
    });
});

if (process.env.UPDATE_GOLDEN) {
    // vitest runs afterAll hooks at the end of the file's tests.
    const { afterAll } = await import("vitest");
    afterAll(() => {
        mkdirSync(join(__dirname, "golden"), { recursive: true });
        writeFileSync(GOLDEN, JSON.stringify(seen, null, 2) + "\n");
    });
}
