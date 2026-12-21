import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { writeAuditLog } from './auditLog.service';
import { assertFullAccess, countActiveWildcardHoldersExcludingRole, userHoldsWildcard } from './authorization.service';
import { WILDCARD_PERMISSION } from '../constants/roles';

export async function listRoles() {
  return prisma.role.findMany({
    include: { permissions: { include: { permission: true } }, _count: { select: { users: true, additionalUsers: true } } },
    orderBy: { name: 'asc' },
  });
}

export async function listPermissions() {
  return prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { action: 'asc' }] });
}

export async function createRole(input: { name: string; description?: string }, actorId: string) {
  const existing = await prisma.role.findUnique({ where: { name: input.name } });
  if (existing) throw AppError.conflict('A role with this name already exists', 'ROLE_NAME_TAKEN');

  const role = await prisma.role.create({ data: { name: input.name, description: input.description, isSystem: false } });
  await writeAuditLog({ userId: actorId, action: 'ROLE_CREATED', entity: 'Role', entityId: role.id, newValue: role });
  return role;
}

export async function updateRole(id: string, input: { name?: string; description?: string }, actorId: string) {
  const existing = await prisma.role.findUnique({ where: { id } });
  if (!existing) throw AppError.notFound('Role not found');
  // The 4 built-in roles are looked up by exact name elsewhere (auth.service.ts register() ->
  // 'RETAIL_USER', seed.ts) - renaming one would silently break those, so only description edits
  // are allowed on them.
  if (existing.isSystem && input.name && input.name !== existing.name) {
    throw AppError.forbidden('Built-in roles cannot be renamed', 'SYSTEM_ROLE_PROTECTED');
  }

  if (input.name && input.name !== existing.name) {
    const nameTaken = await prisma.role.findUnique({ where: { name: input.name } });
    if (nameTaken) throw AppError.conflict('A role with this name already exists', 'ROLE_NAME_TAKEN');
  }

  const role = await prisma.role.update({ where: { id }, data: { name: input.name, description: input.description } });
  await writeAuditLog({ userId: actorId, action: 'ROLE_UPDATED', entity: 'Role', entityId: id, oldValue: existing, newValue: role });
  return role;
}

export async function deleteRole(id: string, actorId: string) {
  const existing = await prisma.role.findUnique({
    where: { id },
    include: { _count: { select: { users: true, additionalUsers: true } } },
  });
  if (!existing) throw AppError.notFound('Role not found');
  if (existing.isSystem) throw AppError.forbidden('Built-in roles cannot be deleted', 'SYSTEM_ROLE_PROTECTED');
  if (existing._count.users > 0 || existing._count.additionalUsers > 0) {
    throw AppError.conflict('This role is still assigned to one or more users - reassign them first', 'ROLE_IN_USE');
  }

  await prisma.role.delete({ where: { id } });
  await writeAuditLog({ userId: actorId, action: 'ROLE_DELETED', entity: 'Role', entityId: id, oldValue: existing });
}

/** Replaces a role's full permission set in one call - the "assign permissions to a role" admin action. */
export async function setRolePermissions(id: string, permissionKeys: string[], actorId: string) {
  const role = await prisma.role.findUnique({ where: { id }, include: { permissions: { include: { permission: true } } } });
  if (!role) throw AppError.notFound('Role not found');

  const permissions = await prisma.permission.findMany({ where: { key: { in: permissionKeys } } });
  if (permissions.length !== new Set(permissionKeys).size) {
    throw AppError.badRequest('One or more permission keys are invalid', 'INVALID_PERMISSION_KEY');
  }

  // The built-in SUPER_ADMIN role is the system's permanent safety net: it always keeps full
  // access, so a mis-click in the permission editor can never take it away (even when other
  // full-access holders exist and the last-admin guard below would otherwise allow it).
  if (role.isSystem && role.name === 'SUPER_ADMIN' && !permissionKeys.includes(WILDCARD_PERMISSION)) {
    throw AppError.forbidden('The SUPER_ADMIN role always has full access - its permissions cannot be reduced.', 'SUPER_ADMIN_ROLE_LOCKED');
  }

  const before = role.permissions.map((rp) => rp.permission.key).sort();
  const willGrantWildcard = permissionKeys.includes('*');
  const currentlyGrantsWildcard = before.includes('*');

  // Removing '*' from a role that grants it can strip full access from every user who holds it
  // only through this role - refuse if that would leave nobody with full access. Conservative
  // (doesn't check whether those specific users have another source of '*'), same tradeoff as
  // every other lockout guard in this file.
  if (currentlyGrantsWildcard && !willGrantWildcard) {
    const remaining = await countActiveWildcardHoldersExcludingRole(id);
    if (remaining === 0) {
      throw AppError.forbidden(
        'This would leave the system with no active user holding full access. Grant another user or role full access first.',
        'LAST_ADMIN_LOCKOUT',
      );
    }
  }

  // Escalation guards: adding or removing '*' is for full-access users only, and nobody without
  // full access may edit a role they hold themselves (that would let them grant themselves more).
  if (willGrantWildcard !== currentlyGrantsWildcard) await assertFullAccess(actorId);
  if (!(await userHoldsWildcard(actorId))) {
    const holdsRole = await prisma.user.count({
      where: { id: actorId, OR: [{ roleId: id }, { additionalRoles: { some: { roleId: id } } }] },
    });
    if (holdsRole) throw AppError.forbidden('You cannot change the permissions of a role you hold - ask another administrator.', 'SELF_ACCESS_CHANGE');
  }

  await prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId: id } });
    await tx.rolePermission.createMany({ data: permissions.map((p) => ({ roleId: id, permissionId: p.id })) });
    // From this point on, seed.ts's default sync never touches this role again - see its comment.
    await tx.role.update({ where: { id }, data: { permissionsCustomized: true } });
  });

  const after = permissions.map((p) => p.key).sort();
  await writeAuditLog({
    userId: actorId,
    action: 'ROLE_PERMISSIONS_UPDATED',
    entity: 'Role',
    entityId: id,
    oldValue: { permissions: before },
    newValue: { permissions: after },
  });

  return prisma.role.findUnique({ where: { id }, include: { permissions: { include: { permission: true } } } });
}
