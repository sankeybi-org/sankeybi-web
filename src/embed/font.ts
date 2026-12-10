// The bundled Inter, built from bytes inside the script. A FontFace made from an ArrayBuffer is not a
// fetch, so a strict Content Security Policy (`font-src 'self'`, no `data:`) does not stop it.

import interLatin from "../assets/fonts/inter-latin-wght-normal.woff2?inline";

let loading: Promise<void> | undefined;

function bytesOf(dataUrl: string): Uint8Array {
    const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) { bytes[i] = binary.charCodeAt(i); }
    return bytes;
}

/** Adds Inter to the page's fonts once. If it cannot (an old browser), text falls back to the system font. */
export function loadInter(): Promise<void> {
    loading ??= (async () => {
        try {
            if (typeof FontFace === "undefined" || !document.fonts) { return; }
            const face = new FontFace("Inter", bytesOf(interLatin).buffer as ArrayBuffer, { weight: "100 900" });
            await face.load();
            document.fonts.add(face);
        } catch { /* fall back to the system font */ }
    })();
    return loading;
}
