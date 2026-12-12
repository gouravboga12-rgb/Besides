export const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'support',
  'root',
  'api',
  'login',
  'signup',
  'register',
  'auth',
  'settings',
  'explore',
  'me',
  'besides',
  'official',
  'staff',
  'moderator',
  'help',
  'system',
  'null',
  'undefined',
]);

export const USERNAME_REGEX = /^[a-z0-9_.]{3,30}$/;

/**
 * Normalizes a handle for storage or lookup: trims whitespace, lowercases, and strips leading '@'.
 */
export const normalizeUsername = (raw: string): string => {
  return (raw || '').trim().toLowerCase().replace(/^@+/, '');
};

/**
 * Sanitizes free-form text into a valid Instagram-style handle candidate (used for backfills/suggestions).
 */
export const sanitizeHandleBase = (raw: string): string => {
  const cleaned = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_.]/g, '')
    .slice(0, 24);
  if (cleaned.length >= 3 && !RESERVED_USERNAMES.has(cleaned)) {
    return cleaned;
  }
  return cleaned.length > 0 ? `user_${cleaned}`.slice(0, 24) : 'user';
};

export interface UsernameValidationResult {
  valid: boolean;
  username: string;
  reason?: string;
}

/**
 * Validates and normalizes an Instagram-style Unique User ID.
 */
export const validateUsername = (raw: string): UsernameValidationResult => {
  const username = normalizeUsername(raw);
  if (!username) {
    return { valid: false, username, reason: 'User ID is required' };
  }
  if (username.length < 3 || username.length > 30) {
    return { valid: false, username, reason: 'User ID must be 3 to 30 characters' };
  }
  if (!USERNAME_REGEX.test(username)) {
    return {
      valid: false,
      username,
      reason: 'Use only lowercase letters, numbers, underscores (_), and periods (.)',
    };
  }
  if (RESERVED_USERNAMES.has(username)) {
    return { valid: false, username, reason: 'This User ID is reserved' };
  }
  return { valid: true, username };
};

/**
 * Generates up to 3 available username suggestions based on a taken handle.
 */
export const generateUsernameSuggestions = async (
  baseHandle: string,
  isTaken: (candidate: string) => Promise<boolean>
): Promise<string[]> => {
  const base = sanitizeHandleBase(baseHandle).slice(0, 22);
  const candidates = [
    `${base}_1`,
    `${base}_${Math.floor(10 + Math.random() * 89)}`,
    `${base}.official`.slice(0, 30),
    `${base}_${Math.floor(100 + Math.random() * 899)}`,
  ];

  const available: string[] = [];
  for (const candidate of candidates) {
    if (available.length >= 3) break;
    const check = validateUsername(candidate);
    if (check.valid && !(await isTaken(check.username))) {
      if (!available.includes(check.username)) {
        available.push(check.username);
      }
    }
  }
  return available;
};
