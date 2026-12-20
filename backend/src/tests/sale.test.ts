import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, createTestUser, createTestCategory, createTestUnit, createTestProduct, createTestWarehouse, uniqueSuffix } from './helpers';
import { adjustStock } from '../services/stock.service';
import { createSale, cancelSale } from '../services/sale.service';
import { recordSalePayment, recordPurchasePayment } from '../services/payment.service';
import { createPurchase, receivePurchase, updatePurchase } from '../services/purchase.service';
import { createRequisition, decideRequisition, getRequisitionById } from '../services/requisition.service';
import { getOverview, periodStart } from '../services/analytics.service';

describe('selling products in any unit, with cost, credit and cancellation', () => {
  let userId: string;
  let managerId: string;
  let warehouseId: string;
  let supplierId: string;
  let pipeId: string;
  let boxId: string;
  let categoryId: string;
  let unitId: string;

  const stockOf = async (productId: string) =>
    (await prisma.inventory.findUniqueOrThrow({ where: { productId_warehouseId: { productId, warehouseId } } })).quantity.toNumber();
  const overviewRow = async (productId: string) => (await getOverview('ALL')).products.find((p) => p.productId === productId)!;

  beforeAll(async () => {
    userId = (await createTestUser('STAFF')).id;
    managerId = (await createTestUser('MANAGER')).id;
    categoryId = (await createTestCategory()).id;
    unitId = (await createTestUnit()).id;
    boxId = (await createTestUnit()).id;
    warehouseId = (await createTestWarehouse()).id;
    supplierId = (await prisma.supplier.create({ data: { name: `Test Supplier ${uniqueSuffix()}` } })).id;
    pipeId = (await createTestProduct({ categoryId, unitId, costPrice: 0 })).id;
    await prisma.product.update({ where: { id: pipeId }, data: { sellingPrice: 150 } });
    // 1 box = 10 pieces, with its own cheaper box price.
    await prisma.productPurchaseUnit.create({ data: { productId: pipeId, unitId: boxId, conversionFactor: 10, sellingPrice: 1400 } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('receives stock bought from a vendor and tracks what is paid and owed', async () => {
    const purchase = await createPurchase({ supplierId, warehouseId, items: [{ productId: pipeId, quantity: 100, unitCost: 100 }] }, managerId);
    await receivePurchase(purchase.id, {}, managerId);
    await recordPurchasePayment(purchase.id, { amount: 4000 }, managerId);
    await expect(recordPurchasePayment(purchase.id, { amount: 6001 }, managerId)).rejects.toThrow(/more than/i);

    const vendor = (await getOverview('ALL')).vendors.find((v) => v.supplierId === supplierId)!;
    expect(vendor).toMatchObject({ received: 10000, paid: 4000, owed: 6000 });
  });

  it('sells by the box and by the piece, taking base units from stock at their real cost', async () => {
    const sale = await createSale(
      { warehouseId, items: [{ productId: pipeId, unitId: boxId, quantity: 2 }, { productId: pipeId, quantity: 5 }] },
      userId,
    );
    expect(sale.total.toNumber()).toBe(2 * 1400 + 5 * 150);
    expect(sale.amountPaid.toNumber()).toBe(3550);
    expect(await stockOf(pipeId)).toBe(75);

    const row = await overviewRow(pipeId);
    expect(row).toMatchObject({ purchased: 100, sold: 25, revenue: 3550, cost: 2500, profit: 1050, onHand: 75 });
  });

  it('refuses an unknown unit, an oversell and credit without a customer name, changing nothing', async () => {
    const other = (await createTestUnit()).id;
    await expect(createSale({ warehouseId, items: [{ productId: pipeId, unitId: other, quantity: 1 }] }, userId)).rejects.toThrow(/not set up/i);
    await expect(createSale({ warehouseId, items: [{ productId: pipeId, unitId: boxId, quantity: 8 }] }, userId)).rejects.toThrow(/insufficient/i);
    await expect(createSale({ warehouseId, amountPaid: 0, items: [{ productId: pipeId, quantity: 1 }] }, userId)).rejects.toThrow(/customer name/i);
    expect(await stockOf(pipeId)).toBe(75);
  });

  it('lets a customer pay off credit, never more than is owed', async () => {
    const sale = await createSale({ warehouseId, amountPaid: 50, customerName: 'Jean', items: [{ productId: pipeId, quantity: 1 }] }, userId);
    await expect(recordSalePayment(sale.id, { amount: 101 }, userId)).rejects.toThrow(/more than/i);
    const paid = await recordSalePayment(sale.id, { amount: 100 }, userId);
    expect(paid.amountPaid.toNumber()).toBe(150);
    await cancelSale(sale.id, managerId);
  });

  it('cancelling puts back exactly what was taken, even after the unit is reconfigured', async () => {
    const before = await overviewRow(pipeId);
    const sale = await createSale({ warehouseId, items: [{ productId: pipeId, unitId: boxId, quantity: 1 }] }, userId);
    await prisma.productPurchaseUnit.updateMany({ where: { productId: pipeId }, data: { conversionFactor: 12 } });

    await cancelSale(sale.id, managerId);
    await expect(cancelSale(sale.id, managerId)).rejects.toThrow(/already cancelled/i);

    expect(await stockOf(pipeId)).toBe(75);
    // A cancelled sale leaves no trace in revenue, cost, or stock gains.
    expect(await overviewRow(pipeId)).toMatchObject({ sold: before.sold, revenue: before.revenue, cost: before.cost });
    await prisma.productPurchaseUnit.updateMany({ where: { productId: pipeId }, data: { conversionFactor: 10 } });
  });

  it('cancelling restores the expiry date of the batch that was sold', async () => {
    const id = (await createTestProduct({ categoryId, unitId })).id;
    const expiryDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await adjustStock({ productId: id, warehouseId, type: 'INCREASE', quantity: 5, reason: 'seed', userId });
    await prisma.inventoryBatch.updateMany({ where: { productId: id }, data: { expiryDate } });

    const sale = await createSale({ warehouseId, items: [{ productId: id, quantity: 5, unitPrice: 10 }] }, userId);
    await cancelSale(sale.id, managerId);

    const batch = await prisma.inventoryBatch.findFirstOrThrow({ where: { productId: id, quantity: { gt: 0 } } });
    expect(batch.expiryDate?.getTime()).toBe(expiryDate.getTime());
  });

  it('cancelling a purchase order gives its quantity back to the requisition', async () => {
    const requisition = await createRequisition({ warehouseId, items: [{ productId: pipeId, quantity: 20 }] }, userId);
    await decideRequisition(requisition.id, true, managerId);
    const requisitionItemId = requisition.items[0].id;
    const purchase = await createPurchase(
      { supplierId, warehouseId, items: [{ productId: pipeId, quantity: 20, unitCost: 100, requisitionItemId }] },
      managerId,
    );
    expect((await getRequisitionById(requisition.id)).status).toBe('FULLY_PURCHASED');

    await updatePurchase(purchase.id, { status: 'CANCELLED' }, managerId);

    const after = await getRequisitionById(requisition.id);
    expect(after.status).toBe('APPROVED');
    expect(after.items[0].purchasedQty.toNumber()).toBe(0);
  });

  it('starts each period at the viewer\'s local midnight', () => {
    // 2026-03-18 (a Wednesday) 23:30 UTC is already the 19th in Kigali (UTC+2).
    const now = new Date('2026-03-18T23:30:00Z');
    expect(periodStart('TODAY', -120, now)?.toISOString()).toBe('2026-03-18T22:00:00.000Z');
    expect(periodStart('WEEK', -120, now)?.toISOString()).toBe('2026-03-15T22:00:00.000Z');
    expect(periodStart('MONTH', -120, now)?.toISOString()).toBe('2026-02-28T22:00:00.000Z');
    expect(periodStart('YEAR', -120, now)?.toISOString()).toBe('2025-12-31T22:00:00.000Z');
    expect(periodStart('ALL', -120, now)).toBeUndefined();
  });
});
