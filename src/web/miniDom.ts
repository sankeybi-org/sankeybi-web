// A very small DOM for running the engine's renderer inside a Web Worker, where there is no page.
//
// The renderer only builds SVG: createElementNS, setAttribute, appendChild and a handful of
// siblings. This implements exactly that and serialises to well-formed SVG text, which the page
// parses back into live elements. All text and attribute values are escaped here, so labels and
// tooltips can only ever become text, never markup.

const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const escapeText = (s: string): string =>
    s.replace(XML_INVALID, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string): string => escapeText(s).replace(/"/g, "&quot;");

export const SVG_NS = "http://www.w3.org/2000/svg";

export class MiniNode {
    parentNode: MiniElement | null = null;
}

export class MiniText extends MiniNode {
    constructor(public data: string) { super(); }
}

export class MiniElement extends MiniNode {
    readonly attrs = new Map<string, string>();
    childNodes: MiniNode[] = [];
    /** Inline styles the engine sets (cursor, display); serialised into a style attribute. */
    readonly style: Record<string, string> = {};

    constructor(readonly tagName: string) { super(); }

    setAttribute(name: string, value: unknown): void { this.attrs.set(name, String(value)); }
    getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
    removeAttribute(name: string): void { this.attrs.delete(name); }

    get firstChild(): MiniNode | null { return this.childNodes[0] ?? null; }
    get lastChild(): MiniNode | null { return this.childNodes[this.childNodes.length - 1] ?? null; }

    appendChild<T extends MiniNode>(child: T): T {
        child.parentNode?.removeChild(child);
        child.parentNode = this;
        this.childNodes.push(child);
        return child;
    }

    insertBefore<T extends MiniNode>(child: T, before: MiniNode | null): T {
        child.parentNode?.removeChild(child);
        child.parentNode = this;
        const at = before ? this.childNodes.indexOf(before) : -1;
        if (at < 0) { this.childNodes.push(child); } else { this.childNodes.splice(at, 0, child); }
        return child;
    }

    removeChild<T extends MiniNode>(child: T): T {
        const at = this.childNodes.indexOf(child);
        if (at >= 0) { this.childNodes.splice(at, 1); child.parentNode = null; }
        return child;
    }

    replaceChildren(): void { this.childNodes.forEach(c => { c.parentNode = null; }); this.childNodes = []; }

    get textContent(): string {
        return this.childNodes.map(c => c instanceof MiniText ? c.data : (c as MiniElement).textContent).join("");
    }
    set textContent(value: string) {
        this.replaceChildren();
        if (value !== "") { this.appendChild(new MiniText(String(value))); }
    }

    /** Only what the renderer asks for: a single `.class` selector, searched among descendants. */
    querySelector(selector: string): MiniElement | null {
        const m = /^\.([\w-]+)$/.exec(selector);
        if (!m) { throw new Error(`MiniElement.querySelector: unsupported selector ${selector}`); }
        for (const child of this.childNodes) {
            if (!(child instanceof MiniElement)) { continue; }
            if ((child.attrs.get("class") ?? "").split(/\s+/).includes(m[1])) { return child; }
            const deeper = child.querySelector(selector);
            if (deeper) { return deeper; }
        }
        return null;
    }

    /** No pointer input exists in a Worker; interaction is attached on the page from descriptors. */
    addEventListener(): void { /* intentionally empty */ }
    setPointerCapture(): void { /* intentionally empty */ }

    serialise(root = false): string {
        const attrs = new Map<string, string>(root && !this.attrs.has("xmlns") ? [["xmlns", SVG_NS]] : []);
        this.attrs.forEach((v, k) => attrs.set(k, v));
        const css = Object.entries(this.style).filter(([, v]) => v !== "")
            .map(([k, v]) => `${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}:${v}`).join(";");
        if (css) { attrs.set("style", css); }
        const open = [...attrs].map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join("");
        if (this.childNodes.length === 0) { return `<${this.tagName}${open}/>`; }
        const inner = this.childNodes.map(c => c instanceof MiniText ? escapeText(c.data) : (c as MiniElement).serialise()).join("");
        return `<${this.tagName}${open}>${inner}</${this.tagName}>`;
    }
}

export const miniDocument = {
    createElementNS: (_ns: string, tag: string): MiniElement => new MiniElement(tag),
    createElement: (tag: string): MiniElement => new MiniElement(tag),
    createTextNode: (data: string): MiniText => new MiniText(data)
};

/** Installs the mini document as the global one, for the Worker. Never call this on the page. */
export function installMiniDocument(): void {
    (globalThis as Record<string, unknown>).document = miniDocument;
}
