import { PrismaClient } from '@prisma/client';
import { env } from './env';

export const prisma = new PrismaClient({
    // Stock operations make several round trips; the 5s default is too tight for a remote database.
    transactionOptions: { maxWait: 10_000, timeout: 30_000 },
  log: env.isProduction ? ['error', 'warn'] : ['error', 'warn'],
});

export async function connectDatabase(): Promise<void> {
  await prisma.$connect();
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}
