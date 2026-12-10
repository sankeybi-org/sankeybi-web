// The Export dialog: an image (SVG or PNG), a standalone embed (a script plus a config, an HTML snippet, or
// one HTML file), or the project file. Everything is built here in the browser from the current diagram;
// nothing is uploaded. The embed tab writes the instructions to go with whatever you choose.

import { store } from "./state";
import { h, icon, ICONS, clear } from "./dom";
import { download } from "./dataPreview";
import { saveProject, toProjectState } from "./projectUi";
import { canvasSize, DEFAULT_VALUES } from "./formatModel";
import {
    baseName, embedConfig, EMBED_INFO, loadedFrom, MIT_NOTE, oneFile, pngSize,
    PNG_SCALES, SCRIPT_NAME, snippetWithConfig, snippetWithFile
} from "../export/exportsLite";

/** The script and the font are large, so they load when an export is made (and in idle time once there is data). */
export const heavy = (): Promise<typeof import("../export/exports")> => import("../export/exports");
import { urlLooksSecret } from "../data/url";

type Tab = "image" | "embed" | "project";
type EmbedMode = "file" | "inline" | "one";

let dialog: HTMLDialogElement | undefined;
let tab: Tab = "image";
let format: "svg" | "png" = "png";
let scale = 2;
let interactiveSvg = false;
let mode: EmbedMode = "file";
let live = false;
let busy = false;
let message: { text: string; bad?: boolean } | undefined;
let render: () => void = () => undefined;

const kb = (n: number): string => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} kB`);

export function openExport(): void {
    if (!dialog) { dialog = build(); document.body.append(dialog); }
    message = undefined; busy = false;
    const s = store.get();
    live = s.sourceKind === "url" && !!s.url && !urlLooksSecret(s.url) && s.pollSeconds > 0;
    render();
    if (!dialog.open) { dialog.showModal(); }
}

function build(): HTMLDialogElement {
    const dlg = h("dialog", { "aria-labelledby": "export-title" });
    const body = h("div", { class: "dlg" });
    dlg.append(body);
    dlg.addEventListener("click", e => { if (e.target === dlg) { dlg.close(); } });
    render = () => {
        clear(body);
        const tabs = h("div", { class: "tabs", role: "tablist" }, ...([["image", "Image"], ["embed", "Embed in a web page"], ["project", "Project file"]] as const).map(([id, label]) =>
            h("button", { class: "tab", role: "tab", type: "button", "aria-selected": String(tab === id), onClick: () => { tab = id; message = undefined; render(); } }, label)));
        body.append(
            h("header", {}, h("h2", { id: "export-title" }, "Export"),
                h("button", { class: "btn quiet small", type: "button", "aria-label": "Close", onClick: () => dlg.close() }, icon(ICONS.close))),
            h("div", { class: "content" }, tabs, tab === "image" ? imageTab() : tab === "embed" ? embedTab() : projectTab(),
                message ? h("div", { class: message.bad ? "summary" : "notice", role: "status" }, message.bad ? h("span", { class: "err" }, message.text) : message.text) : null),
            h("footer", {}, h("button", { class: "btn", type: "button", onClick: () => dlg.close() }, "Close")));
    };
    return dlg;
}

function say(text: string, bad = false): void { message = { text, bad }; render(); }

async function guarded(work: () => Promise<void>): Promise<void> {
    busy = true; message = undefined; render();
    try { await work(); } catch (error) { say(error instanceof Error ? error.message : "That could not be made.", true); }
    busy = false; render();
}

const radio = (name: string, checked: boolean, onPick: () => void, title: string, detail?: string): HTMLElement => {
    const input = h("input", { type: "radio", name, checked }) as HTMLInputElement;
    input.addEventListener("change", onPick);
    return h("label", { class: "choice" }, input, h("span", {}, h("strong", {}, title), detail ? h("span", { class: "choice-detail" }, detail) : null));
};

// ---------- image ----------

function imageTab(): HTMLElement {
    const s = store.get();
    const settings = { ...DEFAULT_VALUES, ...s.settings };
    const { width, height } = canvasSize(settings);
    const size = pngSize(width, height, scale);
    const name = baseName(s.sourceName);
    const needsFont = !String(settings["labels.labelFontFamily"]).includes("Inter");
    const clear_ = (settings["general.backgroundTransparency"] as number) >= 100;
    return h("div", {},
        h("div", { class: "form-row", style: "margin-top:0" },
            h("div", { class: "segmented", role: "group", "aria-label": "Image format" },
                h("button", { type: "button", "aria-pressed": String(format === "png"), onClick: () => { format = "png"; render(); } }, "PNG"),
                h("button", { type: "button", "aria-pressed": String(format === "svg"), onClick: () => { format = "svg"; render(); } }, "SVG"))),
        format === "png"
            ? h("div", {}, h("div", { class: "form-row" }, h("span", { class: "help", style: "margin:0" }, "Scale"),
                ...PNG_SCALES.map(n => radio("scale", scale === n, () => { scale = n; render(); }, `${n}×`))),
                h("p", { class: "help" }, `${size.width.toLocaleString("en")} × ${size.height.toLocaleString("en")} px`
                    + (size.limited ? ` (reduced from ${scale}×: browsers cannot make a larger image)` : "")))
            : h("div", {}, h("p", { class: "help" }, `A vector image, ${width} × ${height} px, that stays sharp at any size.`),
                h("label", { class: "choice" }, (() => { const box = h("input", { type: "checkbox", checked: interactiveSvg }) as HTMLInputElement; box.addEventListener("change", () => { interactiveSvg = box.checked; render(); }); return box; })(),
                    h("span", {}, h("strong", {}, "Make it interactive"), h("span", { class: "choice-detail" }, "Hover for details, click a node to light it and its routes, click a route to light it and its ends, click empty space or press Esc to clear, as on screen. It adds a small script to the file.")))),
        h("p", { class: "help" }, "The size is the diagram's own (General > Canvas). The picture is the same as on screen, with its title, background and border; handles and the grid are left out."
            + (clear_ ? " The background is fully transparent." : "")),
        format === "svg" && interactiveSvg
            ? h("p", { class: "help" }, "It works when the SVG is opened in a browser, or placed in a page with <object>, <iframe> or inline. It does not run in an <img> tag, in most design apps, or on a page whose Content Security Policy blocks inline scripts; there it is a still image, and the hover text still shows as the browser's own tooltip where the browser has one.") : null,
        h("p", { class: "help" }, needsFont
            ? "Your diagram uses a system font. It is not stored in the image, so it can look different on a device without that font. Inter is."
            : "The Inter typeface is stored inside the image, so it looks the same everywhere."),
        h("div", { class: "form-row" }, h("button", { class: "btn primary", type: "button", disabled: busy, onClick: () => void guarded(async () => {
            const st = store.get();
            if (!st.imported) { throw new Error("There is no data to draw yet."); }
            const { buildSvg, buildPng } = await heavy();
            const loaded = loadedFrom(toProjectState(st), false);
            const out = buildSvg(loaded, st.imported.table, st.sourceName ? `Flow diagram from ${st.sourceName}` : undefined, { interactive: format === "svg" && interactiveSvg });
            if (!out.svg) { throw new Error(out.problem ?? "There is nothing to draw."); }
            if (format === "svg") { download(`${name}.svg`, out.svg, "image/svg+xml"); say(`Saved ${name}.svg (${kb(out.svg.length)}).`); }
            else { const png = await buildPng(out.svg, out.width, out.height, scale); download(`${name}@${scale}x.png`, png, "image/png"); say(`Saved ${name}@${scale}x.png (${kb(png.size)}).`); }
        }) }, icon(ICONS.save, 14), busy ? "Making it…" : `Download ${format.toUpperCase()}`)));
}

// ---------- embed ----------

function embedTab(): HTMLElement {
    const s = store.get();
    const name = baseName(s.sourceName);
    const configFile = `${name}.sankeybi.json`;
    const fromUrl = s.sourceKind === "url" && !!s.url;
    const secret = fromUrl && urlLooksSecret(s.url!);
    const canLive = fromUrl && !secret && !s.pendingProject;
    const includeData = !(canLive && live);
    const rows = s.imported?.table.rows.length ?? 0;
    const label = s.sourceName ? `Flow diagram: ${s.sourceName}` : "Flow diagram";

    const box = h("div", {});
    box.append(h("p", { class: "help", style: "margin-top:0" },
        `One script (${kb(EMBED_INFO.bytes)}, version ${EMBED_INFO.version}) draws any number of saved diagrams on a page. It needs no connection to SankeyBI, now or ever, and works under a strict Content Security Policy.`));

    // Where the data comes from.
    if (canLive) {
        box.append(h("div", { class: "choices", role: "radiogroup", "aria-label": "Data" },
            radio("data", live, () => { live = true; render(); }, "Fetch the data when the page opens",
                `The visitor's browser asks ${new URL(s.url!).host} directly${s.pollSeconds ? `, and refreshes every ${s.pollSeconds} s` : ""}. The server must allow it (CORS).`),
            radio("data", !live, () => { live = false; render(); }, "Include a copy of the data", `${rows.toLocaleString("en")} rows go inside the config.`)));
    } else {
        box.append(h("p", { class: "help" }, `The data (${rows.toLocaleString("en")} rows) goes inside the config.`
            + (secret ? " Your data address looks like it carries a key, so it is not written to the file." : "")));
    }

    // What to hand out.
    box.append(h("div", { class: "choices", role: "radiogroup", "aria-label": "What to export" },
        radio("mode", mode === "file", () => { mode = "file"; render(); }, "Script and config file (recommended)", "Two files and a two-line snippet. Nothing inline, so any Content Security Policy that allows your own scripts accepts it."),
        radio("mode", mode === "inline", () => { mode = "inline"; render(); }, "Snippet with the config inside", "One snippet that holds the diagram; the script is still a separate file you host."),
        radio("mode", mode === "one", () => { mode = "one"; render(); }, "One HTML file", "Everything in one file, for sharing or a quick look. It uses an inline script, so a strict policy would block it.")));

    const config = embedConfig(toProjectState(s), includeData);
    const snippet = mode === "file" ? snippetWithFile(configFile, SCRIPT_NAME, label) : mode === "inline" ? snippetWithConfig(config) : "";
    const preview = snippet.length > 1200 ? `${snippet.slice(0, 1000)}\n… (${kb(snippet.length)} in all; Copy has all of it)` : snippet;

    if (mode !== "one") {
        box.append(h("div", { class: "instructions" },
            h("ol", {},
                h("li", {}, mode === "file" ? `Download ${SCRIPT_NAME} and ${configFile}, and put both on your site, in the same folder as the page.` : `Download ${SCRIPT_NAME} and put it on your site.`),
                h("li", {}, "Paste this where the diagram should appear:"),
                h("li", {}, "Add the same snippet again, with its own config, for each further diagram. The script loads once.")),
            h("pre", { class: "code", tabindex: "0", "aria-label": "Snippet" }, preview),
            h("div", { class: "form-row" },
                h("button", { class: "btn", type: "button", onClick: () => void copy(snippet, "Snippet copied.") }, "Copy snippet"),
                h("button", { class: "btn", type: "button", disabled: busy, onClick: () => void guarded(async () => { download(SCRIPT_NAME, await (await heavy()).embedRuntime(), "text/javascript"); say(`Saved ${SCRIPT_NAME}.`); }) }, `Download ${SCRIPT_NAME}`),
                mode === "file" ? h("button", { class: "btn", type: "button", onClick: () => { download(configFile, config, "application/json"); say(`Saved ${configFile} (${kb(config.length)}).`); } }, `Download ${configFile}`) : null),
            policyNotes(mode, canLive && live ? s.url : undefined)));
    } else {
        box.append(h("div", { class: "instructions" },
            h("p", { class: "help", style: "margin-top:0" }, "Open the file in any browser, or host it as it is."),
            h("div", { class: "form-row" }, h("button", { class: "btn primary", type: "button", disabled: busy, onClick: () => void guarded(async () => {
                const html = oneFile(await (await heavy()).embedRuntime(), config, label);
                download(`${name}.html`, html, "text/html"); say(`Saved ${name}.html (${kb(html.length)}).`);
            }) }, icon(ICONS.save, 14), `Download ${name}.html`))));
    }
    box.append(h("p", { class: "help" }, MIT_NOTE, " The font is Inter for Latin text; other scripts use the visitor's system font."));
    return box;
}

function policyNotes(m: EmbedMode, liveUrl?: string): HTMLElement {
    const items = [
        "A policy of script-src 'self' is enough. The script uses no eval and no inline script, and sets its styles through the browser's own style API, so style-src needs no 'unsafe-inline' for it.",
        m === "file" ? "The page fetches the config file from your own site, so connect-src 'self' must be allowed." : "Nothing is fetched: the diagram is in the snippet.",
        liveUrl ? `For live data the policy must also allow ${new URL(liveUrl).origin} in connect-src, and that server must send CORS headers.` : "The font is built from bytes inside the script, so font-src needs nothing."
    ];
    return h("details", { class: "policy" }, h("summary", {}, "If your site sets a Content Security Policy"), h("ul", {}, ...items.map(t => h("li", {}, t))));
}

async function copy(text: string, ok: string): Promise<void> {
    try { await navigator.clipboard.writeText(text); say(ok); }
    catch {
        const area = h("textarea", { style: "position:fixed;left:-9999px" }) as HTMLTextAreaElement;
        area.value = text; document.body.append(area); area.select();
        try { document.execCommand("copy"); say(ok); } catch { say("Copying was blocked. Select the snippet and copy it by hand.", true); }
        area.remove();
    }
}

// ---------- project ----------

function projectTab(): HTMLElement {
    return h("div", {},
        h("p", { class: "help", style: "margin-top:0" }, "The project file holds the mapping, filters, settings and layout, and the data if you choose. It is the same format the embed script reads, so a saved project can be embedded as it is."),
        h("div", { class: "form-row" }, h("button", { class: "btn primary", type: "button", onClick: () => { saveProject(); } }, icon(ICONS.save, 14), "Save project…")),
        h("p", { class: "help" }, "Open it again later from Import > Project."));
}
