import crypto from 'crypto';
import { ProductType } from '@prisma/client';
import { prisma } from '../config/database';
import { hashPassword } from '../utils/password';
import { getDefaultWarehouseId } from '../services/warehouse.service';
import { BuiltInRoleName } from '../constants/roles';

// The company-scoped client the app uses; tests/setup.ts gives it a test company.
export { prisma };

let counter = 0;

/** High-entropy suffix: safe to truncate from either end without colliding across test files in the same run. */
export function uniqueSuffix(): string {
  counter += 1;
  return `${counter}${crypto.randomBytes(4).toString('hex')}`;
}

export async function ensureRole(name: BuiltInRoleName) {
  return prisma.role.upsert({ where: { name }, update: {}, create: { name } });
}

export async function createTestUser(roleName: BuiltInRoleName, emailPrefix = 'test-user') {
  const role = await ensureRole(roleName);
  const suffix = uniqueSuffix();
  return prisma.user.create({
    data: {
      firstName: 'Test',
      lastName: roleName,
      email: `${emailPrefix}-${suffix}@example.com`,
      passwordHash: await hashPassword('Password@123'),
      roleId: role.id,
      status: 'ACTIVE',
    },
  });
}

export async function createTestCategory() {
  const suffix = uniqueSuffix();
  return prisma.category.create({ data: { name: `Test Category ${suffix}` } });
}

export async function createTestUnit() {
  const suffix = uniqueSuffix();
  return prisma.unit.create({ data: { name: `Test Unit ${suffix}`, abbreviation: `TU${suffix}`.slice(0, 10) } });
}

export async function createTestWarehouse() {
  const suffix = uniqueSuffix();
  return prisma.warehouse.create({ data: { name: `Test Warehouse ${suffix}` } });
}

/**
 * The shared location a sale or production run uses when none is given (see warehouse.service.ts).
 * Never delete it in a test's afterAll - only clean up the product rows a test created inside it.
 */
export async function getTestSalesWarehouseId(): Promise<string> {
  return getDefaultWarehouseId(prisma);
}

export async function createTestProduct(overrides: {
  categoryId: string;
  unitId: string;
  minimumStock?: number;
  costPrice?: number;
  isPerishable?: boolean;
  shelfLifeDays?: number;
  /** Left unset by default (null), matching a pre-classification product - see schema.prisma. */
  type?: ProductType;
}) {
  const suffix = uniqueSuffix();
  return prisma.product.create({
    data: {
      name: `Test Product ${suffix}`,
      categoryId: overrides.categoryId,
      unitId: overrides.unitId,
      minimumStock: overrides.minimumStock ?? 10,
      costPrice: overrides.costPrice ?? 100,
      isPerishable: overrides.isPerishable ?? false,
      shelfLifeDays: overrides.shelfLifeDays,
      type: overrides.type,
    },
  });
}
