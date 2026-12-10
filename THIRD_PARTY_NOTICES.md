# Third-party notices and licence report

SankeyBI (this web app) is MIT licensed, see `LICENSE`. This file lists everything it contains or is built with,
and whether each licence is compatible with distributing the app and the exported script under the MIT licence.

**Result: nothing is incompatible.** Every component that ends up in the shipped files is MIT or SIL OFL 1.1
(fonts only). The Apache-2.0, ISC, BSD and BlueOak packages below are used only to build and test, and none of
their code is in `dist/` or the standalone script.

## In the shipped app (`dist/`) and the standalone script

| Component | Version | Licence | Where it ends up | Notes |
|---|---|---|---|---|
| SankeyBI engine (from `sankeybi`) | commit in `src/engine/ENGINE_SOURCE.json` | MIT | app, Worker, script | Same owner, copied verbatim. |
| powerbi-visuals-utils-formattingmodel | 6.0.4 | MIT (Microsoft) | app, Worker, script | The format-pane model the engine is written against. Its only dependency, `powerbi-visuals-api`, is types only. |
| Inter (`@fontsource-variable/inter`) | 5.3.0 | SIL Open Font License 1.1 | app (self-hosted `woff2`), script, exported SVG and PNG | Fonts may be bundled and embedded with software under the OFL as long as they are not sold on their own and the licence text goes with them. It does: `public/licenses/Inter-OFL.txt` is served with the app, and the full text is in the header of the standalone script. The OFL applies only to the font, not to SankeyBI. |

## Build and test only (never shipped)

| Package | Licence | Why it is here |
|---|---|---|
| typescript 5.5.4 | Apache-2.0 | Compiler. |
| less | Apache-2.0 | Needed by the engine's own style sources at build time. |
| vite, vitest and their dependencies | MIT | Build and test runner. |
| linkedom and its tree (css-select, domhandler, domutils, entities, nth-check, boolbase, css-what, domelementtype, cssomnom, uhyphen) | ISC, BSD-2-Clause, Apache-2.0 | A DOM for headless tests. |
| picocolors, semver, siginfo, source-map, source-map-js, graceful-fs, sax, expect-type | ISC, BSD-3-Clause, BlueOak-1.0.0, Apache-2.0 | Tooling dependencies. |
| powerbi-visuals-api | MIT | Types. |

Tools that run on a developer's machine do not put their licence on what they produce. Apache-2.0 is compatible
with MIT in any case; it would only matter if its code were copied into the shipped files, and it is not.

## Re-checking

Run this to list every installed package whose licence is not plain MIT, and compare with the table:

```powershell
Get-ChildItem node_modules -Directory | ForEach-Object { if ($_.Name.StartsWith('@')) { Get-ChildItem $_.FullName -Directory } else { $_ } } | ForEach-Object { $p = Join-Path $_.FullName 'package.json'; if (Test-Path $p) { $j = Get-Content $p -Raw | ConvertFrom-Json; "$($j.name)@$($j.version)  $($j.license)" } } | Where-Object { $_ -notmatch '\sMIT$' }
```

Anything new in that list that reaches `dist/` or `dist-embed/` must be added above, and checked, before release.
