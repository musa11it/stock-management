import { Prisma, PaymentMethod, SaleStatus } from '@prisma/client';
import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { resolvePagination, buildMeta } from '../utils/pagination';
import { writeAuditLog } from './auditLog.service';
import { applyStockMovement, assertProductWarehouseAssignment, ConsumedBatch } from './inventory.service';
import { generateDocNumber } from '../utils/docNumber';
import { getDefaultWarehouseId } from './warehouse.service';

const person = { select: { id: true, firstName: true, lastName: true, role: { select: { name: true } } } } as const;

const saleInclude = {
  warehouse: true,
  createdBy: person,
  confirmedBy: person,
  items: { include: { product: { include: { unit: true } }, unit: true, menuItem: true } },
  payments: { orderBy: { createdAt: 'asc' }, include: { createdBy: { select: { id: true, firstName: true, lastName: true } } } },
} satisfies Prisma.SaleInclude;

export interface SaleItemInput {
  productId: string;
  /** In `unitId` if given, otherwise in the product's base unit. */
  quantity: number;
  /** The base unit, or one of the product's configured other units (box, roll...). */
  unitId?: string;
  /** Per sold unit. Defaults to the product's configured selling price for that unit. */
  unitPrice?: number;
}

export interface CreateSaleInput {
  warehouseId?: string;
  discount?: number;
  tax?: number;
  paymentMethod?: PaymentMethod;
  customerName?: string;
  customerPhone?: string;
  /** Defaults to the full total. Anything less is credit and needs a customer name. */
  amountPaid?: number;
  items: SaleItemInput[];
}

const round = (n: Prisma.Decimal, places: number) => new Prisma.Decimal(n.toFixed(places));

export async function createSale(input: CreateSaleInput, actorId: string) {
  return prisma.$transaction(
    async (tx) => {
      const warehouseId = input.warehouseId ?? (await getDefaultWarehouseId(tx));
      const products = await tx.product.findMany({
        where: { id: { in: input.items.map((i) => i.productId) } },
        include: { purchaseUnits: true },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      let subtotal = new Prisma.Decimal(0);
      const lines = input.items.map((item) => {
        const product = productMap.get(item.productId);
        if (!product) throw AppError.badRequest('One or more products are invalid', 'INVALID_PRODUCT');
        if (!product.isActive) throw AppError.badRequest(`"${product.name}" is not currently available`, 'PRODUCT_INACTIVE');

        const unitId = item.unitId ?? product.unitId;
        const other = unitId === product.unitId ? undefined : product.purchaseUnits.find((u) => u.unitId === unitId);
        if (unitId !== product.unitId && !other) {
          throw AppError.badRequest(`That unit is not set up for "${product.name}"`, 'INVALID_SALE_UNIT');
        }
        const factor = other?.conversionFactor ?? new Prisma.Decimal(1);
        const listPrice = other?.sellingPrice ?? product.sellingPrice?.mul(factor);
        const unitPrice = item.unitPrice !== undefined ? new Prisma.Decimal(item.unitPrice) : listPrice;
        if (!unitPrice) throw AppError.badRequest(`Set a selling price for "${product.name}"`, 'SELLING_PRICE_REQUIRED');

        const quantity = new Prisma.Decimal(item.quantity);
        const total = round(unitPrice.mul(quantity), 2);
        subtotal = subtotal.add(total);
        return { product, unitId, factor, quantity, unitPrice, total, baseQuantity: round(quantity.mul(factor), 3) };
      });

      const tax = new Prisma.Decimal(input.tax ?? 0);
      const discount = new Prisma.Decimal(input.discount ?? 0);
      const total = subtotal.add(tax).sub(discount);
      if (total.lessThan(0)) throw AppError.badRequest('Discount cannot be more than the sale itself', 'DISCOUNT_TOO_LARGE');

      const amountPaid = input.amountPaid !== undefined ? new Prisma.Decimal(input.amountPaid) : total;
      if (amountPaid.greaterThan(total)) throw AppError.badRequest('Amount paid is more than the total', 'OVERPAID');
      if (amountPaid.lessThan(total) && !input.customerName?.trim()) {
        throw AppError.badRequest('Enter the customer name for a sale on credit', 'CUSTOMER_REQUIRED');
      }

      const method = input.paymentMethod ?? 'CASH';
      const sale = await tx.sale.create({
        data: {
          saleNumber: generateDocNumber('SAL'),
          warehouseId,
          subtotal,
          tax,
          discount,
          total,
          amountPaid,
          paymentMethod: method,
          customerName: input.customerName?.trim() || undefined,
          customerPhone: input.customerPhone?.trim() || undefined,
          createdById: actorId,
          confirmedById: actorId,
          confirmedAt: new Date(),
          status: 'COMPLETED',
          payments: amountPaid.greaterThan(0) ? { create: { amount: amountPaid, method, createdById: actorId } } : undefined,
        },
      });

      for (const line of lines) {
        await assertProductWarehouseAssignment(tx, line.product.id, warehouseId, false);
        const inventory = await tx.inventory.findUniqueOrThrow({
          where: { productId_warehouseId: { productId: line.product.id, warehouseId } },
        });
        // What the stock on the shelf actually cost; the product's cost price for stock that
        // arrived without one (opening stock, count corrections).
        const baseCost = inventory.averageCost.greaterThan(0) ? inventory.averageCost : line.product.costPrice;

        const { consumedBatches } = await applyStockMovement(tx, {
          productId: line.product.id,
          warehouseId,
          type: 'SALE',
          signedQuantity: -line.baseQuantity.toNumber(),
          unitCost: baseCost.toNumber(),
          referenceType: 'SALE',
          referenceId: sale.id,
          reason: `Sale ${sale.saleNumber}`,
          createdById: actorId,
        });

        await tx.saleItem.create({
          data: {
            saleId: sale.id,
            productId: line.product.id,
            unitId: line.unitId,
            conversionFactor: line.factor,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            total: line.total,
            unitCost: round(baseCost.mul(line.factor), 4),
            stockTaken: (consumedBatches ?? []).map((b) => ({
              quantity: b.quantity.toString(),
              unitCost: b.unitCost.toString(),
              expiryDate: b.expiryDate?.toISOString() ?? null,
              batchNumber: b.batchNumber,
            })),
          },
        });
      }

      const created = await tx.sale.findUniqueOrThrow({ where: { id: sale.id }, include: saleInclude });
      await writeAuditLog({ userId: actorId, action: 'SALE_CREATED', entity: 'Sale', entityId: sale.id, newValue: created }, tx);
      return created;
    },
    { timeout: 30_000 },
  );
}

type StoredBatch = { quantity: string; unitCost: string; expiryDate: string | null; batchNumber: string | null };

/**
 * Cancels a sale and puts back exactly what it took out: the recorded SALE movements (never a
 * recalculation from current product settings), with their original batches and expiry dates.
 */
export async function cancelSale(id: string, actorId: string) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT id FROM sales WHERE id = ${id} FOR UPDATE`;
      const sale = await tx.sale.findUnique({ where: { id }, include: { items: true } });
      if (!sale) throw AppError.notFound('Sale not found');
      if (sale.status === 'CANCELLED') throw AppError.conflict('This sale is already cancelled', 'INVALID_SALE_STATUS');

      const movements = await tx.stockMovement.findMany({ where: { referenceType: 'SALE', referenceId: id, type: 'SALE' } });

      // One return per product (a sale may list it twice, e.g. 1 box + 3 pieces).
      const perProduct = new Map<string, { warehouseId: string; quantity: Prisma.Decimal; value: Prisma.Decimal }>();
      for (const m of movements) {
        const entry = perProduct.get(m.productId) ?? { warehouseId: m.warehouseId, quantity: new Prisma.Decimal(0), value: new Prisma.Decimal(0) };
        const quantity = m.quantity.abs();
        entry.quantity = entry.quantity.add(quantity);
        entry.value = entry.value.add(quantity.mul(m.unitCost ?? 0));
        perProduct.set(m.productId, entry);
      }

      for (const [productId, returned] of perProduct) {
        const batches: ConsumedBatch[] = sale.items
          .filter((i) => i.productId === productId)
          .flatMap((i) => (i.stockTaken as StoredBatch[] | null) ?? [])
          .map((b) => ({
            quantity: new Prisma.Decimal(b.quantity),
            unitCost: new Prisma.Decimal(b.unitCost),
            expiryDate: b.expiryDate ? new Date(b.expiryDate) : null,
            batchNumber: b.batchNumber,
          }));
        // Replay the original batches only when they account for the whole quantity.
        const covered = batches.reduce((sum, b) => sum.add(b.quantity), new Prisma.Decimal(0));

        await applyStockMovement(tx, {
          productId,
          warehouseId: returned.warehouseId,
          type: 'ADJUSTMENT',
          signedQuantity: returned.quantity.toNumber(),
          unitCost: returned.value.div(returned.quantity).toNumber(),
          referenceType: 'SALE',
          referenceId: id,
          reason: `Sale ${sale.saleNumber} cancelled - stock returned`,
          createdById: actorId,
          batchesIn: covered.equals(returned.quantity) ? batches : undefined,
        });
      }

      const updated = await tx.sale.update({ where: { id }, data: { status: 'CANCELLED' }, include: saleInclude });
      await writeAuditLog({ userId: actorId, action: 'SALE_CANCELLED', entity: 'Sale', entityId: id }, tx);
      return updated;
    },
    { timeout: 30_000 },
  );
}

export async function listSales(query: {
  page?: number;
  limit?: number;
  status?: SaleStatus;
  warehouseId?: string;
  dateFrom?: Date;
  dateTo?: Date;
  search?: string;
  owing?: boolean;
}) {
  const { skip, take, page, limit } = resolvePagination(query);
  const where: Prisma.SaleWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
    ...(query.owing ? { status: 'COMPLETED', amountPaid: { lt: prisma.sale.fields.total } } : {}),
    ...(query.search
      ? { OR: [{ saleNumber: { contains: query.search, mode: 'insensitive' } }, { customerName: { contains: query.search, mode: 'insensitive' } }] }
      : {}),
    ...(query.dateFrom || query.dateTo
      ? { createdAt: { ...(query.dateFrom ? { gte: query.dateFrom } : {}), ...(query.dateTo ? { lte: query.dateTo } : {}) } }
      : {}),
  };
  const [data, total] = await Promise.all([
    prisma.sale.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, include: saleInclude }),
    prisma.sale.count({ where }),
  ]);
  return { data, meta: buildMeta(total, page, limit) };
}

export async function getSaleById(id: string) {
  const sale = await prisma.sale.findUnique({ where: { id }, include: saleInclude });
  if (!sale) throw AppError.notFound('Sale not found');
  return sale;
}
