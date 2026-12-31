import { Router, Response } from 'express';
import prisma from '../prisma';
import { authenticateToken, AuthenticatedRequest } from '../middleware/auth';
import { getBlockedUserIds } from '../services/follow.service';

const router = Router();

// Get user notifications
router.get('/', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const blockedList = Array.from(await getBlockedUserIds(userId));
    const notifications = await prisma.notification.findMany({
      where: {
        userId,
        ...(blockedList.length > 0
          ? { OR: [{ actorId: null }, { actorId: { notIn: blockedList } }] }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        actor: {
          select: {
            id: true,
            username: true,
            fullName: true,
            isVerified: true,
            profile: { select: { avatarUrl: true } },
          },
        },
      },
    });
    return res.json({ success: true, notifications });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to load notifications' });
  }
});

// Mark all notifications as read
router.post('/read-all', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to mark notifications read' });
  }
});

// Register Expo push notification token for device alerts with default sound
router.post('/register-token', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const rawToken = String(req.body?.expoPushToken || '').trim();
    if (!rawToken) {
      return res.status(400).json({ success: false, message: 'expoPushToken is required' });
    }
    await prisma.user.update({
      where: { id: userId },
      data: { expoPushToken: rawToken.slice(0, 255) },
    });
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to register push token' });
  }
});

// Mark single notification as read
router.patch('/:id/read', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    await prisma.notification.updateMany({
      where: { id, userId },
      data: { isRead: true },
    });
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to mark notification read' });
  }
});

// Delete single notification
router.delete('/:id', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    await prisma.notification.deleteMany({ where: { id, userId } });
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to delete notification' });
  }
});

// Clear all notifications
router.delete('/', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    await prisma.notification.deleteMany({ where: { userId } });
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to clear notifications' });
  }
});

export default router;
