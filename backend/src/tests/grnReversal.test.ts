import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, createTestUser, createTestCategory, createTestUnit, createTestWarehouse, createTestProduct, uniqueSuffix } from './helpers';
import { createPurchase, receivePurchase } from '../services/purchase.service';
import { reverseGoodsReceipt, getGoodsReceiptDeletable } from '../services/goodsReceipt.service';
import { createReturn } from '../services/return.service';
import { applyStockMovement } from '../services/inventory.service';

describe('reversing a goods receipt received by mistake', () => {
  let userId: string;
  let productId: string;
  let warehouseId: string;
  let supplierId: string;
  let categoryId: string;
  let unitId: string;
  let purchaseId: string;
  let firstGrnId: string;
  let secondGrnId: string;

  async function stockOnHand() {
    const inventory = await prisma.inventory.findUnique({ where: { productId_warehouseId: { productId, warehouseId } } });
    return inventory!;
  }

  beforeAll(async () => {
    userId = (await createTestUser('SUPER_ADMIN')).id;
    const category = await createTestCategory();
    const unit = await createTestUnit();
    const warehouse = await createTestWarehouse();
    const product = await createTestProduct({ categoryId: category.id, unitId: unit.id });
    const supplier = await prisma.supplier.create({ data: { name: `Test Supplier ${uniqueSuffix()}` } });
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
    await prisma.inventoryBatch.deleteMany({ where: { productId } });
    await prisma.goodsReceiptItem.deleteMany({ where: { productId } });
    await prisma.goodsReceipt.deleteMany({ where: { supplierId } });
    await prisma.purchaseItem.deleteMany({ where: { productId } });
    await prisma.purchase.deleteMany({ where: { supplierId } });
    await prisma.inventory.deleteMany({ where: { productId } });
    await prisma.supplier.deleteMany({ where: { id: supplierId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.unit.deleteMany({ where: { id: unitId } });
    await prisma.warehouse.deleteMany({ where: { id: warehouseId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it('receiving links the new batch to its GRN line', async () => {
    const purchase = await createPurchase({ supplierId, warehouseId, items: [{ productId, quantity: 4, unitCost: 800 }] }, userId);
    purchaseId = purchase.id;
    const received = await receivePurchase(purchase.id, {}, userId);
    expect(received.status).toBe('RECEIVED');
    firstGrnId = received.goodsReceipt!.id;

    const batch = await prisma.inventoryBatch.findFirst({ where: { goodsReceiptItemId: received.goodsReceipt!.items[0].id } });
    expect(batch!.quantity.toNumber()).toBe(4);
  });

  it('reversing part of a line takes just that much back out and reopens the PO', async () => {
    const grn = await prisma.goodsReceipt.findUniqueOrThrow({ where: { id: firstGrnId }, include: { items: true } });
    const result = await reverseGoodsReceipt(firstGrnId, { items: [{ goodsReceiptItemId: grn.items[0].id, quantity: 1 }], reason: 'Counted 3, not 4' }, userId);

    expect(result.status).toBe('POSTED');
    expect(result.items[0].reversedQty.toNumber()).toBe(1);
    expect((await stockOnHand()).quantity.toNumber()).toBe(3);

    const purchase = await prisma.purchase.findUniqueOrThrow({ where: { id: purchaseId }, include: { items: true } });
    expect(purchase.status).toBe('PARTIALLY_RECEIVED');
    expect(purchase.items[0].receivedQty.toNumber()).toBe(3);
    expect(purchase.total.toNumber()).toBe(2400);
  });

  it('cancelling the whole GRN reverses the rest, keeps it in history as CANCELLED, and sends the PO back to PENDING', async () => {
    const result = await reverseGoodsReceipt(firstGrnId, { reason: 'Wrong PO' }, userId);

    expect(result.status).toBe('CANCELLED');
    expect(result.cancelReason).toBe('Wrong PO');
    expect(result.cancelledBy!.id).toBe(userId);
    expect(result.items[0].reversedQty.toNumber()).toBe(4);
    expect((await stockOnHand()).quantity.toNumber()).toBe(0);

    const purchase = await prisma.purchase.findUniqueOrThrow({ where: { id: purchaseId } });
    expect(purchase.status).toBe('PENDING');
    expect(purchase.total.toNumber()).toBe(0);
  });

  it('a cancelled GRN cannot be reversed again', async () => {
    await expect(reverseGoodsReceipt(firstGrnId, { reason: 'again' }, userId)).rejects.toThrow(/already been deleted/i);
  });

  it('the PO can then be received again, correctly', async () => {
    const received = await receivePurchase(purchaseId, {}, userId);
    expect(received.status).toBe('RECEIVED');
    secondGrnId = received.goodsReceipt!.id;
    expect((await stockOnHand()).quantity.toNumber()).toBe(4);
  });

  it('stock already used from that delivery cannot be reversed - only what is left', async () => {
    await prisma.$transaction((tx) =>
      applyStockMovement(tx, { productId, warehouseId, type: 'CONSUMPTION', signedQuantity: -3, createdById: userId, reason: 'kitchen' }),
    );

    const grn = await prisma.goodsReceipt.findUniqueOrThrow({ where: { id: secondGrnId }, include: { items: true } });
    await expect(
      reverseGoodsReceipt(secondGrnId, { items: [{ goodsReceiptItemId: grn.items[0].id, quantity: 4 }], reason: 'mistake' }, userId),
    ).rejects.toThrow(/only 1 .*3 has already been used/i);

    // "Delete whole GRN" deletes exactly what is still left (1), not the used 3.
    const result = await reverseGoodsReceipt(secondGrnId, { reason: 'one was extra' }, userId);
    expect(result.items[0].reversedQty.toNumber()).toBe(1);
    expect((await stockOnHand()).quantity.toNumber()).toBe(0);
  });

  it('cancelling the latest receipt restores the previous average cost and cost price', async () => {
    const cheap = await createPurchase({ supplierId, warehouseId, items: [{ productId, quantity: 10, unitCost: 100 }] }, userId);
    await receivePurchase(cheap.id, {}, userId);
    const pricey = await createPurchase({ supplierId, warehouseId, items: [{ productId, quantity: 10, unitCost: 200 }] }, userId);
    const received = await receivePurchase(pricey.id, {}, userId);

    expect((await stockOnHand()).averageCost.toNumber()).toBe(150);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: productId } })).costPrice.toNumber()).toBe(200);

    await reverseGoodsReceipt(received.goodsReceipt!.id, { reason: 'price entered wrong' }, userId);

    const inventory = await stockOnHand();
    expect(inventory.quantity.toNumber()).toBe(10);
    expect(inventory.averageCost.toNumber()).toBe(100);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: productId } })).costPrice.toNumber()).toBe(100);
  });

  it('shows exactly what can be deleted when part is on a supplier return, and "delete whole GRN" takes just that', async () => {
    const purchase = await createPurchase({ supplierId, warehouseId, items: [{ productId, quantity: 45, unitCost: 500 }] }, userId);
    const received = await receivePurchase(purchase.id, {}, userId);
    const grnId = received.goodsReceipt!.id;
    const grnItemId = received.goodsReceipt!.items[0].id;
    await createReturn({ purchaseId: purchase.id, items: [{ goodsReceiptItemId: grnItemId, quantity: 2, reason: 'DAMAGED' }] }, userId);

    const [line] = await getGoodsReceiptDeletable(grnId);
    expect(line.deletable.toNumber()).toBe(43);
    expect(line.onReturn.toNumber()).toBe(2);

    await expect(reverseGoodsReceipt(grnId, { items: [{ goodsReceiptItemId: grnItemId, quantity: 45 }], reason: 'x' }, userId)).rejects.toThrow(
      /only 43 .* \(2 is on a supplier return\)/i,
    );

    const result = await reverseGoodsReceipt(grnId, { reason: 'wrong delivery' }, userId);
    expect(result.items[0].reversedQty.toNumber()).toBe(43);
    // The 2 on a pending return keep the GRN open (the return may still be rejected).
    expect(result.status).toBe('POSTED');
    expect((await getGoodsReceiptDeletable(grnId))[0].deletable.toNumber()).toBe(0);
  });
});
