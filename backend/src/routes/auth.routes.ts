import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { OAuth2Client } from 'google-auth-library';
import prisma from '../prisma';
import { authenticateToken, AuthenticatedRequest } from '../middleware/auth';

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

const registerSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters'),
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Username can only contain alphanumeric characters and underscores'),
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const loginSchema = z.object({
  identifier: z.string().min(1, 'Email or username is required'),
  password: z.string().min(1, 'Password is required'),
});

const generateTokens = (userId: string, username: string, email: string) => {
  const accessToken = jwt.sign({ userId, username, email }, getAccessSecret(), { expiresIn: '7d' });
  const refreshToken = jwt.sign({ userId }, getRefreshSecret(), { expiresIn: '30d' });
  return { accessToken, refreshToken };
};

// Register
router.post('/register', async (req: Request, res: Response) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, errors: parsed.error.flatten().fieldErrors });
    }

    const { fullName, username, email, password } = parsed.data;

    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [{ email: email.toLowerCase() }, { username: username.toLowerCase() }],
      },
    });

    if (existingUser) {
      if (existingUser.email === email.toLowerCase()) {
        return res.status(409).json({ success: false, message: 'Email is already registered' });
      }
      return res.status(409).json({ success: false, message: 'Username is already taken' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        fullName,
        username: username.toLowerCase(),
        email: email.toLowerCase(),
        passwordHash,
        profile: {
          create: {
            bio: 'Hey there! I am on Besides.',
            avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=400',
            locationVisibility: false,
            themePreference: 'dark',
          },
        },
      },
      include: {
        profile: true,
      },
    });

    const tokens = generateTokens(user.id, user.username, user.email);

    return res.status(201).json({
      success: true,
      message: 'User registered successfully',
      user: {
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
        profile: user.profile,
      },
      tokens,
    });
  } catch (error: any) {
    console.error('Registration error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Login
router.post('/login', async (req: Request, res: Response) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, errors: parsed.error.flatten().fieldErrors });
    }

    const { identifier, password } = parsed.data;

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: identifier.toLowerCase() },
          { username: identifier.toLowerCase() },
        ],
      },
      include: {
        profile: true,
        voiceBio: true,
      },
    });

    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email/username or password' });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email/username or password' });
    }

    const tokens = generateTokens(user.id, user.username, user.email);

    return res.json({
      success: true,
      message: 'Login successful',
      user: {
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
        profile: user.profile,
        voiceBio: user.voiceBio,
      },
      tokens,
    });
  } catch (error: any) {
    console.error('Login error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Get Current User
router.get('/me', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      include: {
        profile: true,
        voiceBio: true,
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
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
        profile: user.profile,
        voiceBio: user.voiceBio,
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

// Google OAuth Sign-In / Sign-Up
router.post('/google', async (req: Request, res: Response) => {
  try {
    const { idToken, accessToken } = req.body || {};
    let email = '';
    let fullName = '';
    let avatarUrl = '';

    if (idToken) {
      const clientId = process.env.GOOGLE_CLIENT_ID;
      if (!clientId) {
        return res.status(500).json({ success: false, message: 'GOOGLE_CLIENT_ID environment variable is not configured' });
      }
      const client = new OAuth2Client(clientId);
      const ticket = await client.verifyIdToken({ idToken, audience: clientId });
      const payload = ticket.getPayload();
      email = payload?.email || '';
      fullName = payload?.name || '';
      avatarUrl = payload?.picture || '';
    } else if (accessToken) {
      const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!userInfoRes.ok) {
        return res.status(401).json({ success: false, message: 'Invalid Google access token' });
      }
      const payload = (await userInfoRes.json()) as {
        email?: string;
        name?: string;
        picture?: string;
      };
      email = payload.email || '';
      fullName = payload.name || '';
      avatarUrl = payload.picture || '';
    } else {
      return res.status(400).json({ success: false, message: 'Google idToken or accessToken is required' });
    }

    if (!email) {
      return res.status(400).json({ success: false, message: 'Google account email not available' });
    }

    const normalizedEmail = email.toLowerCase();
    let user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { profile: true, voiceBio: true },
    });

    if (!user) {
      const baseUsername = (normalizedEmail.split('@')[0] || 'user')
        .replace(/[^a-zA-Z0-9_]/g, '_')
        .slice(0, 20);
      let candidateUsername = baseUsername || 'besides_user';
      const existingUsername = await prisma.user.findUnique({ where: { username: candidateUsername } });
      if (existingUsername) {
        candidateUsername = `${baseUsername}_${Math.floor(1000 + Math.random() * 9000)}`;
      }

      const randomHash = await bcrypt.hash(`google_oauth_${Date.now()}_${Math.random()}`, 10);
      user = await prisma.user.create({
        data: {
          fullName: fullName || candidateUsername,
          username: candidateUsername,
          email: normalizedEmail,
          passwordHash: randomHash,
          isVerified: true,
          profile: {
            create: {
              bio: 'Joined Besides with Google',
              avatarUrl:
                avatarUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=400',
              locationVisibility: false,
              themePreference: 'dark',
            },
          },
        },
        include: { profile: true, voiceBio: true },
      });
    }

    const tokens = generateTokens(user.id, user.username, user.email);
    return res.json({
      success: true,
      user: {
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
        role: user.role,
        profile: user.profile,
        voiceBio: user.voiceBio,
      },
      tokens,
    });
  } catch (error: any) {
    console.error('Google auth error:', error);
    return res.status(500).json({ success: false, message: 'Google sign-in failed' });
  }
});

// Forgot / Reset Password
router.post('/forgot-password', async (req: Request, res: Response) => {
  const { identifier } = req.body;
  if (!identifier) {
    return res.status(400).json({ success: false, message: 'Email or mobile number is required' });
  }
  // In MVP, confirm delivery of reset token / OTP simulation
  return res.json({
    success: true,
    message: `Password reset link / OTP has been sent to ${identifier}.`,
  });
});

export default router;
