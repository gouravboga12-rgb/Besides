import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient({
  log: ['warn', 'error'],
});

/**
 * Enable high-concurrency SQLite WAL mode and RAM cache PRAGMAs when running on SQLite.
 * Automatically skips if DATABASE_URL points to PostgreSQL or another engine.
 */
export const initDatabasePragmas = async (): Promise<void> => {
  const dbUrl = process.env.DATABASE_URL || '';
  if (!dbUrl.startsWith('file:')) return;

  try {
    await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
    await prisma.$queryRawUnsafe('PRAGMA synchronous = NORMAL;');
    await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
    await prisma.$queryRawUnsafe('PRAGMA cache_size = -16000;');
    await prisma.$queryRawUnsafe('PRAGMA temp_store = MEMORY;');
    await prisma.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
  } catch (err) {
    console.warn('SQLite PRAGMA tuning warning:', (err as any)?.message || err);
  }
};

export default prisma;
