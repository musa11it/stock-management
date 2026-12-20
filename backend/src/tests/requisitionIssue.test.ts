import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, createTestUser, createTestCategory, createTestUnit, createTestWarehouse, createTestProduct, uniqueSuffix } from './helpers';
import { createRequisition, decideRequisition, getStockAvailability, issueRequisitionFromStock } from '../services/requisition.service';
import { createPurchase } from '../services/purchase.service';
import { applyStockMovement } from '../services/inventory.service';

describe('filling a requisition from existing stock instead of a purchase order', () => {
  let staffId: string;
  let managerId: string;
  let productId: string;
  let kitchenId: string; // the requisition's warehouse
  let storeId: string; // another warehouse holding the same product
  let supplierId: string;
  let categoryId: string;
  let unitId: string;
  let requisitionId: string;
  let requisitionItemId: string;

  const onHand = async (warehouseId: string) =>
    (await prisma.inventory.findUnique({ where: { productId_warehouseId: { productId, warehouseId } } }))?.quantity.toNumber() ?? 0;

  beforeAll(async () => {
    staffId = (await createTestUser('STAFF')).id;
    managerId = (await createTestUser('MANAGER')).id;
    const category = await createTestCategory();
    const unit = await createTestUnit();
    const product = await createTestProduct({ categoryId: category.id, unitId: unit.id });
    const supplier = await prisma.supplier.create({ data: { name: `Test Supplier ${uniqueSuffix()}` } });
    kitchenId = (await createTestWarehouse()).id;
    storeId = (await createTestWarehouse()).id;
    productId = product.id;
    supplierId = supplier.id;
    categoryId = category.id;
    unitId = unit.id;

    // 10 already in the kitchen, 20 in the store.
    await prisma.$transaction(async (tx) => {
      await applyStockMovement(tx, { productId, warehouseId: kitchenId, type: 'PURCHASE', signedQuantity: 10, unitCost: 100, createdById: managerId });
      await applyStockMovement(tx, { productId, warehouseId: storeId, type: 'PURCHASE', signedQuantity: 20, unitCost: 100, createdById: managerId });
    });
  });

  afterAll(async () => {
    if (!productId) {
      await prisma.$disconnect();
      return;
    }
    await prisma.stockMovement.deleteMany({ where: { productId } });
    await prisma.purchaseItemAllocation.deleteMany({ where: { purchaseItem: { productId } } });
    await prisma.purchaseItem.deleteMany({ where: { productId } });
    await prisma.purchase.deleteMany({ where: { supplierId } });
    await prisma.requisitionIssue.deleteMany({ where: { requisitionItem: { productId } } });
    await prisma.requisitionItem.deleteMany({ where: { productId } });
    await prisma.requisition.deleteMany({ where: { requestedById: staffId } });
    await prisma.inventoryBatch.deleteMany({ where: { productId } });
    await prisma.inventory.deleteMany({ where: { productId } });
    await prisma.supplier.deleteMany({ where: { id: supplierId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.unit.deleteMany({ where: { id: unitId } });
    await prisma.warehouse.deleteMany({ where: { id: { in: [kitchenId, storeId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [staffId, managerId] } } });
    await prisma.$disconnect();
  });

  it('cannot issue for a requisition that is not approved yet', async () => {
    const requisition = await createRequisition({ warehouseId: kitchenId, items: [{ productId, quantity: 30 }] }, staffId);
    requisitionId = requisition.id;
    requisitionItemId = requisition.items[0].id;
    await expect(issueRequisitionFromStock({ lines: [{ requisitionItemId, fromWarehouseId: kitchenId, quantity: 1 }] }, managerId)).rejects.toThrow(
      /must be approved/i,
    );
    await decideRequisition(requisitionId, true, managerId);
  });

  it('shows usable stock per warehouse', async () => {
    const availability = await getStockAvailability([productId]);
    expect(availability.find((a) => a.warehouseId === kitchenId)!.usable.toNumber()).toBe(10);
    expect(availability.find((a) => a.warehouseId === storeId)!.usable.toNumber()).toBe(20);
  });

  it('issuing from the requisition\'s own warehouse hands the stock out and marks it partly fulfilled', async () => {
    const [requisition] = await issueRequisitionFromStock({ lines: [{ requisitionItemId, fromWarehouseId: kitchenId, quantity: 10 }] }, managerId);

    expect(requisition.status).toBe('PARTIALLY_FULFILLED');
    expect(requisition.items[0].issuedQty.toNumber()).toBe(10);
    expect(requisition.items[0].issues[0].mode).toBe('ISSUE');
    expect(await onHand(kitchenId)).toBe(0);

    const movement = await prisma.stockMovement.findFirst({ where: { productId, referenceType: 'REQUISITION', referenceId: requisitionId } });
    expect(movement!.type).toBe('CONSUMPTION');
  });

  it('issuing from another warehouse transfers it into the requisition\'s warehouse', async () => {
    const [requisition] = await issueRequisitionFromStock({ lines: [{ requisitionItemId, fromWarehouseId: storeId, quantity: 15 }] }, managerId);

    expect(requisition.items[0].issuedQty.toNumber()).toBe(25);
    expect(requisition.items[0].issues[1].mode).toBe('TRANSFER');
    expect(await onHand(storeId)).toBe(5);
    expect(await onHand(kitchenId)).toBe(15);
  });

  it('refuses more than is still outstanding, or more than is in stock', async () => {
    await expect(issueRequisitionFromStock({ lines: [{ requisitionItemId, fromWarehouseId: storeId, quantity: 6 }] }, managerId)).rejects.toThrow(
      /only 5 .* still outstanding/i,
    );
    const other = await createRequisition({ warehouseId: kitchenId, items: [{ productId, quantity: 50 }] }, staffId);
    await decideRequisition(other.id, true, managerId);
    await expect(
      issueRequisitionFromStock({ lines: [{ requisitionItemId: other.items[0].id, fromWarehouseId: storeId, quantity: 6 }] }, managerId),
    ).rejects.toThrow(/only 5 .* available/i);
  });

  it('never hands out expired stock', async () => {
    await prisma.inventoryBatch.updateMany({ where: { productId, warehouseId: storeId, quantity: { gt: 0 } }, data: { expiryDate: new Date(Date.now() - 86_400_000) } });
    const store = (await getStockAvailability([productId])).find((a) => a.warehouseId === storeId)!;
    expect(store.usable.toNumber()).toBe(0);
    expect(store.expired.toNumber()).toBe(5);
    await expect(issueRequisitionFromStock({ lines: [{ requisitionItemId, fromWarehouseId: storeId, quantity: 1 }] }, managerId)).rejects.toThrow(
      /only 0 .* available/i,
    );
  });

  it('a purchase order then only covers what is still missing, and completes the requisition as FULFILLED', async () => {
    const po = (quantity: number) =>
      createPurchase(
        { supplierId, warehouseId: kitchenId, items: [{ productId, quantity, unitCost: 100, requisitionAllocations: [{ requisitionItemId, quantity }] }] },
        managerId,
      );
    await expect(po(6)).rejects.toThrow();
    await po(5);

    const requisition = await prisma.requisition.findUniqueOrThrow({ where: { id: requisitionId }, include: { items: true } });
    expect(requisition.status).toBe('FULFILLED');
    expect(requisition.items[0].purchasedQty.toNumber()).toBe(5);
    expect(requisition.items[0].issuedQty.toNumber()).toBe(25);
  });
});
