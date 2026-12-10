// Parses a large file off the page's thread. The result is plain data and crosses back unchanged.

import { importBytes } from "./importers";
import type { ImportResult } from "./table";
import type { TextOptions } from "./importers";
import type { JsonOptions } from "./json";

export interface ParseRequest { id: number; buffer: ArrayBuffer; fileName: string; options: TextOptions & JsonOptions }
export interface ParseReply { id: number; result?: ImportResult; error?: string }

self.onmessage = (event: MessageEvent<ParseRequest>) => {
    const { id, buffer, fileName, options } = event.data;
    let reply: ParseReply;
    try { reply = { id, result: importBytes(buffer, fileName, options) }; }
    catch (error) { reply = { id, error: (error as Error).message }; }
    (self as unknown as Worker).postMessage(reply);
};
