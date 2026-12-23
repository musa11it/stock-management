import { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/AppError';
import { verifyAccessToken } from '../utils/jwt';
import { resolveAccess } from '../services/authorization.service';
import { basePrisma } from '../config/database';
import { currentCompanyId, runWithTenant } from '../config/tenant';

/**
 * Verifies the JWT (proves WHO the caller is), then - unlike before - never trusts the token's
 * own `permissions` claim. Instead it resolves the caller's permissions fresh from the database
 * on every request (see authorization.service.ts resolveAccess()), so a role edit, a direct
 * grant/deny, or a deactivation takes effect on the caller's very next request rather than only
 * after their token expires and they log in again. This also closes a real gap: previously a
 * deactivated user's still-valid token kept working until it expired, since nothing here checked
 * live account status.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  // Already authenticated earlier in this request (routes/index.ts runs it before requireCompany,
  // and each router runs it again) - the company context set then is still active.
  if (req.user) {
    next();
    return;
  }
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next(AppError.unauthorized('Authentication token missing'));
    return;
  }

  const token = header.slice('Bearer '.length);
  let payload;
  let access;
  try {
    payload = verifyAccessToken(token);
    access = await resolveAccess(payload.sub);
  } catch {
    next(AppError.unauthorized('Invalid or expired token'));
    return;
  }
  if (access.status !== 'ACTIVE') {
    next(AppError.forbidden('This account is not active. Contact an administrator.', 'ACCOUNT_INACTIVE'));
    return;
  }

  // Which company this request works in. A company's users always work in their own company; a
  // full-access user (SUPER_ADMIN) belongs to none and may choose one with the X-Company-Id header.
  const account = await basePrisma.user.findUnique({
    where: { id: payload.sub },
    select: { companyId: true, company: { select: { status: true } } },
  });
  let companyId: string | null = account?.companyId ?? null;
  if (companyId) {
    if (account?.company?.status !== 'ACTIVE') {
      next(AppError.forbidden('This company account is suspended. Contact the system administrator.', 'COMPANY_SUSPENDED'));
      return;
    }
  } else if (access.hasWildcard) {
    const requested = req.header('x-company-id')?.trim();
    if (requested) {
      const company = await basePrisma.company.findUnique({ where: { id: requested }, select: { id: true } });
      if (!company) {
        next(AppError.badRequest('That company does not exist', 'COMPANY_NOT_FOUND'));
        return;
      }
      companyId = company.id;
    }
  } else {
    next(AppError.forbidden('This account does not belong to a company. Contact the system administrator.', 'NO_COMPANY'));
    return;
  }

  req.user = { ...payload, permissions: [...access.permissions], companyId };
  runWithTenant({ companyId }, () => next());
}

/** For business routes: the request must work inside a company (a SUPER_ADMIN must choose one first). */
export function requireCompany(_req: Request, _res: Response, next: NextFunction): void {
  if (!currentCompanyId()) {
    next(AppError.badRequest('Choose a company first', 'COMPANY_REQUIRED'));
    return;
  }
  next();
}
