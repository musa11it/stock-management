import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, createTestUser, createTestCategory, createTestUnit, createTestWarehouse, createTestProduct, uniqueSuffix } from './helpers';
import { createPurchase, receivePurchase } from '../services/purchase.service';
import { createProduct, updateProduct } from '../services/product.service';

describe('purchase units: purchase unit -> base/stock unit conversion', () => {
  let userId: string;
  let categoryId: string;
  let pieceUnitId: string;
  let trayUnitId: string;
  let boxUnitId: string;
  let warehouseId: string;
  let supplierId: string;
  let eggsId: string;

  beforeAll(async () => {
    const user = await createTestUser('MANAGER');
    const category = await createTestCategory();
    const piece = await createTestUnit();
    const tray = await createTestUnit();
    const box = await createTestUnit();
    const warehouse = await createTestWarehouse();
    const supplier = await prisma.supplier.create({ data: { name: `Test Supplier ${uniqueSuffix()}` } });
    const eggs = await createTestProduct({ categoryId: category.id, unitId: piece.id, costPrice: 0 });

    userId = user.id;
    categoryId = category.id;
    pieceUnitId = piece.id;
    trayUnitId = tray.id;
    boxUnitId = box.id;
    warehouseId = warehouse.id;
    supplierId = supplier.id;
    eggsId = eggs.id;

    // 1 Tray = 30 Piece.
    await prisma.productPurchaseUnit.create({ data: { productId: eggsId, unitId: trayUnitId, conversionFactor: 30 } });
  });

  afterAll(async () => {
    if (!eggsId) {
      await prisma.$disconnect();
      return;
    }
    await prisma.stockMovement.deleteMany({ where: { productId: eggsId } });
    await prisma.goodsReceiptItem.deleteMany({ where: { productId: eggsId } });
    await prisma.goodsReceipt.deleteMany({ where: { supplierId } });
    await prisma.purchaseItem.deleteMany({ where: { productId: eggsId } });
    await prisma.purchase.deleteMany({ where: { supplierId } });
    await prisma.inventoryBatch.deleteMany({ where: { productId: eggsId } });
    await prisma.inventory.deleteMany({ where: { productId: eggsId } });
    await prisma.productPurchaseUnit.deleteMany({ where: { productId: eggsId } });
    await prisma.supplier.deleteMany({ where: { id: supplierId } });
    await prisma.product.deleteMany({ where: { id: eggsId } });
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.unit.deleteMany({ where: { id: { in: [pieceUnitId, trayUnitId, boxUnitId] } } });
    await prisma.warehouse.deleteMany({ where: { id: warehouseId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it('purchasing 2 Tray @ 6,000/Tray converts and stores everything in the base unit (Piece)', async () => {
    const purchase = await createPurchase(
      {
        supplierId,
        warehouseId,
        items: [{ productId: eggsId, quantity: 2, unitCost: 6000, purchaseUnitId: trayUnitId }],
      },
      userId,
    );

    const item = purchase.items[0];
    // 2 Tray * 30 = 60 Piece; 6,000/Tray / 30 = 200/Piece; total either way = 12,000.
    expect(item.quantity.toNumber()).toBe(60);
    expect(item.unitCost.toNumber()).toBe(200);
    expect(item.total.toNumber()).toBe(12000);
    // The purchase-unit entry is remembered as-is for display/history.
    expect(item.purchaseUnitId).toBe(trayUnitId);
    expect(item.purchaseQuantity!.toNumber()).toBe(2);
    expect(item.purchaseUnitCost!.toNumber()).toBe(6000);
    expect(item.conversionFactor!.toNumber()).toBe(30);

    expect(purchase.subtotal.toNumber()).toBe(12000);
    expect(purchase.total.toNumber()).toBe(12000);
  });

  it('receiving increases inventory by the converted base-unit quantity (60 Piece, not 2 Tray) and settles costPrice per Piece', async () => {
    const purchase = await createPurchase(
      {
        supplierId,
        warehouseId,
        items: [{ productId: eggsId, quantity: 2, unitCost: 6000, purchaseUnitId: trayUnitId }],
      },
      userId,
    );

    const received = await receivePurchase(purchase.id, {}, userId);
    expect(received.status).toBe('RECEIVED');

    const inventory = await prisma.inventory.findUnique({ where: { productId_warehouseId: { productId: eggsId, warehouseId } } });
    expect(inventory!.quantity.toNumber()).toBeGreaterThanOrEqual(60);

    const movement = await prisma.stockMovement.findFirst({
      where: { productId: eggsId, referenceId: purchase.id, type: 'PURCHASE' },
    });
    expect(movement!.quantity.toNumber()).toBe(60);
    expect(movement!.unitCost!.toNumber()).toBe(200);

    const product = await prisma.product.findUnique({ where: { id: eggsId } });
    expect(product!.costPrice.toNumber()).toBe(200);

    const batch = await prisma.inventoryBatch.findFirst({ where: { productId: eggsId, warehouseId, quantity: { gt: 0 } }, orderBy: { createdAt: 'desc' } });
    expect(batch!.unitCost.toNumber()).toBe(200);
  });

  it('rejects a purchase unit that is not configured for the product', async () => {
    await expect(
      createPurchase(
        { supplierId, warehouseId, items: [{ productId: eggsId, quantity: 1, unitCost: 100, purchaseUnitId: boxUnitId }] },
        userId,
      ),
    ).rejects.toThrow(/not configured/i);
  });

  it('a purchase entered directly in the base unit (no purchaseUnitId) behaves exactly as before', async () => {
    const purchase = await createPurchase({ supplierId, warehouseId, items: [{ productId: eggsId, quantity: 60, unitCost: 200 }] }, userId);
    const item = purchase.items[0];
    expect(item.quantity.toNumber()).toBe(60);
    expect(item.unitCost.toNumber()).toBe(200);
    expect(item.purchaseUnitId).toBeNull();
    expect(item.purchaseQuantity).toBeNull();
    expect(item.purchaseUnitCost).toBeNull();
    expect(item.conversionFactor).toBeNull();
  });
});

describe('product purchase-unit configuration', () => {
  let userId: string;
  let categoryId: string;
  let pieceUnitId: string;
  let trayUnitId: string;
  let cartonUnitId: string;
  let productId: string | undefined;

  beforeAll(async () => {
    const user = await createTestUser('MANAGER');
    const category = await createTestCategory();
    const piece = await createTestUnit();
    const tray = await createTestUnit();
    const carton = await createTestUnit();

    userId = user.id;
    categoryId = category.id;
    pieceUnitId = piece.id;
    trayUnitId = tray.id;
    cartonUnitId = carton.id;
  });

  afterAll(async () => {
    if (productId) {
      await prisma.productPurchaseUnit.deleteMany({ where: { productId } });
      await prisma.product.deleteMany({ where: { id: productId } });
    }
    await prisma.category.deleteMany({ where: { id: categoryId } });
    await prisma.unit.deleteMany({ where: { id: { in: [pieceUnitId, trayUnitId, cartonUnitId] } } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it('creating a product with purchaseUnits persists them, converted relative to its base unit', async () => {
    const product = await createProduct(
      {
        name: `Eggs ${uniqueSuffix()}`,
        categoryId,
        unitId: pieceUnitId,
        purchaseUnits: [{ unitId: trayUnitId, conversionFactor: 30 }],
      },
      userId,
    );
    productId = product.id;

    expect(product.purchaseUnits).toHaveLength(1);
    expect(product.purchaseUnits[0].unitId).toBe(trayUnitId);
    expect(product.purchaseUnits[0].conversionFactor.toNumber()).toBe(30);
  });

  it("rejects a purchase unit that's the same as the product's own base unit", async () => {
    await expect(
      createProduct({ name: `Bad ${uniqueSuffix()}`, categoryId, unitId: pieceUnitId, purchaseUnits: [{ unitId: pieceUnitId, conversionFactor: 1 }] }, userId),
    ).rejects.toThrow(/base unit/i);
  });

  it('updating with a new purchaseUnits array replaces the old one entirely', async () => {
    const updated = await updateProduct(productId!, { purchaseUnits: [{ unitId: cartonUnitId, conversionFactor: 12 }] }, userId);
    expect(updated.purchaseUnits).toHaveLength(1);
    expect(updated.purchaseUnits[0].unitId).toBe(cartonUnitId);
    expect(updated.purchaseUnits[0].conversionFactor.toNumber()).toBe(12);
  });

  it('omitting purchaseUnits on update leaves the existing configuration untouched', async () => {
    const updated = await updateProduct(productId!, { costPrice: 50 }, userId);
    expect(updated.purchaseUnits).toHaveLength(1);
    expect(updated.purchaseUnits[0].unitId).toBe(cartonUnitId);
  });
});
