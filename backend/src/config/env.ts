import dotenv from 'dotenv';

dotenv.config();

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/** A single origin, a comma-separated list, or "*" for any origin - see corsOrigin below. */
function parseCorsOrigin(raw: string): string | string[] {
  const origins = raw.split(',').map((origin) => origin.trim());
  return origins.length === 1 ? origins[0] : origins;
}

export const env = {
  // A hosted deployment counts as production even if NODE_ENV was never set there.
  nodeEnv: process.env.VERCEL ? 'production' : (process.env.NODE_ENV ?? 'development'),
  isProduction: !!process.env.VERCEL || process.env.NODE_ENV === 'production',
  // process.env.PORT is respected either way - Vercel's own runtime ignores it (the serverless
  // entry in api/index.ts never calls .listen()), while a traditional host (or `npm run dev`,
  // defaulting to 4000) still binds to it via src/server.ts.
  port: Number(process.env.PORT ?? 4000),
  apiPrefix: process.env.API_PREFIX ?? '/api/v1',
  // A single origin ("https://app.example.com") or a comma-separated list, e.g. a production
  // domain plus Vercel preview URLs ("https://app.example.com,https://app-git-preview.vercel.app").
  // A bare "*" allows any origin. A single value still resolves to a plain string exactly like
  // before, so an existing single-origin CORS_ORIGIN needs no changes.
  corsOrigin: parseCorsOrigin(process.env.CORS_ORIGIN ?? 'http://localhost:5173'),
  databaseUrl: required('DATABASE_URL'),
  jwt: {
    secret: required('JWT_SECRET'),
    expiresIn: process.env.JWT_EXPIRES_IN ?? '1d',
    refreshSecret: required('JWT_REFRESH_SECRET'),
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
  },
  rateLimit: {
    windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS ?? 900000),
    // A whole office often shares one IP address, so this is generous; sign-in has its own limit.
    max: Number(process.env.RATE_LIMIT_MAX ?? 3000),
  },
};
