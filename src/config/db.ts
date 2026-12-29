import { PrismaClient } from '@prisma/client';
import { env } from './env.js';

/**
 * Shared interactive transaction timeouts tailored for remote Neon PostgreSQL latency.
 * Prevents Prisma's 5,000 ms default timeout from prematurely aborting multi-step writes (P2028).
 */
export const DEFAULT_TX_OPTIONS = {
  maxWait: 10_000,
  timeout: 25_000,
} as const;

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: env.isDevelopment ? ['warn', 'error'] : ['error'],
  });

if (!env.isProduction) {
  globalForPrisma.prisma = prisma;
}
