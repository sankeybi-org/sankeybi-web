# Exports

**Export** (top bar) makes an image, an embeddable diagram, or the project file. Everything is built in the
browser from the diagram on screen; nothing is uploaded. Needs data to be drawn.

The picture in every export is the one on screen, at the diagram's own size (General > Canvas), with its
title, background and border; route handles and the grid are left out.

## Image

| Format | Notes |
|---|---|
| **PNG** | Scale 1×, 2×, 3× or 4× of the canvas size (2× of 1280 × 720 is 2560 × 1440). A scale a browser cannot make is reduced, and the dialog says so. A fully transparent background stays transparent. |
| **SVG** | A vector image that stays sharp at any size. Opens in browsers, Inkscape, Illustrator and Figma. |

**Interactive SVG.** Tick *Make it interactive* for an SVG that behaves like the diagram on screen: hover a node or route for its details (the same facts as the Power BI tooltip, in a box that follows the pointer); click a node to light it and the routes through it, click a route to light it and its two ends, click empty space or press Esc to clear. It adds a small script (about 3 kB, no references to anything outside the file) and keeps the marks it works from. It runs when the SVG is opened in a browser, or placed in a page with `<object>`, `<iframe>` or inline. It does **not** run in an `<img>` tag, in most design apps, or on a page whose Content Security Policy blocks inline scripts: there it is just the still image, so the file is safe to use everywhere. The hover details are in every SVG as the browser's own tooltip (an SVG `<title>` on each node and route), wherever a browser shows one; the Tooltips card (Format pane) switches them all off.

**Fonts.** Inter is stored inside the SVG (and so inside the PNG made from it), so the image looks the same on a
machine without it. A system font you chose is not stored; the dialog says so. There is no PDF export in this
version.

## Embed in a web page

One script, `sankeybi-embed.js` (344 kB, 142 kB gzipped, MIT, with its licence and version at the top), draws
any number of saved diagrams on a page. **It needs no connection to SankeyBI, now or ever**: no address in it
points anywhere, and it makes no request of its own. You choose what to hand out:

| Choice | What you get | Content Security Policy |
|---|---|---|
| **Script and config file** (recommended) | `sankeybi-embed.js`, `name.sankeybi.json`, and a two-line snippet | Nothing inline. `script-src 'self'` and `connect-src 'self'` are enough |
| **Snippet with the config inside** | The script, and a snippet that holds the diagram as a JSON script (never executed) | `script-src 'self'` is enough; nothing is fetched |
| **One HTML file** | The whole thing in one file, for sharing or a quick look | Uses an inline script, so a strict policy blocks it |

```html
<div data-sankeybi data-config="flows.sankeybi.json"></div>
<script src="sankeybi-embed.js"></script>
```

Add another `<div data-sankeybi …>` for each further diagram; the script loads once. From your own script:
`SankeyBI.mount(element, configObjectOrJsonTextOrUrl)` (returns `update`, `refresh`, `destroy`) and
`SankeyBI.mountAll()`.

**What is in the script:** the engine that draws the diagram, the saved layout, the Inter typeface (Latin, built
from bytes, not fetched), click-to-highlight, and the hover details box. **Where the data comes from** is your choice
on the Embed tab: *Include a copy of the data* (inside the config), or *Fetch the data when the page opens* (a
data address and optional refresh time in the config; the visitor's browser asks that server directly, which
must allow it with CORS headers; if a refresh fails the last good picture stays).

**Isolation.** Each diagram lives in its own Shadow DOM: the page's stylesheet cannot restyle it, and it cannot
restyle the page. It sets styles through the browser's style API, so a policy without `style-src 'unsafe-inline'`
is fine; it uses no `eval`, no inline script and no `document.write`. The diagram scales to the width of its
container and keeps its proportions, as in Power BI.

**Not covered:** text outside Latin-1 and common punctuation uses the visitor's system font.

### The config format

The config **is** the project file (`schemaVersion`, source, mapping, filters, settings, layout by id). A saved
project can therefore be embedded as it is, and a later hosted embed or iframe version can read the same file
with no change. Newer scripts read older configs through the same migrations as the app. A data address with
a key or token in its query is saved without it.

### Trying it from a clean page

```powershell
npm run build:embed     # builds dist-embed/sankeybi-embed.js (npm run build does this too)
npm run test:embed      # writes dist-test/embed, serves it on http://localhost:4180/
```

The page has four diagrams (config files, an inline config, and a live one that refreshes every 10 s), loads
the script once, and is served with `default-src 'none'; script-src 'self'; style-src 'self';
connect-src 'self'; img-src data:`. Its own stylesheet tries to wreck every `svg`, `text` and `path`; the
diagrams ignore it. The server logs every request, so you can see that only the page, its stylesheet, the script
and the config files are fetched. The automated tests also run the built script on a page where every `fetch`
fails, and check that it draws.

## Project file

The Project file tab saves the project; open it again from **Import > Project**. See [the project file](project-file.md).
