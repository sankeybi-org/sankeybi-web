// The Power BI visual's own edit panels (node editor, flow colour editor, layout file, background
// import), built by the same engine classes and wired to the web app's state instead of the host's
// persistProperties. Only one is open at a time: they share the bottom-left of the diagram.

import { NodeEditorPanel } from "../engine/nodeEditorPanel";
import { FlowColourPanel } from "../engine/flowColourPanel";
import { LayoutFilePanel } from "../engine/layoutFilePanel";
import { BackgroundPanel } from "../engine/backgroundPanel";
import { parseLayoutFile, serialiseLayoutFile } from "../engine/layoutFile";
import { transposeEditPorts } from "../engine/transpose";
import { DEFAULT_PORTS } from "../engine/model";
import { store } from "./state";
import { patchFlowType, setBackground, setNodeEdits, turned } from "./editing";

let nodes: NodeEditorPanel, flows: FlowColourPanel, file: LayoutFilePanel, background: BackgroundPanel;

export function mountEditors(host: HTMLElement): void {
    host.style.position = "relative";
    background = new BackgroundPanel(host, image => setBackground(image));
    nodes = new NodeEditorPanel(host, edits => setNodeEdits(edits));
    file = new LayoutFilePanel(host, {
        // A layout file holds the canonical frame, which is what makes one portable between this app and
        // the Power BI visual, and between flow directions.
        read: () => {
            const s = store.get();
            return serialiseLayoutFile({ nodes: s.nodePositions, routes: s.routeOverrides, grid: s.gridWindow, edits: s.nodeEdits });
        },
        write: text => {
            const read = parseLayoutFile(text);
            if (read.message !== undefined || !read.contents) { return read.message ?? "That layout file could not be read."; }
            const { nodes: n, routes, grid, edits } = read.contents;
            store.set({ nodePositions: n, routeOverrides: routes, gridWindow: grid, nodeEdits: edits });
            return undefined;
        }
    });
    flows = new FlowColourPanel(host, (type, patch) => patchFlowType(type, patch));
    for (const p of [background, nodes, file, flows]) { p.setAvailable(store.get().editing); }

    let last = store.get();
    store.subscribe(s => {
        const p = last; last = s;
        if (s.editing !== p.editing) { for (const x of [background, nodes, file, flows]) { x.setAvailable(s.editing); } }
        if (s.last !== p.last || s.nodeEdits !== p.nodeEdits || s.flowTypeEdits !== p.flowTypeEdits) { refresh(); }
    });
    refresh();
}

/** Hands the editors what they list (the visual's `refreshPanels`). */
function refresh(): void {
    const s = store.get();
    const facts = s.last?.nodeFacts ?? [];
    const dir = (s.settings["positions.flowDirection"] as keyof typeof DEFAULT_PORTS | undefined) ?? "LeftToRight";
    // The node editor works in screen terms: the face an author sees.
    nodes.setModel(facts, transposeEditPorts(s.nodeEdits, turned()), DEFAULT_PORTS[dir]);
    flows.setModel(s.last?.flowRows ?? [], s.flowTypeEdits);
}

export function openEditor(which: "nodes" | "flows" | "file" | "background"): void {
    nodes.close(); flows.close(); file.close();
    if (which === "nodes") { nodes.open(); }
    else if (which === "flows") { flows.open(); }
    else if (which === "file") { file.open(); }
    else { background.open(); }
}

export const focusNode = (id: string): void => { if (nodes.isOpen()) { nodes.focusNode(id); } };
