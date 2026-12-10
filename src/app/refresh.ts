// Polling a data URL: refreshes in place, keeps the last good data on a failure and says why.

import { pollData, type PollHandle, FetchProblem } from "../data/url";
import { refreshFailed, refreshImport } from "./state";

let handle: PollHandle | undefined;

export function stopPolling(): void { handle?.stop(); handle = undefined; }

export function startPolling(url: string, seconds: number): void {
    stopPolling();
    if (seconds <= 0) { return; }
    handle = pollData(url, seconds, refreshImport, (p: FetchProblem) => refreshFailed(p.message));
}
