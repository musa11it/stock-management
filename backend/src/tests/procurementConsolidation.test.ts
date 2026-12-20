import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, createTestUser, createTestCategory, createTestUnit, createTestWarehouse, createTestProduct, uniqueSuffix } from './helpers';
import { createRequisition, decideRequisition } from '../services/requisition.service';
import { createPurchase } from '../services/purchase.service';

/**
 * Multiple requisitions (from different staff) requesting the SAME product, consolidated into
 * ONE purchase order line, while each requester's contribution stays individually traceable via
 * PurchaseItemAllocation.
 */
describe('consolidating multiple requisitions into one PO line', () => {
  let staffAId: string;
  let staffBId: string;
  let staffCId: string;
  let managerId: string;
  let productId: string;
  let warehouseId: string;
  let supplierId: string;
  let categoryId: string;
  let unitId: string;

  beforeAll(async () => {
    staffAId = (await createTestUser('STAFF')).id;
    staffBId = (await createTestUser('STAFF')).id;
    staffCId = (await createTestUser('STAFF')).id;
    managerId = (await createTestUser('MANAGER')).id;
    const category = await createTestCategory();
    const unit = await createTestUnit();
    const warehouse = await createTestWarehouse();
    const product = await createTestProduct({ categoryId: category.id, unitId: unit.id });
    const supplier = await prisma.supplier.create({ data: { name: `Test Supplier ${uniqueSuffix()}` } });

    categoryId = category.id;
    unitId = unit.id;
    warehouseId = warehouse.id;
    productId = product.id;
    supplierId = supplier.id;
  });

  afterAll(async () => {
    if (!productId) {
      await prisma.$disconnect();
      return;
    }
    await prisma.purchaseItemAllocation.deleteMany({ where: { requisitionItem: { productId } } });
    await prisma.stockMovement.deleteMany({ where: { productId } });
    await prisma.goodsReceiptItem.deleteMany({ where: { productId } });
    await prisma.goodsReceipt.deleteMany({ where: { supplierId } });
    await prisma.purchaseItem.deleteMany({ where: { productId } });
    await prisma.purchase.deleteMany({ where: { supplierId } });
    await prisma.inventoryBatch.deleteMany({ where: { productId } });
    await prisma.inventory.deleteMany({ where: { productId } });
    await prisma.requisitionItem.deleteMany({ where: { productId } });
    await prisma.requisition.deleteMany({ where: { requestedById: { in: [staffAId, staffBId, staffCId] } } });
    await prisma.supplier.deleteMany({ where: { id: supplierId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.unit.deleteMany({ where: { id: unitId } });
    await prisma.warehouse.deleteMany({ where: { id: warehouseId } });
    await prisma.user.deleteMany({ where: { id: { in: [staffAId, staffBId, staffCId, managerId] } } });
    await prisma.$disconnect();
  });

  it('20kg + 30kg + 10kg from three staff requisitions consolidate into one 60kg PO line', async () => {
    const reqA = await createRequisition({ warehouseId, items: [{ productId, quantity: 20 }] }, staffAId);
    const reqB = await createRequisition({ warehouseId, items: [{ productId, quantity: 30 }] }, staffBId);
    const reqC = await createRequisition({ warehouseId, items: [{ productId, quantity: 10 }] }, staffCId);
    for (const r of [reqA, reqB, reqC]) await decideRequisition(r.id, true, managerId);

    const purchase = await createPurchase(
      {
        supplierId,
        warehouseId,
        items: [
          {
            productId,
            quantity: 60,
            unitCost: 500,
            requisitionAllocations: [
              { requisitionItemId: reqA.items[0].id, quantity: 20 },
              { requisitionItemId: reqB.items[0].id, quantity: 30 },
              { requisitionItemId: reqC.items[0].id, quantity: 10 },
            ],
          },
        ],
      },
      managerId,
    );

    expect(purchase.items).toHaveLength(1);
    const line = purchase.items[0];
    expect(line.quantity.toNumber()).toBe(60);
    // Consolidated (>1 source) - the single-link shorthand column stays null; full traceability
    // lives in `allocations` instead.
    expect(line.requisitionItemId).toBeNull();
    expect(line.allocations).toHaveLength(3);

    const byRequisitionItem = new Map(line.allocations.map((a) => [a.requisitionItemId, a.quantity.toNumber()]));
    expect(byRequisitionItem.get(reqA.items[0].id)).toBe(20);
    expect(byRequisitionItem.get(reqB.items[0].id)).toBe(30);
    expect(byRequisitionItem.get(reqC.items[0].id)).toBe(10);

    // Each allocation still carries back to its own requisition/requester for traceability.
    const requesterNames = line.allocations.map((a) => a.requisitionItem.requisition.requestedBy.id).sort();
    expect(requesterNames).toEqual([staffAId, staffBId, staffCId].sort());

    const [refreshedA, refreshedB, refreshedC] = await Promise.all(
      [reqA, reqB, reqC].map((r) => prisma.requisition.findUniqueOrThrow({ where: { id: r.id } })),
    );
    expect(refreshedA.status).toBe('FULLY_PURCHASED');
    expect(refreshedB.status).toBe('FULLY_PURCHASED');
    expect(refreshedC.status).toBe('FULLY_PURCHASED');
  });

  it('rejects allocations that together exceed the PO line quantity', async () => {
    const req = await createRequisition({ warehouseId, items: [{ productId, quantity: 100 }] }, staffAId);
    await decideRequisition(req.id, true, managerId);

    await expect(
      createPurchase(
        {
          supplierId,
          warehouseId,
          items: [{ productId, quantity: 10, unitCost: 500, requisitionAllocations: [{ requisitionItemId: req.items[0].id, quantity: 20 }] }],
        },
        managerId,
      ),
    ).rejects.toThrow(/exceed this line/i);
  });

  it('a single-source line still sets the shorthand requisitionItemId column (backward compatible)', async () => {
    const req = await createRequisition({ warehouseId, items: [{ productId, quantity: 15 }] }, staffAId);
    await decideRequisition(req.id, true, managerId);

    const purchase = await createPurchase(
      { supplierId, warehouseId, items: [{ productId, quantity: 15, unitCost: 500, requisitionItemId: req.items[0].id }] },
      managerId,
    );

    expect(purchase.items[0].requisitionItemId).toBe(req.items[0].id);
    expect(purchase.items[0].allocations).toHaveLength(1);
    expect(purchase.items[0].allocations[0].quantity.toNumber()).toBe(15);
  });

  it('a partial PO (less than the combined outstanding) only allocates what it actually covers, leaving the rest outstanding for a later PO', async () => {
    const reqA = await createRequisition({ warehouseId, items: [{ productId, quantity: 40 }] }, staffAId);
    const reqB = await createRequisition({ warehouseId, items: [{ productId, quantity: 40 }] }, staffBId);
    for (const r of [reqA, reqB]) await decideRequisition(r.id, true, managerId);

    // Only enough budget for 50 of the combined 80kg outstanding - fully cover A's 40kg, partially cover B's 10kg of 40kg.
    const purchase = await createPurchase(
      {
        supplierId,
        warehouseId,
        items: [
          {
            productId,
            quantity: 50,
            unitCost: 500,
            requisitionAllocations: [
              { requisitionItemId: reqA.items[0].id, quantity: 40 },
              { requisitionItemId: reqB.items[0].id, quantity: 10 },
            ],
          },
        ],
      },
      managerId,
    );
    expect(purchase.items[0].quantity.toNumber()).toBe(50);

    const [refreshedA, refreshedB] = await Promise.all([
      prisma.requisitionItem.findUniqueOrThrow({ where: { id: reqA.items[0].id } }),
      prisma.requisitionItem.findUniqueOrThrow({ where: { id: reqB.items[0].id } }),
    ]);
    expect(refreshedA.purchasedQty.toNumber()).toBe(40);
    expect(refreshedB.purchasedQty.toNumber()).toBe(10);

    const requisitionA = await prisma.requisition.findUniqueOrThrow({ where: { id: reqA.id } });
    const requisitionB = await prisma.requisition.findUniqueOrThrow({ where: { id: reqB.id } });
    expect(requisitionA.status).toBe('FULLY_PURCHASED');
    expect(requisitionB.status).toBe('PARTIALLY_PURCHASED');

    // A second PO later covers B's remaining 30kg.
    const purchase2 = await createPurchase(
      { supplierId, warehouseId, items: [{ productId, quantity: 30, unitCost: 500, requisitionItemId: reqB.items[0].id }] },
      managerId,
    );
    expect(purchase2.items[0].quantity.toNumber()).toBe(30);
    const finalB = await prisma.requisition.findUniqueOrThrow({ where: { id: reqB.id } });
    expect(finalB.status).toBe('FULLY_PURCHASED');
  });
});
