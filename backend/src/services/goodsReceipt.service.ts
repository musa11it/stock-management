import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { resolvePagination, buildMeta } from '../utils/pagination';
import { writeAuditLog } from './auditLog.service';
import { applyStockMovement } from './inventory.service';
import { recomputeReceivedPurchase } from './purchase.service';

const goodsReceiptInclude = {
  purchase: { select: { id: true, purchaseNumber: true, status: true } },
  warehouse: true,
  supplier: true,
  receivedBy: { select: { id: true, firstName: true, lastName: true } },
  cancelledBy: { select: { id: true, firstName: true, lastName: true } },
  items: { include: { product: { include: { unit: true } } } },
} satisfies Prisma.GoodsReceiptInclude;

export async function listGoodsReceipts(query: {
  page?: number;
  limit?: number;
  purchaseId?: string;
  warehouseId?: string;
  supplierId?: string;
  dateFrom?: Date;
  dateTo?: Date;
}) {
  const { skip, take, page, limit } = resolvePagination(query);
  const where: Prisma.GoodsReceiptWhereInput = {
    ...(query.purchaseId ? { purchaseId: query.purchaseId } : {}),
    ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
    ...(query.supplierId ? { supplierId: query.supplierId } : {}),
    ...(query.dateFrom || query.dateTo
      ? {
          receivedDate: {
            ...(query.dateFrom ? { gte: query.dateFrom } : {}),
            ...(query.dateTo ? { lte: query.dateTo } : {}),
          },
        }
      : {}),
  };

  const [data, total] = await Promise.all([
    prisma.goodsReceipt.findMany({ where, skip, take, orderBy: { receivedDate: 'desc' }, include: goodsReceiptInclude }),
    prisma.goodsReceipt.count({ where }),
  ]);
  return { data, meta: buildMeta(total, page, limit) };
}

export async function getGoodsReceiptById(id: string) {
  const goodsReceipt = await prisma.goodsReceipt.findUnique({ where: { id }, include: goodsReceiptInclude });
  if (!goodsReceipt) throw AppError.notFound('Goods receipt not found');
  return goodsReceipt;
}

type Client = Prisma.TransactionClient | typeof prisma;

export interface DeletableLine {
  goodsReceiptItemId: string;
  /** Received and not yet deleted. */
  remaining: Prisma.Decimal;
  /** On a supplier return that isn't rejected (requested or completed) - can't also be deleted. */
  onReturn: Prisma.Decimal;
  /** Returns actually completed (stock already sent back) - counts as "done" for the GRN's status. */
  returnedCompleted: Prisma.Decimal;
  /** Left in this delivery's own batch, or null for a legacy receipt with no linked batch. */
  inStock: Prisma.Decimal | null;
  /** What can actually be deleted right now: remaining minus returns, capped by what's still in stock. */
  deletable: Prisma.Decimal;
  /** Already sold/consumed/wasted out of this delivery (0 when unknown). */
  used: Prisma.Decimal;
}

/** Exactly how much of each GRN line can still be deleted, and why the rest can't. Single source for both the delete screen and reverseGoodsReceipt()'s own checks. */
async function computeDeletable(client: Client, items: { id: string; receivedQty: Prisma.Decimal; reversedQty: Prisma.Decimal }[]): Promise<Map<string, DeletableLine>> {
  const ids = items.map((i) => i.id);
  const [returnRows, batches] = await Promise.all([
    client.returnItem.findMany({ where: { goodsReceiptItemId: { in: ids }, return: { status: { not: 'REJECTED' } } }, include: { return: { select: { status: true } } } }),
    client.inventoryBatch.findMany({ where: { goodsReceiptItemId: { in: ids } } }),
  ]);
  const zero = new Prisma.Decimal(0);
  const result = new Map<string, DeletableLine>();
  for (const item of items) {
    const rows = returnRows.filter((r) => r.goodsReceiptItemId === item.id);
    const onReturn = rows.reduce((sum, r) => sum.add(r.quantity), zero);
    const returnedCompleted = rows.filter((r) => r.return.status === 'COMPLETED').reduce((sum, r) => sum.add(r.quantity), zero);
    const batch = batches.find((b) => b.goodsReceiptItemId === item.id);
    const remaining = item.receivedQty.sub(item.reversedQty);
    const afterReturns = Prisma.Decimal.max(remaining.sub(onReturn), zero);
    const inStock = batch ? batch.quantity : null;
    const deletable = inStock ? Prisma.Decimal.min(afterReturns, inStock) : afterReturns;
    result.set(item.id, { goodsReceiptItemId: item.id, remaining, onReturn, returnedCompleted, inStock, deletable, used: afterReturns.sub(deletable) });
  }
  return result;
}

/** For the delete screen: per line, how much can be deleted and why the rest can't (on a return / already used). */
export async function getGoodsReceiptDeletable(id: string) {
  const grn = await prisma.goodsReceipt.findUnique({ where: { id }, include: { items: true } });
  if (!grn) throw AppError.notFound('Goods receipt not found');
  const map = await computeDeletable(prisma, grn.items);
  return grn.items.map((item) => map.get(item.id)!);
}

export interface ReverseGoodsReceiptInput {
  /** Lines (and how much of each) to delete. Omit to delete everything on the GRN that still can be (whatever is on a return or already used stays). */
  items?: { goodsReceiptItemId: string; quantity: number }[];
  reason: string;
}

/**
 * Takes stock that was received by mistake back out - the GRN is never deleted. Per line:
 * removes the quantity from the exact batch that receipt created (not FEFO), un-blends it from
 * the average cost, lowers PurchaseItem.receivedQty (so it can be received again, correctly) and
 * bumps GoodsReceiptItem.reversedQty. Once every line is fully reversed the GRN becomes
 * CANCELLED. Refuses anything already used (sold/consumed/wasted out of that batch) or returned
 * to the supplier - that stock is no longer here to take back.
 */
export async function reverseGoodsReceipt(id: string, input: ReverseGoodsReceiptInput, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const grn = await tx.goodsReceipt.findUnique({ where: { id }, include: { items: { include: { product: true } } } });
    if (!grn) throw AppError.notFound('Goods receipt not found');
    if (grn.status !== 'POSTED') throw AppError.conflict('This goods receipt has already been deleted', 'GRN_NOT_POSTED');

    const itemMap = new Map(grn.items.map((i) => [i.id, i]));
    const deletableMap = await computeDeletable(tx, grn.items);
    const lines = input.items
      ? input.items.map((l) => {
          const item = itemMap.get(l.goodsReceiptItemId);
          if (!item) throw AppError.badRequest('One or more lines do not belong to this goods receipt', 'INVALID_GRN_ITEM');
          return { item, quantity: new Prisma.Decimal(l.quantity) };
        })
      : grn.items.map((item) => ({ item, quantity: deletableMap.get(item.id)!.deletable })).filter((l) => l.quantity.greaterThan(0));
    if (lines.length === 0) {
      throw AppError.badRequest('Nothing on this goods receipt can be deleted - what is left is on a supplier return or already used', 'NOTHING_TO_REVERSE');
    }

    for (const { item, quantity } of lines) {
      const name = item.product.name;
      if (quantity.lessThanOrEqualTo(0)) throw AppError.badRequest(`Quantity to delete for "${name}" must be greater than zero`);

      const info = deletableMap.get(item.id)!;
      if (quantity.greaterThan(info.deletable)) {
        const why = [
          info.onReturn.greaterThan(0) ? `${info.onReturn.toString()} is on a supplier return` : null,
          info.used.greaterThan(0) ? `${info.used.toString()} has already been used (sold, consumed or wasted)` : null,
        ].filter(Boolean);
        throw AppError.conflict(
          `Only ${info.deletable.toString()} of "${name}" on this receipt can be deleted${why.length ? ` (${why.join('; ')})` : ''}`,
          'REVERSAL_EXCEEDS_RECEIVED',
        );
      }
      const batch = await tx.inventoryBatch.findFirst({ where: { goodsReceiptItemId: item.id } });

      await applyStockMovement(tx, {
        productId: item.productId,
        warehouseId: grn.warehouseId,
        type: 'PURCHASE',
        signedQuantity: -quantity.toNumber(),
        unitCost: item.unitCost.toNumber(),
        referenceType: 'PURCHASE',
        referenceId: grn.purchaseId,
        reason: `Deleted from GRN ${grn.grnNumber}: ${input.reason}`,
        createdById: actorId,
        // No linked batch = received before batches were linked to GRN lines and the migration
        // backfill couldn't match it - fall back to FEFO (still refused if stock is insufficient).
        fromBatchId: batch?.id,
      });

      const newReversed = item.reversedQty.add(quantity);
      await tx.goodsReceiptItem.update({ where: { id: item.id }, data: { reversedQty: newReversed } });
      item.reversedQty = newReversed;
      await tx.purchaseItem.update({ where: { id: item.purchaseItemId }, data: { receivedQty: { decrement: quantity } } });

      // receivePurchase() set Product.costPrice to this receipt's cost. If this line is now fully
      // reversed and was the product's latest receipt, fall back to the latest one still standing.
      if (newReversed.greaterThanOrEqualTo(item.receivedQty)) {
        const standing = { productId: item.productId, id: { not: item.id }, goodsReceipt: { status: 'POSTED' as const } };
        const laterReceipts = await tx.goodsReceiptItem.count({ where: { ...standing, createdAt: { gt: item.createdAt } } });
        if (laterReceipts === 0) {
          const fallback = await tx.goodsReceiptItem.findFirst({ where: standing, orderBy: { createdAt: 'desc' } });
          if (fallback) await tx.product.update({ where: { id: item.productId }, data: { costPrice: fallback.unitCost } });
        }
      }
    }

    // Deleted as far as it can be: everything is either deleted or already sent back to the
    // supplier (completed return). A pending return keeps the GRN open - it may still be rejected.
    const fullyReversed =
      grn.items.some((i) => i.reversedQty.greaterThan(0)) &&
      grn.items.every((i) => i.reversedQty.add(deletableMap.get(i.id)!.returnedCompleted).greaterThanOrEqualTo(i.receivedQty));
    if (fullyReversed) {
      await tx.goodsReceipt.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: actorId, cancelReason: input.reason },
      });
    }

    await recomputeReceivedPurchase(tx, grn.purchaseId);

    await writeAuditLog(
      {
        userId: actorId,
        action: fullyReversed ? 'GOODS_RECEIPT_CANCELLED' : 'GOODS_RECEIPT_REVERSED',
        entity: 'GoodsReceipt',
        entityId: id,
        newValue: {
          reason: input.reason,
          lines: lines.map((l) => ({ goodsReceiptItemId: l.item.id, product: l.item.product.name, quantity: l.quantity.toString() })),
        },
      },
      tx,
    );

    return tx.goodsReceipt.findUniqueOrThrow({ where: { id }, include: goodsReceiptInclude });
  });
}
