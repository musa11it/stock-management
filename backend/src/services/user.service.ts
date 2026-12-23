import { Prisma, PermissionEffect, UserStatus } from '@prisma/client';
import { currentCompanyId } from '../config/tenant';
import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { hashPassword } from '../utils/password';
import { resolvePagination, buildMeta } from '../utils/pagination';
import { writeAuditLog } from './auditLog.service';
import { assertFullAccess, resolveAccess, countOtherActiveWildcardHolders, roleGrantsWildcard, userHoldsWildcard } from './authorization.service';
import { WILDCARD_PERMISSION } from '../constants/roles';

const LAST_ADMIN_MESSAGE = 'This would leave the system with no active user holding full access. Assign another user full access first.';
const SELF_ACCESS_MESSAGE = 'You cannot change your own roles, permissions or status - ask another administrator.';

/**
 * Nobody edits their own access: it stops an admin accidentally removing their own full access
 * (role change, deactivation, DENY override, dropping a role) and stops anyone with user-management
 * rights granting themselves more.
 */
function assertNotSelf(targetUserId: string, actorId: string) {
  if (targetUserId === actorId) throw AppError.forbidden(SELF_ACCESS_MESSAGE, 'SELF_ACCESS_CHANGE');
}

const userSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  status: true,
  managerId: true,
  companyId: true,
  company: { select: { id: true, name: true, email: true } },
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

/**
 * Users are not scoped automatically (a SUPER_ADMIN belongs to no company), so every lookup here
 * adds this: inside a company only that company's users exist; at platform level, all of them.
 */
function companyScope(): Prisma.UserWhereInput {
  const companyId = currentCompanyId();
  return companyId ? { companyId } : {};
}

export async function listUsers(query: { page?: number; limit?: number; search?: string; role?: string; status?: UserStatus }) {
  const { skip, take, page, limit } = resolvePagination(query);
  const where: Prisma.UserWhereInput = {
    ...(query.search
      ? {
          OR: [
            { firstName: { contains: query.search, mode: 'insensitive' } },
            { lastName: { contains: query.search, mode: 'insensitive' } },
            { email: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
    ...(query.role ? { role: { name: query.role } } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...companyScope(),
  };

  const [data, total] = await Promise.all([
    prisma.user.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, select: userSelect }),
    prisma.user.count({ where }),
  ]);

  return { data, meta: buildMeta(total, page, limit) };
}

export async function getUserById(id: string) {
  const user = await prisma.user.findFirst({ where: { id, ...companyScope() }, select: userSelect });
  if (!user) throw AppError.notFound('User not found');
  return user;
}

export async function createUser(
  input: { firstName: string; lastName: string; email: string; phone?: string; password: string; roleName: string; managerId?: string | null },
  actorId: string,
) {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw AppError.conflict('A user with this email already exists', 'EMAIL_TAKEN');

  const role = await prisma.role.findUnique({ where: { name: input.roleName } });
  if (!role) throw AppError.badRequest('Invalid role', 'INVALID_ROLE');
  if (await roleGrantsWildcard(role.id)) await assertFullAccess(actorId);

  // New users join the company the request works in. Only a full-access account may exist
  // outside every company, so a non-full-access user needs a company.
  const companyId = currentCompanyId();
  if (!companyId && !(await roleGrantsWildcard(role.id))) {
    throw AppError.badRequest('Choose the company this user belongs to first', 'COMPANY_REQUIRED');
  }
  if (input.managerId) {
    const manager = await prisma.user.findFirst({ where: { id: input.managerId, ...companyScope() } });
    if (!manager) throw AppError.badRequest('Manager not found', 'INVALID_MANAGER');
  }

  const passwordHash = await hashPassword(input.password);
  const user = await prisma.user.create({
    data: {
      companyId,
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      phone: input.phone,
      passwordHash,
      roleId: role.id,
      managerId: input.managerId ?? null,
    },
    select: userSelect,
  });

  await writeAuditLog({ userId: actorId, action: 'USER_CREATED', entity: 'User', entityId: user.id, newValue: user });
  return user;
}

export async function updateUser(
  id: string,
  input: { password?: string; firstName?: string; lastName?: string; phone?: string; roleName?: string; status?: UserStatus; managerId?: string | null },
  actorId: string,
) {
  const existing = await prisma.user.findFirst({ where: { id, ...companyScope() }, include: { role: true } });
  if (!existing) throw AppError.notFound('User not found');

  if (input.password && id !== actorId && (await userHoldsWildcard(id)) && !(await userHoldsWildcard(actorId))) {
    throw AppError.forbidden('Only a full-access user can reset this password');
  }

  let roleId: string | undefined;
  if (input.roleName) {
    const role = await prisma.role.findUnique({ where: { name: input.roleName } });
    if (!role) throw AppError.badRequest('Invalid role', 'INVALID_ROLE');
    roleId = role.id;
  }

  // Self-lockout guard: a role change away from one that grants '*', or a status change away
  // from ACTIVE, on the last active holder of the wildcard permission is refused. Deliberately
  // not scoped to "the SUPER_ADMIN role" by name (as this used to be) - it protects whoever
  // actually has full access right now, built-in role or custom.
  const losingActiveStatus = input.status !== undefined && input.status !== 'ACTIVE' && existing.status === 'ACTIVE';
  const changingRole = roleId !== undefined && roleId !== existing.roleId;
  if (losingActiveStatus || changingRole) assertNotSelf(id, actorId);
  if ((losingActiveStatus || changingRole) && (await userHoldsWildcard(id))) {
    const remaining = await countOtherActiveWildcardHolders(id);
    if (remaining === 0) throw AppError.forbidden(LAST_ADMIN_MESSAGE, 'LAST_ADMIN_LOCKOUT');
    await assertFullAccess(actorId);
  }
  if (changingRole && (await roleGrantsWildcard(roleId!))) await assertFullAccess(actorId);

  if (input.managerId) {
    const manager = await prisma.user.findFirst({ where: { id: input.managerId, ...companyScope() } });
    if (!manager) throw AppError.badRequest('Manager not found', 'INVALID_MANAGER');
  }
  const user = await prisma.user.update({
    where: { id },
    data: {
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
      status: input.status,
      managerId: input.managerId,
      ...(input.password ? { passwordHash: await hashPassword(input.password) } : {}),
      ...(roleId ? { roleId } : {}),
    },
    select: userSelect,
  });

  await writeAuditLog({ userId: actorId, action: 'USER_UPDATED', entity: 'User', entityId: id, oldValue: existing, newValue: user });
  return user;
}

export async function deleteUser(id: string, actorId: string) {
  const existing = await prisma.user.findFirst({ where: { id, ...companyScope() }, include: { role: true } });
  if (!existing) throw AppError.notFound('User not found');
  if (id === actorId) {
    throw AppError.badRequest('You cannot delete your own account');
  }
  if (await userHoldsWildcard(id)) {
    const remaining = await countOtherActiveWildcardHolders(id);
    if (remaining === 0) throw AppError.forbidden(LAST_ADMIN_MESSAGE, 'LAST_ADMIN_LOCKOUT');
    await assertFullAccess(actorId);
  }

  await prisma.user.update({ where: { id }, data: { status: 'INACTIVE' } });
  await writeAuditLog({ userId: actorId, action: 'USER_DELETED', entity: 'User', entityId: id, oldValue: existing });
}

// ==========================================================================
// ACCESS: additional roles + direct permission GRANT/DENY overrides
// ==========================================================================

export async function getUserAccess(userId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, ...companyScope() }, select: { id: true, status: true, role: { select: { id: true, name: true } } } });
  if (!user) throw AppError.notFound('User not found');

  const [additionalRoles, overrides, access] = await Promise.all([
    prisma.userRole.findMany({ where: { userId }, include: { role: { select: { id: true, name: true, isSystem: true } } } }),
    prisma.userPermission.findMany({
      where: { userId },
      include: { permission: true, createdBy: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    resolveAccess(userId),
  ]);

  return {
    userId: user.id,
    status: user.status,
    primaryRole: user.role,
    additionalRoles,
    overrides,
    effectivePermissions: access.effective,
    rolePermissions: access.fromRoles,
  };
}

/**
 * Sets exactly which permissions ONE user has, in one atomic save, without touching their
 * role(s) - so nobody else on the same role is affected. `permissionKeys` is the full desired
 * set; it is turned into per-user overrides against what the roles already give:
 *   - wanted but not from the role -> GRANT (extra for this user only)
 *   - from the role but not wanted -> DENY  (removed for this user only)
 *   - matches the role               -> no override (follows the role, incl. future role edits)
 * The wildcard '*' is managed through roles, never here - an existing '*' override is kept as is.
 */
export async function replaceUserPermissions(userId: string, permissionKeys: string[], actorId: string, reason?: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, ...companyScope() } });
  if (!user) throw AppError.notFound('User not found');
  assertNotSelf(userId, actorId);
  if (await userHoldsWildcard(userId)) await assertFullAccess(actorId);

  const wanted = new Set(permissionKeys.filter((k) => k !== WILDCARD_PERMISSION));
  const permissions = await prisma.permission.findMany({ where: { key: { not: WILDCARD_PERMISSION } } });
  const permissionByKey = new Map(permissions.map((p) => [p.key, p]));
  const unknown = [...wanted].filter((k) => !permissionByKey.has(k));
  if (unknown.length > 0) throw AppError.badRequest(`Unknown permission(s): ${unknown.join(', ')}`, 'INVALID_PERMISSION_KEY');

  const access = await resolveAccess(userId);
  const fromRoles = new Set(access.fromRoles);

  const desired = new Map<string, PermissionEffect>();
  for (const key of wanted) if (!fromRoles.has(key)) desired.set(key, 'GRANT');
  for (const key of fromRoles) if (!wanted.has(key) && permissionByKey.has(key)) desired.set(key, 'DENY');

  const existing = await prisma.userPermission.findMany({ where: { userId }, include: { permission: true } });
  const before = existing.map((o) => `${o.effect} ${o.permission.key}`).sort();

  await prisma.$transaction(async (tx) => {
    for (const override of existing) {
      if (override.permission.key === WILDCARD_PERMISSION) continue;
      const effect = desired.get(override.permission.key);
      if (!effect) await tx.userPermission.delete({ where: { id: override.id } });
      else if (effect !== override.effect) await tx.userPermission.update({ where: { id: override.id }, data: { effect, reason, createdById: actorId } });
    }
    const existingKeys = new Set(existing.map((o) => o.permission.key));
    const toCreate = [...desired].filter(([key]) => !existingKeys.has(key));
    if (toCreate.length > 0) {
      await tx.userPermission.createMany({
        data: toCreate.map(([key, effect]) => ({ userId, permissionId: permissionByKey.get(key)!.id, effect, reason, createdById: actorId })),
      });
    }
  });

  const after = [...desired].map(([key, effect]) => `${effect} ${key}`).sort();
  await writeAuditLog({
    userId: actorId,
    action: 'USER_PERMISSIONS_REPLACED',
    entity: 'User',
    entityId: userId,
    oldValue: { overrides: before },
    newValue: { overrides: after, reason },
  });
  return getUserAccess(userId);
}

export async function assignRole(userId: string, roleId: string, actorId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, ...companyScope() } });
  if (!user) throw AppError.notFound('User not found');
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) throw AppError.notFound('Role not found');
  if (user.roleId === roleId) throw AppError.conflict("This is already the user's primary role", 'ALREADY_PRIMARY_ROLE');
  assertNotSelf(userId, actorId);
  if (await roleGrantsWildcard(roleId)) await assertFullAccess(actorId);

  const created = await prisma.userRole.upsert({
    where: { userId_roleId: { userId, roleId } },
    update: {},
    create: { userId, roleId },
    include: { role: true },
  });

  await writeAuditLog({
    userId: actorId,
    action: 'USER_ROLE_ASSIGNED',
    entity: 'User',
    entityId: userId,
    newValue: { roleId, roleName: role.name },
  });
  return created;
}

export async function removeRole(userId: string, roleId: string, actorId: string) {
  const existing = await prisma.userRole.findUnique({ where: { userId_roleId: { userId, roleId } }, include: { role: true } });
  if (!existing) throw AppError.notFound('This role is not assigned to the user as an additional role');
  assertNotSelf(userId, actorId);

  if (await roleGrantsWildcard(roleId)) {
    const remaining = await countOtherActiveWildcardHolders(userId);
    if (remaining === 0) throw AppError.forbidden(LAST_ADMIN_MESSAGE, 'LAST_ADMIN_LOCKOUT');
  }
  if (await userHoldsWildcard(userId)) await assertFullAccess(actorId);

  await prisma.userRole.delete({ where: { id: existing.id } });
  await writeAuditLog({
    userId: actorId,
    action: 'USER_ROLE_REMOVED',
    entity: 'User',
    entityId: userId,
    oldValue: { roleId, roleName: existing.role.name },
  });
}

export async function setPermissionOverride(
  userId: string,
  permissionId: string,
  effect: PermissionEffect,
  actorId: string,
  reason: string | undefined,
) {
  const user = await prisma.user.findFirst({ where: { id: userId, ...companyScope() } });
  if (!user) throw AppError.notFound('User not found');
  const permission = await prisma.permission.findUnique({ where: { id: permissionId } });
  if (!permission) throw AppError.notFound('Permission not found');
  assertNotSelf(userId, actorId);

  const existing = await prisma.userPermission.findUnique({ where: { userId_permissionId: { userId, permissionId } } });

  // Denying '*' directly on the last active wildcard holder is exactly as dangerous as
  // deactivating them or changing their role away from one that grants it.
  if (effect === 'DENY' && permission.key === WILDCARD_PERMISSION && (await userHoldsWildcard(userId))) {
    const remaining = await countOtherActiveWildcardHolders(userId);
    if (remaining === 0) throw AppError.forbidden(LAST_ADMIN_MESSAGE, 'LAST_ADMIN_LOCKOUT');
  }
  if (permission.key === WILDCARD_PERMISSION || (await userHoldsWildcard(userId))) await assertFullAccess(actorId);

  const updated = await prisma.userPermission.upsert({
    where: { userId_permissionId: { userId, permissionId } },
    update: { effect, reason, createdById: actorId },
    create: { userId, permissionId, effect, reason, createdById: actorId },
    include: { permission: true },
  });

  await writeAuditLog({
    userId: actorId,
    action: effect === 'GRANT' ? 'USER_PERMISSION_GRANTED' : 'USER_PERMISSION_DENIED',
    entity: 'User',
    entityId: userId,
    oldValue: existing ? { permissionKey: permission.key, effect: existing.effect } : null,
    newValue: { permissionKey: permission.key, effect, reason },
  });
  return updated;
}

export async function revokePermissionOverride(userId: string, permissionId: string, actorId: string) {
  const existing = await prisma.userPermission.findUnique({ where: { userId_permissionId: { userId, permissionId } }, include: { permission: true } });
  if (!existing) throw AppError.notFound('No override found for this user/permission');
  assertNotSelf(userId, actorId);

  // Revoking a DENY only ever increases access, never a lockout risk. Revoking a GRANT of '*'
  // could remove someone's only source of full access, same guard as everywhere else.
  if (existing.effect === 'GRANT' && existing.permission.key === WILDCARD_PERMISSION) {
    const remaining = await countOtherActiveWildcardHolders(userId);
    if (remaining === 0) throw AppError.forbidden(LAST_ADMIN_MESSAGE, 'LAST_ADMIN_LOCKOUT');
  }
  if (existing.permission.key === WILDCARD_PERMISSION || (await userHoldsWildcard(userId))) await assertFullAccess(actorId);

  await prisma.userPermission.delete({ where: { id: existing.id } });
  await writeAuditLog({
    userId: actorId,
    action: 'USER_PERMISSION_REVOKED',
    entity: 'User',
    entityId: userId,
    oldValue: { permissionKey: existing.permission.key, effect: existing.effect },
  });
}
