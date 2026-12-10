// Draws a saved project (a LoadedProject plus its data) as one finished SVG: engine diagram inside the
// General card's frame. It is what the exports and the standalone script both use, so an exported image,
// an embedded diagram and the screen are the same picture. View-only: no handles, no drag.

import "../web/shim";
import { buildRoleColumns, type BuildResult } from "../data/build";
import type { Table } from "../data/table";
import { createRenderCore, type RenderCore } from "../web/renderCore";
import { dataViewFromRoles } from "../web/dataview";
import type { RenderResponse } from "../web/renderProtocol";
import { canvasSize, DEFAULT_VALUES } from "../app/formatModel";
import type { LoadedProject } from "../project/project";
import { composeFrame, titleHeight } from "./frame";
import { withSafeguards } from "../data/safeguards";

export interface Rendered {
    svg?: SVGSVGElement;
    response?: RenderResponse;
    built: BuildResult;
    /** Plain-language reason nothing was drawn. */
    problem?: string;
}

export function createProjectRenderer(): { render(project: LoadedProject, table: Table, options?: { fontCss?: string; label?: string }): Rendered; core: RenderCore } {
    const core = createRenderCore();
    return {
        core,
        render(project, table, options = {}) {
            const built = buildRoleColumns(table, { mapping: project.mapping, filters: project.filters });
            if (built.blocked) { return { built, problem: built.blocked }; }
            const settings = withSafeguards({ ...DEFAULT_VALUES, ...project.settings }, built.stats.links).settings;
            const { width, height } = canvasSize(settings);
            const engine = document.createElementNS("http://www.w3.org/2000/svg", "svg") as SVGSVGElement;
            const placed = project.nodePositions.size > 0;
            const response = core.run({
                dataView: dataViewFromRoles(built.columns), settings, width, height: height - titleHeight(settings),
                nodePositions: project.nodePositions, routeOverrides: project.routeOverrides, nodeEdits: project.nodeEdits,
                flowTypeEdits: project.flowTypeEdits, gridWindow: project.gridWindow, background: project.background,
                editing: false, arrange: placed ? undefined : "all"
            }, engine);
            if (response.error) { return { built, response, problem: response.error }; }
            if (response.empty) { return { built, response, problem: "There is nothing to draw." }; }
            return { built, response, svg: composeFrame(engine, settings, options) };
        }
    };
}
