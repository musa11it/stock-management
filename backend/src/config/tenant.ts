import { AsyncLocalStorage } from 'async_hooks';

/**
 * The company a request works in. Set once per authenticated request (middleware/auth.ts) and
 * read by the Prisma extension in config/database.ts, which scopes every query on a
 * company-owned table to it.
 *
 * - companyId set: the caller works inside that company (its users always; a SUPER_ADMIN after
 *   choosing a company with the X-Company-Id header).
 * - companyId null: a SUPER_ADMIN working at platform level (managing companies) - queries are
 *   not scoped, which is why business routes require a company (middleware/requireCompany).
 */
export interface TenantContext {
  companyId: string | null;
}

const storage = new AsyncLocalStorage<TenantContext>();

export function runWithTenant<T>(context: TenantContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function currentTenant(): TenantContext | undefined {
  return storage.getStore();
}

export function currentCompanyId(): string | null {
  return storage.getStore()?.companyId ?? null;
}

/**
 * Tests only: the company used when a test calls a service directly, outside any request.
 * Never set in production - there, a company-owned query without a request context is refused.
 */
let fallbackCompanyId: string | null = null;
export function setTestFallbackCompany(companyId: string | null): void {
  fallbackCompanyId = companyId;
}
export function testFallbackCompany(): string | null {
  return fallbackCompanyId;
}
