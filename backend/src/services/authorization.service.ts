import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { WILDCARD_PERMISSION } from '../constants/roles';
import { PERMISSIONS } from '../constants/permissions';

/**
 * The ONE place permission logic lives - every authorization decision in the app (the
 * `authenticate` middleware attaching `req.user.permissions`, login/register/refresh's response
 * snapshot, and the admin "effective permissions" view) goes through this file. Nothing else
 * should hardcode a role name or duplicate this evaluation order.
 *
 * USER -> ROLES -> ROLE PERMISSIONS -> PERMISSIONS, plus USER -> DIRECT PERMISSION (GRANT/DENY).
 * Evaluated fresh from the database on every call - no caching, no JWT-embedded permissions -
 * so a role edit, a direct grant/deny, or a deactivation takes effect on the user's very next
 * request, not "after they log in again".
 */

const accessInclude = {
  role: { include: { permissions: { include: { permission: true } } } },
  additionalRoles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
  permissionOverrides: { include: { permission: true } },
} as const;

export interface EffectivePermission {
  key: string;
  /** "role" when it comes from (any of) the user's roles, "direct" when it's an explicit GRANT override. */
  source: 'role' | 'direct';
  /** Populated when source is "role" - every role (there can be more than one) that grants this key. */
  viaRoles?: string[];
}

export interface ResolvedAccess {
  status: string;
  /** Every role currently assigned - primary (User.roleId) first, then any UserRole rows. */
  roleNames: string[];
  /** Flat set for fast `has()` checks - what requirePermission() and hasPermission() actually use. Never contains the literal '*' - see hasWildcard below for why. */
  permissions: Set<string>;
  /** True if a role grants '*' and it isn't itself explicitly denied. Exposed separately from `permissions` because '*' is expanded into concrete keys there (see resolveAccess), not carried as a literal token. */
  hasWildcard: boolean;
  /** Same information, broken out by source, for the admin "why does this user have X" view. */
  effective: EffectivePermission[];
  /** What the user's roles alone grant ('*' expanded), before any per-user GRANT/DENY - lets the admin UI show "role gives this, but it's removed for this user". */
  fromRoles: string[];
}

/**
 * Evaluation order (exactly as specified):
 *   1. User must be ACTIVE.
 *   2. Union of permissions from every assigned role (a role holding '*' expands to every key
 *      `PERMISSIONS` currently knows about - not the literal token '*' - specifically so the next
 *      step can still act on individual keys; see below).
 *   3. Union in explicit GRANT overrides.
 *   4. Subtract explicit DENY overrides - including keys that only came from '*': if step 2 kept
 *      '*' as one opaque token instead of expanding it, a DENY on e.g. "products.delete" could
 *      never actually remove it from a wildcard holder, because any later `.has('*')` check would
 *      still short-circuit to true. Expanding first is what makes "DENY overrides GRANT" true even
 *      for a wildcard-holding role, not just for an ordinarily-granted one.
 *   5. Otherwise deny (key not present).
 */
export async function resolveAccess(userId: string): Promise<ResolvedAccess> {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: accessInclude });
  if (!user || user.status !== 'ACTIVE') {
    return { status: user?.status ?? 'INACTIVE', roleNames: [], permissions: new Set(), hasWildcard: false, effective: [], fromRoles: [] };
  }

  const roles = [user.role, ...user.additionalRoles.map((ur) => ur.role)];
  const roleNames = roles.map((r) => r.name);

  const roleGrantedBy = new Map<string, Set<string>>(); // permission key -> role names granting it
  for (const role of roles) {
    for (const rp of role.permissions) {
      const key = rp.permission.key;
      if (!roleGrantedBy.has(key)) roleGrantedBy.set(key, new Set());
      roleGrantedBy.get(key)!.add(role.name);
    }
  }

  const directGrants = new Set(user.permissionOverrides.filter((o) => o.effect === 'GRANT').map((o) => o.permission.key));
  const directDenies = new Set(user.permissionOverrides.filter((o) => o.effect === 'DENY').map((o) => o.permission.key));

  const wildcardRoles = roleGrantedBy.get(WILDCARD_PERMISSION);
  const hasWildcard = !!wildcardRoles && !directDenies.has(WILDCARD_PERMISSION);

  const permissions = new Set<string>();
  const effective: EffectivePermission[] = [];

  // Candidate keys: every concrete permission the app knows about (if wildcard-granted, since '*'
  // must expand to all of them so a later per-key DENY can still remove individual ones) union
  // whatever roles/grants reference by name (covers a role granting a permission key that's since
  // been removed from PERMISSIONS, or a stale UserPermission row - neither loses coverage here).
  const candidateKeys = new Set<string>([...(hasWildcard ? PERMISSIONS : []), ...roleGrantedBy.keys(), ...directGrants]);
  candidateKeys.delete(WILDCARD_PERMISSION); // '*' itself is role-authoring sugar, never a real grantable/checkable key on a resolved user

  for (const key of candidateKeys) {
    if (directDenies.has(key)) continue; // explicit DENY always wins, even over the wildcard
    if (roleGrantedBy.has(key)) {
      permissions.add(key);
      effective.push({ key, source: 'role', viaRoles: [...roleGrantedBy.get(key)!] });
    } else if (hasWildcard) {
      permissions.add(key);
      effective.push({ key, source: 'role', viaRoles: [...wildcardRoles!] });
    } else if (directGrants.has(key)) {
      permissions.add(key);
      effective.push({ key, source: 'direct' });
    }
  }

  const roleWildcard = !!wildcardRoles;
  const fromRoles = [...new Set([...(roleWildcard ? PERMISSIONS : []), ...roleGrantedBy.keys()])].filter((k) => k !== WILDCARD_PERMISSION);

  return { status: user.status, roleNames, permissions, hasWildcard, effective, fromRoles };
}

/** `resolveAccess` result -> a plain permission-key array, what `req.user.permissions` and login/refresh responses actually carry. */
export async function resolveEffectivePermissionKeys(userId: string): Promise<string[]> {
  const access = await resolveAccess(userId);
  return [...access.permissions];
}

/**
 * Checks a key against an already-resolved permission array/set (e.g. `req.user.permissions`).
 * No wildcard special-casing needed here - resolveAccess() already expands '*' into every
 * concrete key at resolution time, so a wildcard holder's set simply contains `key` directly.
 */
export function permissionSetHas(permissions: Set<string> | string[], key: string): boolean {
  const set = permissions instanceof Set ? permissions : new Set(permissions);
  return set.has(key);
}

/**
 * Self-lockout guard: how many currently-ACTIVE users would still hold the wildcard permission
 * if the given user were excluded. Used before any change that could strip '*' from its last
 * holder (deactivating them, denying '*' on them, removing their last '*'-granting role) - the
 * caller refuses the change when this comes back 0.
 */
export async function countOtherActiveWildcardHolders(excludingUserId: string): Promise<number> {
  const users = await prisma.user.findMany({
    where: { status: 'ACTIVE', id: { not: excludingUserId } },
    include: accessInclude,
  });

  let count = 0;
  for (const user of users) {
    const roles = [user.role, ...user.additionalRoles.map((ur) => ur.role)];
    const deniedWildcard = user.permissionOverrides.some((o) => o.effect === 'DENY' && o.permission.key === WILDCARD_PERMISSION);
    if (deniedWildcard) continue;
    const hasWildcardViaRole = roles.some((r) => r.permissions.some((rp) => rp.permission.key === WILDCARD_PERMISSION));
    const hasWildcardDirect = user.permissionOverrides.some((o) => o.effect === 'GRANT' && o.permission.key === WILDCARD_PERMISSION);
    if (hasWildcardViaRole || hasWildcardDirect) count += 1;
  }
  return count;
}

/** True if `userId` currently holds the wildcard permission (used to decide whether a change to them needs the lockout check at all). */
export async function userHoldsWildcard(userId: string): Promise<boolean> {
  const access = await resolveAccess(userId);
  return access.hasWildcard;
}

/**
 * Escalation guard: only someone who already has full access may hand it out or change the
 * access of someone who has it. Without this, a user given e.g. users.create or roles.update
 * (but not '*') could create a SUPER_ADMIN, or add '*' to a role, and so promote themselves.
 */
export async function assertFullAccess(actorId: string): Promise<void> {
  if (!(await userHoldsWildcard(actorId))) {
    throw AppError.forbidden('Only a user with full access can grant full access or change a full-access account.', 'FULL_ACCESS_REQUIRED');
  }
}

/** True if this role itself grants '*' (regardless of who holds it) - used by the role-removal lockout guard. */
export async function roleGrantsWildcard(roleId: string): Promise<boolean> {
  const rp = await prisma.rolePermission.findFirst({ where: { roleId, permission: { key: WILDCARD_PERMISSION } } });
  return !!rp;
}

/**
 * Active wildcard holders whose access does NOT come (solely) from `roleId` - i.e. via a
 * different role, or a direct GRANT override. Used when editing a role's own permission set: a
 * plain "how many active wildcard holders exist right now" count would still include everyone
 * who holds it only through the very role being stripped of '*', wrongly treating them as a
 * safety net for their own change.
 */
export async function countActiveWildcardHoldersExcludingRole(roleId: string): Promise<number> {
  const users = await prisma.user.findMany({ where: { status: 'ACTIVE' }, include: accessInclude });
  let count = 0;
  for (const user of users) {
    const otherRoles = [user.role, ...user.additionalRoles.map((ur) => ur.role)].filter((r) => r.id !== roleId);
    const deniedWildcard = user.permissionOverrides.some((o) => o.effect === 'DENY' && o.permission.key === WILDCARD_PERMISSION);
    if (deniedWildcard) continue;
    const grantedViaOtherRole = otherRoles.some((r) => r.permissions.some((rp) => rp.permission.key === WILDCARD_PERMISSION));
    const grantedDirect = user.permissionOverrides.some((o) => o.effect === 'GRANT' && o.permission.key === WILDCARD_PERMISSION);
    if (grantedViaOtherRole || grantedDirect) count += 1;
  }
  return count;
}
