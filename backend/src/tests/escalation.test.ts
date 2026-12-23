import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, createTestUser, uniqueSuffix } from './helpers';
import { createRole, setRolePermissions } from '../services/role.service';
import { assignRole, createUser, deleteUser, setPermissionOverride, updateUser } from '../services/user.service';
import { WILDCARD_PERMISSION } from '../constants/roles';
import { runWithTenant, testFallbackCompany } from '../config/tenant';

// Someone trusted with user/role management but NOT full access must not be able to reach full
// access - neither for themselves nor for anyone else - nor touch an account that already has it.
describe('privilege escalation guards', () => {
  let superAdminId: string;
  let delegateId: string;
  let staffId: string;
  let delegateRoleId: string;
  let otherRoleId: string;
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    superAdminId = (await createTestUser('SUPER_ADMIN', 'esc-admin')).id;
    staffId = (await createTestUser('STAFF', 'esc-staff')).id;
    delegateId = (await createTestUser('STAFF', 'esc-delegate')).id;
    delegateRoleId = (await createRole({ name: `User admin ${uniqueSuffix()}`, description: 'test' }, superAdminId)).id;
    otherRoleId = (await createRole({ name: `Other ${uniqueSuffix()}`, description: 'test' }, superAdminId)).id;
    await setRolePermissions(delegateRoleId, ['users.create', 'users.update', 'users.delete', 'roles.assign', 'roles.update', 'permissions.assign'], superAdminId);
    await assignRole(delegateId, delegateRoleId, superAdminId);
  });

  afterAll(async () => {
    const userIds = [superAdminId, delegateId, staffId, ...createdUserIds];
    await prisma.userPermission.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.rolePermission.deleteMany({ where: { roleId: { in: [delegateRoleId, otherRoleId] } } });
    await prisma.role.deleteMany({ where: { id: { in: [delegateRoleId, otherRoleId] } } });
    await prisma.$disconnect();
  });

  const newUser = (roleName: string) => ({
    firstName: 'Esc', lastName: 'Test', email: `esc-new-${uniqueSuffix()}@example.com`, password: 'Password@123', roleName,
  });

  it('a delegate cannot create a SUPER_ADMIN', async () => {
    await expect(createUser(newUser('SUPER_ADMIN'), delegateId)).rejects.toMatchObject({ code: 'FULL_ACCESS_REQUIRED' });
  });

  it('a delegate can still create an ordinary user', async () => {
    // Ordinary users always belong to a company - inside one, as a manager's request would be.
    const user = await runWithTenant({ companyId: testFallbackCompany() }, () => createUser(newUser('STAFF'), delegateId));
    createdUserIds.push(user.id);
    expect(user.email).toContain('esc-new-');
    expect(user.companyId).toBe(testFallbackCompany());
  });

  it('a delegate cannot promote someone to SUPER_ADMIN, by primary or additional role', async () => {
    await expect(updateUser(staffId, { roleName: 'SUPER_ADMIN' }, delegateId)).rejects.toMatchObject({ code: 'FULL_ACCESS_REQUIRED' });
    const superRole = await prisma.role.findUniqueOrThrow({ where: { name: 'SUPER_ADMIN' } });
    await expect(assignRole(staffId, superRole.id, delegateId)).rejects.toMatchObject({ code: 'FULL_ACCESS_REQUIRED' });
  });

  it('a delegate cannot grant the wildcard directly or add it to a role', async () => {
    const wildcard = await prisma.permission.findUniqueOrThrow({ where: { key: WILDCARD_PERMISSION } });
    await expect(setPermissionOverride(staffId, wildcard.id, 'GRANT', delegateId, undefined)).rejects.toMatchObject({ code: 'FULL_ACCESS_REQUIRED' });
    await expect(setRolePermissions(otherRoleId, [WILDCARD_PERMISSION], delegateId)).rejects.toMatchObject({ code: 'FULL_ACCESS_REQUIRED' });
  });

  it('a delegate cannot widen a role they hold themselves', async () => {
    await expect(
      setRolePermissions(delegateRoleId, ['users.create', 'users.update', 'users.delete', 'roles.assign', 'roles.update', 'permissions.assign', 'reports.read'], delegateId),
    ).rejects.toMatchObject({ code: 'SELF_ACCESS_CHANGE' });
  });

  it('a delegate cannot deactivate, demote or delete a full-access user', async () => {
    await expect(updateUser(superAdminId, { status: 'INACTIVE' }, delegateId)).rejects.toMatchObject({ code: 'FULL_ACCESS_REQUIRED' });
    await expect(updateUser(superAdminId, { roleName: 'STAFF' }, delegateId)).rejects.toMatchObject({ code: 'FULL_ACCESS_REQUIRED' });
    await expect(deleteUser(superAdminId, delegateId)).rejects.toMatchObject({ code: 'FULL_ACCESS_REQUIRED' });
  });

  it('a full-access user can still create another SUPER_ADMIN', async () => {
    const user = await createUser(newUser('SUPER_ADMIN'), superAdminId);
    createdUserIds.push(user.id);
    expect(user.email).toContain('esc-new-');
  });
});
