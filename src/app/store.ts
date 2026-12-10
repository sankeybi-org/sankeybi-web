// A tiny reactive store: one state object, shallow-merge updates, subscribers notified once per tick.

export interface Store<T> {
    get(): T;
    /** Merges a patch (or the result of a function of the current state) into the state. */
    set(patch: Partial<T> | ((state: T) => Partial<T>)): void;
    /** Calls `listener` after a change; returns the way to stop. Not called for the current state. */
    subscribe(listener: (state: T, previous: T) => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
    let state = initial;
    let announced = initial;
    let queued = false;
    const listeners = new Set<(state: T, previous: T) => void>();

    const flush = (): void => {
        queued = false;
        const previous = announced;
        announced = state;
        listeners.forEach(l => l(state, previous));
    };

    return {
        get: () => state,
        set(patch) {
            const next = typeof patch === "function" ? patch(state) : patch;
            state = { ...state, ...next };
            if (!queued) { queued = true; queueMicrotask(flush); }
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        }
    };
}

/** True when any of the listed keys changed between two states (reference comparison). */
export const changed = <T extends object>(a: T, b: T, ...keys: (keyof T)[]): boolean => keys.some(k => a[k] !== b[k]);
