/**
 * The 4 built-in roles (Role.isSystem: true) - used only for seeding and tests, never for
 * authorization decisions (that's resolveAccess() in authorization.service.ts, which treats
 * every role, built-in or custom, identically via the database). Role.name is a plain string
 * column (not a DB enum - see schema.prisma comment on the Role model) precisely so a new custom
 * role can be created at runtime; this constant is just the fixed set the app bootstraps with.
 */
export const BUILT_IN_ROLES = ['SUPER_ADMIN', 'MANAGER', 'STAFF', 'RETAIL_USER'] as const;
export type BuiltInRoleName = (typeof BUILT_IN_ROLES)[number];

/** The wildcard permission key: holding it grants every permission (see resolveAccess()). */
export const WILDCARD_PERMISSION = '*';
