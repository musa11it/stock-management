import { Prisma, PurchaseStatus } from '@prisma/client';
import { getDefaultWarehouseId } from './warehouse.service';
import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { resolvePagination, buildMeta } from '../utils/pagination';
import { writeAuditLog } from './auditLog.service';
import { applyStockMovement, assertProductWarehouseAssignment } from './inventory.service';
import { generateDocNumber } from '../utils/docNumber';
import { recomputeRequisitionStatus } from './requisition.service';

const requisitionItemTraceInclude = {
  requisition: { select: { id: true, requisitionNumber: true, requestedBy: { select: { id: true, firstName: true, lastName: true } } } },
} satisfies Prisma.RequisitionItemInclude;

const purchaseInclude = {
  supplier: true,
  warehouse: true,
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  payments: { orderBy: { createdAt: 'asc' }, include: { createdBy: { select: { id: true, firstName: true, lastName: true } } } },
  items: {
    include: {
      product: { include: { unit: true } },
      purchaseUnit: true,
      requisitionItem: { include: requisitionItemTraceInclude },
      // Full per-requester breakdown when this line consolidates several requisitions - see
      // PurchaseItemAllocation. Empty for an ad hoc line.
      allocations: { include: { requisitionItem: { include: requisitionItemTraceInclude } } },
    },
  },
} satisfies Prisma.PurchaseInclude;

export interface PurchaseItemInput {
  productId: string;
  /**
   * In the product's base/stock unit - UNLESS `purchaseUnitId` is set, in which case this is in
   * that purchase unit instead (e.g. 2 for "2 Tray"). Either way, `total` ends up the same:
   * quantity * unitCost = purchaseQuantity * purchaseUnitCost.
   */
  quantity: number;
  /** Same duality as `quantity`: base-unit cost, or cost per `purchaseUnitId` if set. */
  unitCost: number;
  /**
   * Optional: a Unit configured as one of this product's ProductPurchaseUnit options (e.g.
   * "Tray" for Eggs). When set, `quantity`/`unitCost` above are read as purchase-unit values and
   * converted to the product's base unit using that option's conversionFactor. Omit (the
   * pre-existing behavior) to enter quantity/cost directly in the base unit.
   */
  purchaseUnitId?: string;
  /** Optional supplier lot label, carried onto the InventoryBatch created when this item is received. */
  batchNumber?: string;
  /**
   * Optional, single-requisition convenience: the RequisitionItem this whole line fulfills. When
   * set, equivalent to `requisitionAllocations: [{ requisitionItemId, quantity: <this line's
   * quantity> }]`. Ignored if `requisitionAllocations` is also given. Omit for an ad hoc PO line
   * not sourced from a requisition - the original, still fully supported shape.
   */
  requisitionItemId?: string;
  /**
   * General form: how this line's quantity (base-unit terms, after purchase-unit conversion) is
   * distributed across one or more requisition items - e.g. one "60kg flour" line consolidating
   * 3 staff members' 20kg/30kg/10kg requests. Each requisition referenced must be APPROVED or
   * PARTIALLY_PURCHASED; the sum of allocation quantities must not exceed this line's own
   * quantity. On success, each referenced RequisitionItem.purchasedQty is bumped by its
   * allocation - see createPurchase(). Omit (or pass a single entry) for the common
   * single-requisition case; `requisitionItemId` above is a shorthand for exactly that.
   */
  requisitionAllocations?: { requisitionItemId: string; quantity: number }[];
}

/** One resolved `requisitionItemId`/`requisitionAllocations` pairing, always in base-unit quantity. */
interface ResolvedAllocation {
  requisitionItemId: string;
  quantity: number;
}

/** `PurchaseItemInput` after purchase-unit conversion - always in the product's base unit. */
interface ResolvedPurchaseItem {
  productId: string;
  quantity: number;
  unitCost: number;
  batchNumber?: string;
  purchaseUnitId: string | null;
  purchaseQuantity: number | null;
  purchaseUnitCost: number | null;
  conversionFactor: number | null;
  /** Normalized from requisitionItemId/requisitionAllocations - see resolvePurchaseItems(). */
  requisitionAllocations: ResolvedAllocation[];
}

/**
 * Converts each item's quantity/unitCost from its purchase unit to the product's base/stock
 * unit, using that product's configured ProductPurchaseUnit (see product.service.ts). Items with
 * no purchaseUnitId pass through unchanged - the original, still fully supported shape.
 */
async function resolvePurchaseItems(client: Prisma.TransactionClient | typeof prisma, items: PurchaseItemInput[]): Promise<ResolvedPurchaseItem[]> {
  const withPurchaseUnit = items.filter((i) => i.purchaseUnitId);
  const conversions =
    withPurchaseUnit.length > 0
      ? await client.productPurchaseUnit.findMany({
          where: { OR: withPurchaseUnit.map((i) => ({ productId: i.productId, unitId: i.purchaseUnitId! })) },
        })
      : [];
  const conversionMap = new Map(conversions.map((c) => [`${c.productId}:${c.unitId}`, c.conversionFactor]));

  return items.map((item) => {
    // requisitionAllocations always wins when present (the general, consolidating form);
    // requisitionItemId is just shorthand for "this whole line goes to one requisition item".
    // Allocation quantities are always already in base-unit terms - RequisitionItem.quantity
    // never uses purchase units - so no conversion is needed here.
    const requisitionAllocations: ResolvedAllocation[] =
      item.requisitionAllocations && item.requisitionAllocations.length > 0
        ? item.requisitionAllocations
        : item.requisitionItemId
          ? [{ requisitionItemId: item.requisitionItemId, quantity: item.quantity }]
          : [];

    if (!item.purchaseUnitId) {
      return {
        productId: item.productId,
        quantity: item.quantity,
        unitCost: item.unitCost,
        batchNumber: item.batchNumber,
        purchaseUnitId: null,
        purchaseQuantity: null,
        purchaseUnitCost: null,
        conversionFactor: null,
        requisitionAllocations,
      };
    }

    const factor = conversionMap.get(`${item.productId}:${item.purchaseUnitId}`);
    if (!factor) {
      throw AppError.badRequest('Selected purchase unit is not configured for this product', 'INVALID_PURCHASE_UNIT');
    }
    const factorDecimal = new Prisma.Decimal(factor);

    return {
      productId: item.productId,
      quantity: factorDecimal.mul(item.quantity).toNumber(),
      unitCost: new Prisma.Decimal(item.unitCost).div(factorDecimal).toNumber(),
      batchNumber: item.batchNumber,
      purchaseUnitId: item.purchaseUnitId,
      purchaseQuantity: item.quantity,
      purchaseUnitCost: item.unitCost,
      conversionFactor: factorDecimal.toNumber(),
      requisitionAllocations,
    };
  });
}

/**
 * Validates every resolved item's requisitionAllocations against their requisitions - each
 * referenced requisition must be APPROVED/PARTIALLY_PURCHASED, each allocation's quantity must
 * fit within that requisition item's remaining (quantity - purchasedQty), and a line's
 * allocations together must not exceed that line's own quantity (the "consolidated" case: several
 * requisition items rolled into one PO line still can't add up to more than what's on the line).
 * Run before anything is written, inside the same transaction as the purchase create/update, so a
 * PO that fails validation never partially consumes a requisition's remaining quantity.
 */
async function validateRequisitionAllocations(tx: Prisma.TransactionClient, items: ResolvedPurchaseItem[]): Promise<void> {
  const allAllocations = items.flatMap((i) => i.requisitionAllocations);
  if (allAllocations.length === 0) return;

  for (const item of items) {
    if (item.requisitionAllocations.length === 0) continue;
    const allocatedTotal = item.requisitionAllocations.reduce((sum, a) => sum.add(a.quantity), new Prisma.Decimal(0));
    if (allocatedTotal.greaterThan(new Prisma.Decimal(item.quantity).plus(0.0005))) {
      throw AppError.badRequest(
        `Requisition allocations for "${item.productId}" (${allocatedTotal.toString()}) exceed this line's own quantity (${item.quantity})`,
        'ALLOCATION_EXCEEDS_LINE_QUANTITY',
      );
    }
  }

  const requisitionItems = await tx.requisitionItem.findMany({
    where: { id: { in: allAllocations.map((a) => a.requisitionItemId) } },
    include: { requisition: true },
  });
  const requisitionItemMap = new Map(requisitionItems.map((ri) => [ri.id, ri]));

  // Several allocations across different PO lines can target the same requisition item (unusual
  // but not invalid - e.g. two separate lines both partially fulfilling it); track their combined
  // draw against that item's single remaining balance rather than checking each in isolation.
  const drawnSoFar = new Map<string, Prisma.Decimal>();
  for (const allocation of allAllocations) {
    const requisitionItem = requisitionItemMap.get(allocation.requisitionItemId);
    if (!requisitionItem) throw AppError.badRequest('One or more requisition items are invalid', 'INVALID_REQUISITION_ITEM');
    if (!['APPROVED', 'PARTIALLY_PURCHASED', 'PARTIALLY_FULFILLED'].includes(requisitionItem.requisition.status)) {
      throw AppError.conflict('This requisition item is not approved for purchasing', 'REQUISITION_NOT_APPROVED');
    }
    // issuedQty = already given from existing stock (requisition.service.ts issueRequisitionFromStock()).
    const remaining = requisitionItem.quantity
      .sub(requisitionItem.purchasedQty)
      .sub(requisitionItem.issuedQty)
      .sub(drawnSoFar.get(allocation.requisitionItemId) ?? 0);
    if (new Prisma.Decimal(allocation.quantity).greaterThan(remaining)) {
      throw AppError.conflict(
        `Requested quantity exceeds what remains on requisition ${requisitionItem.requisition.requisitionNumber} for this item (remaining: ${remaining.toString()})`,
        'REQUISITION_QUANTITY_EXCEEDED',
      );
    }
    drawnSoFar.set(allocation.requisitionItemId, (drawnSoFar.get(allocation.requisitionItemId) ?? new Prisma.Decimal(0)).add(allocation.quantity));
  }
}

/**
 * Once a PurchaseItem row exists, records its requisition breakdown (one PurchaseItemAllocation
 * per requisition item it draws from) and bumps each RequisitionItem.purchasedQty accordingly.
 * Returns the set of requisitionIds touched, so the caller can recompute their status once after
 * all lines are processed. Assumes validateRequisitionAllocations() already passed.
 */
async function applyRequisitionAllocations(tx: Prisma.TransactionClient, purchaseItemId: string, allocations: ResolvedAllocation[]): Promise<Set<string>> {
  const touchedRequisitionIds = new Set<string>();
  for (const allocation of allocations) {
    await tx.purchaseItemAllocation.create({
      data: { purchaseItemId, requisitionItemId: allocation.requisitionItemId, quantity: allocation.quantity },
    });
    const requisitionItem = await tx.requisitionItem.update({
      where: { id: allocation.requisitionItemId },
      data: { purchasedQty: { increment: allocation.quantity } },
    });
    touchedRequisitionIds.add(requisitionItem.requisitionId);
  }
  return touchedRequisitionIds;
}

/** Gives back the requisition quantities a purchase had claimed (it was cancelled or its lines replaced). */
async function releaseRequisitionAllocations(tx: Prisma.TransactionClient, purchaseId: string): Promise<Set<string>> {
  const allocations = await tx.purchaseItemAllocation.findMany({ where: { purchaseItem: { purchaseId } } });
  const touched = new Set<string>();
  for (const allocation of allocations) {
    const item = await tx.requisitionItem.update({
      where: { id: allocation.requisitionItemId },
      data: { purchasedQty: { decrement: allocation.quantity } },
    });
    touched.add(item.requisitionId);
  }
  await tx.purchaseItemAllocation.deleteMany({ where: { purchaseItem: { purchaseId } } });
  return touched;
}

export interface CreatePurchaseInput {
  supplierId: string;
  /** Optional: defaults to the company's main store. */
  warehouseId?: string;
  invoiceNumber?: string;
  purchaseDate?: Date;
  tax?: number;
  discount?: number;
  notes?: string;
  items: PurchaseItemInput[];
}

function computeTotals(items: ResolvedPurchaseItem[], tax = 0, discount = 0) {
  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0);
  const total = subtotal + tax - discount;
  return { subtotal, total };
}

export async function listPurchases(query: {
  page?: number;
  limit?: number;
  status?: PurchaseStatus;
  supplierId?: string;
  warehouseId?: string;
  search?: string;
}) {
  const { skip, take, page, limit } = resolvePagination(query);
  const where: Prisma.PurchaseWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.supplierId ? { supplierId: query.supplierId } : {}),
    ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
    ...(query.search
      ? { OR: [{ purchaseNumber: { contains: query.search, mode: 'insensitive' } }, { invoiceNumber: { contains: query.search, mode: 'insensitive' } }] }
      : {}),
  };

  const [data, total] = await Promise.all([
    prisma.purchase.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, include: purchaseInclude }),
    prisma.purchase.count({ where }),
  ]);
  return { data, meta: buildMeta(total, page, limit) };
}

export async function getPurchaseById(id: string) {
  const purchase = await prisma.purchase.findUnique({ where: { id }, include: purchaseInclude });
  if (!purchase) throw AppError.notFound('Purchase not found');
  return purchase;
}

export async function createPurchase(rawInput: CreatePurchaseInput, actorId: string) {
  const input = { ...rawInput, warehouseId: rawInput.warehouseId ?? (await getDefaultWarehouseId()) };
  // Both must be this company's own (the queries are company-scoped).
  const [supplier, warehouse] = await Promise.all([
    prisma.supplier.findUnique({ where: { id: input.supplierId } }),
    prisma.warehouse.findUnique({ where: { id: input.warehouseId } }),
  ]);
  if (!supplier) throw AppError.badRequest('Vendor not found', 'INVALID_SUPPLIER');
  if (!warehouse) throw AppError.badRequest('Warehouse not found', 'INVALID_WAREHOUSE');
  const products = await prisma.product.findMany({ where: { id: { in: input.items.map((i) => i.productId) } } });
  if (products.length !== new Set(input.items.map((i) => i.productId)).size) {
    throw AppError.badRequest('One or more products are invalid', 'INVALID_PRODUCT');
  }

  // A purchase can be a product's first-ever assignment to a warehouse, but it can't be used to
  // move a product already assigned elsewhere into a warehouse it isn't assigned to.
  for (const item of input.items) {
    await assertProductWarehouseAssignment(prisma, item.productId, input.warehouseId, true);
  }

  const resolvedItems = await resolvePurchaseItems(prisma, input.items);
  const { subtotal, total } = computeTotals(resolvedItems, input.tax ?? 0, input.discount ?? 0);

  const purchase = await prisma.$transaction(async (tx) => {
    await validateRequisitionAllocations(tx, resolvedItems);

    const created = await tx.purchase.create({
      data: {
        purchaseNumber: generateDocNumber('PO'),
        supplierId: input.supplierId,
        warehouseId: input.warehouseId,
        invoiceNumber: input.invoiceNumber,
        purchaseDate: input.purchaseDate ?? new Date(),
        tax: input.tax ?? 0,
        discount: input.discount ?? 0,
        subtotal,
        total,
        notes: input.notes,
        status: 'PENDING',
        createdById: actorId,
      },
    });

    // Created one at a time (rather than a single nested `items: { create: [...] }`) so each
    // line's own id is known immediately - needed to attach its requisition allocations below,
    // without depending on Prisma returning nested-create results in input order.
    const touchedRequisitionIds = new Set<string>();
    for (const item of resolvedItems) {
      const purchaseItem = await tx.purchaseItem.create({
        data: {
          purchaseId: created.id,
          productId: item.productId,
          quantity: item.quantity,
          unitCost: item.unitCost,
          total: item.quantity * item.unitCost,
          batchNumber: item.batchNumber,
          purchaseUnitId: item.purchaseUnitId,
          purchaseQuantity: item.purchaseQuantity,
          purchaseUnitCost: item.purchaseUnitCost,
          conversionFactor: item.conversionFactor,
          // Single-requisition shorthand column - only set when this line has exactly one
          // requisition source; a consolidated line (several sources) leaves it null and relies
          // entirely on the `allocations` rows created next for traceability.
          requisitionItemId: item.requisitionAllocations.length === 1 ? item.requisitionAllocations[0].requisitionItemId : null,
        },
      });

      if (item.requisitionAllocations.length > 0) {
        const touched = await applyRequisitionAllocations(tx, purchaseItem.id, item.requisitionAllocations);
        touched.forEach((id) => touchedRequisitionIds.add(id));
      }
    }

    for (const requisitionId of touchedRequisitionIds) {
      await recomputeRequisitionStatus(tx, requisitionId);
    }

    const withItems = await tx.purchase.findUniqueOrThrow({ where: { id: created.id }, include: purchaseInclude });
    await writeAuditLog({ userId: actorId, action: 'PURCHASE_CREATED', entity: 'Purchase', entityId: created.id, newValue: withItems }, tx);
    return withItems;
  });

  return purchase;
}

export async function updatePurchase(
  id: string,
  input: Partial<Omit<CreatePurchaseInput, 'warehouseId'>> & { status?: 'DRAFT' | 'PENDING' | 'CANCELLED' },
  actorId: string,
) {
  const existing = await getPurchaseById(id);
  if (existing.status === 'RECEIVED' || existing.status === 'PARTIALLY_RECEIVED' || existing.status === 'CLOSED') {
    throw AppError.conflict('Cannot modify a purchase that has already been received or closed', 'PURCHASE_ALREADY_RECEIVED');
  }

  if (existing.status === 'CANCELLED') {
    throw AppError.conflict('A cancelled purchase cannot be changed - create a new one', 'PURCHASE_CANCELLED');
  }
  if (input.supplierId) {
    const supplier = await prisma.supplier.findUnique({ where: { id: input.supplierId } });
    if (!supplier) throw AppError.badRequest('Vendor not found', 'INVALID_SUPPLIER');
  }
  if (input.status === 'CANCELLED' && Number(existing.amountPaid) > 0) {
    throw AppError.conflict('Money has already been paid on this purchase, so it cannot be cancelled', 'PURCHASE_HAS_PAYMENTS');
  }

  const data: Prisma.PurchaseUpdateInput = {
    invoiceNumber: input.invoiceNumber,
    purchaseDate: input.purchaseDate,
    notes: input.notes,
    status: input.status,
  };

  const purchase = await prisma.$transaction(async (tx) => {
    if (input.items) {
      for (const item of input.items) {
        await assertProductWarehouseAssignment(tx, item.productId, existing.warehouseId, true);
      }
      const resolvedItems = await resolvePurchaseItems(tx, input.items);
      const { subtotal, total } = computeTotals(resolvedItems, input.tax ?? Number(existing.tax), input.discount ?? Number(existing.discount));
      data.subtotal = subtotal;
      data.total = total;
      data.tax = input.tax ?? existing.tax;
      data.discount = input.discount ?? existing.discount;

      // Lines sent without requisition links release what the old lines had claimed.
      const touched = await releaseRequisitionAllocations(tx, id);
      await tx.purchaseItem.deleteMany({ where: { purchaseId: id } });
      await validateRequisitionAllocations(tx, resolvedItems);
      for (const item of resolvedItems) {
        const purchaseItem = await tx.purchaseItem.create({
          data: {
            purchaseId: id,
            productId: item.productId,
            quantity: item.quantity,
            unitCost: item.unitCost,
            total: item.quantity * item.unitCost,
            batchNumber: item.batchNumber,
            purchaseUnitId: item.purchaseUnitId,
            purchaseQuantity: item.purchaseQuantity,
            purchaseUnitCost: item.purchaseUnitCost,
            conversionFactor: item.conversionFactor,
            requisitionItemId: item.requisitionAllocations.length === 1 ? item.requisitionAllocations[0].requisitionItemId : null,
          },
        });
        (await applyRequisitionAllocations(tx, purchaseItem.id, item.requisitionAllocations)).forEach((r) => touched.add(r));
      }
      for (const requisitionId of touched) await recomputeRequisitionStatus(tx, requisitionId);
    }
    if (input.status === 'CANCELLED') {
      for (const requisitionId of await releaseRequisitionAllocations(tx, id)) {
        await recomputeRequisitionStatus(tx, requisitionId);
      }
      await tx.purchaseItem.updateMany({ where: { purchaseId: id }, data: { requisitionItemId: null } });
    }
    return tx.purchase.update({ where: { id }, data, include: purchaseInclude });
  });

  await writeAuditLog({ userId: actorId, action: 'PURCHASE_UPDATED', entity: 'Purchase', entityId: id, oldValue: existing, newValue: purchase });
  return purchase;
}

/**
 * Re-derives a PO's status and billed totals from its lines' receivedQty/closedQty. Shared by
 * receivePurchase() (stock arrived) and goodsReceipt.service.ts reverseGoodsReceipt() (a
 * mistaken receipt was taken back out), so both directions land on the same rules.
 */
export async function recomputeReceivedPurchase(tx: Prisma.TransactionClient, purchaseId: string) {
  const purchase = await tx.purchase.findUniqueOrThrow({ where: { id: purchaseId } });
  const refreshedItems = await tx.purchaseItem.findMany({ where: { purchaseId } });
  const fullyAccounted = refreshedItems.every((i) => i.receivedQty.add(i.closedQty).greaterThanOrEqualTo(i.quantity));
  const anyClosed = refreshedItems.some((i) => i.closedQty.greaterThan(0));
  const anyReceived = refreshedItems.some((i) => i.receivedQty.greaterThan(0));
  // Nothing received any more (every receipt reversed) -> back to awaiting delivery.
  const notReceivedStatus: PurchaseStatus = ['RECEIVED', 'PARTIALLY_RECEIVED', 'CLOSED'].includes(purchase.status) ? 'PENDING' : purchase.status;
  const status: PurchaseStatus = fullyAccounted ? (anyClosed ? 'CLOSED' : 'RECEIVED') : anyReceived ? 'PARTIALLY_RECEIVED' : notReceivedStatus;

  // Bill for what actually arrived, not what was ordered: recompute the subtotal/total from
  // received quantities. Tax and discount are kept as originally entered (flat invoice amounts,
  // not auto-prorated) since a short delivery doesn't necessarily change what a supplier charges
  // for either.
  const receivedSubtotal = refreshedItems.reduce((sum, i) => sum.add(i.receivedQty.mul(i.unitCost)), new Prisma.Decimal(0));
  const receivedTotal = receivedSubtotal.add(purchase.tax).sub(purchase.discount);

  await tx.purchase.update({
    where: { id: purchaseId },
    data: {
      status,
      receivedAt: fullyAccounted ? (purchase.receivedAt ?? new Date()) : null,
      subtotal: receivedSubtotal,
      total: receivedTotal,
    },
  });
  return { status };
}

export interface ReceivePurchaseInput {
  items?: { productId: string; receivedQty: number }[];
  notes?: string;
}

export async function receivePurchase(id: string, input: ReceivePurchaseInput, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({ where: { id }, include: { items: true } });
    if (!purchase) throw AppError.notFound('Purchase not found');
    if (purchase.status === 'RECEIVED') throw AppError.conflict('Purchase has already been fully received', 'ALREADY_RECEIVED');
    if (purchase.status === 'CLOSED') throw AppError.conflict('Cannot receive a closed purchase', 'PURCHASE_CLOSED');
    if (purchase.status === 'CANCELLED') throw AppError.conflict('Cannot receive a cancelled purchase', 'PURCHASE_CANCELLED');

    // One GoodsReceipt (GRN) is created per receive() call, so a PO received in several
    // deliveries ends up with a full, separately-numbered history - see goodsReceipt.service.ts.
    const grnItems: {
      purchaseItemId: string;
      productId: string;
      receivedQty: Prisma.Decimal;
      unitCost: Prisma.Decimal;
      batchNumber?: string;
      expiryDate?: Date;
      batchId?: string;
    }[] = [];

    const overrideMap = new Map((input.items ?? []).map((i) => [i.productId, i.receivedQty]));

    const products = await tx.product.findMany({
      where: { id: { in: purchase.items.map((i) => i.productId) } },
      select: { id: true, isPerishable: true, shelfLifeDays: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    // Expiry is never entered by hand - it's computed the moment stock actually arrives, so the
    // same product received on different dates ends up with different, correctly-dated batches.
    const receivedDate = new Date();

    for (const item of purchase.items) {
      // closedQty (see closePurchase()) permanently shrinks what's still outstanding - a line
      // written off as "no further delivery expected" can never be received against afterwards.
      const remaining = item.quantity.sub(item.receivedQty).sub(item.closedQty);
      if (remaining.lessThanOrEqualTo(0)) continue;

      const requested = overrideMap.has(item.productId) ? new Prisma.Decimal(overrideMap.get(item.productId)!) : remaining;
      const qtyToReceive = requested.greaterThan(remaining) ? remaining : requested;
      if (qtyToReceive.lessThanOrEqualTo(0)) continue;

      const product = productMap.get(item.productId);
      const expiryDate =
        product?.isPerishable && product.shelfLifeDays
          ? new Date(receivedDate.getTime() + product.shelfLifeDays * 24 * 60 * 60 * 1000)
          : undefined;

      const { createdBatchId } = await applyStockMovement(tx, {
        productId: item.productId,
        warehouseId: purchase.warehouseId,
        type: 'PURCHASE',
        signedQuantity: qtyToReceive.toNumber(),
        unitCost: item.unitCost.toNumber(),
        referenceType: 'PURCHASE',
        referenceId: purchase.id,
        reason: `Purchase ${purchase.purchaseNumber} received`,
        createdById: actorId,
        expiryDate,
        batchNumber: item.batchNumber ?? undefined,
      });

      await tx.purchaseItem.update({
        where: { id: item.id },
        data: { receivedQty: item.receivedQty.add(qtyToReceive) },
      });

      grnItems.push({
        purchaseItemId: item.id,
        productId: item.productId,
        receivedQty: qtyToReceive,
        unitCost: item.unitCost,
        batchNumber: item.batchNumber ?? undefined,
        expiryDate,
        batchId: createdBatchId,
      });

      // Product.costPrice is what every other costing path (Sale COGS, wastage, adjustments -
      // see reports.service.ts / sale.service.ts) actually reads; Inventory.averageCost is a
      // separate weighted-average used only for stock valuation. Without this, a purchase could
      // land stock at a real supplier price while COGS/profit kept reading a stale costPrice
      // (often the 0 default) until someone remembered to edit the product by hand. Settling it
      // here, to what was just paid, mirrors how production.service.ts already does this for
      // produced goods - same shared costing path, no second source of truth for cost.
      await tx.product.update({ where: { id: item.productId }, data: { costPrice: item.unitCost } });
    }

    let goodsReceipt = null;
    if (grnItems.length > 0) {
      goodsReceipt = await tx.goodsReceipt.create({
        data: {
          grnNumber: generateDocNumber('GRN'),
          purchaseId: purchase.id,
          warehouseId: purchase.warehouseId,
          supplierId: purchase.supplierId,
          receivedById: actorId,
          receivedDate,
          notes: input.notes,
          items: {
            create: grnItems.map((item) => ({
              purchaseItemId: item.purchaseItemId,
              productId: item.productId,
              receivedQty: item.receivedQty,
              unitCost: item.unitCost,
              batchNumber: item.batchNumber,
              expiryDate: item.expiryDate,
            })),
          },
        },
        include: { items: true },
      });
      // Tie each batch to the GRN line that created it, so a mistaken receipt can later be
      // reversed out of exactly this stock (goodsReceipt.service.ts reverseGoodsReceipt()).
      for (const grnItem of goodsReceipt.items) {
        const batchId = grnItems.find((i) => i.purchaseItemId === grnItem.purchaseItemId)?.batchId;
        if (batchId) await tx.inventoryBatch.update({ where: { id: batchId }, data: { goodsReceiptItemId: grnItem.id } });
      }
    }

    const { status } = await recomputeReceivedPurchase(tx, id);
    const updated = await tx.purchase.findUniqueOrThrow({ where: { id }, include: purchaseInclude });

    await writeAuditLog(
      { userId: actorId, action: 'PURCHASE_RECEIVED', entity: 'Purchase', entityId: id, newValue: { status } },
      tx,
    );

    return { ...updated, goodsReceipt };
  });
}

export interface ClosePurchaseInput {
  /** Lines to close. Omit to close every line that still has an outstanding (unreceived, unclosed) quantity. */
  purchaseItemIds?: string[];
  notes?: string;
}

/**
 * Explicitly marks outstanding quantity on one or more PO lines as "no further delivery
 * expected" - the business has decided not to chase the rest of a short delivery. Never creates
 * inventory for the unclosed amount; it simply stops counting toward "outstanding" (see the
 * `remaining` calc in receivePurchase() above, which already subtracts closedQty).
 */
export async function closePurchase(id: string, input: ClosePurchaseInput, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({ where: { id }, include: { items: true } });
    if (!purchase) throw AppError.notFound('Purchase not found');
    if (purchase.status === 'CANCELLED') throw AppError.conflict('Cannot close a cancelled purchase', 'PURCHASE_CANCELLED');
    if (purchase.status === 'RECEIVED' || purchase.status === 'CLOSED') {
      throw AppError.conflict('This purchase has no outstanding quantity to close', 'NOTHING_TO_CLOSE');
    }

    const targetIds = input.purchaseItemIds ? new Set(input.purchaseItemIds) : null;
    let anyClosedNow = false;

    for (const item of purchase.items) {
      if (targetIds && !targetIds.has(item.id)) continue;
      const remaining = item.quantity.sub(item.receivedQty).sub(item.closedQty);
      if (remaining.lessThanOrEqualTo(0)) continue;

      await tx.purchaseItem.update({ where: { id: item.id }, data: { closedQty: item.closedQty.add(remaining) } });
      anyClosedNow = true;
    }

    if (!anyClosedNow) {
      throw AppError.badRequest('No outstanding quantity found on the selected line(s)', 'NOTHING_TO_CLOSE');
    }

    const refreshedItems = await tx.purchaseItem.findMany({ where: { purchaseId: id } });
    const fullyAccounted = refreshedItems.every((i) => i.receivedQty.add(i.closedQty).greaterThanOrEqualTo(i.quantity));
    const anyReceived = refreshedItems.some((i) => i.receivedQty.greaterThan(0));
    const status: PurchaseStatus = fullyAccounted ? 'CLOSED' : anyReceived ? 'PARTIALLY_RECEIVED' : purchase.status;

    const updated = await tx.purchase.update({
      where: { id },
      data: { status, notes: input.notes ? `${purchase.notes ? `${purchase.notes}\n` : ''}${input.notes}` : purchase.notes },
      include: purchaseInclude,
    });

    await writeAuditLog({ userId: actorId, action: 'PURCHASE_CLOSED', entity: 'Purchase', entityId: id, newValue: { status } }, tx);

    return updated;
  });
}
