import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../prisma';
import { authenticateToken, AuthenticatedRequest } from '../middleware/auth';
import { upload } from '../utils/upload';
import { uploadFileToStorage, createPresignedUploadUrl } from '../utils/s3';

const router = Router();

const extractOptionalUserId = (req: Request): string | null => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!token || !secret) return null;
  try {
    const decoded: any = jwt.verify(token, secret);
    return decoded?.userId || null;
  } catch {
    return null;
  }
};

// Get Video Feed (For You & Following)
router.get('/feed', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const feedType = (req.query.type as string) || 'for_you';
    const topic = ((req.query.topic as string) || '').trim();
    const randomize = req.query.randomize === '1' || req.query.randomize === 'true';
    const currentUserId = (req as any).userId || extractOptionalUserId(req);
    const limit = parseInt(req.query.limit as string) || 20;
    const page = parseInt(req.query.page as string) || 1;
    const skip = (page - 1) * limit;

    let whereClause: any = { status: 'published' };

    if (topic && topic.toLowerCase() !== 'all') {
      whereClause.OR = [
        { category: { contains: topic } },
        { caption: { contains: topic } },
        { hashtags: { some: { hashtag: { name: { contains: topic.toLowerCase() } } } } },
      ];
    }

    if (feedType === 'following' && currentUserId) {
      const following = await prisma.follow.findMany({
        where: { followerId: currentUserId },
        select: { followingId: true },
      });
      const followingIds = following.map((f) => f.followingId);
      whereClause = { ...whereClause, userId: { in: followingIds } };
    }

    const videos = await prisma.video.findMany({
      where: whereClause,
      take: limit,
      skip,
      orderBy: feedType === 'following'
        ? { createdAt: 'desc' }
        : [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
      include: {
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
            profile: true,
          },
        },
        hashtags: {
          include: { hashtag: true },
        },
        _count: {
          select: { likes: true, comments: true },
        },
      },
    });

    // Check if current user liked each video
    let likedVideoIds = new Set<string>();
    let followingUserIds = new Set<string>();

    if (currentUserId) {
      const userLikes = await prisma.videoLike.findMany({
        where: {
          userId: currentUserId,
          videoId: { in: videos.map((v) => v.id) },
        },
        select: { videoId: true },
      });
      likedVideoIds = new Set(userLikes.map((l) => l.videoId));

      const userFollows = await prisma.follow.findMany({
        where: {
          followerId: currentUserId,
          followingId: { in: videos.map((v) => v.userId) },
        },
        select: { followingId: true },
      });
      followingUserIds = new Set(userFollows.map((f) => f.followingId));
    }

    const formatted = videos.map((v) => {
      const ageHours = Math.max(0, (Date.now() - new Date(v.createdAt).getTime()) / (1000 * 60 * 60));
      const freshnessBoost = Math.max(0, 100 - ageHours * 1.5);
      const followBoost = followingUserIds.has(v.userId) ? 25 : 0;
      const featuredBoost = v.isFeatured ? 1000 : 0;
      const engagementScore =
        v.likeCount * 3 + v.commentCount * 4 + v.shareCount * 5 + v.viewCount * 0.2;
      const randomJitter = randomize ? Math.random() * 25 : 0;
      const recommendationScore =
        featuredBoost + followBoost + freshnessBoost + engagementScore + randomJitter;

      return {
        id: v.id,
        videoUrl: v.videoUrl,
        thumbnailUrl: v.thumbnailUrl,
        caption: v.caption,
        category: v.category,
        mediaType: v.mediaType,
        isFeatured: v.isFeatured,
        duration: v.duration,
        viewCount: v.viewCount,
        likeCount: v.likeCount,
        commentCount: v.commentCount,
        shareCount: v.shareCount,
        createdAt: v.createdAt,
        user: v.user,
        hashtags: v.hashtags.map((h) => h.hashtag.name),
        isLiked: likedVideoIds.has(v.id),
        isFollowing: followingUserIds.has(v.userId),
        recommendationScore,
      };
    });

    if (feedType === 'for_you') {
      formatted.sort((a, b) => b.recommendationScore - a.recommendationScore);
    }

    return res.json({ success: true, videos: formatted, page, hasMore: videos.length === limit });
  } catch (error: any) {
    console.error('Feed error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Upload Video or Photo Moment
router.post('/upload', authenticateToken, upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { caption, hashtags: rawHashtags, duration, category, mediaType: rawMediaType } = req.body;

    let videoUrl = req.body.videoUrl;
    let thumbnailUrl = req.body.thumbnailUrl;

    const files = req.files as { [fieldname: string]: Express.Multer.File[] };
    const uploadedMain = files?.video?.[0];

    if (uploadedMain) {
      videoUrl = await uploadFileToStorage(uploadedMain, 'videos');
    }
    if (files?.thumbnail?.[0]) {
      thumbnailUrl = await uploadFileToStorage(files.thumbnail[0], 'thumbnails');
    }

    if (!videoUrl) {
      return res.status(400).json({ success: false, message: 'Video file or videoUrl is required' });
    }

    const detectedMediaType =
      rawMediaType === 'image' || uploadedMain?.mimetype?.startsWith('image/')
        ? 'image'
        : 'video';

    const resolvedThumb =
      thumbnailUrl ||
      (detectedMediaType === 'image'
        ? videoUrl
        : 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=500');

    const video = await prisma.video.create({
      data: {
        userId,
        videoUrl,
        thumbnailUrl: resolvedThumb,
        caption: caption || '',
        category: category || 'General',
        mediaType: detectedMediaType,
        duration: duration ? parseFloat(duration) : 15.0,
      },
      include: {
        user: {
          select: { id: true, username: true, fullName: true, profile: true },
        },
      },
    });

    // Parse and link hashtags
    if (rawHashtags) {
      const tagList: string[] = typeof rawHashtags === 'string'
        ? rawHashtags.split(/[,\s#]+/).filter(Boolean)
        : rawHashtags;

      for (const tag of tagList) {
        const cleanTag = tag.trim().toLowerCase();
        if (cleanTag) {
          const hashtagRecord = await prisma.hashtag.upsert({
            where: { name: cleanTag },
            update: { videoCount: { increment: 1 } },
            create: { name: cleanTag, videoCount: 1 },
          });

          await prisma.videoHashtag.create({
            data: {
              videoId: video.id,
              hashtagId: hashtagRecord.id,
            },
          });
        }
      }
    }

    req.app.locals.io?.emit('admin:content_updated', {
      type: 'video',
      action: 'created',
      id: video.id,
    });

    return res.status(201).json({
      success: true,
      message: 'Video uploaded and published successfully',
      video,
    });
  } catch (error: any) {
    console.error('Video upload error:', error);
    return res.status(500).json({ success: false, message: 'Failed to upload video' });
  }
});

// Delete Video
router.delete('/:id', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;

    const video = await prisma.video.findUnique({ where: { id } });
    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }
    if (video.userId !== userId) {
      return res.status(403).json({ success: false, message: 'You are not authorized to delete this video' });
    }

    await prisma.video.delete({ where: { id } });
    return res.json({ success: true, message: 'Video deleted successfully' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Track view and watch time
router.post('/:id/view', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { watchDuration, userId } = req.body;

    await prisma.video.update({
      where: { id },
      data: { viewCount: { increment: 1 } },
    });

    if (watchDuration) {
      await prisma.videoView.create({
        data: {
          videoId: id,
          userId: userId || null,
          watchDuration: parseFloat(watchDuration),
        },
      });
    }

    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false });
  }
});

// Toggle Save / Bookmark a Video or Post
router.post('/:id/save', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id: videoId } = req.params;

    const existing = await prisma.savedVideo.findUnique({
      where: { userId_videoId: { userId, videoId } },
    });

    if (existing) {
      await prisma.savedVideo.delete({ where: { id: existing.id } });
      return res.json({ success: true, isSaved: false });
    }

    await prisma.savedVideo.create({ data: { userId, videoId } });
    return res.json({ success: true, isSaved: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to toggle save' });
  }
});

// Get Saved / Bookmarked Videos for current user
router.get('/saved', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const saved = await prisma.savedVideo.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        video: {
          include: {
            user: {
              select: { id: true, username: true, fullName: true, isVerified: true, profile: true },
            },
          },
        },
      },
    });
    return res.json({ success: true, videos: saved.map((s) => s.video) });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to load saved videos' });
  }
});

// Report a Video or Post
router.post('/:id/report', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const reporterId = req.userId!;
    const { id: targetId } = req.params;
    const { reason = 'Inappropriate content' } = req.body || {};

    const report = await prisma.report.create({
      data: {
        reporterId,
        targetType: 'video',
        targetId,
        reason,
      },
    });

    return res.status(201).json({ success: true, report });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to submit report' });
  }
});

export default router;
