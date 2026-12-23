import crypto from 'crypto';
import { runWithTenant } from '../config/tenant';
import { prisma } from '../config/database';
import { AppError } from '../errors/AppError';
import { comparePassword, hashPassword } from '../utils/password';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../utils/jwt';
import { writeAuditLog } from './auditLog.service';
import { resolveEffectivePermissionKeys } from './authorization.service';

async function issueTokens(user: { id: string; email: string; role: { name: string } }) {
  // The token's own `permissions` claim is now just a point-in-time convenience snapshot for the
  // client's initial state - every subsequent request re-resolves live via authenticate()
  // (authorization.service.ts resolveAccess()), which is what actually enforces access. Signing
  // the same computed set in here keeps the login/register/refresh response consistent with that.
  const permissions = await resolveEffectivePermissionKeys(user.id);
  const accessToken = signAccessToken({ sub: user.id, email: user.email, role: user.role.name, permissions });
  const refreshToken = signRefreshToken({ sub: user.id });
  return { accessToken, refreshToken, permissions };
}

export async function login(email: string, password: string, meta: { ipAddress?: string; userAgent?: string }) {
  const user = await prisma.user.findUnique({ where: { email }, include: { role: true, company: { select: { id: true, name: true, email: true, logo: true, currency: true, status: true } } } });
  if (!user) {
    throw AppError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (user.status !== 'ACTIVE') {
    throw AppError.forbidden('This account is not active. Contact an administrator.', 'ACCOUNT_INACTIVE');
  }

  const valid = await comparePassword(password, user.passwordHash);
  if (!valid) {
    throw AppError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }
  if (user.company && user.company.status !== 'ACTIVE') {
    throw AppError.forbidden('This company account is suspended. Contact the system administrator.', 'COMPANY_SUSPENDED');
  }

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  // The sign-in is recorded in the user's own company.
  await runWithTenant({ companyId: user.companyId }, () => writeAuditLog({
    userId: user.id,
    action: 'LOGIN',
    entity: 'User',
    entityId: user.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  }));

  const tokens = await issueTokens(user);
  return { user, ...tokens };
}

export async function refreshAccessToken(refreshToken: string) {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw AppError.unauthorized('Invalid or expired refresh token');
  }

  const user = await prisma.user.findUnique({ where: { id: payload.sub }, include: { role: true } });
  if (!user || user.status !== 'ACTIVE') {
    throw AppError.unauthorized('Account not available');
  }

  return issueTokens(user);
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw AppError.notFound('User not found');

  const valid = await comparePassword(currentPassword, user.passwordHash);
  if (!valid) throw AppError.badRequest('Current password is incorrect', 'INVALID_PASSWORD');

  const passwordHash = await hashPassword(newPassword);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
  await writeAuditLog({ userId, action: 'PASSWORD_CHANGED', entity: 'User', entityId: userId });
}

export async function requestPasswordReset(email: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return null; // do not leak account existence

  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 60 * 60 * 1000);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordResetToken: token, passwordResetExpires: expires },
  });
  return token;
}

export async function resetPassword(token: string, newPassword: string) {
  const user = await prisma.user.findFirst({
    where: { passwordResetToken: token, passwordResetExpires: { gt: new Date() } },
  });
  if (!user) throw AppError.badRequest('Invalid or expired reset token', 'INVALID_RESET_TOKEN');

  const passwordHash = await hashPassword(newPassword);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, passwordResetToken: null, passwordResetExpires: null },
  });
  await writeAuditLog({ userId: user.id, action: 'PASSWORD_CHANGED', entity: 'User', entityId: user.id });
}

export async function getCurrentUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: { include: { permissions: { include: { permission: true } } } }, company: { select: { id: true, name: true, email: true, logo: true, currency: true, status: true } } },
  });
  if (!user) throw AppError.notFound('User not found');
  // Flat, resolved list (roles + additional roles + direct GRANT/DENY) - what the frontend
  // actually needs to gate UI correctly on every page load/refresh, not just at login. Fixes a
  // real staleness bug: AuthContext's hydrate() previously called this endpoint but had nothing
  // to re-derive `permissions` state from, so a permission change never took effect until the
  // next full login.
  const permissions = await resolveEffectivePermissionKeys(userId);
  return { ...user, permissions };
}
