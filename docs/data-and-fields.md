# Data and fields

How data gets into the app and becomes a diagram. Everything here runs in the browser; a file is
never uploaded. The one network request the app can make is a fetch of a data URL you typed in.

## Importing

**Import** (top bar) opens one dialog with five routes. The first four end in the same table, shown with what was
detected and the first rows before you accept it; the fifth, **Project**, opens a saved project (see
[the project file](project-file.md)). Dropping a `.sankeybi.json` file anywhere on the page opens it as a project.

| Route | Reads | Notes |
|---|---|---|
| File | CSV, TSV, text, JSON | Drop it anywhere on the page, or choose it. Files over 1 MB are parsed in a Worker. Limit 25 MB. |
| Paste | Cells copied from Excel (tab-separated), CSV or JSON text | Detected as you type. |
| Data URL | JSON or CSV served over https | Optional refresh every 10 s to 5 min. |
| Samples | Three raw data sets and two finished designs (Load demo data on the start page opens them) | Loads at once. |
| Project | A saved `.sankeybi.json` | Opens the whole diagram; see the project file. |

**CSV** is read with a quote-aware parser (quoted cells, doubled quotes, line breaks inside cells).
The delimiter (comma, semicolon, tab, pipe) is detected from how consistently each splits the first
lines, so a decimal comma inside a semicolon file does not confuse it. Encoding is UTF-8, UTF-8 with
a byte-order mark, UTF-16, or Windows-1252 (the usual Swedish export). The **decimal mark** is
detected from the numbers (`1 234,5`, `1.234,5` and `1,234.5` all read), and a file with no evidence
follows its delimiter: semicolon files use a comma. If the header is not on row 1, or there is none,
say so under the preview; every detected value can be overridden there.

**JSON** is a plain array of objects, or an array inside the document, picked by path (`data.flows`).
Nested objects are flattened to `a.b.c`, or left as text if you untick that.

**Data URL** sends a plain request with no cookies, no keys, no custom headers and no referrer. An
address with a user name or password is refused. An address whose query looks like a key or token
(`api_key`, `token`, `secret`, `password`…) is used for the session but never saved in a project. A
response over 5 MB is cut off. If the fetch fails, the message says which of these it most likely was
(an http address on an https page, the server not allowing other sites to read it, a missing page, the
wrong format), and a refresh that fails leaves the last good data on screen with the reason.

Each column is typed **Text**, **Number** or **Date** from the cells themselves, and the type shows on
the field list. A number or date cell that cannot be read stays as written, is marked in the Data tab,
and is counted in the import summary.

**Limits.** 30,000 rows (the Power BI visual's limit); more are dropped with a warning that says how
many. A diagram with more than 200 nodes or 300 routes is not drawn: the message says so and asks you
to filter or summarise first. The limits come from measured drawing times, see [performance](performance.md).

### Replacing the data and keeping the layout

With data already open, the import dialog (file, paste or data URL) ends in two buttons. **Use as new data**
starts afresh: a new suggested mapping, no filters, a new arrangement. **Replace data, keep layout** puts the new
data in place and keeps the mapping, filters, settings and everything you placed by hand. Nodes are matched by
**name** (the text in the Source and Target columns): a node whose name is still in the data keeps its position
and its edits, a new name is placed automatically, and a name that is gone simply leaves its saved position unused.
A renamed node counts as a new one. A mapped column that is no longer in the new data is flagged on its well
("map this field again"). A data URL's refresh works the same way.

## Field wells

The wells are the Power BI visual's data roles, with the same names:

| Required | Optional |
|---|---|
| Source, Target, Value | Flow type, Source port, Target port, Source order, Target order, Flow display order, Flow colour, Source icon, Target icon |

Names are matched to your columns in English and Swedish (`From`, `Till`, `Källa`, `Mängd`,
`Energislag`…), so most files map themselves; a plain three-column file is mapped by position and the
mapping says it guessed. A column goes in a well three ways: **drag** it (mouse or touch), **click** it
and then click the well, or use the well's **drop-down** (keyboard and screen readers). A well that
needs a number says so if you give it text.

Mappings are stored by column name. If a column disappears (a refreshed file, a re-import), its well is
marked "map this field again"; the other wells keep working and nothing is reset behind you.

### Duplicate routes

Rows that agree on every mapped field except Value are combined into one route: **Sum** (default),
**Average**, or **Count rows** (Value is then not needed). The Data tab says how many rows became how
many routes.

## Rows that are skipped

A row is skipped, with a warning that gives its row number and the reason, when it has no Source, no
Target, a Value that is not a number, or a negative Value. The banner above the diagram groups the
warnings by reason ("5 rows: negative Value, e.g. rows 31, 40 and 52"). Cycles and routes from a node
to itself are not errors: the engine draws them, as the Power BI visual does.

## Filters

**Add a filter on…** picks a column. Text and date columns get a list of values to tick (with search
for long lists); number columns get a minimum and maximum. Every change redraws the diagram. A filter
on a column that is gone is ignored and marked.

## Export cleaned data

The Data tab's **Export cleaned data (CSV)** writes the combined, validated routes the diagram was
drawn from (Source, Target, Value, and whichever optional fields are mapped). It opens correctly in
Excel (byte-order mark, CRLF), and text that a spreadsheet would run as a formula is neutralised.
