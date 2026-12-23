import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { resolvePagination, buildMeta } from '../utils/pagination';
import { writeAuditLog } from './auditLog.service';

export async function listWarehouses(query: { page?: number; limit?: number; search?: string }) {
  const { skip, take, page, limit } = resolvePagination(query);
  const where: Prisma.WarehouseWhereInput = query.search
    ? { name: { contains: query.search, mode: 'insensitive' } }
    : {};
  const [data, total] = await Promise.all([
    prisma.warehouse.findMany({ where, skip, take, orderBy: { name: 'asc' } }),
    prisma.warehouse.count({ where }),
  ]);
  return { data, meta: buildMeta(total, page, limit) };
}

export async function getWarehouseById(id: string) {
  const warehouse = await prisma.warehouse.findUnique({ where: { id } });
  if (!warehouse) throw AppError.notFound('Warehouse not found');
  return warehouse;
}

const MAIN_WAREHOUSE_NAME = 'Main Store';

/**
 * Where a sale or a production run goes when the user doesn't pick a location: "Main Store",
 * else the oldest active warehouse, else a new "Main Store" so a fresh install just works.
 */
export async function getDefaultWarehouseId(client: Prisma.TransactionClient | typeof prisma = prisma): Promise<string> {
  const main = await client.warehouse.findFirst({ where: { name: MAIN_WAREHOUSE_NAME, isActive: true } });
  if (main) return main.id;
  const oldest = await client.warehouse.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
  if (oldest) return oldest.id;
  // Names are unique per company; the client is company-scoped, so this finds this company's.
  const existing = await client.warehouse.findFirst({ where: { name: MAIN_WAREHOUSE_NAME } });
  if (existing) {
    await client.warehouse.update({ where: { id: existing.id }, data: { isActive: true } });
    return existing.id;
  }
  const created = await client.warehouse.create({ data: { name: MAIN_WAREHOUSE_NAME } });
  return created.id;
}

export async function createWarehouse(input: { name: string; location?: string }, actorId: string) {
  const warehouse = await prisma.warehouse.create({ data: input });
  await writeAuditLog({ userId: actorId, action: 'WAREHOUSE_CREATED', entity: 'Warehouse', entityId: warehouse.id, newValue: warehouse });
  return warehouse;
}

export async function updateWarehouse(id: string, input: { name?: string; location?: string; isActive?: boolean }, actorId: string) {
  const existing = await getWarehouseById(id);
  const warehouse = await prisma.warehouse.update({ where: { id }, data: input });
  await writeAuditLog({ userId: actorId, action: 'WAREHOUSE_UPDATED', entity: 'Warehouse', entityId: id, oldValue: existing, newValue: warehouse });
  return warehouse;
}

export async function deleteWarehouse(id: string, actorId: string) {
  const existing = await getWarehouseById(id);
  await prisma.warehouse.update({ where: { id }, data: { isActive: false } });
  await writeAuditLog({ userId: actorId, action: 'WAREHOUSE_DELETED', entity: 'Warehouse', entityId: id, oldValue: existing });
}
