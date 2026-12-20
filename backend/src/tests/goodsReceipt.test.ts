import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, createTestUser, createTestCategory, createTestUnit, createTestWarehouse, createTestProduct, uniqueSuffix } from './helpers';
import { createPurchase, receivePurchase, closePurchase } from '../services/purchase.service';
import { listGoodsReceipts } from '../services/goodsReceipt.service';

describe('GRN history and closing outstanding quantity', () => {
  let userId: string;
  let productId: string;
  let warehouseId: string;
  let supplierId: string;
  let categoryId: string;
  let unitId: string;
  let purchaseId: string;

  beforeAll(async () => {
    const user = await createTestUser('MANAGER');
    const category = await createTestCategory();
    const unit = await createTestUnit();
    const warehouse = await createTestWarehouse();
    const product = await createTestProduct({ categoryId: category.id, unitId: unit.id });
    const supplier = await prisma.supplier.create({ data: { name: `Test Supplier ${uniqueSuffix()}` } });

    userId = user.id;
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
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it('a partial receive creates one GRN linked to the PO', async () => {
    const purchase = await createPurchase(
      { supplierId, warehouseId, items: [{ productId, quantity: 100, unitCost: 200 }] },
      userId,
    );
    purchaseId = purchase.id;

    const received = await receivePurchase(purchase.id, { items: [{ productId, receivedQty: 60 }] }, userId);
    expect(received.status).toBe('PARTIALLY_RECEIVED');
    expect(received.goodsReceipt).not.toBeNull();
    expect(received.goodsReceipt!.items).toHaveLength(1);

    const { data } = await listGoodsReceipts({ purchaseId: purchase.id });
    expect(data).toHaveLength(1);
    expect(data[0].items[0].receivedQty.toNumber()).toBe(60);
    expect(data[0].receivedById).toBe(userId);
  });

  it('closing the remaining 40 marks the PO CLOSED without creating inventory for it', async () => {
    const closed = await closePurchase(purchaseId, {}, userId);
    expect(closed.status).toBe('CLOSED');

    const item = closed.items[0];
    expect(item.receivedQty.toNumber()).toBe(60);
    expect(item.closedQty.toNumber()).toBe(40);

    const inventory = await prisma.inventory.findUnique({ where: { productId_warehouseId: { productId, warehouseId } } });
    expect(inventory!.quantity.toNumber()).toBe(60);
  });

  it('a closed line can no longer be received against', async () => {
    await expect(receivePurchase(purchaseId, {}, userId)).rejects.toThrow();
  });

  it('a second delivery on a different PO creates a second, separately-numbered GRN', async () => {
    const purchase = await createPurchase(
      { supplierId, warehouseId, items: [{ productId, quantity: 50, unitCost: 200 }] },
      userId,
    );
    const first = await receivePurchase(purchase.id, { items: [{ productId, receivedQty: 20 }] }, userId);
    const second = await receivePurchase(purchase.id, {}, userId);

    expect(second.status).toBe('RECEIVED');
    expect(first.goodsReceipt!.grnNumber).not.toBe(second.goodsReceipt!.grnNumber);

    const { data } = await listGoodsReceipts({ purchaseId: purchase.id });
    expect(data).toHaveLength(2);
    expect(data.reduce((sum, grn) => sum + grn.items.reduce((s, i) => s + i.receivedQty.toNumber(), 0), 0)).toBe(50);
  });
});
