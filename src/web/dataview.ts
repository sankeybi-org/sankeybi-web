// Builds the categorical dataView the engine's parser (`dataParsing.ts`) reads, from a role-keyed
// table. Going through the same parser as the Power BI visual means the web app skips invalid rows
// and words its warnings exactly as the visual does.

export const ROLES = [
    "source", "target", "value", "flowType", "sourcePort", "targetPort", "sourceOrder", "targetOrder",
    "flowDisplayOrder", "flowColour", "sourceIcon", "targetIcon"
] as const;
export type Role = typeof ROLES[number];

export type RoleColumns = Partial<Record<Role, unknown[]>>;

/** Column-major role data (one array per bound role, all the same length) to a dataView. */
export function dataViewFromRoles(columns: RoleColumns, format?: Partial<Record<Role, string>>): unknown {
    const bound = ROLES.filter(role => columns[role] !== undefined);
    const rows = bound.length ? columns[bound[0]]!.length : 0;
    const source = (role: Role) => ({ roles: { [role]: true }, ...(format?.[role] ? { format: format[role] } : {}) });
    const categories = bound.filter(r => r !== "value").map(role => ({
        source: source(role),
        values: columns[role],
        identity: Array.from({ length: rows }, (_, i) => ({ i }))
    }));
    const values = bound.filter(r => r === "value").map(role => ({ source: source(role), values: columns[role] }));
    return { categorical: { categories, values }, metadata: { columns: [] } };
}
