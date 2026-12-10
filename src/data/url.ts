// The one network request the app ever makes: fetching a data URL the user typed in themselves.
//
// Plain GET, no credentials, no custom headers, no referrer, no cache. Size-capped while streaming.
// The response is only ever read as JSON or CSV text and never inserted as HTML. Failures are
// explained in plain language, and the caller keeps showing the last good data.

import { MAX_FETCH_BYTES, type ImportResult } from "./table";
import { importText } from "./importers";
import { tableFromJson, type Json, type JsonOptions } from "./json";

export class FetchProblem extends Error {
    constructor(message: string, readonly kind: "url" | "mixed-content" | "network" | "http" | "size" | "format" | "timeout") { super(message); }
}

/** Query names that usually carry a secret. The app never asks for one and never stores a URL that has one. */
const SECRET_PARAM = /(^|[_-])(api[_-]?key|apikey|key|token|secret|password|passwd|pwd|auth|authorization|sig|signature|access[_-]?token)$/i;

export function checkUrl(raw: string, pageProtocol: string = typeof location !== "undefined" ? location.protocol : "https:"): URL {
    let url: URL;
    try { url = new URL(raw.trim()); } catch { throw new FetchProblem("That is not a web address. It should start with https://", "url"); }
    if (url.protocol !== "https:" && url.protocol !== "http:") { throw new FetchProblem("Only http and https addresses can be fetched.", "url"); }
    if (url.username || url.password) { throw new FetchProblem("The address contains a user name or password. This app never sends credentials; use a public data address.", "url"); }
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.hostname.endsWith(".localhost");
    if (pageProtocol === "https:" && url.protocol === "http:" && !loopback) {
        throw new FetchProblem("This page is on https, and browsers block it from loading an http address. Use the https version of the address, if the provider has one.", "mixed-content");
    }
    return url;
}

/** True when the URL looks like it carries a key or token: such a URL is used for this session but never saved in a project. */
export function urlLooksSecret(raw: string): boolean {
    try { return [...new URL(raw).searchParams.keys()].some(k => SECRET_PARAM.test(k)); } catch { return false; }
}

/** The address with its query removed, safe to put in a saved project or to show in a message. */
export function withoutQuery(raw: string): string {
    try { const u = new URL(raw); return u.origin + u.pathname; } catch { return ""; }
}

async function readCapped(response: Response, maxBytes: number): Promise<string> {
    const declared = Number(response.headers.get("content-length"));
    if (declared > maxBytes) { throw new FetchProblem(`The response is ${(declared / 1048576).toFixed(1)} MB. The limit is ${maxBytes / 1048576} MB.`, "size"); }
    if (!response.body) {
        const text = await response.text();
        if (text.length > maxBytes) { throw new FetchProblem(`The response is larger than ${maxBytes / 1048576} MB.`, "size"); }
        return text;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) { break; }
        total += value.byteLength;
        if (total > maxBytes) { await reader.cancel(); throw new FetchProblem(`The response is larger than ${maxBytes / 1048576} MB.`, "size"); }
        chunks.push(value);
    }
    const all = new Uint8Array(total);
    let at = 0;
    chunks.forEach(c => { all.set(c, at); at += c.byteLength; });
    return new TextDecoder("utf-8").decode(all);
}

export interface FetchOptions extends JsonOptions {
    maxBytes?: number;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    pageProtocol?: string;
}

export interface Fetched { text: string; contentType: string; pathname: string }

/** The only network call: returns the response text, size-capped, or throws a FetchProblem in plain words. */
export async function fetchText(rawUrl: string, options: FetchOptions = {}): Promise<Fetched> {
    const url = checkUrl(rawUrl, options.pageProtocol);
    const doFetch = options.fetchImpl ?? fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 20000);
    try {
        let response: Response;
        try {
            response = await doFetch(url.toString(), {
                method: "GET", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", redirect: "follow", signal: controller.signal
            });
        } catch (error) {
            if ((error as { name?: string }).name === "AbortError") { throw new FetchProblem("The server took too long to answer.", "timeout"); }
            // The browser gives no detail for these on purpose, so say what is most likely.
            throw new FetchProblem(
                `The data could not be fetched from ${url.host}. Most often the server does not allow other websites to read it (CORS), `
                + "or the address is wrong or offline. If you own the server, add the header Access-Control-Allow-Origin: *. "
                + "Otherwise download the file and import it instead.", "network");
        }
        if (!response.ok) { throw new FetchProblem(`The server answered ${response.status}${response.statusText ? ` ${response.statusText}` : ""}.`, "http"); }
        const text = await readCapped(response, options.maxBytes ?? MAX_FETCH_BYTES);
        return { text, contentType: (response.headers.get("content-type") ?? "").toLowerCase(), pathname: url.pathname };
    } finally {
        clearTimeout(timer);
    }
}

/** Reads fetched text as JSON or CSV (no network); the dialog calls this again when the user changes an option. */
export function importFetched(fetched: Fetched, options: JsonOptions & { delimiter?: string; decimal?: "." | ","; headerRow?: number; noHeader?: boolean } = {}): ImportResult {
    const { text, contentType: type, pathname } = fetched;
    const body = text.trimStart();
    let result: ImportResult;
    if (body.startsWith("[") || body.startsWith("{")) {
        try { result = tableFromJson(JSON.parse(text) as Json, options); }
        catch (error) {
            throw error instanceof SyntaxError ? new FetchProblem(`The response is not valid JSON: ${error.message}`, "format")
                : new FetchProblem(String((error as Error).message), "format");
        }
    } else if (/csv|text\/plain|tab-separated/.test(type) || /\.(csv|tsv|txt)$/i.test(pathname)) {
        result = importText(text, { ...options, source: "csv" });
    } else {
        throw new FetchProblem("The response is neither JSON nor CSV, so it cannot be used as data.", "format");
    }
    result.detected = { ...result.detected, source: "url" };
    return result;
}

export async function fetchData(rawUrl: string, options: FetchOptions = {}): Promise<ImportResult> {
    return importFetched(await fetchText(rawUrl, options), options);
}

export const MIN_POLL_SECONDS = 10;

export interface PollHandle { stop(): void }

/**
 * Refreshes from a URL every `seconds` (at least 10). On a failure the previous data stays on screen:
 * `onError` is told, `onData` is not called. A refresh that is still running is never doubled up.
 */
export function pollData(
    url: string, seconds: number,
    onData: (result: ImportResult) => void, onError: (problem: FetchProblem) => void, options: FetchOptions = {}
): PollHandle {
    let running = false;
    const tick = async (): Promise<void> => {
        if (running) { return; }
        running = true;
        try { onData(await fetchData(url, options)); }
        catch (error) { onError(error instanceof FetchProblem ? error : new FetchProblem(String((error as Error).message), "network")); }
        finally { running = false; }
    };
    const timer = setInterval(() => void tick(), Math.max(MIN_POLL_SECONDS, seconds) * 1000);
    return { stop: () => clearInterval(timer) };
}
