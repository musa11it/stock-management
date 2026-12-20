import { Prisma, PurchaseReturnStatus, ReturnReason } from '@prisma/client';
import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { resolvePagination, buildMeta } from '../utils/pagination';
import { writeAuditLog } from './auditLog.service';
import { applyStockMovement } from './inventory.service';
import { generateDocNumber } from '../utils/docNumber';
import { userHoldsWildcard } from './authorization.service';

const returnInclude = {
  purchase: { select: { id: true, purchaseNumber: true } },
  supplier: true,
  warehouse: true,
  requestedBy: { select: { id: true, firstName: true, lastName: true } },
  approvedBy: { select: { id: true, firstName: true, lastName: true } },
  items: { include: { product: { include: { unit: true } }, goodsReceiptItem: { include: { goodsReceipt: true } } } },
} satisfies Prisma.PurchaseReturnInclude;

export interface ReturnItemInput {
  goodsReceiptItemId: string;
  quantity: number;
  reason: ReturnReason;
  notes?: string;
}

export interface CreateReturnInput {
  purchaseId: string;
  notes?: string;
  items: ReturnItemInput[];
}

export async function listReturns(query: {
  page?: number;
  limit?: number;
  status?: PurchaseReturnStatus;
  purchaseId?: string;
  warehouseId?: string;
  supplierId?: string;
}) {
  const { skip, take, page, limit } = resolvePagination(query);
  const where: Prisma.PurchaseReturnWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.purchaseId ? { purchaseId: query.purchaseId } : {}),
    ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
    ...(query.supplierId ? { supplierId: query.supplierId } : {}),
  };
  const [data, total] = await Promise.all([
    prisma.purchaseReturn.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, include: returnInclude }),
    prisma.purchaseReturn.count({ where }),
  ]);
  return { data, meta: buildMeta(total, page, limit) };
}

export async function getReturnById(id: string) {
  const purchaseReturn = await prisma.purchaseReturn.findUnique({ where: { id }, include: returnInclude });
  if (!purchaseReturn) throw AppError.notFound('Return not found');
  return purchaseReturn;
}

/** Sum of quantity already requested/approved/completed (i.e. not REJECTED) against a GRN item, across all returns. */
async function alreadyReturnedQty(tx: Prisma.TransactionClient, goodsReceiptItemId: string): Promise<Prisma.Decimal> {
  const items = await tx.returnItem.findMany({
    where: { goodsReceiptItemId, return: { status: { not: 'REJECTED' } } },
    select: { quantity: true },
  });
  return items.reduce((sum, i) => sum.add(i.quantity), new Prisma.Decimal(0));
}

export async function createReturn(input: CreateReturnInput, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({ where: { id: input.purchaseId } });
    if (!purchase) throw AppError.notFound('Purchase not found');

    const grnItems = await tx.goodsReceiptItem.findMany({
      where: { id: { in: input.items.map((i) => i.goodsReceiptItemId) }, goodsReceipt: { purchaseId: input.purchaseId } },
    });
    if (grnItems.length !== new Set(input.items.map((i) => i.goodsReceiptItemId)).size) {
      throw AppError.badRequest('One or more receipt lines are invalid for this purchase', 'INVALID_GRN_ITEM');
    }
    const grnItemMap = new Map(grnItems.map((i) => [i.id, i]));

    for (const item of input.items) {
      const grnItem = grnItemMap.get(item.goodsReceiptItemId)!;
      const already = await alreadyReturnedQty(tx, item.goodsReceiptItemId);
      const available = grnItem.receivedQty.sub(grnItem.reversedQty).sub(already);
      if (new Prisma.Decimal(item.quantity).greaterThan(available)) {
        throw AppError.conflict(
          `Return quantity exceeds what's available to return for this delivery line (available: ${available.toString()})`,
          'RETURN_QUANTITY_EXCEEDED',
        );
      }
    }

    const purchaseReturn = await tx.purchaseReturn.create({
      data: {
        returnNumber: generateDocNumber('RET'),
        purchaseId: input.purchaseId,
        supplierId: purchase.supplierId,
        warehouseId: purchase.warehouseId,
        requestedById: actorId,
        notes: input.notes,
        items: {
          create: input.items.map((item) => ({
            goodsReceiptItemId: item.goodsReceiptItemId,
            productId: grnItemMap.get(item.goodsReceiptItemId)!.productId,
            quantity: item.quantity,
            reason: item.reason,
            notes: item.notes,
          })),
        },
      },
      include: returnInclude,
    });

    await writeAuditLog(
      { userId: actorId, action: 'RETURN_REQUESTED', entity: 'PurchaseReturn', entityId: purchaseReturn.id, newValue: purchaseReturn },
      tx,
    );
    return purchaseReturn;
  });
}

/**
 * REQUESTED -> REJECTED (no stock effect) or REQUESTED -> COMPLETED (posts the reversing stock
 * movement and bumps PurchaseItem.returnedQty). Mirrors wastage.service.ts reviewWastage(): the
 * only existing approval-workflow precedent in this codebase collapses "approved" and "the stock
 * effect actually happened" into one decision, rather than a separate APPROVED-then-COMPLETED
 * step - PurchaseReturnStatus.APPROVED is kept in the schema for fidelity/future use but this
 * service jumps straight to COMPLETED on approval.
 */
export async function decideReturn(id: string, approve: boolean, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const purchaseReturn = await tx.purchaseReturn.findUnique({ where: { id }, include: { items: { include: { goodsReceiptItem: true } } } });
    if (!purchaseReturn) throw AppError.notFound('Return not found');
    if (purchaseReturn.status !== 'REQUESTED') {
      throw AppError.conflict('This return has already been decided', 'ALREADY_DECIDED');
    }
    // Separation of duties: whoever requested this return can't be the one who approves it -
    // except a full-access ('*') holder (same exception as requisition.service.ts decideRequisition()).
    if (purchaseReturn.requestedById === actorId && !(await userHoldsWildcard(actorId))) {
      throw AppError.forbidden('You cannot approve or reject your own return request', 'SELF_APPROVAL_NOT_ALLOWED');
    }

    if (approve) {
      for (const item of purchaseReturn.items) {
        await applyStockMovement(tx, {
          productId: item.productId,
          warehouseId: purchaseReturn.warehouseId,
          type: 'RETURN_TO_SUPPLIER',
          signedQuantity: -item.quantity.toNumber(),
          unitCost: item.goodsReceiptItem.unitCost.toNumber(),
          referenceType: 'RETURN',
          referenceId: purchaseReturn.id,
          reason: `Return ${purchaseReturn.returnNumber} to supplier`,
          createdById: actorId,
        });

        await tx.purchaseItem.update({
          where: { id: item.goodsReceiptItem.purchaseItemId },
          data: { returnedQty: { increment: item.quantity } },
        });
      }
    }

    const status: PurchaseReturnStatus = approve ? 'COMPLETED' : 'REJECTED';
    const updated = await tx.purchaseReturn.update({
      where: { id },
      data: {
        status,
        approvedById: actorId,
        approvedAt: new Date(),
        completedAt: approve ? new Date() : null,
      },
      include: returnInclude,
    });

    await writeAuditLog(
      { userId: actorId, action: approve ? 'RETURN_COMPLETED' : 'RETURN_REJECTED', entity: 'PurchaseReturn', entityId: id, newValue: { status } },
      tx,
    );
    return updated;
  });
}
