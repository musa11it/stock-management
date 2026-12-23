import { CompanyStatus, Prisma, PrismaClient } from '@prisma/client';
import { basePrisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { hashPassword } from '../utils/password';
import { DEFAULT_UNITS, DEFAULT_WAREHOUSE_NAME } from '../constants/companyDefaults';
import { writeAuditLog } from './auditLog.service';

/**
 * Companies are managed by a SUPER_ADMIN only (routes/company.routes.ts). This service works
 * with the unscoped client because it acts across companies; everything it writes for a company
 * carries that company's id explicitly.
 */

export interface CompanyProfileInput {
  name?: string | null;
  email: string;
  phone?: string | null;
  address?: string | null;
  tin?: string | null;
  currency?: string | null;
  logo?: string | null;
}

const companySelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  address: true,
  tin: true,
  currency: true,
  logo: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { users: true, products: true, sales: true } },
} satisfies Prisma.CompanySelect;

type Client = PrismaClient | Prisma.TransactionClient;

const clean = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : v.trim() || null);

/** Default units and main store for a new company. */
export async function createCompanyDefaults(client: Client, companyId: string): Promise<void> {
  await client.unit.createMany({
    data: DEFAULT_UNITS.map(([name, abbreviation]) => ({ companyId, name, abbreviation })),
    skipDuplicates: true,
  });
  const store = await client.warehouse.findFirst({ where: { companyId, name: DEFAULT_WAREHOUSE_NAME } });
  if (!store) await client.warehouse.create({ data: { companyId, name: DEFAULT_WAREHOUSE_NAME } });
}

export async function listCompanies(query: { search?: string; status?: CompanyStatus }) {
  const where: Prisma.CompanyWhereInput = {
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { email: { contains: query.search, mode: 'insensitive' } },
            { tin: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
    ...(query.status ? { status: query.status } : {}),
  };
  return basePrisma.company.findMany({ where, orderBy: { createdAt: 'desc' }, select: companySelect });
}

export async function getCompany(id: string) {
  const company = await basePrisma.company.findUnique({ where: { id }, select: companySelect });
  if (!company) throw AppError.notFound('Company not found');
  return company;
}

/**
 * Creates the company, its login account (the company email, with the password the
 * SUPER_ADMIN chose - a MANAGER of that company), its default units and its main store.
 */
export async function createCompany(input: CompanyProfileInput & { password: string }, actorId: string) {
  const email = input.email.trim().toLowerCase();
  const [companyTaken, userTaken] = await Promise.all([
    basePrisma.company.findUnique({ where: { email } }),
    basePrisma.user.findUnique({ where: { email } }),
  ]);
  if (companyTaken) throw AppError.conflict('A company with this email already exists', 'EMAIL_TAKEN');
  if (userTaken) throw AppError.conflict('A user with this email already exists', 'EMAIL_TAKEN');

  const managerRole = await basePrisma.role.findUnique({ where: { name: 'MANAGER' } });
  if (!managerRole) throw AppError.badRequest('The MANAGER role is missing', 'INVALID_ROLE');
  const passwordHash = await hashPassword(input.password);

  const company = await basePrisma.$transaction(async (tx) => {
    const created = await tx.company.create({
      data: {
        name: clean(input.name),
        email,
        phone: clean(input.phone),
        address: clean(input.address),
        tin: clean(input.tin),
        currency: clean(input.currency)?.toUpperCase() ?? null,
        logo: clean(input.logo),
      },
    });
    await tx.user.create({
      data: {
        companyId: created.id,
        firstName: created.name ?? 'Company',
        lastName: 'Manager',
        email,
        phone: created.phone,
        passwordHash,
        roleId: managerRole.id,
        status: 'ACTIVE',
      },
    });
    await createCompanyDefaults(tx, created.id);
    return created;
  });

  await writeAuditLog({ userId: actorId, action: 'COMPANY_CREATED', entity: 'Company', entityId: company.id, newValue: { ...company, logo: company.logo ? '(image)' : null } }, basePrisma);
  return getCompany(company.id);
}

export async function updateCompany(id: string, input: Partial<CompanyProfileInput> & { status?: CompanyStatus }, actorId: string) {
  const existing = await basePrisma.company.findUnique({ where: { id } });
  if (!existing) throw AppError.notFound('Company not found');

  let email: string | undefined;
  if (input.email !== undefined) {
    email = input.email.trim().toLowerCase();
    if (email !== existing.email) {
      const taken = await basePrisma.company.findUnique({ where: { email } });
      if (taken) throw AppError.conflict('A company with this email already exists', 'EMAIL_TAKEN');
    }
  }

  const updated = await basePrisma.company.update({
    where: { id },
    data: {
      name: clean(input.name),
      email,
      phone: clean(input.phone),
      address: clean(input.address),
      tin: clean(input.tin),
      currency: input.currency === undefined ? undefined : clean(input.currency)?.toUpperCase() ?? null,
      logo: clean(input.logo),
      status: input.status,
    },
  });
  await writeAuditLog(
    {
      userId: actorId,
      action: input.status && input.status !== existing.status ? `COMPANY_${input.status}` : 'COMPANY_UPDATED',
      entity: 'Company',
      entityId: id,
      oldValue: { ...existing, logo: existing.logo ? '(image)' : null },
      newValue: { ...updated, logo: updated.logo ? '(image)' : null },
    },
    basePrisma,
  );
  return getCompany(id);
}

// Children before parents, so every foreign key is satisfied while deleting.
const COMPANY_TABLES_IN_DELETE_ORDER = [
  'payments', 'sale_items', 'sales',
  'recipe_ingredients', 'recipes', 'menu_items',
  'production_materials', 'productions',
  'wastage_items', 'wastages',
  'return_items', 'purchase_returns',
  'inventory_batches', 'goods_receipt_items', 'goods_receipts',
  'purchase_item_allocations', 'requisition_issues', 'purchase_items', 'requisition_items', 'requisitions', 'purchases',
  'stock_adjustments', 'stock_movements', 'inventories', 'product_purchase_units',
  'products', 'categories', 'units', 'suppliers', 'warehouses', 'expenses', 'notifications', 'audit_logs',
] as const;

/**
 * Permanently deletes a company with all of its data and users. The caller must repeat the
 * company's email as confirmation. Irreversible - suspending is the reversible alternative.
 */
export async function deleteCompany(id: string, confirmEmail: string, actorId: string) {
  const company = await basePrisma.company.findUnique({ where: { id } });
  if (!company) throw AppError.notFound('Company not found');
  if (confirmEmail.trim().toLowerCase() !== company.email) {
    throw AppError.badRequest('Type the company email exactly to confirm deleting it', 'CONFIRMATION_MISMATCH');
  }

  await basePrisma.$transaction(async (tx) => {
    for (const table of COMPANY_TABLES_IN_DELETE_ORDER) {
      await tx.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "companyId" = $1`, id);
    }
    const userIds = (await tx.user.findMany({ where: { companyId: id }, select: { id: true } })).map((u) => u.id);
    if (userIds.length) {
      // Records of other companies never point at this company's users, but platform audit
      // entries may: keep those entries and only drop the link.
      await tx.auditLog.updateMany({ where: { userId: { in: userIds } }, data: { userId: null } });
      await tx.userPermission.deleteMany({ where: { OR: [{ userId: { in: userIds } }, { createdById: { in: userIds } }] } });
      await tx.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await tx.user.updateMany({ where: { id: { in: userIds } }, data: { managerId: null } });
      await tx.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await tx.company.delete({ where: { id } });
  }, { timeout: 60_000 });

  await writeAuditLog({ userId: actorId, action: 'COMPANY_DELETED', entity: 'Company', entityId: id, oldValue: { ...company, logo: company.logo ? '(image)' : null } }, basePrisma);
}
