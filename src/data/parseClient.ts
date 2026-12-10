// Page side of file parsing: small files are parsed in place, large ones in a Worker so the page stays live.

import { importBytes, type TextOptions } from "./importers";
import type { JsonOptions } from "./json";
import type { ImportResult } from "./table";
import type { ParseReply, ParseRequest } from "./parse.worker";

const WORKER_FROM_BYTES = 1024 * 1024;
let worker: Worker | undefined;
let nextId = 1;

export async function parseFile(buffer: ArrayBuffer, fileName: string, options: TextOptions & JsonOptions = {}): Promise<ImportResult> {
    if (buffer.byteLength < WORKER_FROM_BYTES || typeof Worker === "undefined") { return importBytes(buffer, fileName, options); }
    worker ??= new Worker(new URL("./parse.worker.ts", import.meta.url), { type: "module" });
    const w = worker;
    const id = nextId++;
    return new Promise<ImportResult>((resolve, reject) => {
        const onMessage = (event: MessageEvent<ParseReply>): void => {
            if (event.data.id !== id) { return; }
            w.removeEventListener("message", onMessage);
            if (event.data.result) { resolve(event.data.result); } else { reject(new Error(event.data.error ?? "The file could not be read.")); }
        };
        w.addEventListener("message", onMessage);
        // The buffer is copied, not moved: the dialog may parse the same file again with other options.
        w.postMessage({ id, buffer, fileName, options } satisfies ParseRequest);
    });
}
