import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, createTestUser, createTestCategory, createTestUnit, createTestWarehouse, createTestProduct, uniqueSuffix } from './helpers';
import { createRequisition, decideRequisition } from '../services/requisition.service';
import { createPurchase } from '../services/purchase.service';

describe('requisition -> approval -> convert to purchase order', () => {
  let staffId: string;
  let managerId: string;
  let productId: string;
  let warehouseId: string;
  let supplierId: string;
  let categoryId: string;
  let unitId: string;
  let requisitionId: string;
  let requisitionItemId: string;

  beforeAll(async () => {
    const staff = await createTestUser('STAFF');
    const manager = await createTestUser('MANAGER');
    const category = await createTestCategory();
    const unit = await createTestUnit();
    const warehouse = await createTestWarehouse();
    const product = await createTestProduct({ categoryId: category.id, unitId: unit.id });
    const supplier = await prisma.supplier.create({ data: { name: `Test Supplier ${uniqueSuffix()}` } });

    staffId = staff.id;
    managerId = manager.id;
    productId = product.id;
    warehouseId = warehouse.id;
    supplierId = supplier.id;
    categoryId = category.id;
    unitId = unit.id;
  });

  afterAll(async () => {
    if (!productId) {
      await prisma.$disconnect();
      return;
    }
    await prisma.stockMovement.deleteMany({ where: { productId } });
    await prisma.goodsReceiptItem.deleteMany({ where: { productId } });
    await prisma.goodsReceipt.deleteMany({ where: { supplierId } });
    await prisma.purchaseItem.deleteMany({ where: { productId } });
    await prisma.purchase.deleteMany({ where: { supplierId } });
    await prisma.inventoryBatch.deleteMany({ where: { productId } });
    await prisma.inventory.deleteMany({ where: { productId } });
    await prisma.requisitionItem.deleteMany({ where: { productId } });
    await prisma.requisition.deleteMany({ where: { requestedById: staffId } });
    await prisma.supplier.deleteMany({ where: { id: supplierId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.unit.deleteMany({ where: { id: unitId } });
    await prisma.warehouse.deleteMany({ where: { id: warehouseId } });
    await prisma.user.deleteMany({ where: { id: { in: [staffId, managerId] } } });
    await prisma.$disconnect();
  });

  it('a staff member can submit a requisition for approval', async () => {
    const requisition = await createRequisition(
      { warehouseId, reason: 'Running low', items: [{ productId, quantity: 50 }] },
      staffId,
    );
    requisitionId = requisition.id;
    requisitionItemId = requisition.items[0].id;

    expect(requisition.status).toBe('SUBMITTED');
    expect(requisition.requestedById).toBe(staffId);
    expect(requisition.items[0].quantity.toNumber()).toBe(50);
    expect(requisition.items[0].purchasedQty.toNumber()).toBe(0);
  });

  it('a manager can approve it', async () => {
    const approved = await decideRequisition(requisitionId, true, managerId);
    expect(approved.status).toBe('APPROVED');
    expect(approved.approvedById).toBe(managerId);
  });

  it('converting part of the approved requisition into a PO bumps purchasedQty and moves the requisition to PARTIALLY_PURCHASED', async () => {
    const supplier = supplierId;
    const purchase = await createPurchase(
      { supplierId: supplier, warehouseId, items: [{ productId, quantity: 30, unitCost: 500, requisitionItemId }] },
      managerId,
    );
    expect(purchase.items[0].requisitionItemId).toBe(requisitionItemId);

    const requisitionItem = await prisma.requisitionItem.findUnique({ where: { id: requisitionItemId } });
    expect(requisitionItem!.purchasedQty.toNumber()).toBe(30);

    const requisition = await prisma.requisition.findUnique({ where: { id: requisitionId } });
    expect(requisition!.status).toBe('PARTIALLY_PURCHASED');
  });

  it('rejects purchasing more than what remains on the requisition item', async () => {
    await expect(
      createPurchase(
        { supplierId, warehouseId, items: [{ productId, quantity: 21, unitCost: 500, requisitionItemId }] },
        managerId,
      ),
    ).rejects.toThrow(/exceeds what remains/i);
  });

  it('purchasing exactly the remainder moves the requisition to FULLY_PURCHASED', async () => {
    await createPurchase(
      { supplierId, warehouseId, items: [{ productId, quantity: 20, unitCost: 500, requisitionItemId }] },
      managerId,
    );

    const requisitionItem = await prisma.requisitionItem.findUnique({ where: { id: requisitionItemId } });
    expect(requisitionItem!.purchasedQty.toNumber()).toBe(50);

    const requisition = await prisma.requisition.findUnique({ where: { id: requisitionId } });
    expect(requisition!.status).toBe('FULLY_PURCHASED');
  });
});

describe('self-approval of requisitions', () => {
  let managerId: string;
  let adminId: string;
  let productId: string;
  let warehouseId: string;
  let categoryId: string;
  let unitId: string;

  beforeAll(async () => {
    managerId = (await createTestUser('MANAGER')).id;
    adminId = (await createTestUser('SUPER_ADMIN')).id;
    const category = await createTestCategory();
    const unit = await createTestUnit();
    const warehouse = await createTestWarehouse();
    const product = await createTestProduct({ categoryId: category.id, unitId: unit.id });
    categoryId = category.id;
    unitId = unit.id;
    warehouseId = warehouse.id;
    productId = product.id;
  });

  afterAll(async () => {
    await prisma.requisitionItem.deleteMany({ where: { productId } });
    await prisma.requisition.deleteMany({ where: { requestedById: { in: [managerId, adminId] } } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.unit.deleteMany({ where: { id: unitId } });
    await prisma.warehouse.deleteMany({ where: { id: warehouseId } });
    await prisma.user.deleteMany({ where: { id: { in: [managerId, adminId] } } });
    await prisma.$disconnect();
  });

  it('a manager cannot approve their own requisition', async () => {
    const requisition = await createRequisition({ warehouseId, items: [{ productId, quantity: 5 }] }, managerId);
    await expect(decideRequisition(requisition.id, true, managerId)).rejects.toThrow(/your own requisition/i);
  });

  it('a full-access admin can approve their own requisition', async () => {
    const requisition = await createRequisition({ warehouseId, items: [{ productId, quantity: 5 }] }, adminId);
    const approved = await decideRequisition(requisition.id, true, adminId);
    expect(approved.status).toBe('APPROVED');
    expect(approved.approvedById).toBe(adminId);
  });
});
