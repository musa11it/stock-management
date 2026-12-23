import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { basePrisma, prisma } from '../config/database';
import { runWithTenant } from '../config/tenant';
import { createTestUser, createTestProduct, uniqueSuffix } from './helpers';
import { createCompany, deleteCompany } from '../services/company.service';
import { createCategory, deleteCategory, getCategoryById, listCategories, updateCategory } from '../services/category.service';
import { createProduct } from '../services/product.service';
import { adjustStock } from '../services/stock.service';
import { createSale } from '../services/sale.service';
import { getDefaultWarehouseId } from '../services/warehouse.service';
import { getUserById, listUsers, updateUser } from '../services/user.service';
import { createSupplier } from '../services/supplier.service';
import { createPurchase } from '../services/purchase.service';
import { createRecipe } from '../services/recipe.service';
import { transferStock } from '../services/stock.service';

// Two companies side by side: nothing one does may be visible to, or changeable by, the other.
describe('company isolation', () => {
  let adminId: string;
  let a: { id: string; email: string };
  let b: { id: string; email: string };
  let aManagerId: string;
  let bManagerId: string;
  let aCategoryId: string;
  let aProductId: string;
  let aSaleId: string;
  let aSupplierId: string;
  let aWarehouseId: string;

  const inA = <T>(fn: () => Promise<T>) => runWithTenant({ companyId: a.id }, fn);
  const inB = <T>(fn: () => Promise<T>) => runWithTenant({ companyId: b.id }, fn);

  beforeAll(async () => {
    adminId = (await createTestUser('SUPER_ADMIN', 'iso-admin')).id;
    const s = uniqueSuffix();
    a = await createCompany({ name: `Iso A ${s}`, email: `iso-a-${s}@example.invalid`, currency: 'rwf', password: 'Company-A-pass1' }, adminId);
    b = await createCompany({ email: `iso-b-${s}@example.invalid`, password: 'Company-B-pass1' }, adminId);
    aManagerId = (await basePrisma.user.findUniqueOrThrow({ where: { email: a.email } })).id;
    bManagerId = (await basePrisma.user.findUniqueOrThrow({ where: { email: b.email } })).id;

    await inA(async () => {
      aCategoryId = (await createCategory({ name: 'Drinks' }, aManagerId)).id;
      const unitId = (await prisma.unit.findFirstOrThrow({ where: { abbreviation: 'PC' } })).id;
      aProductId = (await createTestProduct({ categoryId: aCategoryId, unitId, costPrice: 100 })).id;
      await prisma.product.update({ where: { id: aProductId }, data: { sellingPrice: 150 } });
      const warehouseId = await getDefaultWarehouseId();
      await adjustStock({ productId: aProductId, warehouseId, type: 'INCREASE', quantity: 10, reason: 'Opening stock', userId: aManagerId });
      aSaleId = (await createSale({ warehouseId, items: [{ productId: aProductId, quantity: 2 }] }, aManagerId)).id;
      aSupplierId = (await createSupplier({ name: 'A Vendor' }, aManagerId)).id;
      aWarehouseId = warehouseId;
    });
  });

  afterAll(async () => {
    for (const c of [a, b]) if (c) await deleteCompany(c.id, c.email, adminId).catch(() => undefined);
    await basePrisma.auditLog.deleteMany({ where: { userId: adminId } });
    await basePrisma.user.delete({ where: { id: adminId } }).catch(() => undefined);
  });

  it('creates each company with its login account, its own units and its own main store', async () => {
    const manager = await basePrisma.user.findUniqueOrThrow({ where: { email: a.email }, include: { role: true } });
    expect(manager.companyId).toBe(a.id);
    expect(manager.role.name).toBe('MANAGER');
    expect(await basePrisma.unit.count({ where: { companyId: b.id } })).toBe(13);
    expect(await basePrisma.warehouse.count({ where: { companyId: b.id, name: 'Main Store' } })).toBe(1);
    expect((await basePrisma.company.findUniqueOrThrow({ where: { id: a.id } })).currency).toBe('RWF');
  });

  it("stamps every record of a company's work with that company, nested records included", async () => {
    const items = await basePrisma.saleItem.findMany({ where: { saleId: aSaleId } });
    expect(items.length).toBe(1);
    expect(items.every((i) => i.companyId === a.id)).toBe(true);
    const movements = await basePrisma.stockMovement.findMany({ where: { productId: aProductId } });
    expect(movements.length).toBeGreaterThanOrEqual(2);
    expect(movements.every((m) => m.companyId === a.id)).toBe(true);
    expect(await basePrisma.inventory.count({ where: { productId: aProductId, companyId: a.id } })).toBe(1);
  });

  it("never shows one company's data to another", async () => {
    await inB(async () => {
      expect(await prisma.product.count()).toBe(0);
      expect(await prisma.sale.count()).toBe(0);
      expect(await prisma.stockMovement.count()).toBe(0);
      expect(await prisma.inventory.findMany()).toEqual([]);
      expect((await listCategories({})).data.map((c) => c.id)).not.toContain(aCategoryId);
      expect(await prisma.product.findUnique({ where: { id: aProductId } })).toBeNull();
      await expect(getCategoryById(aCategoryId)).rejects.toMatchObject({ statusCode: 404 });
    });
    await inA(async () => {
      expect(await prisma.product.count()).toBe(1);
      expect(await prisma.sale.count()).toBe(1);
    });
  });

  it("cannot change or delete another company's records", async () => {
    await inB(async () => {
      await expect(updateCategory(aCategoryId, { name: 'Hacked' }, bManagerId)).rejects.toBeTruthy();
      await expect(deleteCategory(aCategoryId, bManagerId)).rejects.toBeTruthy();
      expect((await prisma.product.updateMany({ data: { name: 'Hacked' } })).count).toBe(0);
    });
    const category = await basePrisma.category.findUniqueOrThrow({ where: { id: aCategoryId } });
    expect(category.name).toBe('Drinks');
    expect((await basePrisma.product.findUniqueOrThrow({ where: { id: aProductId } })).name).not.toBe('Hacked');
  });

  it("cannot use another company's records in its own work", async () => {
    await inB(async () => {
      const unitId = (await prisma.unit.findFirstOrThrow({ where: { abbreviation: 'PC' } })).id;
      await expect(createProduct({ name: 'Borrowed', categoryId: aCategoryId, unitId }, bManagerId)).rejects.toBeTruthy();
      const warehouseId = await getDefaultWarehouseId();
      await expect(createSale({ warehouseId, items: [{ productId: aProductId, quantity: 1 }] }, bManagerId)).rejects.toBeTruthy();
      await expect(adjustStock({ productId: aProductId, warehouseId, type: 'DECREASE', quantity: 1, reason: 'x', userId: bManagerId })).rejects.toBeTruthy();
    });
    expect(await basePrisma.sale.count({ where: { companyId: b.id } })).toBe(0);
  });

  it("cannot link another company's vendor, product or warehouse into its purchases, recipes or transfers", async () => {
    await inB(async () => {
      const unitId = (await prisma.unit.findFirstOrThrow({ where: { abbreviation: 'PC' } })).id;
      const own = await createTestProduct({ categoryId: (await createCategory({ name: 'Own' }, bManagerId)).id, unitId });
      const ownSupplier = (await createSupplier({ name: 'B Vendor' }, bManagerId)).id;
      await expect(createPurchase({ supplierId: aSupplierId, items: [{ productId: own.id, quantity: 1, unitCost: 1 }] }, bManagerId)).rejects.toMatchObject({ code: 'INVALID_SUPPLIER' });
      await expect(createPurchase({ supplierId: ownSupplier, warehouseId: aWarehouseId, items: [{ productId: own.id, quantity: 1, unitCost: 1 }] }, bManagerId)).rejects.toMatchObject({ code: 'INVALID_WAREHOUSE' });
      await expect(createRecipe({ name: 'Borrowed recipe', ingredients: [{ productId: aProductId, quantity: 1 }] }, bManagerId)).rejects.toMatchObject({ code: 'INVALID_REFERENCE' });
      const ownWarehouse = await getDefaultWarehouseId();
      await expect(transferStock({ productId: own.id, fromWarehouseId: ownWarehouse, toWarehouseId: aWarehouseId, quantity: 1, userId: bManagerId } as never)).rejects.toBeTruthy();
      // and the happy path still works without choosing a warehouse
      const purchase = await createPurchase({ supplierId: ownSupplier, items: [{ productId: own.id, quantity: 2, unitCost: 5 }] }, bManagerId);
      expect(purchase.warehouseId).toBe(ownWarehouse);
    });
  });

  it('lets two companies use the same names', async () => {
    const same = await inB(() => createCategory({ name: 'Drinks' }, bManagerId));
    expect(same.companyId).toBe(b.id);
  });

  it("keeps each company's users apart", async () => {
    await inB(async () => {
      const emails = (await listUsers({})).data.map((u) => u.email);
      expect(emails).toContain(b.email);
      expect(emails).not.toContain(a.email);
      await expect(getUserById(aManagerId)).rejects.toMatchObject({ statusCode: 404 });
      await expect(updateUser(aManagerId, { firstName: 'Hacked' }, bManagerId)).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  it('deletes a company with all its data only when its email is repeated exactly', async () => {
    await expect(deleteCompany(a.id, 'wrong@example.invalid', adminId)).rejects.toMatchObject({ code: 'CONFIRMATION_MISMATCH' });
    const bCategoriesBefore = await basePrisma.category.count({ where: { companyId: b.id } });
    await deleteCompany(a.id, a.email.toUpperCase(), adminId);
    expect(await basePrisma.company.findUnique({ where: { id: a.id } })).toBeNull();
    expect(await basePrisma.product.count({ where: { companyId: a.id } })).toBe(0);
    expect(await basePrisma.saleItem.count({ where: { companyId: a.id } })).toBe(0);
    expect(await basePrisma.user.count({ where: { companyId: a.id } })).toBe(0);
    // the other company is untouched
    expect(await basePrisma.category.count({ where: { companyId: b.id } })).toBe(bCategoriesBefore);
  });
});
