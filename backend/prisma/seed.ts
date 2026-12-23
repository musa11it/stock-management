import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../src/constants/permissions';
import { BUILT_IN_ROLES, WILDCARD_PERMISSION } from '../src/constants/roles';
import { DEFAULT_UNITS, DEFAULT_WAREHOUSE_NAME } from '../src/constants/companyDefaults';

const prisma = new PrismaClient();

// On a hosted deployment an account is only ever created with a password you chose.
const hosted = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;

const ACCOUNTS = [
  { role: 'SUPER_ADMIN', first: 'System', last: 'Administrator', env: 'SUPER_ADMIN', email: 'admin@example.com', password: 'Admin@12345' },
  { role: 'MANAGER', first: 'Stock', last: 'Manager', env: 'MANAGER', email: 'manager@example.com', password: 'Manager@12345' },
  { role: 'STAFF', first: 'Sales', last: 'Staff', env: 'STAFF', email: 'staff@example.com', password: 'Staff@12345' },
] as const;


let demoCompany: string | undefined;
async function demoCompanyId(): Promise<string> {
  if (demoCompany) return demoCompany;
  const email = 'demo-company@example.com';
  const company = (await prisma.company.findUnique({ where: { email } })) ?? (await prisma.company.create({ data: { name: 'Demo Company', email } }));
  await prisma.unit.createMany({ data: DEFAULT_UNITS.map(([name, abbreviation]) => ({ companyId: company.id, name, abbreviation })), skipDuplicates: true });
  if (!(await prisma.warehouse.findFirst({ where: { companyId: company.id } }))) {
    await prisma.warehouse.create({ data: { companyId: company.id, name: DEFAULT_WAREHOUSE_NAME } });
  }
  demoCompany = company.id;
  return company.id;
}

async function main() {
  console.log('Seeding roles & permissions...');
  const roles = await Promise.all(
    BUILT_IN_ROLES.map((name) =>
      prisma.role.upsert({ where: { name }, update: {}, create: { name, description: `${name.replace('_', ' ')} role`, isSystem: true } }),
    ),
  );
  const roleByName = new Map(roles.map((r) => [r.name, r]));

  await prisma.permission.createMany({
    data: [
      ...PERMISSIONS.map((key) => {
        const [module, action] = key.split('.');
        return { key, module, action, description: `${action} ${module}` };
      }),
      // The real wildcard row - see authorization.service.ts resolveAccess().
      { key: WILDCARD_PERMISSION, module: 'system', action: '*', description: 'Full, unrestricted access to every permission' },
    ],
    skipDuplicates: true,
  });
  const permissionByKey = new Map((await prisma.permission.findMany()).map((p) => [p.key, p.id]));

  // Roles an admin never edited follow the code defaults; an edited role is never touched again.
  const defaults: Record<string, readonly string[]> = { ...ROLE_PERMISSIONS, SUPER_ADMIN: [WILDCARD_PERMISSION] };
  for (const [roleName, keys] of Object.entries(defaults)) {
    const role = roleByName.get(roleName)!;
    if (role.permissionsCustomized) continue;
    await prisma.rolePermission.createMany({
      data: keys.flatMap((key) => (permissionByKey.has(key) ? [{ roleId: role.id, permissionId: permissionByKey.get(key)! }] : [])),
      skipDuplicates: true,
    });
  }

  // Units and the main store belong to a company now: each company gets its own when it is
  // created (company.service.ts createCompany).

  console.log('Seeding accounts...');
  const created: string[] = [];
  let managerId: string | undefined;
  for (const account of ACCOUNTS) {
    const email = process.env[`SEED_${account.env}_EMAIL`] ?? account.email;
    const password = process.env[`SEED_${account.env}_PASSWORD`] ?? (hosted ? undefined : account.password);
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user && password) {
      // A SUPER_ADMIN belongs to no company; seeded MANAGER/STAFF accounts (local development)
      // join a local demo company.
      const companyId = account.role === 'SUPER_ADMIN' ? null : await demoCompanyId();
      user = await prisma.user.create({
        data: {
          companyId,
          firstName: account.first,
          lastName: account.last,
          email,
          passwordHash: await bcrypt.hash(password, 12),
          roleId: roleByName.get(account.role)!.id,
          managerId: account.role === 'STAFF' ? managerId : undefined,
          status: 'ACTIVE',
        },
      });
      created.push(`  ${account.role.padEnd(12)} ${email}${hosted ? '' : ` / ${password}`}`);
    }
    if (account.role === 'MANAGER') managerId = user?.id;
  }
  if (created.length) console.log(`Accounts created:\n${created.join('\n')}`);

  if (process.env.SEED_DEMO === 'true') console.log('SEED_DEMO is no longer supported: demo data has to belong to a company.');
  console.log('Seed complete.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
