import { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/AppError';
import { verifyAccessToken } from '../utils/jwt';
import { resolveAccess } from '../services/authorization.service';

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
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next(AppError.unauthorized('Authentication token missing'));
    return;
  }

  const token = header.slice('Bearer '.length);
  try {
    const payload = verifyAccessToken(token);
    const access = await resolveAccess(payload.sub);
    if (access.status !== 'ACTIVE') {
      next(AppError.forbidden('This account is not active. Contact an administrator.', 'ACCOUNT_INACTIVE'));
      return;
    }
    req.user = { ...payload, permissions: [...access.permissions] };
    next();
  } catch {
    next(AppError.unauthorized('Invalid or expired token'));
  }
}
