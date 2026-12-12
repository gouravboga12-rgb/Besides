import prisma from '../prisma';
import { normalizeUsername, sanitizeHandleBase, validateUsername } from './username';

/**
 * Ensures every existing user record has a valid, lowercase, unique username without a leading '@'.
 * Safe to run on startup; only updates rows that lack a valid normalized handle.
 */
export const backfillMissingUsernames = async (): Promise<void> => {
  try {
    const users = await prisma.user.findMany({
      select: { id: true, username: true, fullName: true, email: true },
      orderBy: { createdAt: 'asc' },
    });

    const taken = new Set<string>();
    const toFix: typeof users = [];

    for (const u of users) {
      const normalized = normalizeUsername(u.username || '');
      const check = validateUsername(normalized);
      if (check.valid && u.username === check.username && !taken.has(check.username)) {
        taken.add(check.username);
      } else {
        toFix.push(u);
      }
    }

    if (toFix.length === 0) return;

    for (const u of toFix) {
      const seed = u.username || u.fullName || (u.email ? u.email.split('@')[0] : '') || 'user';
      const base = sanitizeHandleBase(seed);
      let candidate = base;
      let counter = 1;

      while (taken.has(candidate) || !validateUsername(candidate).valid) {
        const suffix = `_${counter}`;
        candidate = `${base.slice(0, 30 - suffix.length)}${suffix}`;
        counter += 1;
      }

      taken.add(candidate);
      await prisma.user.update({
        where: { id: u.id },
        data: { username: candidate },
      });
      console.log(`🔄 Backfilled username for user ${u.id} -> @${candidate}`);
    }
  } catch (err) {
    console.error('Username backfill check failed:', err);
  }
};
