import { Prisma, RequisitionStatus } from '@prisma/client';
import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { resolvePagination, buildMeta } from '../utils/pagination';
import { writeAuditLog } from './auditLog.service';
import { generateDocNumber } from '../utils/docNumber';
import { permissionSetHas, userHoldsWildcard } from './authorization.service';
import { applyStockMovement, assertProductWarehouseAssignment, getUsableStock } from './inventory.service';
import { moveStockBetweenWarehouses } from './stock.service';

type TxClient = Prisma.TransactionClient;

const requisitionInclude = {
  requestedBy: { select: { id: true, firstName: true, lastName: true } },
  approvedBy: { select: { id: true, firstName: true, lastName: true } },
  warehouse: true,
  items: {
    include: {
      product: { include: { unit: true } },
      issues: {
        include: { fromWarehouse: { select: { id: true, name: true } }, issuedBy: { select: { id: true, firstName: true, lastName: true } } },
        orderBy: { createdAt: 'asc' },
      },
    },
  },
} satisfies Prisma.RequisitionInclude;

export interface RequisitionItemInput {
  productId: string;
  quantity: number;
  notes?: string;
}

export interface CreateRequisitionInput {
  warehouseId: string;
  reason?: string;
  notes?: string;
  neededByDate?: Date;
  /** DRAFT stays editable/invisible to approvers; SUBMITTED (the default) is immediately ready for review. */
  status?: 'DRAFT' | 'SUBMITTED';
  items: RequisitionItemInput[];
}

export async function listRequisitions(query: {
  page?: number;
  limit?: number;
  status?: RequisitionStatus;
  requestedById?: string;
  warehouseId?: string;
  search?: string;
}) {
  const { skip, take, page, limit } = resolvePagination(query);
  const where: Prisma.RequisitionWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.requestedById ? { requestedById: query.requestedById } : {}),
    ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
    ...(query.search ? { requisitionNumber: { contains: query.search, mode: 'insensitive' } } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.requisition.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, include: requisitionInclude }),
    prisma.requisition.count({ where }),
  ]);
  return { data, meta: buildMeta(total, page, limit) };
}

export async function getRequisitionById(id: string) {
  const requisition = await prisma.requisition.findUnique({ where: { id }, include: requisitionInclude });
  if (!requisition) throw AppError.notFound('Requisition not found');
  return requisition;
}

export async function createRequisition(input: CreateRequisitionInput, actorId: string) {
  const products = await prisma.product.findMany({ where: { id: { in: input.items.map((i) => i.productId) } } });
  if (products.length !== new Set(input.items.map((i) => i.productId)).size) {
    throw AppError.badRequest('One or more products are invalid', 'INVALID_PRODUCT');
  }

  const requisition = await prisma.requisition.create({
    data: {
      requisitionNumber: generateDocNumber('REQ'),
      requestedById: actorId,
      warehouseId: input.warehouseId,
      status: input.status ?? 'SUBMITTED',
      reason: input.reason,
      notes: input.notes,
      neededByDate: input.neededByDate,
      items: {
        create: input.items.map((item) => ({ productId: item.productId, quantity: item.quantity, notes: item.notes })),
      },
    },
    include: requisitionInclude,
  });

  await writeAuditLog({ userId: actorId, action: 'REQUISITION_CREATED', entity: 'Requisition', entityId: requisition.id, newValue: requisition });
  return requisition;
}

export async function updateRequisition(
  id: string,
  input: Partial<Omit<CreateRequisitionInput, 'warehouseId' | 'status'>>,
  actorId: string,
  actorPermissions: string[],
) {
  const existing = await getRequisitionById(id);
  if (existing.status !== 'DRAFT' && existing.status !== 'SUBMITTED') {
    throw AppError.conflict('Only a draft or submitted requisition can be edited', 'REQUISITION_NOT_EDITABLE');
  }
  const isOwner = existing.requestedById === actorId;
  // Editing someone else's requisition is a MANAGER-ish capability - reusing the existing
  // requisitions.approve permission (rather than a role-name check) as the proxy for "can act on
  // requisitions beyond their own", consistent with how every other authorization decision in
  // this app is now permission-based, not role-name-based.
  const canActOnOthers = permissionSetHas(actorPermissions, 'requisitions.approve');
  if (!isOwner && !canActOnOthers) {
    throw AppError.forbidden('You can only edit your own requisitions');
  }

  const requisition = await prisma.$transaction(async (tx) => {
    if (input.items) {
      const products = await tx.product.findMany({ where: { id: { in: input.items.map((i) => i.productId) } } });
      if (products.length !== new Set(input.items.map((i) => i.productId)).size) {
        throw AppError.badRequest('One or more products are invalid', 'INVALID_PRODUCT');
      }
      await tx.requisitionItem.deleteMany({ where: { requisitionId: id } });
      await tx.requisitionItem.createMany({
        data: input.items.map((item) => ({ requisitionId: id, productId: item.productId, quantity: item.quantity, notes: item.notes })),
      });
    }
    return tx.requisition.update({
      where: { id },
      data: { reason: input.reason, notes: input.notes, neededByDate: input.neededByDate },
      include: requisitionInclude,
    });
  });

  await writeAuditLog({ userId: actorId, action: 'REQUISITION_UPDATED', entity: 'Requisition', entityId: id, oldValue: existing, newValue: requisition });
  return requisition;
}

export async function submitRequisition(id: string, actorId: string) {
  const existing = await getRequisitionById(id);
  if (existing.status !== 'DRAFT') {
    throw AppError.conflict('Only a draft requisition can be submitted', 'REQUISITION_NOT_DRAFT');
  }
  if (existing.items.length === 0) {
    throw AppError.badRequest('Add at least one item before submitting', 'NO_ITEMS');
  }
  const requisition = await prisma.requisition.update({ where: { id }, data: { status: 'SUBMITTED' }, include: requisitionInclude });
  await writeAuditLog({ userId: actorId, action: 'REQUISITION_SUBMITTED', entity: 'Requisition', entityId: id, newValue: { status: 'SUBMITTED' } });
  return requisition;
}

export async function decideRequisition(id: string, approve: boolean, actorId: string, rejectedReason?: string) {
  const existing = await getRequisitionById(id);
  if (existing.status !== 'SUBMITTED') {
    throw AppError.conflict('Only a submitted requisition can be approved or rejected', 'REQUISITION_NOT_SUBMITTED');
  }
  // Separation of duties: whoever requested this can't be the one who approves/rejects it, even
  // if they otherwise hold the approve/reject permission - except a full-access ('*') holder, who
  // has nobody above them to approve it and so may decide their own.
  if (existing.requestedById === actorId && !(await userHoldsWildcard(actorId))) {
    throw AppError.forbidden('You cannot approve or reject your own requisition', 'SELF_APPROVAL_NOT_ALLOWED');
  }

  const status: RequisitionStatus = approve ? 'APPROVED' : 'REJECTED';
  const requisition = await prisma.requisition.update({
    where: { id },
    data: {
      status,
      approvedById: actorId,
      approvedAt: new Date(),
      rejectedReason: approve ? null : rejectedReason,
    },
    include: requisitionInclude,
  });

  await writeAuditLog({
    userId: actorId,
    action: approve ? 'REQUISITION_APPROVED' : 'REQUISITION_REJECTED',
    entity: 'Requisition',
    entityId: id,
    newValue: { status },
  });
  return requisition;
}

export async function cancelRequisition(id: string, actorId: string) {
  const existing = await getRequisitionById(id);
  if (!['DRAFT', 'SUBMITTED', 'APPROVED'].includes(existing.status)) {
    throw AppError.conflict('This requisition can no longer be cancelled', 'REQUISITION_NOT_CANCELLABLE');
  }
  const requisition = await prisma.requisition.update({ where: { id }, data: { status: 'CANCELLED' }, include: requisitionInclude });
  await writeAuditLog({ userId: actorId, action: 'REQUISITION_CANCELLED', entity: 'Requisition', entityId: id, newValue: { status: 'CANCELLED' } });
  return requisition;
}

/**
 * Recomputes a requisition's status from how much of each item has been purchased so far.
 * Called from here (n/a) and from purchase.service.ts createPurchase() whenever a PO item is
 * linked to a requisition item via requisitionItemId. Never regresses a REJECTED/CANCELLED/
 * CLOSED requisition - purchasing only ever moves an APPROVED requisition forward.
 */
export async function recomputeRequisitionStatus(tx: TxClient, requisitionId: string): Promise<void> {
  const requisition = await tx.requisition.findUnique({ where: { id: requisitionId }, include: { items: true } });
  if (!requisition) return;
  if (!['APPROVED', 'PARTIALLY_PURCHASED', 'PARTIALLY_FULFILLED', 'FULLY_PURCHASED', 'FULFILLED'].includes(requisition.status)) return;

  // Covered = purchased on a PO + given from existing stock. Purchase-only requisitions keep the
  // original *_PURCHASED statuses; once any stock was issued they read *_FULFILLED instead.
  const covered = (i: (typeof requisition.items)[number]) => i.purchasedQty.add(i.issuedQty);
  const fullyCovered = requisition.items.every((i) => covered(i).greaterThanOrEqualTo(i.quantity));
  const anyCovered = requisition.items.some((i) => covered(i).greaterThan(0));
  const anyIssued = requisition.items.some((i) => i.issuedQty.greaterThan(0));
  const status: RequisitionStatus = fullyCovered
    ? anyIssued
      ? 'FULFILLED'
      : 'FULLY_PURCHASED'
    : anyCovered
      ? anyIssued
        ? 'PARTIALLY_FULFILLED'
        : 'PARTIALLY_PURCHASED'
      : 'APPROVED'; // nothing covered any more (its purchase was cancelled)

  if (status !== requisition.status) {
    await tx.requisition.update({ where: { id: requisitionId }, data: { status } });
  }
}

/** For the "use stock" option: non-expired stock on hand per warehouse for these products. */
export async function getStockAvailability(productIds: string[]) {
  return getUsableStock(prisma, [...new Set(productIds)]);
}

export interface IssueFromStockInput {
  lines: { requisitionItemId: string; fromWarehouseId: string; quantity: number }[];
  notes?: string;
}

/**
 * Fills approved requisition lines from existing stock instead of buying it:
 *   - from the requisition's OWN warehouse -> ISSUE: stock goes down (handed to the requester);
 *   - from ANOTHER warehouse               -> TRANSFER into the requisition's warehouse.
 * Bumps RequisitionItem.issuedQty (so a later PO only covers what is still missing), records a
 * RequisitionIssue per line, and moves the requisition to PARTIALLY_FULFILLED / FULFILLED.
 * All lines succeed together or none do. Expired stock is never handed out.
 */
export async function issueRequisitionFromStock(input: IssueFromStockInput, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const items = await tx.requisitionItem.findMany({
      where: { id: { in: input.lines.map((l) => l.requisitionItemId) } },
      include: { requisition: true, product: true },
    });
    const itemMap = new Map(items.map((i) => [i.id, i]));

    const usable = await getUsableStock(tx, items.map((i) => i.productId));
    const usableLeft = new Map(usable.map((u) => [`${u.productId}:${u.warehouseId}`, u.usable]));
    const drawn = new Map<string, Prisma.Decimal>();
    const touchedRequisitions = new Set<string>();

    for (const line of input.lines) {
      const item = itemMap.get(line.requisitionItemId);
      if (!item) throw AppError.badRequest('One or more requisition lines are invalid', 'INVALID_REQUISITION_ITEM');
      const requisition = item.requisition;
      const name = item.product.name;
      if (!['APPROVED', 'PARTIALLY_PURCHASED', 'PARTIALLY_FULFILLED'].includes(requisition.status)) {
        throw AppError.conflict(`${requisition.requisitionNumber} must be approved before stock can be issued for it`, 'REQUISITION_NOT_APPROVED');
      }

      const quantity = new Prisma.Decimal(line.quantity);
      const outstanding = item.quantity.sub(item.purchasedQty).sub(item.issuedQty).sub(drawn.get(item.id) ?? 0);
      if (quantity.greaterThan(outstanding)) {
        throw AppError.conflict(
          `Only ${outstanding.toString()} of "${name}" is still outstanding on ${requisition.requisitionNumber}`,
          'ISSUE_EXCEEDS_OUTSTANDING',
        );
      }
      drawn.set(item.id, (drawn.get(item.id) ?? new Prisma.Decimal(0)).add(quantity));

      const stockKey = `${item.productId}:${line.fromWarehouseId}`;
      const available = usableLeft.get(stockKey) ?? new Prisma.Decimal(0);
      if (quantity.greaterThan(available)) {
        const warehouse = await tx.warehouse.findUnique({ where: { id: line.fromWarehouseId }, select: { name: true } });
        throw AppError.conflict(
          `Only ${available.toString()} of "${name}" is available (not expired) in ${warehouse?.name ?? 'that warehouse'}`,
          'INSUFFICIENT_STOCK',
        );
      }
      usableLeft.set(stockKey, available.sub(quantity));

      const sameWarehouse = line.fromWarehouseId === requisition.warehouseId;
      const reason = `${sameWarehouse ? 'Issued' : 'Transferred'} for requisition ${requisition.requisitionNumber}${input.notes ? `: ${input.notes}` : ''}`;
      let unitCost: number | undefined;

      if (sameWarehouse) {
        await assertProductWarehouseAssignment(tx, item.productId, line.fromWarehouseId, false);
        const inventory = await tx.inventory.findUnique({ where: { productId_warehouseId: { productId: item.productId, warehouseId: line.fromWarehouseId } } });
        unitCost = inventory?.averageCost.toNumber();
        await applyStockMovement(tx, {
          productId: item.productId,
          warehouseId: line.fromWarehouseId,
          type: 'CONSUMPTION',
          signedQuantity: -quantity.toNumber(),
          unitCost,
          reason,
          createdById: actorId,
          referenceType: 'REQUISITION',
          referenceId: requisition.id,
        });
      } else {
        const moved = await moveStockBetweenWarehouses(tx, {
          productId: item.productId,
          fromWarehouseId: line.fromWarehouseId,
          toWarehouseId: requisition.warehouseId,
          quantity: quantity.toNumber(),
          notes: reason,
          userId: actorId,
          referenceType: 'REQUISITION',
          referenceId: requisition.id,
        });
        unitCost = moved.unitCost;
      }

      await tx.requisitionItem.update({ where: { id: item.id }, data: { issuedQty: { increment: quantity } } });
      await tx.requisitionIssue.create({
        data: {
          requisitionItemId: item.id,
          fromWarehouseId: line.fromWarehouseId,
          mode: sameWarehouse ? 'ISSUE' : 'TRANSFER',
          quantity,
          unitCost,
          issuedById: actorId,
          notes: input.notes,
        },
      });
      touchedRequisitions.add(requisition.id);
    }

    for (const requisitionId of touchedRequisitions) await recomputeRequisitionStatus(tx, requisitionId);

    await writeAuditLog(
      {
        userId: actorId,
        action: 'REQUISITION_ISSUED_FROM_STOCK',
        entity: 'Requisition',
        entityId: [...touchedRequisitions].join(','),
        newValue: { lines: input.lines, notes: input.notes },
      },
      tx,
    );

    return tx.requisition.findMany({ where: { id: { in: [...touchedRequisitions] } }, include: requisitionInclude });
  });
}
