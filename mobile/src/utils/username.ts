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

export const normalizeUsername = (raw: string): string => {
  return (raw || '').trim().toLowerCase().replace(/^@+/, '');
};

/**
 * Auto-sanitizes keystrokes for the @username input: strips @, spaces, invalid symbols, forces lowercase.
 */
export const sanitizeUsernameInput = (raw: string): string => {
  return (raw || '')
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_.]/g, '')
    .slice(0, 30);
};

export const validateUsername = (raw: string): { valid: boolean; username: string; reason?: string } => {
  const username = normalizeUsername(raw);
  if (!username) {
    return { valid: false, username, reason: 'User ID is required' };
  }
  if (username.length < 3 || username.length > 30) {
    return { valid: false, username, reason: 'User ID must be 3–30 characters' };
  }
  if (!USERNAME_REGEX.test(username)) {
    return {
      valid: false,
      username,
      reason: 'Use lowercase letters, numbers, underscores (_), and periods (.) only',
    };
  }
  if (RESERVED_USERNAMES.has(username)) {
    return { valid: false, username, reason: 'This User ID is reserved' };
  }
  return { valid: true, username };
};
