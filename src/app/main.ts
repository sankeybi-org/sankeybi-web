import "../web/shim";
import "./app.css";
import { applyTheme, toggleTheme, watchTheme } from "./theme";
applyTheme();
watchTheme();
import "../engine/visual.less";
import logo from "../assets/icon.svg";
import logoDark from "../assets/icon-dark.svg";
import { h, icon, ICONS } from "./dom";
import { isShown, mountPanels, onPanelsChange, togglePanel } from "./panels";
import { mountSide } from "./fieldPanel";
import { mountMain } from "./mainPanel";
import { mountFormat } from "./formatPane";
import { openImport } from "./importDialog";
import { startRemembering } from "./projectUi";
import { heavy, openExport } from "./exportDialog";
import { store } from "./state";
import { watchStaleRadii } from "./editing";

/** The same half-filled circle the website uses. */
function themeIcon(): SVGSVGElement {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: "18", height: "18", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "aria-hidden": "true" })) { svg.setAttribute(k, v); }
    const ring = document.createElementNS(ns, "circle");
    for (const [k, v] of Object.entries({ cx: "12", cy: "12", r: "8.5" })) { ring.setAttribute(k, v); }
    const half = document.createElementNS(ns, "path");
    half.setAttribute("d", "M12 3.5a8.5 8.5 0 0 1 0 17z");
    half.setAttribute("fill", "currentColor");
    half.setAttribute("stroke", "none");
    svg.append(ring, half);
    return svg;
}

const SITE_GITHUB = "https://github.com/sankeybi-org/sankeybi-web";
const app = document.getElementById("app")!;
const side = h("aside", { class: "side", "aria-label": "Data and fields" });
const main = h("main", { class: "main" });
const format = h("aside", { class: "format", "aria-label": "Format" });

app.append(
    h("header", { class: "topbar" },
        h("button", { class: "btn quiet small panel-toggle", type: "button", id: "toggle-side", title: "Show or hide the data and fields panel", "aria-label": "Data and fields panel", onClick: () => togglePanel("side") }, icon(ICONS.panelLeft, 18)),
        h("a", { class: "brand", href: "/", "aria-label": "SankeyBI home" }, h("img", { class: "logo-light", src: logo, alt: "" }), h("img", { class: "logo-dark", src: logoDark, alt: "" })),
        h("nav", { class: "sitenav", "aria-label": "Website" },
            h("a", { href: "/#features" }, "Features"),
            h("a", { href: "/#get-started" }, "Get started"),
            h("a", { href: "/#guide" }, "User Guide"),
            h("a", { href: "/#settings" }, "Settings reference"),
            h("a", { href: "/#faq" }, "FAQs"),
            h("a", { href: "/#support" }, "Support")),
        h("span", { class: "spacer" }),
        h("button", { class: "btn quiet small theme-toggle", type: "button", title: "Switch between light and dark theme", "aria-label": "Switch between light and dark theme", onClick: toggleTheme }, themeIcon()),
        h("a", { class: "btn small sitelink", href: SITE_GITHUB, target: "_blank", rel: "noopener" }, "GitHub"),
        h("button", { class: "btn", type: "button", id: "export-button", title: "Save an image, embed in a web page, or save the project file", onClick: openExport }, "Export"),
        h("button", { class: "btn primary", type: "button", id: "import-button", title: "Bring in data from a file, pasted cells or a web address, or open a saved project", onClick: () => openImport() }, "Import"),
        h("button", { class: "btn quiet small panel-toggle", type: "button", id: "toggle-format", title: "Show or hide the format pane", "aria-label": "Format pane", onClick: () => togglePanel("format") }, icon(ICONS.panelRight, 18))),
    h("div", { class: "workspace" }, side, main, format),
    h("footer", { class: "sitefoot" },
        h("span", {}, "SankeyBI is an independent open source project, MIT licensed. Your data never leaves this device."),
        h("span", { class: "spacer" }),
        h("a", { href: "/" }, "Home"),
        h("a", { href: SITE_GITHUB, target: "_blank", rel: "noopener" }, "Web app on GitHub"),
        h("a", { href: "https://github.com/sankeybi-org/sankeybi", target: "_blank", rel: "noopener" }, "Power BI visual on GitHub"),
        h("a", { href: "/#privacy" }, "Privacy")));

const workspaceEl = app.querySelector<HTMLElement>(".workspace")!;
mountPanels(workspaceEl);
const syncToggles = (): void => {
    for (const [id, name] of [["toggle-side", "side"], ["toggle-format", "format"]] as const) {
        const b = document.getElementById(id)!;
        b.setAttribute("aria-pressed", String(isShown(name)));
        b.setAttribute("aria-expanded", String(isShown(name)));
    }
};
onPanelsChange(syncToggles);
syncToggles();
mountSide(side);
mountMain(main);
mountFormat(format);
startRemembering();
// Once there is a diagram, fetch the export code in idle time, so an export works even if the connection is lost afterwards.
let preloaded = false;
store.subscribe(s => {
    if (preloaded || !s.built || s.built.blocked) { return; }
    preloaded = true;
    const idle = (window as unknown as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1500));
    idle(() => { void heavy().catch(() => undefined); });
});
watchStaleRadii();
const exportButton = document.getElementById("export-button") as HTMLButtonElement;
const syncSave = (): void => { exportButton.disabled = !store.get().built || !!store.get().built?.blocked; };
store.subscribe(syncSave);
syncSave();

// Development only: lets the browser console inspect state.
if (import.meta.env.DEV) {
    void Promise.all([import("./state"), import("./projectUi"), import("./editing"), import("../engine/background"), import("../dev/bench")]).then(([s, p, e, b, bench]) => {
        (window as unknown as { __sankeybi: unknown }).__sankeybi = { store: s.store, openProjectFile: p.openProjectFile, editing: e, background: b, bench };
    });
}
