import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { z } from 'zod';
import { OAuth2Client } from 'google-auth-library';
import prisma from '../prisma';
import { authenticateToken, AuthenticatedRequest } from '../middleware/auth';
import {
  generateUsernameSuggestions,
  normalizeUsername,
  validateUsername,
} from '../utils/username';
import { isSmtpConfigured, sendOtpEmail } from '../utils/mailer';
import { getCachedAppConfig } from '../services/configCache';

const router = Router();

const getAccessSecret = () => {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) throw new Error('JWT_ACCESS_SECRET environment variable is required');
  return secret;
};

const getRefreshSecret = () => {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret) throw new Error('JWT_REFRESH_SECRET environment variable is required');
  return secret;
};

export const generateTokens = (userId: string, username: string, email: string, tokenVersion = 1) => {
  const accessToken = jwt.sign({ userId, username, email, tokenVersion }, getAccessSecret(), { expiresIn: '7d' });
  const refreshToken = jwt.sign({ userId, tokenVersion }, getRefreshSecret(), { expiresIn: '30d' });
  return { accessToken, refreshToken };
};

const formatAuthUser = (user: any) => ({
  id: user.id,
  fullName: user.fullName,
  username: user.username,
  email: user.email,
  phone: user.phone || null,
  isVerified: Boolean(user.isVerified),
  accountType: user.accountType || 'public',
  followerCount: user.followerCount ?? 0,
  followingCount: user.followingCount ?? 0,
  profile: user.profile || null,
  voiceBio: user.voiceBio || null,
  userLocation: user.userLocation || null,
});

const parseLocationInput = (raw: any) => {
  if (!raw || typeof raw !== 'object') return null;
  const lat = Number(raw.latitude);
  const lng = Number(raw.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return null;
  }
  return {
    latitude: lat,
    longitude: lng,
    address: raw.address ? String(raw.address).trim().slice(0, 250) : null,
    city: raw.city ? String(raw.city).trim().slice(0, 120) : null,
    state: raw.state ? String(raw.state).trim().slice(0, 120) : null,
    country: raw.country ? String(raw.country).trim().slice(0, 120) : null,
  };
};

const formatAccountSummary = (user: any) => ({
  id: user.id,
  username: user.username,
  fullName: user.fullName,
  avatarUrl: user.profile?.avatarUrl || null,
});

const maskEmail = (email: string) => {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const visible = local.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(2, local.length - 2))}@${domain}`;
};

const hashOtp = (code: string) => crypto.createHash('sha256').update(code).digest('hex');

const createOtpRecord = async (
  identifier: string,
  purpose: 'signup' | 'reset_password',
  userId?: string
): Promise<string> => {
  const code = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await prisma.otpVerification.create({
    data: {
      identifier: identifier.toLowerCase(),
      purpose,
      codeHash: hashOtp(code),
      userId: userId || null,
      expiresAt,
    },
  });
  return code;
};

const verifyAndConsumeOtp = async (
  identifier: string,
  purpose: 'signup' | 'reset_password',
  code: string,
  userId?: string
): Promise<boolean> => {
  const cleanCode = (code || '').trim();
  if (!cleanCode) return false;

  const record = await prisma.otpVerification.findFirst({
    where: {
      identifier: identifier.toLowerCase(),
      purpose,
      ...(userId ? { userId } : {}),
      consumedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!record || record.codeHash !== hashOtp(cleanCode)) {
    return false;
  }

  await prisma.otpVerification.update({
    where: { id: record.id },
    data: { consumedAt: new Date() },
  });
  return true;
};

const isUsernameTaken = async (username: string, excludeUserId?: string): Promise<boolean> => {
  const existing = await prisma.user.findFirst({
    where: {
      username: normalizeUsername(username),
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
    select: { id: true },
  });
  return Boolean(existing);
};

const locationSchema = z
  .object({
    latitude: z.number(),
    longitude: z.number(),
    address: z.string().optional().nullable(),
    city: z.string().optional().nullable(),
    state: z.string().optional().nullable(),
    country: z.string().optional().nullable(),
  })
  .optional()
  .nullable();

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters'),
  username: z.string().min(1, 'User ID is required'),
  email: z.string().trim().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  phone: z.string().trim().optional(),
  otpCode: z.string().trim().optional(),
  location: locationSchema,
});

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Username, email, or phone is required'),
  password: z.string().min(1, 'Password is required'),
});

// ==================== 1. REAL-TIME USERNAME CHECK ====================
router.get('/check-username', async (req: Request, res: Response) => {
  try {
    const raw = (req.query.username as string) || '';
    const excludeUserId = (req.query.excludeUserId as string) || undefined;
    const validation = validateUsername(raw);

    if (!validation.valid) {
      return res.json({
        available: false,
        username: validation.username,
        reason: validation.reason,
      });
    }

    const taken = await isUsernameTaken(validation.username, excludeUserId);
    if (taken) {
      const suggestions = await generateUsernameSuggestions(validation.username, (c) =>
        isUsernameTaken(c, excludeUserId)
      );
      return res.json({
        available: false,
        username: validation.username,
        reason: 'This User ID is already taken',
        suggestions,
      });
    }

    return res.json({
      available: true,
      username: validation.username,
    });
  } catch (error: any) {
    console.error('Check username error:', error);
    return res.status(500).json({ available: false, reason: 'Unable to check availability' });
  }
});

// ==================== 2. STANDARD SIGN-UP OTP & REGISTER ====================
router.post('/send-signup-otp', async (req: Request, res: Response) => {
  try {
    const cfg = await getCachedAppConfig();
    if (!cfg.platform.allowNewSignups) {
      return res.status(403).json({
        success: false,
        code: 'SIGNUPS_DISABLED',
        message: 'New registrations are temporarily paused. Please check back later.',
      });
    }
    const { fullName, username, email, password } = req.body || {};

    if (!fullName || String(fullName).trim().length < 2) {
      return res.status(400).json({ success: false, message: 'Full name must be at least 2 characters' });
    }
    const emailParsed = z.string().trim().email().safeParse(email);
    if (!emailParsed.success) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
    }

    const usernameCheck = validateUsername(username || '');
    if (!usernameCheck.valid) {
      return res.status(400).json({ success: false, message: usernameCheck.reason });
    }
    if (await isUsernameTaken(usernameCheck.username)) {
      return res.status(409).json({ success: false, message: 'This User ID is already taken' });
    }

    const cleanEmail = emailParsed.data.toLowerCase();
    const code = await createOtpRecord(cleanEmail, 'signup');
    const mailResult = await sendOtpEmail(cleanEmail, code, 'signup');

    if (isSmtpConfigured() && !mailResult.sentViaEmail) {
      return res.status(502).json({
        success: false,
        message: 'Could not send verification email right now. Please check your email address and try again.',
      });
    }

    return res.json({
      success: true,
      message: mailResult.sentViaEmail
        ? `Verification code sent to ${cleanEmail}`
        : `Verification code generated for ${cleanEmail}`,
      smtpConfigured: isSmtpConfigured(),
      ...(mailResult.devOtp ? { devOtp: mailResult.devOtp } : {}),
    });
  } catch (error: any) {
    console.error('Send signup OTP error:', error);
    return res.status(500).json({ success: false, message: 'Failed to send verification code' });
  }
});

router.post('/register', async (req: Request, res: Response) => {
  try {
    const cfg = await getCachedAppConfig();
    if (!cfg.platform.allowNewSignups) {
      return res.status(403).json({
        success: false,
        code: 'SIGNUPS_DISABLED',
        message: 'New registrations are temporarily paused. Please check back later.',
      });
    }
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      const firstMsg = Object.values(flat).flat()[0] || 'Invalid registration data';
      return res.status(400).json({ success: false, message: firstMsg, errors: flat });
    }

    const { fullName, username, email, password, phone, otpCode, location } = parsed.data;
    const cleanEmail = email.toLowerCase();
    const parsedLocation = parseLocationInput(location);

    const usernameCheck = validateUsername(username);
    if (!usernameCheck.valid) {
      return res.status(400).json({ success: false, message: usernameCheck.reason });
    }

    // Verify OTP when provided, when env flag is set, or when enabled in Admin Settings
    if (otpCode !== undefined || process.env.REQUIRE_EMAIL_OTP === 'true' || cfg.platform.requireEmailVerification) {
      const validOtp = await verifyAndConsumeOtp(cleanEmail, 'signup', otpCode || '');
      if (!validOtp) {
        return res.status(400).json({
          success: false,
          message: 'Invalid or expired email verification code',
        });
      }
    }

    // Re-verify username uniqueness right before creation
    if (await isUsernameTaken(usernameCheck.username)) {
      return res.status(409).json({ success: false, message: 'This User ID is already taken' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        fullName,
        username: usernameCheck.username,
        email: cleanEmail,
        phone: phone || null,
        passwordHash,
        isVerified: Boolean(otpCode),
        profile: {
          create: {
            bio: 'Hey there! I am on Besides.',
            avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=400',
            locationVisibility: false,
            themePreference: 'dark',
          },
        },
        ...(parsedLocation
          ? {
              userLocation: {
                create: parsedLocation,
              },
            }
          : {}),
      },
      include: {
        profile: true,
        voiceBio: true,
        userLocation: true,
      },
    });

    // Save signup interests in PostgreSQL for cold-start For You recommendations
    const rawInterests = Array.isArray(req.body?.interests) ? req.body.interests : [];
    const cleanInterests = Array.from(
      new Set(
        rawInterests
          .map((item: any) => String(item || '').trim())
          .filter((item: string) => item.length > 0 && item.length <= 40)
      )
    ).slice(0, 15) as string[];
    if (cleanInterests.length > 0) {
      await prisma.userInterest.createMany({
        data: cleanInterests.map((category) => ({ userId: user.id, category, weight: 1.0 })),
        skipDuplicates: true,
      });
    }

    const tokens = generateTokens(user.id, user.username, user.email, user.tokenVersion ?? 1);

    return res.status(201).json({
      success: true,
      message: 'User registered successfully',
      user: formatAuthUser(user),
      tokens,
    });
  } catch (error: any) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ success: false, message: 'This User ID is already taken' });
    }
    console.error('Registration error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// ==================== 3. INSTAGRAM-STYLE LOGIN & MULTI-ACCOUNT CHOOSER ====================
router.post('/login', async (req: Request, res: Response) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: 'Username/email/phone and password are required',
        errors: parsed.error.flatten().fieldErrors,
      });
    }

    const rawIdentifier = parsed.data.identifier.trim();
    const cleanHandle = normalizeUsername(rawIdentifier);
    const lowerEmail = rawIdentifier.toLowerCase();
    const { password } = parsed.data;

    const candidates = await prisma.user.findMany({
      where: {
        OR: [
          ...(cleanHandle ? [{ username: cleanHandle }] : []),
          { email: lowerEmail },
          { phone: rawIdentifier },
        ],
      },
      include: {
        profile: true,
        voiceBio: true,
      },
    });

    const matchedUsers: any[] = [];
    for (const candidate of candidates) {
      const isMatch = await bcrypt.compare(password, candidate.passwordHash);
      if (isMatch) {
        matchedUsers.push(candidate);
      }
    }

    if (matchedUsers.length === 0) {
      return res.status(401).json({ success: false, message: 'Invalid username, email, phone, or password' });
    }

    if (matchedUsers.length > 1) {
      const selectionToken = jwt.sign(
        {
          type: 'account_choice',
          userIds: matchedUsers.map((u) => u.id),
        },
        getAccessSecret(),
        { expiresIn: '10m' }
      );

      return res.json({
        success: true,
        requiresAccountChoice: true,
        selectionToken,
        accounts: matchedUsers.map(formatAccountSummary),
      });
    }

    const user = matchedUsers[0];
    if (user.status === 'blocked') {
      return res.status(403).json({ success: false, code: 'ACCOUNT_BLOCKED', message: 'Your account has been blocked by an administrator.' });
    }
    if (user.status === 'suspended' && (!user.suspendedUntil || new Date(user.suspendedUntil).getTime() > Date.now())) {
      return res.status(403).json({ success: false, code: 'ACCOUNT_SUSPENDED', message: 'Your account is currently suspended.' });
    }
    const tokens = generateTokens(user.id, user.username, user.email, user.tokenVersion ?? 1);

    return res.json({
      success: true,
      message: 'Login successful',
      user: formatAuthUser(user),
      tokens,
    });
  } catch (error: any) {
    console.error('Login error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.post('/select-account', async (req: Request, res: Response) => {
  try {
    const { selectionToken, userId } = req.body || {};
    if (!selectionToken || !userId) {
      return res.status(400).json({ success: false, message: 'selectionToken and userId are required' });
    }

    const decoded = jwt.verify(selectionToken, getAccessSecret()) as {
      type?: string;
      userIds?: string[];
    };

    if (decoded.type !== 'account_choice' || !Array.isArray(decoded.userIds) || !decoded.userIds.includes(userId)) {
      return res.status(401).json({ success: false, message: 'Invalid or expired account selection' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true, voiceBio: true },
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'Account not found' });
    }

    const tokens = generateTokens(user.id, user.username, user.email, user.tokenVersion ?? 1);
    return res.json({
      success: true,
      user: formatAuthUser(user),
      tokens,
    });
  } catch {
    return res.status(401).json({ success: false, message: 'Account selection expired, please sign in again' });
  }
});

// ==================== 4. CURRENT USER ====================
router.get('/me', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      include: {
        profile: true,
        voiceBio: true,
        userLocation: true,
        _count: {
          select: {
            followers: true,
            following: true,
            videos: true,
          },
        },
      },
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    return res.json({
      success: true,
      user: {
        ...formatAuthUser(user),
        stats: {
          videos: user._count.videos,
          audience: user._count.followers,
          interests: user._count.following,
        },
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// ==================== 5. GOOGLE LOGIN VS. GOOGLE SIGN-UP ====================
const verifyGoogleCredentials = async (idToken?: string, accessToken?: string) => {
  if (idToken) {
    const clientIds = (process.env.GOOGLE_CLIENT_ID || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (clientIds.length === 0) {
      throw new Error('GOOGLE_CLIENT_ID environment variable is not configured');
    }
    try {
      const client = new OAuth2Client();
      const ticket = await client.verifyIdToken({ idToken, audience: clientIds });
      const payload = ticket.getPayload();
      if (payload?.email) {
        return {
          email: payload.email.toLowerCase(),
          fullName: payload.name || '',
          avatarUrl: payload.picture || '',
        };
      }
    } catch (err) {
      if (!accessToken) {
        throw err;
      }
      // Fall through to accessToken userinfo check if both tokens were sent
    }
  }

  if (accessToken) {
    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!userInfoRes.ok) {
      return null;
    }
    const payload = (await userInfoRes.json()) as {
      email?: string;
      name?: string;
      picture?: string;
    };
    return {
      email: (payload.email || '').toLowerCase(),
      fullName: payload.name || '',
      avatarUrl: payload.picture || '',
    };
  }

  return null;
};

router.post('/google', async (req: Request, res: Response) => {
  try {
    const cfg = await getCachedAppConfig();
    if (!cfg.platform.googleSignInEnabled) {
      return res.status(403).json({
        success: false,
        code: 'GOOGLE_SIGNIN_DISABLED',
        message: 'Google Sign-In is temporarily disabled by the administrator.',
      });
    }
    const { idToken, accessToken, flow = 'login' } = req.body || {};
    if (flow === 'signup' && !cfg.platform.allowNewSignups) {
      return res.status(403).json({
        success: false,
        code: 'SIGNUPS_DISABLED',
        message: 'New registrations are temporarily paused. Please check back later.',
      });
    }
    if (!idToken && !accessToken) {
      return res.status(400).json({ success: false, message: 'Google idToken or accessToken is required' });
    }

    const profile = await verifyGoogleCredentials(idToken, accessToken);
    if (!profile || !profile.email) {
      return res.status(401).json({ success: false, message: 'Invalid Google token or email unavailable' });
    }

    const verificationToken = jwt.sign(
      {
        type: 'google_verified',
        email: profile.email,
        fullName: profile.fullName,
        avatarUrl: profile.avatarUrl,
      },
      getAccessSecret(),
      { expiresIn: '20m' }
    );

    const googleProfile = {
      email: profile.email,
      name: profile.fullName,
      avatar: profile.avatarUrl,
      verificationToken,
    };

    // Flow B: Sign up with Google -> Never auto-create; return verified Google profile for custom @username form
    if (flow === 'signup') {
      return res.json({
        success: true,
        verified: true,
        googleProfile,
      });
    }

    // Flow A: Continue with Google on Login
    const existingAccounts = await prisma.user.findMany({
      where: { email: profile.email },
      include: { profile: true, voiceBio: true },
      orderBy: { createdAt: 'asc' },
    });

    if (existingAccounts.length === 0) {
      return res.status(404).json({
        success: false,
        registered: false,
        status: 'no_account',
        message: 'No account found with this Google email. Please Sign Up first!',
        googleProfile,
      });
    }

    if (existingAccounts.length > 1) {
      const selectionToken = jwt.sign(
        {
          type: 'account_choice',
          userIds: existingAccounts.map((u) => u.id),
        },
        getAccessSecret(),
        { expiresIn: '10m' }
      );

      return res.json({
        success: true,
        requiresAccountChoice: true,
        selectionToken,
        accounts: existingAccounts.map(formatAccountSummary),
      });
    }

    const user = existingAccounts[0];
    const tokens = generateTokens(user.id, user.username, user.email, user.tokenVersion ?? 1);
    return res.json({
      success: true,
      user: formatAuthUser(user),
      tokens,
    });
  } catch (error: any) {
    console.error('Google auth error:', error);
    return res.status(500).json({ success: false, message: error?.message || 'Google sign-in failed' });
  }
});

router.post('/google-signup-complete', async (req: Request, res: Response) => {
  try {
    const cfg = await getCachedAppConfig();
    if (!cfg.platform.googleSignInEnabled) {
      return res.status(403).json({
        success: false,
        code: 'GOOGLE_SIGNIN_DISABLED',
        message: 'Google Sign-In is temporarily disabled by the administrator.',
      });
    }
    if (!cfg.platform.allowNewSignups) {
      return res.status(403).json({
        success: false,
        code: 'SIGNUPS_DISABLED',
        message: 'New registrations are temporarily paused. Please check back later.',
      });
    }
    const { verificationToken, username, fullName, password, location } = req.body || {};
    const parsedLocation = parseLocationInput(location);
    if (!verificationToken) {
      return res.status(400).json({ success: false, message: 'Google verification token is required' });
    }

    let verifiedPayload: { type?: string; email?: string; fullName?: string; avatarUrl?: string };
    try {
      verifiedPayload = jwt.verify(verificationToken, getAccessSecret()) as any;
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Google verification expired. Please continue with Google again.',
      });
    }

    if (verifiedPayload.type !== 'google_verified' || !verifiedPayload.email) {
      return res.status(401).json({ success: false, message: 'Invalid Google verification token' });
    }

    const usernameCheck = validateUsername(username || '');
    if (!usernameCheck.valid) {
      return res.status(400).json({ success: false, message: usernameCheck.reason });
    }

    if (await isUsernameTaken(usernameCheck.username)) {
      return res.status(409).json({ success: false, message: 'This User ID is already taken' });
    }

    if (!password || String(password).length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
    }

    const cleanName = (fullName || verifiedPayload.fullName || '').trim();
    if (cleanName.length < 2) {
      return res.status(400).json({ success: false, message: 'Full name must be at least 2 characters' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);

    const user = await prisma.user.create({
      data: {
        fullName: cleanName,
        username: usernameCheck.username,
        email: verifiedPayload.email.toLowerCase(),
        passwordHash,
        isVerified: true, // Google already verified email ownership — no OTP needed
        profile: {
          create: {
            bio: 'Joined Besides with Google',
            avatarUrl:
              verifiedPayload.avatarUrl ||
              'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=400',
            locationVisibility: false,
            themePreference: 'dark',
          },
        },
        ...(parsedLocation
          ? {
              userLocation: {
                create: parsedLocation,
              },
            }
          : {}),
      },
      include: { profile: true, voiceBio: true, userLocation: true },
    });

    const tokens = generateTokens(user.id, user.username, user.email, user.tokenVersion ?? 1);

    return res.status(201).json({
      success: true,
      message: 'Google account registered successfully',
      user: formatAuthUser(user),
      tokens,
    });
  } catch (error: any) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ success: false, message: 'This User ID is already taken' });
    }
    console.error('Google signup complete error:', error);
    return res.status(500).json({ success: false, message: 'Failed to complete Google sign-up' });
  }
});

// ==================== 6. FORGOT PASSWORD & RESET PASSWORD ====================
router.post('/forgot-password', async (req: Request, res: Response) => {
  try {
    const rawIdentifier = String(req.body?.identifier || '').trim();
    const selectedUserId = req.body?.userId ? String(req.body.userId) : undefined;

    if (!rawIdentifier && !selectedUserId) {
      return res.status(400).json({ success: false, message: 'Enter your @username, email, or phone' });
    }

    let matches: any[] = [];
    if (selectedUserId) {
      const user = await prisma.user.findUnique({
        where: { id: selectedUserId },
        include: { profile: true },
      });
      if (user) matches = [user];
    } else {
      const cleanHandle = normalizeUsername(rawIdentifier);
      matches = await prisma.user.findMany({
        where: {
          OR: [
            ...(cleanHandle ? [{ username: cleanHandle }] : []),
            { email: rawIdentifier.toLowerCase() },
            { phone: rawIdentifier },
          ],
        },
        include: { profile: true },
      });
    }

    if (matches.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'No account found with that User ID, email, or phone',
      });
    }

    if (matches.length > 1) {
      return res.json({
        success: true,
        requiresAccountChoice: true,
        accounts: matches.map(formatAccountSummary),
      });
    }

    const target = matches[0];
    const code = await createOtpRecord(target.email, 'reset_password', target.id);
    const mailResult = await sendOtpEmail(target.email, code, 'reset_password');

    if (isSmtpConfigured() && !mailResult.sentViaEmail) {
      return res.status(502).json({
        success: false,
        message: 'Could not send reset code email right now. Please try again in a moment.',
      });
    }

    return res.json({
      success: true,
      message: mailResult.sentViaEmail
        ? `Reset code sent to ${maskEmail(target.email)} for @${target.username}.`
        : `Reset code generated for @${target.username} (${maskEmail(target.email)}).`,
      targetUser: {
        id: target.id,
        username: target.username,
        maskedEmail: maskEmail(target.email),
      },
      smtpConfigured: isSmtpConfigured(),
      ...(mailResult.devOtp ? { devOtp: mailResult.devOtp } : {}),
    });
  } catch (error: any) {
    console.error('Forgot password error:', error);
    return res.status(500).json({ success: false, message: 'Failed to process password reset' });
  }
});

router.post('/reset-password', async (req: Request, res: Response) => {
  try {
    const { userId, otpCode, newPassword } = req.body || {};
    if (!userId || !otpCode || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Account ID, verification code, and new password are required',
      });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters' });
    }

    const user = await prisma.user.findUnique({ where: { id: String(userId) } });
    if (!user) {
      return res.status(404).json({ success: false, message: 'Account not found' });
    }

    const valid = await verifyAndConsumeOtp(user.email, 'reset_password', String(otpCode), user.id);
    if (!valid) {
      return res.status(400).json({ success: false, message: 'Invalid or expired verification code' });
    }

    const passwordHash = await bcrypt.hash(String(newPassword), 10);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    return res.json({
      success: true,
      message: `Password updated for @${user.username}. You can now log in.`,
    });
  } catch (error: any) {
    console.error('Reset password error:', error);
    return res.status(500).json({ success: false, message: 'Failed to reset password' });
  }
});

export default router;
