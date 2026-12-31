import { Router, Response } from 'express';
import prisma from '../prisma';
import { authenticateToken, AuthenticatedRequest, optionalAuthenticateToken } from '../middleware/auth';
import { upload } from '../utils/upload';
import { uploadFileToStorage, deleteFromS3ByUrl } from '../utils/s3';
import { getBlockedUserIds } from '../services/follow.service';

const router = Router();

// Get active (non-expired) stories
router.get('/', optionalAuthenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const now = new Date();
    const blockedList = Array.from(await getBlockedUserIds(req.userId || null));

    const stories = await prisma.story.findMany({
      where: {
        expiresAt: { gt: now },
        ...(blockedList.length > 0 ? { userId: { notIn: blockedList } } : {}),
      },
      orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
      include: {
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
            isVerified: true,
            profile: { select: { avatarUrl: true } },
          },
        },
        _count: {
          select: { views: true },
        },
      },
    });

    return res.json({ success: true, stories });
  } catch (error: any) {
    console.error('Get stories error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load stories' });
  }
});

// Create a 24h story
router.post('/', authenticateToken, upload.single('media'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { caption, mediaType = 'image' } = req.body;
    let mediaUrl = req.body.mediaUrl;

    if (req.file) {
      mediaUrl = await uploadFileToStorage(req.file, 'stories');
    }

    if (!mediaUrl) {
      return res.status(400).json({ success: false, message: 'Media file or mediaUrl is required' });
    }

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const story = await prisma.story.create({
      data: {
        userId,
        mediaUrl,
        mediaType,
        caption: caption || null,
        expiresAt,
      },
      include: {
        user: {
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

    req.app.locals.io?.emit('admin:content_updated', { type: 'story', action: 'created', id: story.id });

    return res.status(201).json({ success: true, story });
  } catch (error: any) {
    console.error('Create story error:', error);
    return res.status(500).json({ success: false, message: 'Failed to create story' });
  }
});

// Mark story as viewed
router.post('/:id/view', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;

    await prisma.storyView.upsert({
      where: { storyId_userId: { storyId: id, userId } },
      update: {},
      create: { storyId: id, userId },
    });

    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to record story view' });
  }
});

// Delete story
router.delete('/:id', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;

    const story = await prisma.story.findUnique({ where: { id } });
    if (!story) {
      return res.status(404).json({ success: false, message: 'Story not found' });
    }

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (story.userId !== userId && user?.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Unauthorized' });
    }

    await prisma.story.delete({ where: { id } });
    if (story.mediaUrl) {
      deleteFromS3ByUrl(story.mediaUrl).catch(() => {});
    }
    req.app.locals.io?.emit('admin:content_updated', { type: 'story', action: 'deleted', id });

    return res.json({ success: true, message: 'Story deleted' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to delete story' });
  }
});

export default router;
