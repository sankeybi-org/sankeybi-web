// The engine's settings classes read `powerbi.visuals.ValidatorType` as a global at load time, and
// the engine modules import types from "powerbi-visuals-api" (erased at build). This module must be
// the first import of every entry point so the global exists before any engine module is evaluated.
const g = globalThis as unknown as { powerbi?: unknown };
g.powerbi ??= { visuals: { ValidatorType: { Min: 0, Max: 1, MinExclusive: 2, MaxExclusive: 3 } } };
export {};
