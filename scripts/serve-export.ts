// Tries the standalone script from a clean page: writes a small site into dist-test/embed (three diagrams on
// one page, loading the script once), serves it with a strict Content Security Policy, and logs every
// request, so you can see that nothing else is fetched.
//
//   npm run test:embed          then open http://localhost:4180/
//
// Needs the script built first (npm run build:embed; npm run build does it).

import "../src/web/shim";
import { createServer } from "node:http";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { importText } from "../src/data/importers";
import { suggestMapping } from "../src/data/mapping";
import { serialiseProject, type ProjectState } from "../src/project/project";
import { snippetWithConfig, snippetWithFile } from "../src/export/exports";

const out = "dist-test/embed";
if (!existsSync("dist-embed/sankeybi-embed.js")) { console.error("Build the script first: npm run build:embed"); process.exit(1); }
mkdirSync(out, { recursive: true });
copyFileSync("dist-embed/sankeybi-embed.js", join(out, "sankeybi-embed.js"));

function state(file: string, name: string, settings: Record<string, string | number | boolean> = {}): ProjectState {
    const table = importText(readFileSync(`src/app/samples/${file}`, "utf8")).table;
    return {
        sourceKind: "sample", sourceName: name, pollSeconds: 0, table, mapping: suggestMapping(table).mapping, filters: [], settings,
        nodePositions: new Map(), routeOverrides: new Map(), nodeEdits: new Map(), flowTypeEdits: new Map()
    };
}
const config = (s: ProjectState): string => `${JSON.stringify(serialiseProject(s, { embedData: true }), null, 2)}\n`;

const energy = state("Energy_example.csv", "Energy system", { "general.titleShow": true, "general.titleText": "Energy system" });
const swedish = state("Swedish_electricity.csv", "Swedish electricity", { "corridors.routingStyle": "Smooth", "general.canvasPreset": "4:3" });
const inline = state("Water.csv", "Water use", { "legend.position": "Left", "general.titleShow": true, "general.titleText": "Water use <b>not markup</b>" });
// A live diagram: no data in the config, only the address, which the page fetches and refreshes.
const liveRows = [{ from: "Wind", to: "Grid", value: 60, carrier: "Wind" }, { from: "Solar", to: "Grid", value: 25, carrier: "Solar" }, { from: "Grid", to: "Homes", value: 85, carrier: "Electricity" }];
writeFileSync(join(out, "flows.json"), JSON.stringify(liveRows));
const liveTable = importText("from,to,value,carrier\nWind,Grid,60,Wind\n").table;
const live: ProjectState = { sourceKind: "url", sourceName: "Live flows", url: "http://localhost:4180/flows.json", pollSeconds: 10, table: liveTable, mapping: suggestMapping(liveTable).mapping, filters: [], settings: { "general.titleShow": true, "general.titleText": "Live data (refreshes every 10 s)" }, nodePositions: new Map(), routeOverrides: new Map(), nodeEdits: new Map(), flowTypeEdits: new Map() };
writeFileSync(join(out, "energy.sankeybi.json"), config(energy));
writeFileSync(join(out, "live.sankeybi.json"), JSON.stringify(serialiseProject(live, { embedData: false }), null, 2) + "\n");
writeFileSync(join(out, "swedish.sankeybi.json"), config(swedish));

writeFileSync(join(out, "index.html"), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>SankeyBI embed test</title>
<link rel="stylesheet" href="page.css">
</head><body>
<h1>Four diagrams, one script</h1>
<p>This page allows only its own scripts and styles. Open the browser's network panel: only these files load.</p>
<section>${snippetWithFile("energy.sankeybi.json", "sankeybi-embed.js", "Energy system")}</section>
<section><div data-sankeybi data-config="swedish.sankeybi.json"></div></section>
<section><div data-sankeybi data-config="live.sankeybi.json"></div></section>
<section><div data-sankeybi>
<script type="application/json">${snippetWithConfig(config(inline)).match(/application\/json">([\s\S]*?)<\/script>/)![1]}</script>
</div></section>
</body></html>
`);
// The host page's own stylesheet tries to wreck everything; the diagrams must not care.
writeFileSync(join(out, "page.css"), "body{font:16px Georgia,serif;margin:24px;color:#222;max-width:900px} h1{color:#b00} svg,text,rect,path{fill:red!important;stroke:blue!important;font-size:40px!important} section{margin:24px 0}\n");

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'";
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" };
createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    const file = join(out, path === "/" ? "index.html" : path.replace(/\.\./g, ""));
    console.log(`${new Date().toLocaleTimeString("en-GB")}  ${req.method} ${path}`);
    if (!existsSync(file)) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "content-security-policy": CSP, "cache-control": "no-store" });
    res.end(readFileSync(file));
}).listen(4180, () => console.log(`Serving ${out} with the policy:\n  ${CSP}\nhttp://localhost:4180/`));
