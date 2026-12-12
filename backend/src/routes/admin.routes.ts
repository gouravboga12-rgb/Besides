import { Router, Request, Response, NextFunction } from 'express';
import prisma from '../prisma';
import { upload } from '../utils/upload';
import { uploadFileToStorage, createPresignedUploadUrl, deleteFromS3ByUrl } from '../utils/s3';
import jwt from 'jsonwebtoken';

const router = Router();

const getAdminPasskey = () => process.env.ADMIN_PASSKEY || '';

/**
 * Allows either a valid JWT for a user with role === 'admin' OR the X-Admin-Key header
 * so the /admin panel works seamlessly both with admin JWTs and the Admin Passcode login.
 */
const requireAdmin = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const adminPasskey = getAdminPasskey();
    const adminKey = req.headers['x-admin-key'] as string | undefined;
    if (adminPasskey && adminKey && adminKey === adminPasskey) {
      return next();
    }

    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) {
      return res.status(401).json({ success: false, message: 'Admin authentication required' });
    }

    const secret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ success: false, message: 'Server JWT configuration missing' });
    }
    const decoded = jwt.verify(token, secret) as { userId: string };
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: { id: true, role: true },
    });

    if (!user || user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Admin privileges required' });
    }

    (req as any).userId = user.id;
    return next();
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid admin credentials' });
  }
};

const noStore = (res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
};

const emitSync = (req: Request, type: string, action: string, id?: string) => {
  req.app.locals.io?.emit('admin:content_updated', {
    type,
    action,
    id,
    timestamp: new Date().toISOString(),
  });
};

// Ensure there is an official/admin user to own admin-published content
const getOrCreateOfficialUser = async () => {
  let official = await prisma.user.findFirst({
    where: { role: 'admin' },
    orderBy: { createdAt: 'asc' },
  });
  if (!official) {
    official = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });
  }
  if (!official) {
    official = await prisma.user.create({
      data: {
        fullName: 'Besides Official',
        username: 'besides',
        email: 'admin@besides.app',
        passwordHash: '$2a$10$disabledhashforofficialaccount000000000000000000',
        role: 'admin',
        isVerified: true,
        profile: {
          create: {
            bio: 'Official Besides Platform Account',
            avatarUrl: 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=300',
          },
        },
      },
    });
  }
  return official;
};

// Admin Passcode Verification
router.post('/login', (req: Request, res: Response) => {
  const adminPasskey = getAdminPasskey();
  if (!adminPasskey) {
    return res.status(500).json({ success: false, message: 'ADMIN_PASSKEY is not configured on the server' });
  }
  const { password } = req.body || {};
  if (password && password === adminPasskey) {
    return res.json({ success: true, message: 'Admin authenticated' });
  }
  return res.status(401).json({ success: false, message: 'Invalid admin password' });
});

// Dashboard Overview Stats
router.get('/overview', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const now = new Date();
    const [totalUsers, totalVideos, activeStories, totalMessages, totalLikes] = await Promise.all([
      prisma.user.count(),
      prisma.video.count({ where: { status: { not: 'removed' } } }),
      prisma.story.count({ where: { expiresAt: { gt: now } } }),
      prisma.message.count(),
      prisma.videoLike.count(),
    ]);

    return res.json({
      success: true,
      stats: { totalUsers, totalVideos, activeStories, totalMessages, totalLikes },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Presigned S3 upload URL
router.post('/presign', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { folder = 'videos', filename, contentType } = req.body;
    if (!filename || !contentType) {
      return res.status(400).json({ success: false, message: 'filename and contentType are required' });
    }
    const result = await createPresignedUploadUrl(folder, filename, contentType);
    return res.json({ success: true, ...result });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== USERS ====================
router.get('/users', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        profile: true,
        _count: { select: { videos: true, followers: true, following: true, comments: true } },
      },
    });
    return res.json({ success: true, users });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.patch('/users/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status, isVerified, role } = req.body;
    const user = await prisma.user.update({
      where: { id },
      data: {
        ...(status !== undefined ? { status } : {}),
        ...(isVerified !== undefined ? { isVerified } : {}),
        ...(role !== undefined ? { role } : {}),
      },
      include: { profile: true },
    });
    emitSync(req, 'user', 'updated', user.id);
    return res.json({ success: true, user });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== VIDEOS / POSTS / REELS ====================
router.get('/videos', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const videos = await prisma.video.findMany({
      orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
      include: {
        user: {
          select: { id: true, username: true, fullName: true, isVerified: true, profile: true },
        },
        hashtags: { include: { hashtag: true } },
      },
    });
    return res.json({ success: true, videos });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post(
  '/videos',
  requireAdmin,
  upload.fields([
    { name: 'video', maxCount: 1 },
    { name: 'thumbnail', maxCount: 1 },
  ]),
  async (req: Request, res: Response) => {
    try {
      const { caption, category, mediaType = 'video', isFeatured, hashtags: rawHashtags, userId } = req.body;
      let videoUrl = req.body.videoUrl;
      let thumbnailUrl = req.body.thumbnailUrl;

      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
      if (files?.video?.[0]) {
        videoUrl = await uploadFileToStorage(files.video[0], 'videos');
      }
      if (files?.thumbnail?.[0]) {
        thumbnailUrl = await uploadFileToStorage(files.thumbnail[0], 'thumbnails');
      }

      if (!videoUrl) {
        return res.status(400).json({ success: false, message: 'Media file or videoUrl is required' });
      }

      let authorId = userId;
      if (!authorId) {
        const official = await getOrCreateOfficialUser();
        authorId = official.id;
      }

      const video = await prisma.video.create({
        data: {
          userId: authorId,
          videoUrl,
          thumbnailUrl: thumbnailUrl || null,
          caption: caption || '',
          category: category || 'General',
          mediaType,
          status: 'published',
          isFeatured: isFeatured === true || isFeatured === 'true',
        },
        include: {
          user: {
            select: { id: true, username: true, fullName: true, isVerified: true, profile: true },
          },
        },
      });

      if (rawHashtags) {
        const tagList = Array.isArray(rawHashtags)
          ? rawHashtags
          : String(rawHashtags)
              .split(',')
              .map((t) => t.trim().replace(/^#/, '').toLowerCase())
              .filter(Boolean);

        for (const tag of tagList) {
          const hashtag = await prisma.hashtag.upsert({
            where: { name: tag },
            update: { videoCount: { increment: 1 } },
            create: { name: tag, videoCount: 1 },
          });
          await prisma.videoHashtag.create({
            data: { videoId: video.id, hashtagId: hashtag.id },
          });
        }
      }

      emitSync(req, 'video', 'created', video.id);
      return res.status(201).json({ success: true, video });
    } catch (error: any) {
      console.error('Admin create video error:', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  }
);

router.patch('/videos/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { caption, category, status, isFeatured } = req.body;
    const video = await prisma.video.update({
      where: { id },
      data: {
        ...(caption !== undefined ? { caption } : {}),
        ...(category !== undefined ? { category } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(isFeatured !== undefined ? { isFeatured: Boolean(isFeatured) } : {}),
      },
      include: {
        user: {
          select: { id: true, username: true, fullName: true, isVerified: true, profile: true },
        },
      },
    });
    emitSync(req, 'video', 'updated', video.id);
    return res.json({ success: true, video });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/videos/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const existing = await prisma.video.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }
    await prisma.video.delete({ where: { id } });
    await deleteFromS3ByUrl(existing.videoUrl).catch(() => {});
    if (existing.thumbnailUrl) {
      await deleteFromS3ByUrl(existing.thumbnailUrl).catch(() => {});
    }
    emitSync(req, 'video', 'deleted', id);
    return res.json({ success: true, message: 'Video deleted' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== STORIES ====================
router.get('/stories', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const stories = await prisma.story.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: { id: true, username: true, fullName: true, isVerified: true, profile: true },
        },
        _count: { select: { views: true } },
      },
    });
    return res.json({ success: true, stories });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/stories', requireAdmin, upload.single('media'), async (req: Request, res: Response) => {
  try {
    const { caption, mediaType = 'image', isFeatured = true } = req.body;
    let mediaUrl = req.body.mediaUrl;
    if (req.file) {
      mediaUrl = await uploadFileToStorage(req.file, 'stories');
    }
    if (!mediaUrl) {
      return res.status(400).json({ success: false, message: 'Story media file or mediaUrl is required' });
    }
    const official = await getOrCreateOfficialUser();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const story = await prisma.story.create({
      data: {
        userId: official.id,
        mediaUrl,
        mediaType,
        caption: caption || null,
        isFeatured: isFeatured === true || isFeatured === 'true',
        expiresAt,
      },
      include: {
        user: {
          select: { id: true, username: true, fullName: true, isVerified: true, profile: true },
        },
      },
    });

    emitSync(req, 'story', 'created', story.id);
    return res.status(201).json({ success: true, story });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/stories/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const existing = await prisma.story.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Story not found' });
    }
    await prisma.story.delete({ where: { id } });
    await deleteFromS3ByUrl(existing.mediaUrl).catch(() => {});
    emitSync(req, 'story', 'deleted', id);
    return res.json({ success: true, message: 'Story deleted' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
