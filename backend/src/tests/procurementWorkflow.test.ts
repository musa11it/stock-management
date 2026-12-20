import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, createTestUser, createTestCategory, createTestUnit, createTestWarehouse, createTestProduct, uniqueSuffix } from './helpers';
import { createRequisition, decideRequisition } from '../services/requisition.service';
import { createPurchase, receivePurchase } from '../services/purchase.service';
import { createReturn, decideReturn } from '../services/return.service';
import { listGoodsReceipts } from '../services/goodsReceipt.service';

/**
 * End-to-end walk of the full procurement workflow described in the feature request:
 * three staff members request different products -> a manager approves all three and places one
 * combined PO -> the supplier short-delivers -> a second GRN covers the remainder -> some of the
 * delivered eggs arrive damaged and are returned.
 */
describe('procurement workflow: requisitions -> combined PO -> partial delivery -> second GRN -> return', () => {
  let staffAId: string;
  let staffBId: string;
  let staffCId: string;
  let managerId: string;
  let warehouseId: string;
  let supplierId: string;
  let categoryId: string;
  let kgUnitId: string;
  let litreUnitId: string;
  let trayUnitId: string;
  let flourId: string;
  let oilId: string;
  let eggsId: string;
  let purchaseId: string;

  beforeAll(async () => {
    staffAId = (await createTestUser('STAFF')).id;
    staffBId = (await createTestUser('STAFF')).id;
    staffCId = (await createTestUser('STAFF')).id;
    managerId = (await createTestUser('MANAGER')).id;

    const category = await createTestCategory();
    const kg = await createTestUnit();
    const litre = await createTestUnit();
    const tray = await createTestUnit();
    const warehouse = await createTestWarehouse();
    const supplier = await prisma.supplier.create({ data: { name: `Test Supplier ${uniqueSuffix()}` } });

    flourId = (await createTestProduct({ categoryId: category.id, unitId: kg.id, costPrice: 0 })).id;
    oilId = (await createTestProduct({ categoryId: category.id, unitId: litre.id, costPrice: 0 })).id;
    eggsId = (await createTestProduct({ categoryId: category.id, unitId: tray.id, costPrice: 0 })).id;

    categoryId = category.id;
    kgUnitId = kg.id;
    litreUnitId = litre.id;
    trayUnitId = tray.id;
    warehouseId = warehouse.id;
    supplierId = supplier.id;
  });

  afterAll(async () => {
    if (!flourId) {
      await prisma.$disconnect();
      return;
    }
    const productIds = [flourId, oilId, eggsId];
    await prisma.returnItem.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.purchaseReturn.deleteMany({ where: { supplierId } });
    await prisma.stockMovement.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.goodsReceiptItem.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.goodsReceipt.deleteMany({ where: { supplierId } });
    await prisma.purchaseItem.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.purchase.deleteMany({ where: { supplierId } });
    await prisma.inventoryBatch.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.inventory.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.requisitionItem.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.requisition.deleteMany({ where: { requestedById: { in: [staffAId, staffBId, staffCId] } } });
    await prisma.supplier.deleteMany({ where: { id: supplierId } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.unit.deleteMany({ where: { id: { in: [kgUnitId, litreUnitId, trayUnitId] } } });
    await prisma.warehouse.deleteMany({ where: { id: warehouseId } });
    await prisma.user.deleteMany({ where: { id: { in: [staffAId, staffBId, staffCId, managerId] } } });
    await prisma.$disconnect();
  });

  it('three different staff members submit requisitions for different products', async () => {
    const reqA = await createRequisition({ warehouseId, reason: 'Baking stock low', items: [{ productId: flourId, quantity: 50 }] }, staffAId);
    const reqB = await createRequisition({ warehouseId, reason: 'Kitchen oil low', items: [{ productId: oilId, quantity: 20 }] }, staffBId);
    const reqC = await createRequisition({ warehouseId, reason: 'Breakfast prep', items: [{ productId: eggsId, quantity: 10 }] }, staffCId);

    expect([reqA, reqB, reqC].every((r) => r.status === 'SUBMITTED')).toBe(true);
  });

  it('the manager sees and approves all three requisitions', async () => {
    for (const productId of [flourId, oilId, eggsId]) {
      const requisitionItem = await prisma.requisitionItem.findFirstOrThrow({ where: { productId } });
      const approved = await decideRequisition(requisitionItem.requisitionId, true, managerId);
      expect(approved.status).toBe('APPROVED');
    }
  });

  it('the manager places one combined PO covering all three approved requisitions', async () => {
    const flourItem = await prisma.requisitionItem.findFirstOrThrow({ where: { productId: flourId } });
    const oilItem = await prisma.requisitionItem.findFirstOrThrow({ where: { productId: oilId } });
    const eggsItem = await prisma.requisitionItem.findFirstOrThrow({ where: { productId: eggsId } });

    const purchase = await createPurchase(
      {
        supplierId,
        warehouseId,
        items: [
          { productId: flourId, quantity: 50, unitCost: 1000, requisitionItemId: flourItem.id },
          { productId: oilId, quantity: 20, unitCost: 5000, requisitionItemId: oilItem.id },
          { productId: eggsId, quantity: 10, unitCost: 6000, requisitionItemId: eggsItem.id },
        ],
      },
      managerId,
    );
    purchaseId = purchase.id;
    expect(purchase.items).toHaveLength(3);

    for (const productId of [flourId, oilId, eggsId]) {
      const requisition = await prisma.requisition.findFirstOrThrow({ where: { items: { some: { productId } } } });
      expect(requisition.status).toBe('FULLY_PURCHASED');
    }
  });

  it('the supplier short-delivers: 50kg flour, 10L oil, 6 trays eggs - first GRN', async () => {
    const received = await receivePurchase(
      purchaseId,
      { items: [{ productId: flourId, receivedQty: 50 }, { productId: oilId, receivedQty: 10 }, { productId: eggsId, receivedQty: 6 }] },
      managerId,
    );
    expect(received.status).toBe('PARTIALLY_RECEIVED');

    const flourLine = received.items.find((i) => i.productId === flourId)!;
    const oilLine = received.items.find((i) => i.productId === oilId)!;
    const eggsLine = received.items.find((i) => i.productId === eggsId)!;
    expect(flourLine.receivedQty.toNumber()).toBe(50);
    expect(oilLine.receivedQty.toNumber()).toBe(10);
    expect(eggsLine.receivedQty.toNumber()).toBe(6);
  });

  it('the remaining oil and eggs arrive later - second GRN linked to the same PO', async () => {
    const received = await receivePurchase(purchaseId, {}, managerId);
    expect(received.status).toBe('RECEIVED');

    const { data: grns } = await listGoodsReceipts({ purchaseId });
    expect(grns).toHaveLength(2);
    const totalEggsReceived = grns.flatMap((g) => g.items).filter((i) => i.productId === eggsId).reduce((s, i) => s + i.receivedQty.toNumber(), 0);
    expect(totalEggsReceived).toBe(10);

    const inventory = await prisma.inventory.findMany({ where: { productId: { in: [flourId, oilId, eggsId] }, warehouseId } });
    expect(inventory.find((i) => i.productId === flourId)!.quantity.toNumber()).toBe(50);
    expect(inventory.find((i) => i.productId === oilId)!.quantity.toNumber()).toBe(20);
    expect(inventory.find((i) => i.productId === eggsId)!.quantity.toNumber()).toBe(10);
  });

  it('2 trays of damaged eggs are returned and correctly adjust stock and returnedQty', async () => {
    const firstGrn = (await listGoodsReceipts({ purchaseId })).data.find((g) => g.items.some((i) => i.productId === eggsId && i.receivedQty.toNumber() === 6))!;
    const eggsGrnItem = firstGrn.items.find((i) => i.productId === eggsId)!;

    // Staff C (who requested the eggs) notices the damage on arrival and requests the return;
    // the manager decides it - decideReturn() refuses to let the same person do both.
    const purchaseReturn = await createReturn(
      { purchaseId, items: [{ goodsReceiptItemId: eggsGrnItem.id, quantity: 2, reason: 'DAMAGED', notes: 'Cracked shells on arrival' }] },
      staffCId,
    );
    const completed = await decideReturn(purchaseReturn.id, true, managerId);
    expect(completed.status).toBe('COMPLETED');

    const inventory = await prisma.inventory.findUnique({ where: { productId_warehouseId: { productId: eggsId, warehouseId } } });
    expect(inventory!.quantity.toNumber()).toBe(8);

    const purchase = await prisma.purchase.findUniqueOrThrow({ where: { id: purchaseId }, include: { items: true } });
    const eggsLine = purchase.items.find((i) => i.productId === eggsId)!;
    expect(eggsLine.receivedQty.toNumber()).toBe(10);
    expect(eggsLine.returnedQty.toNumber()).toBe(2);
    // The PO's own received/ordered accounting is untouched by the return - it's a separate,
    // fully audited reversal, not a rewrite of receiving history.
    expect(purchase.status).toBe('RECEIVED');
  });
});
