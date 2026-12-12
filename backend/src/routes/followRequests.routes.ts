import { Router, Response } from 'express';
import prisma from '../prisma';
import { authenticateToken, AuthenticatedRequest } from '../middleware/auth';
import {
  acceptFollowRequest,
  cancelFollowRequest,
  createSlideRateLimiter,
  rejectFollowRequest,
} from '../services/follow.service';

const router = Router();
const requestActionLimiter = createSlideRateLimiter(40, 60_000);

// Retrieve incoming pending follow requests (paginated)
router.get('/', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
    const limit = Math.min(30, Math.max(1, parseInt((req.query.limit as string) || '20', 10)));
    const skip = (page - 1) * limit;

    const [requests, total] = await Promise.all([
      prisma.followRequest.findMany({
        where: { targetUserId: userId, status: 'pending' },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip,
        include: {
          requester: {
            select: {
              id: true,
              username: true,
              fullName: true,
              isVerified: true,
              accountType: true,
              profile: { select: { avatarUrl: true, bio: true } },
            },
          },
        },
      }),
      prisma.followRequest.count({
        where: { targetUserId: userId, status: 'pending' },
      }),
    ]);

    return res.json({
      success: true,
      page,
      limit,
      total,
      hasMore: skip + requests.length < total,
      requests: requests.map((r) => ({
        id: r.id,
        status: r.status,
        createdAt: r.createdAt,
        requester: {
          id: r.requester.id,
          username: r.requester.username,
          fullName: r.requester.fullName,
          isVerified: r.requester.isVerified,
          accountType: r.requester.accountType,
          avatarUrl: r.requester.profile?.avatarUrl || null,
          bio: r.requester.profile?.bio || '',
        },
      })),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to load follow requests' });
  }
});

// Accept incoming follow request
router.post('/:requestId/accept', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    if (!requestActionLimiter(`acc:${userId}`)) {
      return res.status(429).json({ success: false, message: 'Too many actions, slow down' });
    }
    const result = await acceptFollowRequest(userId, req.params.requestId, req.app.locals.io);
    return res.json(result);
  } catch (error: any) {
    return res
      .status(error?.statusCode || 500)
      .json({ success: false, message: error?.message || 'Failed to accept request' });
  }
});

// Reject incoming follow request
router.post('/:requestId/reject', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    if (!requestActionLimiter(`rej:${userId}`)) {
      return res.status(429).json({ success: false, message: 'Too many actions, slow down' });
    }
    const result = await rejectFollowRequest(userId, req.params.requestId, req.app.locals.io);
    return res.json(result);
  } catch (error: any) {
    return res
      .status(error?.statusCode || 500)
      .json({ success: false, message: error?.message || 'Failed to reject request' });
  }
});

// Cancel outgoing pending follow request
router.delete('/:requestId', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    if (!requestActionLimiter(`can:${userId}`)) {
      return res.status(429).json({ success: false, message: 'Too many actions, slow down' });
    }
    const result = await cancelFollowRequest(userId, req.params.requestId, req.app.locals.io);
    return res.json(result);
  } catch (error: any) {
    return res
      .status(error?.statusCode || 500)
      .json({ success: false, message: error?.message || 'Failed to cancel request' });
  }
});

export default router;
