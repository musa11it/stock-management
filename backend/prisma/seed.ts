import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../src/constants/permissions';
import { BUILT_IN_ROLES, WILDCARD_PERMISSION } from '../src/constants/roles';
import { seedDemoData } from './demo';

const prisma = new PrismaClient();

// On a hosted deployment an account is only ever created with a password you chose.
const hosted = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;

const ACCOUNTS = [
  { role: 'SUPER_ADMIN', first: 'System', last: 'Administrator', env: 'SUPER_ADMIN', email: 'admin@example.com', password: 'Admin@12345' },
  { role: 'MANAGER', first: 'Stock', last: 'Manager', env: 'MANAGER', email: 'manager@example.com', password: 'Manager@12345' },
  { role: 'STAFF', first: 'Sales', last: 'Staff', env: 'STAFF', email: 'staff@example.com', password: 'Staff@12345' },
] as const;

const UNITS = [
  ['Piece', 'PC'], ['Meter', 'M'], ['Box', 'BOX'], ['Pack', 'PACK'], ['Roll', 'ROLL'], ['Set', 'SET'], ['Pair', 'PAIR'],
  ['Bundle', 'BDL'], ['Carton', 'CTN'], ['Bag', 'BAG'], ['Sheet', 'SHT'], ['Kilogram', 'KG'], ['Litre', 'L'],
];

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

  console.log('Seeding units and main store...');
  for (const [name, abbreviation] of UNITS) {
    const exists = await prisma.unit.findFirst({ where: { OR: [{ name }, { abbreviation }] } });
    if (!exists) await prisma.unit.create({ data: { name, abbreviation } });
  }
  if ((await prisma.warehouse.count()) === 0) await prisma.warehouse.create({ data: { name: 'Main Store' } });

  console.log('Seeding accounts...');
  const created: string[] = [];
  let managerId: string | undefined;
  for (const account of ACCOUNTS) {
    const email = process.env[`SEED_${account.env}_EMAIL`] ?? account.email;
    const password = process.env[`SEED_${account.env}_PASSWORD`] ?? (hosted ? undefined : account.password);
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user && password) {
      user = await prisma.user.create({
        data: {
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

  if (process.env.SEED_DEMO === 'true') await seedDemoData(prisma);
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
