// A Worker does not share the page's loaded fonts, and text measuring needs the real font or labels
// are laid out at the wrong width. This loads the bundled Inter into the Worker before it renders.

import latin from "../assets/fonts/inter-latin-wght-normal.woff2?url";
import latinExt from "../assets/fonts/inter-latin-ext-wght-normal.woff2?url";

const FACES: [string, string][] = [
    [latin, "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"],
    [latinExt, "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF"]
];

export async function loadWorkerFonts(): Promise<void> {
    const scope = self as unknown as { fonts?: FontFaceSet };
    if (!scope.fonts || typeof FontFace === "undefined") { return; }
    try {
        await Promise.all(FACES.map(async ([url, unicodeRange]) => {
            const face = new FontFace("Inter", `url(${url})`, { weight: "100 900", unicodeRange });
            await face.load();
            scope.fonts!.add(face);
        }));
    } catch { /* measuring falls back to the default font; the diagram still draws */ }
}
