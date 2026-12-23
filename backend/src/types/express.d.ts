import { AccessTokenPayload } from '../utils/jwt';

declare global {
  namespace Express {
    interface Request {
      /** companyId: the company this request works in (null: a SUPER_ADMIN at platform level). */
      user?: AccessTokenPayload & { companyId?: string | null };
    }
  }
}

export {};
