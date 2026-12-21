import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { getCachedUserAuthState } from '../services/configCache';

export interface AuthenticatedRequest extends Request {
  userId?: string;
  user?: {
    id: string;
    username: string;
    email: string;
    tokenVersion?: number;
  };
}

export const authenticateToken = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ success: false, message: 'Authentication token required' });
  }

  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) {
    return res.status(500).json({ success: false, message: 'Server JWT configuration missing' });
  }

  jwt.verify(token, secret, async (err, decoded: any) => {
    if (err || !decoded?.userId) {
      return res.status(403).json({ success: false, message: 'Invalid or expired token' });
    }

    try {
      const state = await getCachedUserAuthState(decoded.userId);
      if (!state) {
        return res.status(401).json({ success: false, code: 'ACCOUNT_NOT_FOUND', message: 'Account no longer exists' });
      }
      if (state.status === 'blocked') {
        return res.status(403).json({ success: false, code: 'ACCOUNT_BLOCKED', message: 'Your account has been blocked by an administrator.' });
      }
      if (state.status === 'suspended') {
        const stillSuspended = !state.suspendedUntil || state.suspendedUntil.getTime() > Date.now();
        if (stillSuspended) {
          return res.status(403).json({ success: false, code: 'ACCOUNT_SUSPENDED', message: 'Your account is currently suspended.' });
        }
      }
      if (typeof decoded.tokenVersion === 'number' && decoded.tokenVersion !== state.tokenVersion) {
        return res.status(401).json({ success: false, code: 'SESSION_REVOKED', message: 'Session was revoked. Please log in again.' });
      }
    } catch {
      // Fail open on transient cache/DB error only if JWT is valid
    }

    req.userId = decoded.userId;
    req.user = decoded;
    next();
  });
};

export const optionalAuthenticateToken = (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  const secret = process.env.JWT_ACCESS_SECRET;
  if (token && secret) {
    try {
      const decoded = jwt.verify(token, secret) as any;
      if (decoded?.userId) {
        req.userId = decoded.userId;
        req.user = decoded;
      }
    } catch {
      // Public fallback when token invalid/expired
    }
  }
  next();
};
