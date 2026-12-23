import { Prisma, ProductType } from '@prisma/client';
import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { resolvePagination, buildMeta } from '../utils/pagination';
import { writeAuditLog } from './auditLog.service';

const productInclude = {
  category: true,
  unit: true,
  // Small (a handful of rows per product at most) and needed wherever a product can be picked
  // for a purchase, so it's included everywhere rather than adding a second round-trip.
  purchaseUnits: { include: { unit: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.ProductInclude;

export interface PurchaseUnitInput {
  unitId: string;
  /** How many of the product's base unit one of `unitId` equals, e.g. 30 for "1 Tray = 30 Piece". */
  conversionFactor: number;
  /** Price when sold in this unit; omit to derive it from the base selling price. */
  sellingPrice?: number | null;
}

/**
 * Replaces a product's full set of purchase-unit options (Tray, Bag, Carton, ...) to match
 * `purchaseUnits` exactly - same delete-then-recreate shape already used for Purchase.items in
 * purchase.service.ts. Never touches historical PurchaseItem rows, which snapshot their own
 * conversionFactor at the time they were created.
 */
async function replacePurchaseUnits(tx: Prisma.TransactionClient, productId: string, baseUnitId: string, purchaseUnits: PurchaseUnitInput[]) {
  if (purchaseUnits.some((pu) => pu.unitId === baseUnitId)) {
    throw AppError.badRequest("A purchase unit can't be the same as the product's base unit", 'PURCHASE_UNIT_IS_BASE_UNIT');
  }
  if (new Set(purchaseUnits.map((pu) => pu.unitId)).size !== purchaseUnits.length) {
    throw AppError.badRequest('Duplicate purchase unit', 'DUPLICATE_PURCHASE_UNIT');
  }

  await tx.productPurchaseUnit.deleteMany({ where: { productId } });
  if (purchaseUnits.length > 0) {
    await tx.productPurchaseUnit.createMany({
      data: purchaseUnits.map((pu) => ({ productId, unitId: pu.unitId, conversionFactor: pu.conversionFactor, sellingPrice: pu.sellingPrice })),
    });
  }
}

export async function listProducts(query: {
  page?: number;
  limit?: number;
  search?: string;
  categoryId?: string;
  type?: ProductType;
  isActive?: boolean;
  lowStock?: boolean;
}) {
  const { skip, take, page, limit } = resolvePagination(query);
  const where: Prisma.ProductWhereInput = {
    ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.product.findMany({
      where,
      skip,
      take,
      orderBy: { name: 'asc' },
      include: { ...productInclude, inventories: true },
    }),
    prisma.product.count({ where }),
  ]);

  let data = rows;
  if (query.lowStock) {
    data = rows.filter((p) => {
      const totalQty = p.inventories.reduce((sum, inv) => sum.add(inv.quantity), new Prisma.Decimal(0));
      return totalQty.lessThanOrEqualTo(p.minimumStock);
    });
  }

  return { data, meta: buildMeta(total, page, limit) };
}

export async function getProductById(id: string) {
  const product = await prisma.product.findUnique({ where: { id }, include: { ...productInclude, inventories: { include: { warehouse: true } } } });
  if (!product) throw AppError.notFound('Product not found');
  return product;
}

export interface CreateProductInput {
  name: string;
  description?: string;
  /** Optional: defaults to the company's "General" category (created on first use). */
  categoryId?: string;
  unitId: string;
  type?: ProductType;
  customType?: string | null;
  minimumStock?: number;
  maximumStock?: number;
  costPrice?: number;
  /** Most ingredients aren't sold directly - leave unset unless this one is (e.g. bottled drinks). */
  sellingPrice?: number;
  isPerishable?: boolean;
  shelfLifeDays?: number;
  /** Alternate units a supplier sells this product in (e.g. Tray = 30 Piece) - see ProductPurchaseUnit. */
  purchaseUnits?: PurchaseUnitInput[];
}

const DEFAULT_CATEGORY_NAME = 'General';

async function defaultCategoryId(): Promise<string> {
  const existing = await prisma.category.findFirst({ where: { name: DEFAULT_CATEGORY_NAME } });
  if (existing) return existing.id;
  return (await prisma.category.create({ data: { name: DEFAULT_CATEGORY_NAME, description: 'Products added without a category' } })).id;
}

export async function createProduct(rawInput: CreateProductInput, actorId: string) {
  const input = { ...rawInput, categoryId: rawInput.categoryId || (await defaultCategoryId()) };
  const { purchaseUnits, ...rest } = input;
  const [category, unit, existing] = await Promise.all([
    prisma.category.findUnique({ where: { id: input.categoryId } }),
    prisma.unit.findUnique({ where: { id: input.unitId } }),
    prisma.product.findFirst({ where: { name: input.name } }),
  ]);
  if (!category) throw AppError.badRequest('Category not found', 'INVALID_CATEGORY');
  if (!unit) throw AppError.badRequest('Unit not found', 'INVALID_UNIT');
  if (existing) throw AppError.conflict('A product with this name already exists', 'NAME_TAKEN');
  // Same rule updateProduct() already enforces - checked here too so a product can never be
  // created in the same invalid state (isPerishable=true with no real shelf life) that would
  // then block every future edit of it.
  if (input.isPerishable && (!input.shelfLifeDays || input.shelfLifeDays <= 0)) {
    throw AppError.badRequest('Shelf life (days) is required for perishable products', 'SHELF_LIFE_REQUIRED');
  }

  // Expiry is derived from shelf life at receiving time, never stored as a fixed date on the
  // product - but shelf life itself only makes sense for perishables, so a non-perishable
  // product never carries one, regardless of what was submitted.
  const data = { ...rest, shelfLifeDays: input.isPerishable ? input.shelfLifeDays ?? null : null };
  Object.assign(data, typeFields(input.type, input.customType));

  const product = await prisma.$transaction(async (tx) => {
    const created = await tx.product.create({ data });
    if (purchaseUnits && purchaseUnits.length > 0) {
      await replacePurchaseUnits(tx, created.id, input.unitId, purchaseUnits);
    }
    return tx.product.findUniqueOrThrow({ where: { id: created.id }, include: productInclude });
  });
  await writeAuditLog({ userId: actorId, action: 'PRODUCT_CREATED', entity: 'Product', entityId: product.id, newValue: product });
  return product;
}

/**
 * A product has either one of the built-in types or the company's own custom type, never both.
 * Returns only the fields the input touches (undefined = leave as is).
 */
function typeFields(type: ProductType | null | undefined, customType: string | null | undefined) {
  const custom = customType === undefined ? undefined : customType?.trim() || null;
  if (custom) return { type: null, customType: custom };
  if (type) return { type, customType: null };
  return { ...(type === null ? { type: null } : {}), ...(custom === null ? { customType: null } : {}) };
}

/** The custom product types this company already uses, for the product form's type list. */
export async function listCustomProductTypes(): Promise<string[]> {
  const rows = await prisma.product.findMany({
    where: { customType: { not: null } },
    distinct: ['customType'],
    select: { customType: true },
    orderBy: { customType: 'asc' },
  });
  return rows.map((r) => r.customType!).filter(Boolean);
}

export interface UpdateProductInput {
  name?: string;
  description?: string;
  categoryId?: string;
  unitId?: string;
  type?: ProductType | null;
  customType?: string | null;
  minimumStock?: number;
  maximumStock?: number;
  costPrice?: number;
  sellingPrice?: number | null;
  isPerishable?: boolean;
  shelfLifeDays?: number | null;
  isActive?: boolean;
  /** Alternate units a supplier sells this product in - omit to leave unchanged, [] to clear all. */
  purchaseUnits?: PurchaseUnitInput[];
}

export async function updateProduct(id: string, input: UpdateProductInput, actorId: string) {
  const existing = await getProductById(id);
  const { purchaseUnits, ...rest } = input;

  if (input.name && input.name !== existing.name) {
    const nameTaken = await prisma.product.findFirst({ where: { name: input.name } });
    if (nameTaken) throw AppError.conflict('A product with this name already exists', 'NAME_TAKEN');
  }

  // Validate against the *merged* state (existing + this update) since a PATCH may only touch
  // one of the two coupled fields.
  const effectiveIsPerishable = input.isPerishable ?? existing.isPerishable;
  let shelfLifeDays = input.shelfLifeDays;
  if (effectiveIsPerishable) {
    const effectiveShelfLife = shelfLifeDays !== undefined ? shelfLifeDays : existing.shelfLifeDays;
    if (!effectiveShelfLife || effectiveShelfLife <= 0) {
      throw AppError.badRequest('Shelf life (days) is required for perishable products', 'SHELF_LIFE_REQUIRED');
    }
  } else {
    shelfLifeDays = null; // turning off (or already off) perishable clears any shelf life
  }

  const product = await prisma.$transaction(async (tx) => {
    await tx.product.update({ where: { id }, data: { ...rest, shelfLifeDays, ...typeFields(input.type, input.customType) } });
    // undefined = leave the existing purchase units untouched (e.g. a PATCH that only changes
    // costPrice); an explicit array, empty or not, replaces them entirely - same optionality as
    // Purchase.items in purchase.service.ts's updatePurchase.
    if (purchaseUnits !== undefined) {
      await replacePurchaseUnits(tx, id, input.unitId ?? existing.unitId, purchaseUnits);
    }
    return tx.product.findUniqueOrThrow({ where: { id }, include: productInclude });
  });
  await writeAuditLog({ userId: actorId, action: 'PRODUCT_UPDATED', entity: 'Product', entityId: id, oldValue: existing, newValue: product });
  return product;
}

export async function deleteProduct(id: string, actorId: string) {
  const existing = await getProductById(id);
  const movementCount = await prisma.stockMovement.count({ where: { productId: id } });
  if (movementCount > 0) {
    const product = await prisma.product.update({ where: { id }, data: { isActive: false } });
    await writeAuditLog({ userId: actorId, action: 'PRODUCT_DELETED', entity: 'Product', entityId: id, oldValue: existing, newValue: product });
    return;
  }
  await prisma.product.delete({ where: { id } });
  await writeAuditLog({ userId: actorId, action: 'PRODUCT_DELETED', entity: 'Product', entityId: id, oldValue: existing });
}
