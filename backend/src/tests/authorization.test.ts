import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, createTestUser, uniqueSuffix } from './helpers';
import { resolveAccess } from '../services/authorization.service';
import { createRole, updateRole, deleteRole, setRolePermissions } from '../services/role.service';
import { assignRole, removeRole, setPermissionOverride, revokePermissionOverride, updateUser, deleteUser, replaceUserPermissions } from '../services/user.service';
import { WILDCARD_PERMISSION } from '../constants/roles';

async function permissionId(key: string): Promise<string> {
  const permission = await prisma.permission.findUniqueOrThrow({ where: { key } });
  return permission.id;
}

describe('authorization.service.resolveAccess - evaluation order', () => {
  let staffId: string;
  // Access changes are made BY someone else - user.service refuses any change to your own access.
  let actorId: string;
  let roleId: string;

  beforeAll(async () => {
    staffId = (await createTestUser('STAFF')).id;
    actorId = (await createTestUser('STAFF')).id;
  });

  afterAll(async () => {
    await prisma.userPermission.deleteMany({ where: { userId: staffId } });
    await prisma.userRole.deleteMany({ where: { userId: staffId } });
    if (roleId) {
      await prisma.rolePermission.deleteMany({ where: { roleId } });
      await prisma.role.deleteMany({ where: { id: roleId } });
    }
    await prisma.user.deleteMany({ where: { id: { in: [staffId, actorId] } } });
    await prisma.$disconnect();
  });

  it('a plain STAFF user has exactly their role\'s permissions and nothing they weren\'t granted', async () => {
    const access = await resolveAccess(staffId);
    expect(access.permissions.has('products.read')).toBe(true); // STAFF has this
    expect(access.permissions.has('purchases.read')).toBe(false); // STAFF does not
    expect(access.hasWildcard).toBe(false);
  });

  it('an additional role (multi-role) adds its permissions on top of the primary role', async () => {
    const custom = await createRole({ name: `Cashier ${uniqueSuffix()}`, description: 'test' }, staffId);
    roleId = custom.id;
    await setRolePermissions(custom.id, ['purchases.read'], staffId);
    await assignRole(staffId, custom.id, actorId);

    const access = await resolveAccess(staffId);
    expect(access.permissions.has('purchases.read')).toBe(true); // from the additional role now
    expect(access.permissions.has('products.read')).toBe(true); // primary role's permissions still present
    expect(access.roleNames).toContain('STAFF');
    expect(access.roleNames).toContain(custom.name);

    const effective = access.effective.find((e) => e.key === 'purchases.read');
    expect(effective?.source).toBe('role');
    expect(effective?.viaRoles).toContain(custom.name);
  });

  it('removing the additional role removes the permission it alone granted', async () => {
    await removeRole(staffId, roleId, actorId);
    const access = await resolveAccess(staffId);
    expect(access.permissions.has('purchases.read')).toBe(false);
  });

  it('a direct GRANT adds a permission beyond every role the user holds', async () => {
    const pid = await permissionId('warehouses.delete'); // STAFF has warehouses.read but not .delete
    await setPermissionOverride(staffId, pid, 'GRANT', actorId, 'test grant');

    const access = await resolveAccess(staffId);
    expect(access.permissions.has('warehouses.delete')).toBe(true);
    const effective = access.effective.find((e) => e.key === 'warehouses.delete');
    expect(effective?.source).toBe('direct');

    await revokePermissionOverride(staffId, pid, actorId);
    expect((await resolveAccess(staffId)).permissions.has('warehouses.delete')).toBe(false);
  });

  it('a direct DENY overrides a permission the role would otherwise grant', async () => {
    expect((await resolveAccess(staffId)).permissions.has('products.read')).toBe(true);

    const pid = await permissionId('products.read');
    await setPermissionOverride(staffId, pid, 'DENY', actorId, 'test deny');

    const access = await resolveAccess(staffId);
    expect(access.permissions.has('products.read')).toBe(false);
    expect(access.permissions.has('categories.read')).toBe(true); // untouched, still granted by role

    await revokePermissionOverride(staffId, pid, actorId);
    expect((await resolveAccess(staffId)).permissions.has('products.read')).toBe(true);
  });

  it('a direct DENY overrides even a wildcard-granting role (the critical case)', async () => {
    // Handing out full access, and changing a full-access user, needs a full-access actor.
    const fullAccessActorId = (await createTestUser('SUPER_ADMIN')).id;
    const custom = await createRole({ name: `Temp Super ${uniqueSuffix()}`, description: 'test' }, staffId);
    await setRolePermissions(custom.id, [WILDCARD_PERMISSION], fullAccessActorId);
    await assignRole(staffId, custom.id, fullAccessActorId);

    let access = await resolveAccess(staffId);
    expect(access.hasWildcard).toBe(true);
    expect(access.permissions.has('settings.manage')).toBe(true); // wildcard grants everything...

    const pid = await permissionId('settings.manage');
    await setPermissionOverride(staffId, pid, 'DENY', fullAccessActorId, 'even wildcard holders can be denied one thing');

    access = await resolveAccess(staffId);
    expect(access.permissions.has('settings.manage')).toBe(false); // ...except this one, explicitly denied
    expect(access.permissions.has('products.read')).toBe(true); // everything else from the wildcard is untouched

    await revokePermissionOverride(staffId, pid, fullAccessActorId);
    await removeRole(staffId, custom.id, fullAccessActorId);
    await prisma.rolePermission.deleteMany({ where: { roleId: custom.id } });
    await prisma.role.delete({ where: { id: custom.id } });
    await prisma.auditLog.deleteMany({ where: { userId: fullAccessActorId } });
    await prisma.user.delete({ where: { id: fullAccessActorId } });
  });

  it('no role and no override means default deny', async () => {
    const access = await resolveAccess(staffId);
    expect(access.permissions.has('settings.manage')).toBe(false);
    expect(access.permissions.has('audit_logs.read')).toBe(false);
  });

  it('a deactivated user resolves to zero permissions regardless of their role', async () => {
    await prisma.user.update({ where: { id: staffId }, data: { status: 'SUSPENDED' } });
    const access = await resolveAccess(staffId);
    expect(access.status).toBe('SUSPENDED');
    expect(access.permissions.size).toBe(0);
    await prisma.user.update({ where: { id: staffId }, data: { status: 'ACTIVE' } });
  });
});

/** Every currently-ACTIVE user (besides `excludeIds`) who resolves to holding the wildcard permission, by role or direct grant. Mirrors authorization.service.ts's own logic - needed here (unlike that module) as an actual id list, to temporarily suspend them so a test's "last admin" scenario is real instead of silently defeated by e.g. the seeded SUPER_ADMIN account also being active. */
async function findOtherActiveWildcardHolderIds(excludeIds: string[]): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { status: 'ACTIVE', id: { notIn: excludeIds } },
    include: {
      role: { include: { permissions: { include: { permission: true } } } },
      additionalRoles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
      permissionOverrides: { include: { permission: true } },
    },
  });
  const result: string[] = [];
  for (const u of users) {
    const roles = [u.role, ...u.additionalRoles.map((ur) => ur.role)];
    const denied = u.permissionOverrides.some((o) => o.effect === 'DENY' && o.permission.key === WILDCARD_PERMISSION);
    if (denied) continue;
    const grantedViaRole = roles.some((r) => r.permissions.some((rp) => rp.permission.key === WILDCARD_PERMISSION));
    const grantedDirect = u.permissionOverrides.some((o) => o.effect === 'GRANT' && o.permission.key === WILDCARD_PERMISSION);
    if (grantedViaRole || grantedDirect) result.push(u.id);
  }
  return result;
}

describe('self-lockout guard: the last active wildcard holder is protected', () => {
  let onlyAdminId: string;
  let secondAdminId: string;
  let staffId: string;
  let wildcardRoleId: string;
  let suspendedElsewhereIds: string[] = [];

  beforeAll(async () => {
    const role = await prisma.role.create({ data: { name: `Isolated Admin ${uniqueSuffix()}`, isSystem: false } });
    wildcardRoleId = role.id;
    const wildcard = await prisma.permission.findUniqueOrThrow({ where: { key: WILDCARD_PERMISSION } });
    await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: wildcard.id } });

    const admin = await createTestUser('STAFF');
    await prisma.user.update({ where: { id: admin.id }, data: { roleId: role.id } });
    onlyAdminId = admin.id;

    staffId = (await createTestUser('STAFF')).id;

    // The seeded SUPER_ADMIN account (and anyone else already holding '*') would otherwise make
    // `onlyAdminId` NOT actually be the last active holder, defeating every assertion below
    // without erroring - temporarily suspend them, and restore in afterAll.
    suspendedElsewhereIds = await findOtherActiveWildcardHolderIds([onlyAdminId, staffId]);
    if (suspendedElsewhereIds.length > 0) {
      await prisma.user.updateMany({ where: { id: { in: suspendedElsewhereIds } }, data: { status: 'SUSPENDED' } });
    }
  });

  afterAll(async () => {
    if (suspendedElsewhereIds.length > 0) {
      await prisma.user.updateMany({ where: { id: { in: suspendedElsewhereIds } }, data: { status: 'ACTIVE' } });
    }
    await prisma.userPermission.deleteMany({ where: { userId: { in: [onlyAdminId, secondAdminId, staffId].filter(Boolean) } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: [onlyAdminId, secondAdminId, staffId].filter(Boolean) } } });
    // Users referencing wildcardRoleId as their primary role must go before the role itself -
    // User.roleId is a required, RESTRICT-on-delete FK.
    await prisma.user.deleteMany({ where: { id: { in: [onlyAdminId, secondAdminId, staffId].filter(Boolean) } } });
    await prisma.rolePermission.deleteMany({ where: { roleId: wildcardRoleId } });
    await prisma.role.deleteMany({ where: { id: wildcardRoleId } });
    await prisma.$disconnect();
  });

  it('refuses to deactivate the last active wildcard holder', async () => {
    await expect(updateUser(onlyAdminId, { status: 'INACTIVE' }, staffId)).rejects.toThrow(/no active user holding full access/i);
  });

  it('refuses to change their role away from the wildcard-granting one', async () => {
    const staffRole = await prisma.role.findUniqueOrThrow({ where: { name: 'STAFF' } });
    void staffRole;
    await expect(updateUser(onlyAdminId, { roleName: 'STAFF' }, staffId)).rejects.toThrow(/no active user holding full access/i);
  });

  it('refuses to DENY the wildcard permission directly on them', async () => {
    const pid = await permissionId(WILDCARD_PERMISSION);
    await expect(setPermissionOverride(onlyAdminId, pid, 'DENY', staffId, 'test')).rejects.toThrow(/no active user holding full access/i);
  });

  it('refuses to strip the wildcard from the role itself while it is the only source of full access', async () => {
    await expect(setRolePermissions(wildcardRoleId, [], staffId)).rejects.toThrow(/no active user holding full access/i);
  });

  it('once a second active wildcard holder exists, all of the above are allowed', async () => {
    const second = await createTestUser('STAFF');
    secondAdminId = second.id;
    await prisma.user.update({ where: { id: secondAdminId }, data: { roleId: wildcardRoleId } });

    // Changing a full-access account needs a full-access actor - the second holder.
    const updated = await updateUser(onlyAdminId, { status: 'INACTIVE' }, secondAdminId);
    expect(updated.status).toBe('INACTIVE');
    // restore for cleanup symmetry / in case afterAll relies on it existing
    await prisma.user.update({ where: { id: onlyAdminId }, data: { status: 'ACTIVE' } });
  });
});

describe('role CRUD guards system roles', () => {
  it('a built-in role cannot be renamed or deleted', async () => {
    const actor = await createTestUser('STAFF');
    const staffRole = await prisma.role.findUniqueOrThrow({ where: { name: 'STAFF' } });
    await expect(updateRole(staffRole.id, { name: 'Renamed Staff' }, actor.id)).rejects.toThrow(/cannot be renamed/i);
    await expect(deleteRole(staffRole.id, actor.id)).rejects.toThrow(/cannot be deleted/i);
    await prisma.user.deleteMany({ where: { id: actor.id } });
  });

  it('a custom role cannot be deleted while still assigned to a user', async () => {
    const staff = await createTestUser('STAFF');
    const actor = await createTestUser('STAFF');
    const role = await createRole({ name: `Deletable ${uniqueSuffix()}` }, actor.id);
    await assignRole(staff.id, role.id, actor.id);

    await expect(deleteRole(role.id, actor.id)).rejects.toThrow(/still assigned/i);

    await removeRole(staff.id, role.id, actor.id);
    await deleteRole(role.id, actor.id); // now succeeds
    await prisma.user.deleteMany({ where: { id: { in: [staff.id, actor.id] } } });
  });
});

describe('full access cannot be removed by mistake', () => {
  let adminId: string;
  let otherAdminId: string;

  beforeAll(async () => {
    adminId = (await createTestUser('SUPER_ADMIN')).id;
    otherAdminId = (await createTestUser('SUPER_ADMIN')).id;
  });

  afterAll(async () => {
    await prisma.userPermission.deleteMany({ where: { userId: { in: [adminId, otherAdminId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [adminId, otherAdminId] } } });
    await prisma.$disconnect();
  });

  it('the built-in SUPER_ADMIN role can never lose the wildcard, even with other full-access holders around', async () => {
    const superAdminRole = await prisma.role.findUniqueOrThrow({ where: { name: 'SUPER_ADMIN' } });
    await expect(setRolePermissions(superAdminRole.id, ['products.read'], adminId)).rejects.toThrow(/cannot be reduced/i);
    await expect(setRolePermissions(superAdminRole.id, [], adminId)).rejects.toThrow(/cannot be reduced/i);
  });

  it('nobody can change their own role, status or permission overrides', async () => {
    const pid = await permissionId('products.delete');
    await expect(updateUser(adminId, { roleName: 'STAFF' }, adminId)).rejects.toThrow(/your own/i);
    await expect(updateUser(adminId, { status: 'INACTIVE' }, adminId)).rejects.toThrow(/your own/i);
    await expect(setPermissionOverride(adminId, pid, 'DENY', adminId, 'oops')).rejects.toThrow(/your own/i);
    // Editing your own name is still fine.
    const updated = await updateUser(adminId, { firstName: 'Renamed' }, adminId);
    expect(updated.firstName).toBe('Renamed');
  });

  it('another admin can still change them', async () => {
    const pid = await permissionId('products.delete');
    await setPermissionOverride(adminId, pid, 'DENY', otherAdminId, 'allowed');
    expect((await resolveAccess(adminId)).permissions.has('products.delete')).toBe(false);
    await revokePermissionOverride(adminId, pid, otherAdminId);
  });
});

describe('per-user permissions without touching the role', () => {
  let aliceId: string;
  let bobId: string;
  let adminId: string;

  beforeAll(async () => {
    aliceId = (await createTestUser('STAFF')).id;
    bobId = (await createTestUser('STAFF')).id;
    adminId = (await createTestUser('SUPER_ADMIN')).id;
  });

  afterAll(async () => {
    await prisma.userPermission.deleteMany({ where: { userId: { in: [aliceId, bobId, adminId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [aliceId, bobId, adminId] } } });
    await prisma.$disconnect();
  });

  it('removes a role permission and adds an extra one for one user only', async () => {
    const staffRole = await prisma.role.findUniqueOrThrow({ where: { name: 'STAFF' }, include: { permissions: { include: { permission: true } } } });
    const roleBefore = staffRole.permissions.map((rp) => rp.permission.key).sort();

    const current = await resolveAccess(aliceId);
    const wanted = current.fromRoles.filter((k) => k !== 'products.read').concat('purchases.read');
    const result = await replaceUserPermissions(aliceId, wanted, adminId, 'store keeper duties');

    expect(result.overrides.map((o) => `${o.effect} ${o.permission.key}`).sort()).toEqual(['DENY products.read', 'GRANT purchases.read']);
    const alice = await resolveAccess(aliceId);
    expect(alice.permissions.has('products.read')).toBe(false);
    expect(alice.permissions.has('purchases.read')).toBe(true);

    // Same role, untouched.
    const bob = await resolveAccess(bobId);
    expect(bob.permissions.has('products.read')).toBe(true);
    expect(bob.permissions.has('purchases.read')).toBe(false);
    const roleAfter = await prisma.role.findUniqueOrThrow({ where: { name: 'STAFF' }, include: { permissions: { include: { permission: true } } } });
    expect(roleAfter.permissions.map((rp) => rp.permission.key).sort()).toEqual(roleBefore);
  });

  it('saving exactly the role defaults clears that user back to plain role access', async () => {
    const { fromRoles } = await resolveAccess(aliceId);
    const result = await replaceUserPermissions(aliceId, fromRoles, adminId);
    expect(result.overrides).toHaveLength(0);
    expect((await resolveAccess(aliceId)).permissions.has('products.read')).toBe(true);
  });

  it('can take a permission away from a full-access admin individually', async () => {
    const otherAdmin = await createTestUser('SUPER_ADMIN');
    const { fromRoles } = await resolveAccess(otherAdmin.id);
    await replaceUserPermissions(otherAdmin.id, fromRoles.filter((k) => k !== 'users.delete'), adminId);
    const access = await resolveAccess(otherAdmin.id);
    expect(access.permissions.has('users.delete')).toBe(false);
    expect(access.permissions.has('products.read')).toBe(true);
    await prisma.userPermission.deleteMany({ where: { userId: otherAdmin.id } });
    await prisma.user.delete({ where: { id: otherAdmin.id } });
  });

  it('nobody can edit their own permissions this way', async () => {
    await expect(replaceUserPermissions(adminId, [], adminId)).rejects.toThrow(/your own/i);
  });
});
