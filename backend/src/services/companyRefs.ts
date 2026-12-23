import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { currentCompanyId } from '../config/tenant';
import { AppError } from '../errors/AppError';

type Client = Prisma.TransactionClient | typeof prisma;
type RefModel = 'product' | 'warehouse' | 'supplier' | 'menuItem' | 'category' | 'unit';

/**
 * Throws unless every given id is a record of the company the request works in. The client is
 * company-scoped, so another company's record simply is not found. Use it wherever a form sends
 * the id of a record to link to (a foreign key alone would accept any company's record).
 */
export async function assertOwnRecords(client: Client, model: RefModel, ids: Array<string | null | undefined>, label: string): Promise<void> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return;
  const delegate = client[model] as unknown as { count: (args: { where: { id: { in: string[] } } }) => Promise<number> };
  const found = await delegate.count({ where: { id: { in: unique } } });
  if (found !== unique.length) throw AppError.badRequest(`${label} not found`, 'INVALID_REFERENCE');
}

/** A user linked to company work must be of that company (a full-access admin, who has none, is allowed). */
export function assertUserInCompany(user: { companyId: string | null } | null, label: string): void {
  const companyId = currentCompanyId();
  if (!user || (companyId && user.companyId && user.companyId !== companyId)) {
    throw AppError.badRequest(`${label} not found`, 'INVALID_REFERENCE');
  }
}
