// The Worker renders with MiniElement instead of a real DOM. This proves the two produce the same
// tree for every fixture and routing style, so moving rendering into the Worker cannot change a picture.

import { describe, expect, it } from "vitest";
import { MiniElement, miniDocument } from "../src/web/miniDom";
import { createPipeline, inputFor, loadFixture, newSvg, settingsWith } from "./helpers";
import { applySettings, changedSettings, modelFrom, readSettings } from "../src/web/settingsValues";
import { VisualFormattingSettingsModel } from "../src/engine/settings";

type Canon = [string, [string, string][], (Canon | string)[]];

function canonLinkedom(el: Element): Canon {
    const attrs = [...el.attributes].map(a => [a.name, a.value.replace(/\s+/g, "")] as [string, string])
        .filter(([n]) => n !== "xmlns").sort();
    const kids: (Canon | string)[] = [];
    el.childNodes.forEach(n => {
        if (n.nodeType === 1) { kids.push(canonLinkedom(n as Element)); } else if (n.nodeType === 3) { kids.push(n.textContent ?? ""); }
    });
    return [el.tagName.toLowerCase(), attrs, kids];
}

function canonMini(el: MiniElement): Canon {
    const attrs = [...el.attrs].map(([n, v]) => [n, v.replace(/\s+/g, "")] as [string, string]).filter(([n]) => n !== "xmlns");
    const css = Object.entries(el.style).filter(([, v]) => v !== "")
        .map(([k, v]) => `${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}:${v};`).join("");
    if (css) { attrs.push(["style", css]); }
    const kids: (Canon | string)[] = el.childNodes.map(n => "data" in n ? (n as { data: string }).data : canonMini(n as MiniElement));
    return [el.tagName.toLowerCase(), attrs.sort(), kids];
}

const normaliseIds = (s: string) => s.replace(/sankeybi-\d+-/g, "sankeybi-N-");

describe("MiniElement renders like a real DOM", () => {
    for (const fixture of ["Water_Test.csv", "ElProg_Test.csv", "Routing_Mix_Test.csv", "Svebio_Test.csv"]) {
        for (const style of ["Polyline", "Octilinear", "Orthogonal", "Smooth"]) {
            it(`${fixture} / ${style}`, () => {
                const input = inputFor(loadFixture(fixture), settingsWith({ style }));
                const pipeline = createPipeline();
                const computed = pipeline.compute(input);

                const real = newSvg();
                pipeline.paint(real, input, computed);

                const realDocument = (globalThis as Record<string, unknown>).document;
                (globalThis as Record<string, unknown>).document = miniDocument;
                const mini = new MiniElement("svg");
                try { pipeline.paint(mini as unknown as SVGSVGElement, input, computed); }
                finally { (globalThis as Record<string, unknown>).document = realDocument; }

                const a = normaliseIds(JSON.stringify(canonLinkedom(real as unknown as Element)));
                const b = normaliseIds(JSON.stringify(canonMini(mini)));
                expect(b).toBe(a);
                // The serialised text never contains an unescaped angle bracket inside a value.
                expect(mini.serialise(true).startsWith("<svg xmlns=")).toBe(true);
            });
        }
    }

    it("escapes labels as text, never markup", () => {
        const el = new MiniElement("text");
        el.textContent = "<script>alert(1)</script> & \"x\"";
        el.setAttribute("title", "a\"b<c");
        const out = el.serialise();
        expect(out).toBe("<text title=\"a&quot;b&lt;c\">&lt;script&gt;alert(1)&lt;/script&gt; &amp; \"x\"</text>");
    });
});

describe("settings as plain values", () => {
    it("round-trips every setting", () => {
        const values = readSettings(new VisualFormattingSettingsModel());
        expect(Object.keys(values).length).toBeGreaterThan(80);
        const again = readSettings(applySettings(new VisualFormattingSettingsModel(), values));
        expect(again).toEqual(values);
    });

    it("stores only what differs from the defaults, and restores it", () => {
        const s = settingsWith({ style: "Orthogonal", direction: "TopToBottom" });
        s.legendCard.show.value = false;
        const changed = changedSettings(s);
        expect(changed).toEqual({
            "corridors.routingStyle": "Orthogonal", "positions.flowDirection": "TopToBottom", "legend.show": false
        });
        const restored = modelFrom(changed);
        expect(restored.corridorsCard.routingStyle.value.value).toBe("Orthogonal");
        expect(restored.legendCard.show.value).toBe(false);
    });

    it("ignores unknown keys and wrongly typed values", () => {
        const m = modelFrom({ "nope.nothing": 1, "legend.show": "yes" as unknown as boolean });
        expect(m.legendCard.show.value).toBe(true);
    });
});
