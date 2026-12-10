# The project file

**Export > Project file** writes one JSON file (`name.sankeybi.json`); **Import > Project** reads it back (or drop the file anywhere on the page). It holds
everything needed to rebuild a diagram, and nothing secret.

| Part | What it holds |
|---|---|
| `schemaVersion`, `app` | The format version, and which app version wrote the file |
| `source` | Where the data came from: file name, or data address, and the parse options used. The data itself only if you tick **Include the data** |
| `mapping` | Which column is in which well, by column **name**, and how duplicates combine |
| `filters` | The value and range filters, by column name |
| `settings` | Only the settings that differ from the defaults, keyed `card.setting` (for example `corridors.routingStyle`) |
| `layout` | Node positions, route handles, the locked grid, node edits and flow type edits, **by id**, in the left-to-right frame (the form the Power BI visual stores) |
| `background` | The background image, as a vetted data URL |

## Opening

- **Data included:** it opens as it was saved.
- **Data not included:** you are asked to import the data again. Any file with the same column names
  works; the mapping, filters, settings and layout are applied by name. A column that is missing is marked
  "map this field again" on its well; nothing else is reset.
- **A data address:** you are asked before anything is fetched: *"Your browser will request that
  address directly."* Nothing is fetched until you choose Fetch.

## Privacy

- A data address with a key or token in its query (`api_key`, `token`, `secret`, `password`…) is saved
  **without the query**, and the file says it was dropped. Ordinary queries (`?year=2024`) are kept.
  The app never asks for a key and never sends one.
- The file is read as data. Every part is checked on the way in: unknown settings and wrong types are
  dropped, damaged layout blocks become "nothing stored", sizes are capped, and a label or name stays
  text however it is written.

## Versions

`schemaVersion` is 1. A newer app reads an older file through one small migration function per version
step (`MIGRATIONS` in `src/project/project.ts`). A file from a **newer** app than the one you have is
refused with a message that says so, rather than half-read. The format is designed so the later hosted
embed and iframe exports read the same file.

## Remembering your last session

Optional and only in this browser: the app keeps a copy of the current diagram (with its data when it is
small) in the browser's local storage so it can offer **Restore it** on your next visit. It never
restores on its own, and **forget it** removes it. No cookies are used, nothing is sent anywhere, and
the app works the same if the browser blocks storage.
