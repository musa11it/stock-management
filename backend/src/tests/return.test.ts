import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, createTestUser, createTestCategory, createTestUnit, createTestWarehouse, createTestProduct, uniqueSuffix } from './helpers';
import { createPurchase, receivePurchase } from '../services/purchase.service';
import { createReturn, decideReturn } from '../services/return.service';

describe('purchase returns', () => {
  let userId: string;
  let approverId: string;
  let productId: string;
  let warehouseId: string;
  let supplierId: string;
  let categoryId: string;
  let unitId: string;
  let purchaseId: string;
  let goodsReceiptItemId: string;

  beforeAll(async () => {
    const user = await createTestUser('MANAGER');
    // Separation of duties: decideReturn() refuses to let the requester approve/reject their own
    // return, so a second actor is needed to decide the returns this test file requests.
    const approver = await createTestUser('MANAGER');
    const category = await createTestCategory();
    const unit = await createTestUnit();
    const warehouse = await createTestWarehouse();
    const product = await createTestProduct({ categoryId: category.id, unitId: unit.id, costPrice: 0 });
    const supplier = await prisma.supplier.create({ data: { name: `Test Supplier ${uniqueSuffix()}` } });

    userId = user.id;
    approverId = approver.id;
    productId = product.id;
    warehouseId = warehouse.id;
    supplierId = supplier.id;
    categoryId = category.id;
    unitId = unit.id;

    const purchase = await createPurchase({ supplierId, warehouseId, items: [{ productId, quantity: 10, unitCost: 300 }] }, userId);
    purchaseId = purchase.id;
    const received = await receivePurchase(purchase.id, {}, userId);
    goodsReceiptItemId = received.goodsReceipt!.items[0].id;
  });

  afterAll(async () => {
    if (!productId) {
      await prisma.$disconnect();
      return;
    }
    await prisma.returnItem.deleteMany({ where: { productId } });
    await prisma.purchaseReturn.deleteMany({ where: { supplierId } });
    await prisma.stockMovement.deleteMany({ where: { productId } });
    await prisma.goodsReceiptItem.deleteMany({ where: { productId } });
    await prisma.goodsReceipt.deleteMany({ where: { supplierId } });
    await prisma.purchaseItem.deleteMany({ where: { productId } });
    await prisma.purchase.deleteMany({ where: { supplierId } });
    await prisma.inventoryBatch.deleteMany({ where: { productId } });
    await prisma.inventory.deleteMany({ where: { productId } });
    await prisma.supplier.deleteMany({ where: { id: supplierId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.unit.deleteMany({ where: { id: unitId } });
    await prisma.warehouse.deleteMany({ where: { id: warehouseId } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, approverId] } } });
    await prisma.$disconnect();
  });

  it('rejects returning more than was received on that delivery line', async () => {
    await expect(
      createReturn({ purchaseId, items: [{ goodsReceiptItemId, quantity: 11, reason: 'DAMAGED' }] }, userId),
    ).rejects.toThrow(/exceeds what's available/i);
  });

  it('a rejected return has no stock effect', async () => {
    const inventoryBefore = await prisma.inventory.findUnique({ where: { productId_warehouseId: { productId, warehouseId } } });

    const purchaseReturn = await createReturn({ purchaseId, items: [{ goodsReceiptItemId, quantity: 2, reason: 'OTHER' }] }, userId);
    expect(purchaseReturn.status).toBe('REQUESTED');

    const rejected = await decideReturn(purchaseReturn.id, false, approverId);
    expect(rejected.status).toBe('REJECTED');

    const inventoryAfter = await prisma.inventory.findUnique({ where: { productId_warehouseId: { productId, warehouseId } } });
    expect(inventoryAfter!.quantity.toNumber()).toBe(inventoryBefore!.quantity.toNumber());

    // A rejected return doesn't consume the "available to return" pool.
    const secondAttempt = await createReturn({ purchaseId, items: [{ goodsReceiptItemId, quantity: 10, reason: 'DAMAGED' }] }, userId);
    await decideReturn(secondAttempt.id, false, approverId);
  });

  it('approving a return decrements inventory, records a RETURN_TO_SUPPLIER movement, and bumps PurchaseItem.returnedQty', async () => {
    const inventoryBefore = await prisma.inventory.findUnique({ where: { productId_warehouseId: { productId, warehouseId } } });

    const purchaseReturn = await createReturn(
      { purchaseId, items: [{ goodsReceiptItemId, quantity: 2, reason: 'DAMAGED', notes: 'Cracked in transit' }] },
      userId,
    );
    const completed = await decideReturn(purchaseReturn.id, true, approverId);
    expect(completed.status).toBe('COMPLETED');
    expect(completed.completedAt).not.toBeNull();

    const inventoryAfter = await prisma.inventory.findUnique({ where: { productId_warehouseId: { productId, warehouseId } } });
    expect(inventoryAfter!.quantity.toNumber()).toBe(inventoryBefore!.quantity.toNumber() - 2);

    const movement = await prisma.stockMovement.findFirst({ where: { productId, type: 'RETURN_TO_SUPPLIER', referenceId: completed.id } });
    expect(movement).not.toBeNull();
    expect(movement!.quantity.toNumber()).toBe(-2);

    const purchase = await prisma.purchase.findUnique({ where: { id: purchaseId }, include: { items: true } });
    expect(purchase!.items[0].returnedQty.toNumber()).toBe(2);
  });

  it('rejects further returns once the receivable pool for that line is exhausted', async () => {
    // 10 received, 2 already completed = 8 left; requesting the remaining 8 exactly should still succeed...
    const purchaseReturn = await createReturn({ purchaseId, items: [{ goodsReceiptItemId, quantity: 8, reason: 'EXPIRED' }] }, userId);
    await decideReturn(purchaseReturn.id, true, approverId);

    // ...but nothing more is left to return.
    await expect(
      createReturn({ purchaseId, items: [{ goodsReceiptItemId, quantity: 1, reason: 'OTHER' }] }, userId),
    ).rejects.toThrow(/exceeds what's available/i);
  });
});
