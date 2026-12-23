import { describe, it, expect, afterAll } from 'vitest';
import { prisma, createTestCategory, createTestUnit, createTestUser, uniqueSuffix } from './helpers';
import { createProduct, listCustomProductTypes, updateProduct } from '../services/product.service';

describe('custom product types', () => {
  const productIds: string[] = [];
  afterAll(async () => {
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  });

  it('saves a type the manager typed, offers it again, and switches cleanly to a built-in type', async () => {
    const [category, unit, user] = await Promise.all([createTestCategory(), createTestUnit(), createTestUser('MANAGER')]);
    const label = `Spare parts ${uniqueSuffix()}`;
    const product = await createProduct({ name: `Bolt ${uniqueSuffix()}`, categoryId: category.id, unitId: unit.id, customType: `  ${label} ` }, user.id);
    productIds.push(product.id);
    expect(product.customType).toBe(label);
    expect(product.type).toBeNull();
    expect(await listCustomProductTypes()).toContain(label);

    const builtIn = await updateProduct(product.id, { type: 'DIRECT_SALE' }, user.id);
    expect(builtIn.type).toBe('DIRECT_SALE');
    expect(builtIn.customType).toBeNull();

    const back = await updateProduct(product.id, { customType: label }, user.id);
    expect(back.customType).toBe(label);
    expect(back.type).toBeNull();

    const untouched = await updateProduct(product.id, { costPrice: 5 }, user.id);
    expect(untouched.customType).toBe(label);
  });
});
