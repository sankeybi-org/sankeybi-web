// The standalone runtime: one script that draws saved SankeyBI diagrams on any page, with no connection
// to a SankeyBI server, now or ever. It is built to a single minified file (vite.embed.config.ts).
//
//   <div data-sankeybi data-config="flows.sankeybi.json"></div>      config in a file next to the page
//   <div data-sankeybi><script type="application/json">{...}</script></div>   config inline (not executed)
//   SankeyBI.mount(element, configObjectOrJsonTextOrUrl)             from your own script
//
// Each diagram lives in its own Shadow DOM, so nothing in the page can restyle it and it cannot restyle
// the page. No inline script, no eval, no inline style element: it works under a strict Content Security
// Policy such as `script-src 'self'`. The font is built from bytes inside this file (not fetched), the
// styles are set through the CSS object model, and the only requests it can make are the config file (if
// you point to one) and the data address you put in the config, if you did.

import "../web/shim";
import { parseProject, ProjectError, type LoadedProject } from "../project/project";
import { fetchData, pollData, type PollHandle } from "../data/url";
import type { Table } from "../data/table";
import { createProjectRenderer } from "../export/renderProject";
import { createHighlighter } from "../app/highlight";
import { loadInter } from "./font";
import { createTooltips, TIP_CSS } from "../app/tooltip";

declare const __EMBED_VERSION__: string;

const MAX_CONFIG_BYTES = 40 * 1024 * 1024;

const SHEET = `
:host { display: block; max-width: 100%; line-height: 0; }
.sb-frame { display: block; width: 100%; }
.sb-frame > svg { display: block; width: 100%; height: auto; }
.sb-note { box-sizing: border-box; line-height: 1.4; margin: 0; padding: 12px 14px; font: 13px system-ui, sans-serif; color: #52606d; border: 1px dashed #b9c8d3; border-radius: 6px; background: #f8fafc; }
${TIP_CSS}`;

export interface Mounted { update(config: unknown): Promise<void>; refresh(): Promise<void>; destroy(): void; readonly element: HTMLElement }

function applySheet(root: ShadowRoot): void {
    try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(SHEET);
        root.adoptedStyleSheets = [sheet];
    } catch {
        // Very old browsers only: a style element, which a strict policy would block. Nothing else works there either.
        const style = document.createElement("style");
        style.textContent = SHEET;
        root.append(style);
    }
}

async function readConfig(source: unknown): Promise<LoadedProject> {
    let text: string;
    if (typeof source === "string" && !source.trimStart().startsWith("{")) {
        const response = await fetch(source, { credentials: "same-origin" });
        if (!response.ok) { throw new ProjectError(`The diagram's config could not be loaded (${response.status}).`); }
        const declared = Number(response.headers.get("content-length"));
        if (declared > MAX_CONFIG_BYTES) { throw new ProjectError("The diagram's config is too large."); }
        text = await response.text();
    } else {
        text = typeof source === "string" ? source : JSON.stringify(source);
    }
    return parseProject(text);
}

function inlineConfig(el: HTMLElement): string | undefined {
    const script = el.querySelector<HTMLScriptElement>("script[type=\"application/json\"]");
    return script?.textContent?.trim() || undefined;
}

export function mount(element: HTMLElement, config?: unknown): Mounted {
    const root = element.shadowRoot ?? element.attachShadow({ mode: "open" });
    root.replaceChildren();
    applySheet(root);
    const frame = document.createElement("div");
    frame.className = "sb-frame";
    root.append(frame);

    const renderer = createProjectRenderer();
    const highlighter = createHighlighter();
    const tooltips = createTooltips(root);
    let project: LoadedProject | undefined;
    let table: Table | undefined;
    let poll: PollHandle | undefined;
    let alive = true;

    const say = (message: string): void => {
        const p = document.createElement("p");
        p.className = "sb-note";
        p.setAttribute("role", "status");
        p.textContent = message;
        frame.replaceChildren(p);
    };

    const draw = (): void => {
        if (!alive || !project || !table) { return; }
        const out = renderer.render(project, table);
        if (!out.svg) { say(out.problem ?? "Nothing to draw."); return; }
        tooltips.hide();
        frame.replaceChildren(out.svg);
        tooltips.attach(out.svg);
        highlighter.attach(out.svg, out.response?.relations ?? []);
    };

    const load = async (source: unknown): Promise<void> => {
        poll?.stop();
        try {
            say("Loading…");
            await loadInter();
            project = await readConfig(source);
            const url = project.source.url;
            if (project.table) { table = project.table; }
            else if (url && !project.source.urlQueryDropped) { table = (await fetchData(url, project.source.parse)).table; }
            else { throw new ProjectError("This diagram has no data in its config. Save it with the data included, or with a data address."); }
            draw();
            if (url && project.source.pollSeconds && !project.table && !project.source.urlQueryDropped) {
                poll = pollData(url, project.source.pollSeconds, r => { table = r.table; draw(); }, () => { /* keep showing the last good data */ }, project.source.parse);
            }
        } catch (error) {
            say(error instanceof Error && error.message ? error.message : "The diagram could not be shown.");
        }
    };

    const initial = config ?? inlineConfig(element) ?? element.getAttribute("data-config") ?? undefined;
    const ready = initial === undefined ? Promise.resolve(say("No diagram config was given.")) : load(initial);
    void ready;

    return {
        element,
        update: load,
        async refresh() {
            const url = project?.source.url;
            if (!url || project?.table) { return; }
            try { table = (await fetchData(url, project?.source.parse)).table; draw(); } catch { /* keep the last good data */ }
        },
        destroy() { alive = false; poll?.stop(); root.replaceChildren(); }
    };
}

const mounted = new WeakSet<Element>();

/** Mounts every `[data-sankeybi]` element under `scope` that is not already a diagram. */
export function mountAll(scope: ParentNode = document): Mounted[] {
    const out: Mounted[] = [];
    scope.querySelectorAll<HTMLElement>("[data-sankeybi]").forEach(el => {
        if (mounted.has(el)) { return; }
        mounted.add(el);
        out.push(mount(el));
    });
    return out;
}

export const version: string = typeof __EMBED_VERSION__ === "string" ? __EMBED_VERSION__ : "dev";

// A classic script gets `SankeyBI` as a global from the build; this also covers a module or bundled use.
if (typeof window !== "undefined") { (window as unknown as { SankeyBI?: unknown }).SankeyBI = { mount, mountAll, version }; }

if (typeof document !== "undefined") {
    if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", () => { mountAll(); }); }
    else { mountAll(); }
}
