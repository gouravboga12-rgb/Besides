import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import prisma from '../prisma';
import { upload } from '../utils/upload';
import { uploadFileToStorage, createPresignedUploadUrl, deleteFromS3ByUrl } from '../utils/s3';
import jwt from 'jsonwebtoken';
import {
  getCachedAppConfig,
  invalidateAppConfigCache,
  invalidateUserAuthCache,
} from '../services/configCache';

const router = Router();

const getAdminPasskey = () => process.env.ADMIN_PASSKEY || '';

const logAdminAction = async (
  req: Request,
  action: string,
  targetType: string,
  targetId?: string,
  details?: string
) => {
  try {
    const adminMeta = (req as any).adminMeta || {
      id: null,
      email: 'admin@besides.app',
      role: 'SUPER_ADMIN',
    };
    await prisma.adminAuditLog.create({
      data: {
        adminId: adminMeta.id || null,
        actorEmail: adminMeta.email,
        actorRole: adminMeta.role,
        action,
        targetType,
        targetId: targetId || null,
        details: details || null,
      },
    });
  } catch {
    // Never fail primary request due to audit logging
  }
};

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
    const { status, isVerified, role, suspendedUntil, chatRestrictedUntil } = req.body;
    const user = await prisma.user.update({
      where: { id },
      data: {
        ...(status !== undefined ? { status } : {}),
        ...(isVerified !== undefined ? { isVerified } : {}),
        ...(role !== undefined ? { role } : {}),
        ...(suspendedUntil !== undefined
          ? { suspendedUntil: suspendedUntil ? new Date(suspendedUntil) : null }
          : {}),
        ...(chatRestrictedUntil !== undefined
          ? { chatRestrictedUntil: chatRestrictedUntil ? new Date(chatRestrictedUntil) : null }
          : {}),
      },
      include: { profile: true },
    });
    invalidateUserAuthCache(id);
    try {
      req.app.locals.io?.to(`user:${id}`)?.emit('auth:session_revoked', {
        reason: 'SESSION_REVOKED',
      });
    } catch {}
    await logAdminAction(
      req,
      `USER_UPDATED (${status || 'profile'})`,
      'User',
      id,
      `username=@${user.username}`
    );
    emitSync(req, 'user', 'updated', user.id);
    return res.json({ success: true, user });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/users/:id/revoke-sessions', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const user = await prisma.user.update({
      where: { id },
      data: { tokenVersion: { increment: 1 } },
      select: { id: true, username: true, tokenVersion: true },
    });
    invalidateUserAuthCache(id);
    try {
      req.app.locals.io?.to(`user:${id}`)?.emit('auth:session_revoked', {
        reason: 'SESSION_REVOKED',
      });
    } catch {}
    await logAdminAction(
      req,
      'SESSION_REVOKED',
      'User',
      id,
      `Revoked active tokens for @${user.username} (v${user.tokenVersion})`
    );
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

// ==================== MAPS CONFIG & RADIUS OPTIONS (100m - 12km) ====================
router.get('/maps-config', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const config = await getCachedAppConfig();
    const allOptions = await prisma.mapsRadiusOption.findMany({ orderBy: { sortOrder: 'asc' } });
    return res.json({ success: true, maps: config.maps, allOptions });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/maps-config', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { isEnabled, defaultRadiusMeters, minRadiusMeters, maxRadiusMeters } = req.body;
    const updated = await prisma.mapsConfig.upsert({
      where: { id: 'default' },
      update: {
        ...(isEnabled !== undefined ? { isEnabled: Boolean(isEnabled) } : {}),
        ...(defaultRadiusMeters !== undefined ? { defaultRadiusMeters: Number(defaultRadiusMeters) } : {}),
        ...(minRadiusMeters !== undefined ? { minRadiusMeters: Number(minRadiusMeters) } : {}),
        ...(maxRadiusMeters !== undefined ? { maxRadiusMeters: Number(maxRadiusMeters) } : {}),
      },
      create: {
        id: 'default',
        isEnabled: isEnabled !== undefined ? Boolean(isEnabled) : true,
        defaultRadiusMeters: Number(defaultRadiusMeters) || 100,
        minRadiusMeters: Number(minRadiusMeters) || 100,
        maxRadiusMeters: Number(maxRadiusMeters) || 12000,
      },
    });
    invalidateAppConfigCache();
    await logAdminAction(req, 'MAPS_CONFIG_UPDATED', 'MapsConfig', 'default', `default=${updated.defaultRadiusMeters}m, enabled=${updated.isEnabled}`);
    return res.json({ success: true, maps: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/maps-radius', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { label, radiusMeters, mapboxZoom = 14.0, sortOrder = 10, isActive = true } = req.body;
    if (!label || !radiusMeters) {
      return res.status(400).json({ success: false, message: 'label and radiusMeters are required' });
    }
    const created = await prisma.mapsRadiusOption.create({
      data: {
        label: String(label).trim(),
        radiusMeters: Number(radiusMeters),
        mapboxZoom: Number(mapboxZoom),
        sortOrder: Number(sortOrder),
        isActive: Boolean(isActive),
      },
    });
    invalidateAppConfigCache();
    await logAdminAction(req, 'MAPS_RADIUS_ADDED', 'MapsRadiusOption', created.id, `${created.label} (${created.radiusMeters}m)`);
    return res.status(201).json({ success: true, option: created });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.patch('/maps-radius/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { label, radiusMeters, mapboxZoom, sortOrder, isActive } = req.body;
    const updated = await prisma.mapsRadiusOption.update({
      where: { id },
      data: {
        ...(label !== undefined ? { label: String(label).trim() } : {}),
        ...(radiusMeters !== undefined ? { radiusMeters: Number(radiusMeters) } : {}),
        ...(mapboxZoom !== undefined ? { mapboxZoom: Number(mapboxZoom) } : {}),
        ...(sortOrder !== undefined ? { sortOrder: Number(sortOrder) } : {}),
        ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
      },
    });
    invalidateAppConfigCache();
    await logAdminAction(req, 'MAPS_RADIUS_UPDATED', 'MapsRadiusOption', id, `${updated.label} (${updated.radiusMeters}m)`);
    return res.json({ success: true, option: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/maps-radius/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.mapsRadiusOption.delete({ where: { id } });
    invalidateAppConfigCache();
    await logAdminAction(req, 'MAPS_RADIUS_DELETED', 'MapsRadiusOption', id);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== ALGORITHM WEIGHTS ====================
router.get('/algorithm', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const config = await getCachedAppConfig();
    const history = await prisma.algorithmConfig.findMany({
      orderBy: { createdAt: 'desc' },
      take: 15,
    });
    return res.json({ success: true, active: config.algorithm, history });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/algorithm', requireAdmin, async (req: Request, res: Response) => {
  try {
    const {
      name = 'Updated Ranking',
      likeWeight = 1.5,
      replyWeight = 2.5,
      shareWeight = 3.0,
      viewWeight = 0.2,
      recencyDecayHours = 48,
      locationBoostWeight = 1.2,
      diversityPenalty = 0.3,
      preventDuplicates = true,
      replyLikeWeight = 2.0,
      replyFreshnessHours = 72,
      replyRelevanceWeight = 1.8,
      searchKeywordWeight = 2.0,
      searchExactMatchBoost = 5.0,
      searchFreshnessWeight = 0.8,
      explorationBoost = 1.4,
    } = req.body;

    const created = await prisma.$transaction(async (tx) => {
      await tx.algorithmConfig.updateMany({ where: { isActive: true }, data: { isActive: false } });
      return tx.algorithmConfig.create({
        data: {
          name: String(name),
          likeWeight: Number(likeWeight),
          replyWeight: Number(replyWeight),
          shareWeight: Number(shareWeight),
          viewWeight: Number(viewWeight),
          recencyDecayHours: Number(recencyDecayHours),
          locationBoostWeight: Number(locationBoostWeight),
          diversityPenalty: Number(diversityPenalty),
          preventDuplicates: Boolean(preventDuplicates),
          replyLikeWeight: Number(replyLikeWeight),
          replyFreshnessHours: Number(replyFreshnessHours),
          replyRelevanceWeight: Number(replyRelevanceWeight),
          searchKeywordWeight: Number(searchKeywordWeight),
          searchExactMatchBoost: Number(searchExactMatchBoost),
          searchFreshnessWeight: Number(searchFreshnessWeight),
          explorationBoost: Number(explorationBoost),
          isActive: true,
        },
      });
    });

    invalidateAppConfigCache();
    await logAdminAction(req, 'ALGORITHM_UPDATED', 'AlgorithmConfig', created.id, created.name);
    return res.json({ success: true, algorithm: created });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== PLATFORM SYSTEM SETTINGS ====================
router.get('/settings', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const config = await getCachedAppConfig();
    return res.json({ success: true, settings: config.platform });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/settings', requireAdmin, async (req: Request, res: Response) => {
  try {
    const {
      maintenanceMode,
      maintenanceMessage,
      minAppVersionIos,
      minAppVersionAndroid,
      maxVideoSizeMb,
      maxVideoDurationSec,
      maxReplyDurationSec,
    } = req.body;

    const updated = await prisma.platformSetting.upsert({
      where: { id: 'default' },
      update: {
        ...(maintenanceMode !== undefined ? { maintenanceMode: Boolean(maintenanceMode) } : {}),
        ...(maintenanceMessage !== undefined ? { maintenanceMessage: String(maintenanceMessage) } : {}),
        ...(minAppVersionIos !== undefined ? { minAppVersionIos: String(minAppVersionIos) } : {}),
        ...(minAppVersionAndroid !== undefined ? { minAppVersionAndroid: String(minAppVersionAndroid) } : {}),
        ...(maxVideoSizeMb !== undefined ? { maxVideoSizeMb: Number(maxVideoSizeMb) } : {}),
        ...(maxVideoDurationSec !== undefined ? { maxVideoDurationSec: Number(maxVideoDurationSec) } : {}),
        ...(maxReplyDurationSec !== undefined ? { maxReplyDurationSec: Number(maxReplyDurationSec) } : {}),
      },
      create: {
        id: 'default',
        maintenanceMode: Boolean(maintenanceMode),
      },
    });
    invalidateAppConfigCache();
    await logAdminAction(req, 'SETTINGS_UPDATED', 'PlatformSetting', 'default', `maintenance=${updated.maintenanceMode}`);
    return res.json({ success: true, settings: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== ADMIN STAFF & AUDIT LOGS ====================
router.get('/staff', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const staff = await prisma.adminUser.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isTwoFactorEnabled: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
    return res.json({ success: true, staff });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/staff', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { email, fullName, password, role = 'CONTENT_MODERATOR' } = req.body;
    if (!email || !fullName || !password) {
      return res.status(400).json({ success: false, message: 'email, fullName, and password are required' });
    }
    const passwordHash = await bcrypt.hash(String(password), 10);
    const created = await prisma.adminUser.create({
      data: {
        email: String(email).trim().toLowerCase(),
        fullName: String(fullName).trim(),
        passwordHash,
        role: String(role),
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });
    await logAdminAction(req, 'STAFF_CREATED', 'AdminUser', created.id, `${created.email} (${created.role})`);
    return res.status(201).json({ success: true, staff: created });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.patch('/staff/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { role, isActive, fullName } = req.body;
    const updated = await prisma.adminUser.update({
      where: { id },
      data: {
        ...(role !== undefined ? { role: String(role) } : {}),
        ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
        ...(fullName !== undefined ? { fullName: String(fullName) } : {}),
      },
      select: { id: true, email: true, fullName: true, role: true, isActive: true },
    });
    await logAdminAction(req, 'STAFF_UPDATED', 'AdminUser', id, `${updated.email} -> role=${updated.role}, active=${updated.isActive}`);
    return res.json({ success: true, staff: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/audit-logs', requireAdmin, async (req: Request, res: Response) => {
  try {
    noStore(res);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));
    const logs = await prisma.adminAuditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return res.json({ success: true, logs });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== 3.4 VIDEO REPLIES & COMMENTS MANAGEMENT ====================
router.get('/replies', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const [videoReplies, textComments] = await Promise.all([
      prisma.videoReply.findMany({
        orderBy: { createdAt: 'desc' },
        take: 60,
        include: {
          user: { select: { id: true, username: true, fullName: true, profile: { select: { avatarUrl: true } } } },
          comment: {
            select: {
              id: true,
              content: true,
              videoId: true,
              video: { select: { id: true, caption: true, user: { select: { username: true } } } },
            },
          },
        },
      }),
      prisma.comment.findMany({
        where: { videoReplies: { none: {} } },
        orderBy: { createdAt: 'desc' },
        take: 60,
        include: {
          user: { select: { id: true, username: true, fullName: true } },
          video: { select: { id: true, caption: true } },
        },
      }),
    ]);

    return res.json({ success: true, videoReplies, textComments });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/replies/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const reply = await prisma.videoReply.findUnique({
      where: { id },
      include: { comment: { select: { id: true, videoId: true } } },
    });
    if (!reply) return res.status(404).json({ success: false, message: 'Video reply not found' });

    await prisma.$transaction(async (tx) => {
      await tx.videoReply.delete({ where: { id } });
      const remaining = await tx.videoReply.count({ where: { commentId: reply.commentId } });
      if (remaining === 0) {
        await tx.comment.delete({ where: { id: reply.commentId } }).catch(() => {});
      }
      await tx.video.updateMany({
        where: { id: reply.comment.videoId, commentCount: { gt: 0 } },
        data: { commentCount: { decrement: 1 } },
      });
    });

    await deleteFromS3ByUrl(reply.videoUrl).catch(() => {});
    await logAdminAction(req, 'VIDEO_REPLY_DELETED', 'VideoReply', id, `videoId=${reply.comment.videoId}`);
    emitSync(req, 'video', 'updated', reply.comment.videoId);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/comments/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const comment = await prisma.comment.findUnique({ where: { id } });
    if (!comment) return res.status(404).json({ success: false, message: 'Comment not found' });

    await prisma.$transaction(async (tx) => {
      await tx.comment.delete({ where: { id } });
      await tx.video.updateMany({
        where: { id: comment.videoId, commentCount: { gt: 0 } },
        data: { commentCount: { decrement: 1 } },
      });
    });

    await logAdminAction(req, 'COMMENT_DELETED', 'Comment', id, `videoId=${comment.videoId}`);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== 3.5 VOICE BIO MANAGEMENT ====================
router.get('/voice-bios', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const voiceBios = await prisma.voiceBio.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 60,
      include: {
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
            status: true,
            profile: { select: { avatarUrl: true } },
          },
        },
      },
    });
    return res.json({ success: true, voiceBios });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/voice-bios/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const vb = await prisma.voiceBio.findUnique({ where: { id } });
    if (!vb) return res.status(404).json({ success: false, message: 'Voice Bio not found' });

    await prisma.voiceBio.delete({ where: { id } });
    await prisma.notification.create({
      data: {
        userId: vb.userId,
        type: 'admin_announcement',
        title: 'Voice Bio Removed',
        body: 'Your Voice Bio was removed by moderation for violating community guidelines.',
      },
    }).catch(() => {});

    await deleteFromS3ByUrl(vb.audioUrl).catch(() => {});
    await logAdminAction(req, 'VOICE_BIO_REMOVED', 'VoiceBio', id, `userId=${vb.userId}`);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== 3.6 REPORTS & CONTENT MODERATION ====================
router.get('/reports', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const reports = await prisma.report.findMany({
      orderBy: { createdAt: 'desc' },
      take: 80,
    });

    const reporterIds = Array.from(new Set(reports.map((r) => r.reporterId)));
    const videoIds = Array.from(new Set(reports.filter((r) => r.targetType === 'video').map((r) => r.targetId)));
    const replyIds = Array.from(new Set(reports.filter((r) => r.targetType === 'reply').map((r) => r.targetId)));
    const commentIds = Array.from(new Set(reports.filter((r) => r.targetType === 'comment').map((r) => r.targetId)));
    const userTargetIds = Array.from(new Set(reports.filter((r) => r.targetType === 'user').map((r) => r.targetId)));

    const [reporters, targetVideos, targetReplies, targetComments, targetUsers, actions] = await Promise.all([
      reporterIds.length
        ? prisma.user.findMany({ where: { id: { in: reporterIds } }, select: { id: true, username: true, fullName: true } })
        : Promise.resolve([]),
      videoIds.length
        ? prisma.video.findMany({
            where: { id: { in: videoIds } },
            select: { id: true, caption: true, title: true, videoUrl: true, thumbnailUrl: true, mediaType: true, status: true, user: { select: { username: true, fullName: true } } },
          })
        : Promise.resolve([]),
      replyIds.length
        ? prisma.videoReply.findMany({
            where: { id: { in: replyIds } },
            select: { id: true, videoUrl: true, thumbnailUrl: true, user: { select: { username: true, fullName: true } } },
          })
        : Promise.resolve([]),
      commentIds.length
        ? prisma.comment.findMany({
            where: { id: { in: commentIds } },
            select: { id: true, content: true, user: { select: { username: true, fullName: true } } },
          })
        : Promise.resolve([]),
      userTargetIds.length
        ? prisma.user.findMany({ where: { id: { in: userTargetIds } }, select: { id: true, username: true, fullName: true } })
        : Promise.resolve([]),
      prisma.moderationAction.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
    ]);

    const reporterMap = new Map(reporters.map((u) => [u.id, u]));
    const videoMap = new Map(targetVideos.map((v) => [v.id, v]));
    const replyMap = new Map(targetReplies.map((rp) => [rp.id, rp]));
    const commentMap = new Map(targetComments.map((c) => [c.id, c]));
    const targetUserMap = new Map(targetUsers.map((u) => [u.id, u]));

    const formatted = reports.map((r) => {
      let targetSummary = r.targetId;
      let targetOwnerUsername: string | null = null;
      let mediaUrl: string | null = null;
      let thumbnailUrl: string | null = null;

      if (r.targetType === 'video') {
        const v = videoMap.get(r.targetId);
        if (v) {
          targetSummary = v.caption || v.title || 'Reported Reel';
          targetOwnerUsername = v.user?.username || null;
          mediaUrl = v.videoUrl;
          thumbnailUrl = v.thumbnailUrl || null;
        }
      } else if (r.targetType === 'reply') {
        const rp = replyMap.get(r.targetId);
        if (rp) {
          targetSummary = `Video Reply by @${rp.user?.username || 'user'}`;
          targetOwnerUsername = rp.user?.username || null;
          mediaUrl = rp.videoUrl;
          thumbnailUrl = rp.thumbnailUrl || null;
        }
      } else if (r.targetType === 'comment') {
        const c = commentMap.get(r.targetId);
        if (c) {
          targetSummary = c.content;
          targetOwnerUsername = c.user?.username || null;
        }
      } else if (r.targetType === 'user') {
        const tu = targetUserMap.get(r.targetId);
        if (tu) {
          targetSummary = `${tu.fullName} (@${tu.username})`;
          targetOwnerUsername = tu.username;
        }
      }

      return {
        ...r,
        reporterUsername: reporterMap.get(r.reporterId)?.username || 'user',
        targetSummary,
        targetOwnerUsername,
        mediaUrl,
        thumbnailUrl,
      };
    });

    return res.json({ success: true, reports: formatted, actions });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/reports/:id/action', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { action = 'RESOLVE', notes = '' } = req.body;
    const report = await prisma.report.findUnique({ where: { id } });
    if (!report) return res.status(404).json({ success: false, message: 'Report not found' });

    const nextStatus = action === 'DISMISS' ? 'dismissed' : 'resolved';
    let targetUserId: string | null = null;

    if (report.targetType === 'user') {
      targetUserId = report.targetId;
    } else if (report.targetType === 'video') {
      const vid = await prisma.video.findUnique({ where: { id: report.targetId }, select: { userId: true } });
      targetUserId = vid?.userId || null;
      if (action === 'REMOVE_CONTENT' && vid) {
        await prisma.video.update({ where: { id: report.targetId }, data: { status: 'removed' } });
      }
    } else if (report.targetType === 'reply') {
      const rep = await prisma.videoReply.findUnique({
        where: { id: report.targetId },
        include: { comment: { select: { id: true, videoId: true } } },
      });
      targetUserId = rep?.userId || null;
      if (action === 'REMOVE_CONTENT' && rep) {
        await prisma.videoReply.delete({ where: { id: rep.id } });
        await prisma.video.updateMany({
          where: { id: rep.comment.videoId, commentCount: { gt: 0 } },
          data: { commentCount: { decrement: 1 } },
        });
        await deleteFromS3ByUrl(rep.videoUrl).catch(() => {});
      }
    } else if (report.targetType === 'comment') {
      const com = await prisma.comment.findUnique({ where: { id: report.targetId } });
      targetUserId = com?.userId || null;
      if (action === 'REMOVE_CONTENT' && com) {
        await prisma.comment.delete({ where: { id: com.id } });
        await prisma.video.updateMany({
          where: { id: com.videoId, commentCount: { gt: 0 } },
          data: { commentCount: { decrement: 1 } },
        });
      }
    } else if (report.targetType === 'voice_bio') {
      const vb = await prisma.voiceBio.findUnique({ where: { id: report.targetId } });
      targetUserId = vb?.userId || null;
      if (action === 'REMOVE_CONTENT' && vb) {
        await prisma.voiceBio.delete({ where: { id: vb.id } });
        await deleteFromS3ByUrl(vb.audioUrl).catch(() => {});
      }
    } else if (report.targetType === 'message' || report.targetType === 'chat') {
      const msg = await prisma.message.findUnique({ where: { id: report.targetId }, select: { senderId: true } });
      targetUserId = msg?.senderId || report.targetId;
    }

    if (targetUserId && (action === 'WARN' || action === 'SUSPEND' || action === 'BAN' || action === 'REMOVE_CONTENT')) {
      if (action === 'WARN') {
        await prisma.user.update({ where: { id: targetUserId }, data: { warningCount: { increment: 1 } } });
      } else if (action === 'SUSPEND') {
        await prisma.user.update({
          where: { id: targetUserId },
          data: { status: 'suspended', tokenVersion: { increment: 1 } },
        });
        invalidateUserAuthCache(targetUserId);
        try {
          req.app.locals.io?.to(`user:${targetUserId}`)?.emit('auth:session_revoked', { reason: 'ACCOUNT_SUSPENDED' });
        } catch {}
      } else if (action === 'BAN') {
        await prisma.user.update({
          where: { id: targetUserId },
          data: { status: 'blocked', tokenVersion: { increment: 1 } },
        });
        invalidateUserAuthCache(targetUserId);
        try {
          req.app.locals.io?.to(`user:${targetUserId}`)?.emit('auth:session_revoked', { reason: 'ACCOUNT_BLOCKED' });
        } catch {}
      }

      const notif = await prisma.notification.create({
        data: {
          userId: targetUserId,
          type: 'admin_announcement',
          title:
            action === 'REMOVE_CONTENT'
              ? 'Content Removed by Moderation'
              : `Moderation Notice (${action})`,
          body: notes || `Action ${action} was taken on your account/content.`,
        },
      }).catch(() => null);

      if (notif) {
        try {
          req.app.locals.io?.to(`user:${targetUserId}`)?.emit('notification:new', notif);
        } catch {}
      }
    }

    const updated = await prisma.report.update({
      where: { id },
      data: { status: nextStatus, resolutionNote: notes || action },
    });

    await prisma.moderationAction.create({
      data: {
        reportId: id,
        actionType: String(action),
        targetUserId,
        targetType: report.targetType,
        targetId: report.targetId,
        notes: notes || null,
      },
    });

    await logAdminAction(req, `REPORT_${action}`, report.targetType, report.targetId, notes || undefined);
    return res.json({ success: true, report: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== 3.7 CHAT & GROUP MODERATION ====================
router.get('/chat-reports', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const [totalMessages, totalConversations, reports] = await Promise.all([
      prisma.message.count(),
      prisma.conversation.count(),
      prisma.report.findMany({
        where: { targetType: { in: ['message', 'chat'] } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);
    const msgIds = reports.map((r) => r.targetId);
    const msgs = msgIds.length
      ? await prisma.message.findMany({
          where: { id: { in: msgIds } },
          select: { id: true, senderId: true, text: true, sender: { select: { username: true } } },
        })
      : [];
    const msgMap = new Map(msgs.map((m) => [m.id, m]));
    const formattedReports = reports.map((r) => {
      const m = msgMap.get(r.targetId);
      return {
        ...r,
        targetUserId: m?.senderId || r.targetId,
        targetUsername: m?.sender?.username || r.targetId,
        snippet: m?.text || r.reason,
      };
    });
    return res.json({
      success: true,
      stats: { totalMessages, totalConversations },
      reports: formattedReports,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/chat-restrict/:userId', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const hours = Math.max(1, Number(req.body?.hours || 24));
    const until = new Date(Date.now() + hours * 60 * 60 * 1000);
    await prisma.user.update({
      where: { id: userId },
      data: { chatRestrictedUntil: until },
    });
    invalidateUserAuthCache(userId);
    await logAdminAction(req, 'CHAT_RESTRICTED', 'User', userId, `Restricted for ${hours}h`);
    return res.json({ success: true, chatRestrictedUntil: until });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== 3.10 EXPLORE, TRENDING & HASHTAGS ====================
router.get('/explore-hashtags', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const [hashtags, trendingVideos, bannedKeywords] = await Promise.all([
      prisma.hashtag.findMany({
        orderBy: { videos: { _count: 'desc' } },
        take: 30,
        include: { _count: { select: { videos: true } } },
      }),
      prisma.video.findMany({
        where: { status: 'published' },
        orderBy: [{ viewCount: 'desc' }, { likeCount: 'desc' }],
        take: 12,
        select: {
          id: true,
          caption: true,
          viewCount: true,
          likeCount: true,
          commentCount: true,
          user: { select: { username: true } },
        },
      }),
      prisma.bannedKeyword.findMany({ orderBy: { createdAt: 'desc' } }),
    ]);

    return res.json({ success: true, hashtags, trendingVideos, bannedKeywords });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/banned-keywords', requireAdmin, async (req: Request, res: Response) => {
  try {
    const raw = String(req.body?.keyword || '').trim().toLowerCase().replace(/^#/, '');
    const severity = String(req.body?.severity || 'medium');
    if (!raw) return res.status(400).json({ success: false, message: 'keyword is required' });
    const created = await prisma.bannedKeyword.upsert({
      where: { keyword: raw },
      update: { isActive: true, severity },
      create: { keyword: raw, severity, isActive: true },
    });
    await logAdminAction(req, 'BANNED_KEYWORD_ADDED', 'BannedKeyword', created.id, raw);
    return res.status(201).json({ success: true, keyword: created });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/banned-keywords/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.bannedKeyword.delete({ where: { id } });
    await logAdminAction(req, 'BANNED_KEYWORD_REMOVED', 'BannedKeyword', id);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== 3.1 & 3.14 ANALYTICS & EXCEL / PDF EXPORTS ====================
const resolveDateCutoff = (range: string): Date | null => {
  const now = Date.now();
  if (range === 'today') return new Date(now - 24 * 60 * 60 * 1000);
  if (range === '7d') return new Date(now - 7 * 24 * 60 * 60 * 1000);
  if (range === '30d') return new Date(now - 30 * 24 * 60 * 60 * 1000);
  if (range === '90d') return new Date(now - 90 * 24 * 60 * 60 * 1000);
  return null;
};

router.get('/analytics', requireAdmin, async (req: Request, res: Response) => {
  try {
    noStore(res);
    const range = String(req.query.range || '30d');
    const cutoff = resolveDateCutoff(range);
    const createdFilter = cutoff ? { gte: cutoff } : undefined;
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      newUsers,
      suspendedUsers,
      blockedUsers,
      dau,
      wau,
      mau,
      totalVideos,
      totalReplies,
      openReports,
      videoAgg,
      topCreators,
      chatMediaCount,
      impressions,
      completions,
      skips,
      modelRuns,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: createdFilter ? { createdAt: createdFilter } : undefined }),
      prisma.user.count({ where: { status: 'suspended' } }),
      prisma.user.count({ where: { status: 'blocked' } }),
      prisma.user.count({ where: { updatedAt: { gte: dayAgo } } }),
      prisma.user.count({ where: { updatedAt: { gte: weekAgo } } }),
      prisma.user.count({ where: { updatedAt: { gte: monthAgo } } }),
      prisma.video.count({ where: { status: { not: 'removed' }, ...(createdFilter ? { createdAt: createdFilter } : {}) } }),
      prisma.videoReply.count({ where: createdFilter ? { createdAt: createdFilter } : undefined }),
      prisma.report.count({ where: { status: 'open' } }),
      prisma.video.aggregate({
        where: { status: { not: 'removed' } },
        _sum: { viewCount: true, likeCount: true, shareCount: true },
      }),
      prisma.user.findMany({
        orderBy: { followerCount: 'desc' },
        take: 5,
        select: { id: true, username: true, fullName: true, followerCount: true, _count: { select: { videos: true } } },
      }),
      prisma.chatMedia.count(),
      prisma.interactionEvent.count({ where: { eventType: 'impression', ...(createdFilter ? { createdAt: createdFilter } : {}) } }),
      prisma.interactionEvent.count({ where: { eventType: 'complete', ...(createdFilter ? { createdAt: createdFilter } : {}) } }),
      prisma.interactionEvent.count({ where: { eventType: 'skip', ...(createdFilter ? { createdAt: createdFilter } : {}) } }),
      prisma.recommendationModelRun.findMany({ orderBy: { trainedAt: 'desc' }, take: 6 }),
    ]);

    const [
      totalUsersFinal,
    ] = [totalUsers];
    const completionRate = impressions > 0 ? Math.round((completions / impressions) * 1000) / 10 : 0;
    const skipRate = impressions > 0 ? Math.round((skips / impressions) * 1000) / 10 : 0;

    return res.json({
      success: true,
      range,
      metrics: {
        totalUsers: totalUsersFinal,
        newUsers,
        suspendedUsers,
        blockedUsers,
        dau,
        wau,
        mau,
        totalVideos,
        totalReplies,
        openReports,
        totalViews: videoAgg._sum.viewCount || 0,
        totalLikes: videoAgg._sum.likeCount || 0,
        totalShares: videoAgg._sum.shareCount || 0,
        chatMediaCount,
        impressions,
        completions,
        skips,
        completionRate,
        skipRate,
      },
      modelRuns,
      topCreators,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/export', requireAdmin, async (req: Request, res: Response) => {
  try {
    const type = String(req.query.type || 'analytics'); // 'users' | 'analytics'
    const format = String(req.query.format || 'xlsx'); // 'xlsx' | 'pdf'

    if (format === 'xlsx') {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'Besides Admin Panel';

      if (type === 'users') {
        const sheet = workbook.addWorksheet('Users Report');
        sheet.columns = [
          { header: 'ID', key: 'id', width: 26 },
          { header: 'Username', key: 'username', width: 20 },
          { header: 'Full Name', key: 'fullName', width: 24 },
          { header: 'Email', key: 'email', width: 28 },
          { header: 'Status', key: 'status', width: 14 },
          { header: 'Followers', key: 'followerCount', width: 12 },
          { header: 'Joined', key: 'createdAt', width: 20 },
        ];
        const users = await prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 500 });
        users.forEach((u) => {
          sheet.addRow({
            id: u.id,
            username: `@${u.username}`,
            fullName: u.fullName,
            email: u.email,
            status: u.status,
            followerCount: u.followerCount,
            createdAt: new Date(u.createdAt).toISOString().slice(0, 10),
          });
        });
      } else {
        const sheet = workbook.addWorksheet('Platform Analytics');
        sheet.columns = [
          { header: 'Metric', key: 'metric', width: 32 },
          { header: 'Value', key: 'value', width: 20 },
        ];
        const [totalUsers, totalVideos, totalReplies, totalLikes, openReports] = await Promise.all([
          prisma.user.count(),
          prisma.video.count({ where: { status: { not: 'removed' } } }),
          prisma.videoReply.count(),
          prisma.videoLike.count(),
          prisma.report.count({ where: { status: 'open' } }),
        ]);
        sheet.addRows([
          { metric: 'Total Registered Users', value: totalUsers },
          { metric: 'Total Published Reels', value: totalVideos },
          { metric: 'Total Video Replies', value: totalReplies },
          { metric: 'Total Video Likes', value: totalLikes },
          { metric: 'Open Moderation Reports', value: openReports },
        ]);
      }

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="besides_${type}_report.xlsx"`);
      await workbook.xlsx.write(res);
      return res.end();
    }

    // PDF Export via pdfkit
    const doc = new PDFDocument({ margin: 40 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="besides_${type}_report.pdf"`);
    doc.pipe(res);
    doc.fontSize(20).text(`BESIDES — ${type.toUpperCase()} REPORT`, { underline: true });
    doc.moveDown(0.5);
    doc.fontSize(10).text(`Generated: ${new Date().toISOString()}`);
    doc.moveDown(1);

    if (type === 'users') {
      const users = await prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
      users.forEach((u, i) => {
        doc.fontSize(10).text(`${i + 1}. @${u.username} (${u.fullName}) — ${u.email} [${u.status}]`);
      });
    } else {
      const [totalUsers, totalVideos, totalReplies, totalLikes, openReports] = await Promise.all([
        prisma.user.count(),
        prisma.video.count({ where: { status: { not: 'removed' } } }),
        prisma.videoReply.count(),
        prisma.videoLike.count(),
        prisma.report.count({ where: { status: 'open' } }),
      ]);
      doc.fontSize(12).text(`Total Registered Users: ${totalUsers}`);
      doc.text(`Total Published Reels: ${totalVideos}`);
      doc.text(`Total Video Replies: ${totalReplies}`);
      doc.text(`Total Video Likes: ${totalLikes}`);
      doc.text(`Open Moderation Reports: ${openReports}`);
    }
    doc.end();
    return;
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== 3.12 NOTIFICATIONS MANAGEMENT ====================
router.get('/notifications', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const campaigns = await prisma.adminNotificationCampaign.findMany({
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    return res.json({ success: true, campaigns });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/notifications', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { title, message, audienceType = 'ALL', notificationType = 'Announcement' } = req.body;
    if (!title || !message) {
      return res.status(400).json({ success: false, message: 'title and message are required' });
    }

    let userWhere: any = { status: 'active' };
    if (audienceType === 'WARNED') userWhere.warningCount = { gt: 0 };
    else if (audienceType === 'CREATORS') userWhere.videos = { some: {} };

    const targets = await prisma.user.findMany({
      where: userWhere,
      select: { id: true },
      take: 500,
    });

    if (targets.length > 0) {
      await prisma.notification.createMany({
        data: targets.map((t) => ({
          userId: t.id,
          type: 'admin_announcement',
          title: String(title),
          body: String(message),
        })),
      });
    }

    const campaign = await prisma.adminNotificationCampaign.create({
      data: {
        title: String(title),
        message: String(message),
        audienceType: String(audienceType),
        notificationType: String(notificationType),
        status: 'SENT',
        sentAt: new Date(),
        recipientCount: targets.length,
      },
    });

    await logAdminAction(req, 'NOTIFICATION_SENT', 'AdminNotificationCampaign', campaign.id, `recipients=${targets.length}`);
    return res.status(201).json({ success: true, campaign });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== 3.13 PORTFOLIO WEBSITE CMS ====================
router.get('/website', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const [sections, enquiries] = await Promise.all([
      prisma.websiteSection.findMany({ orderBy: { sectionKey: 'asc' } }),
      prisma.contactEnquiry.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
    ]);
    return res.json({ success: true, sections, enquiries });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/website', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { sectionKey, title, subtitle, bodyText, ctaLabel, ctaUrl } = req.body;
    if (!sectionKey || !title || !bodyText) {
      return res.status(400).json({ success: false, message: 'sectionKey, title, and bodyText are required' });
    }
    const saved = await prisma.websiteSection.upsert({
      where: { sectionKey: String(sectionKey) },
      update: {
        title: String(title),
        subtitle: subtitle ? String(subtitle) : null,
        bodyText: String(bodyText),
        ctaLabel: ctaLabel ? String(ctaLabel) : null,
        ctaUrl: ctaUrl ? String(ctaUrl) : null,
      },
      create: {
        sectionKey: String(sectionKey),
        title: String(title),
        subtitle: subtitle ? String(subtitle) : null,
        bodyText: String(bodyText),
        ctaLabel: ctaLabel ? String(ctaLabel) : null,
        ctaUrl: ctaUrl ? String(ctaUrl) : null,
      },
    });
    await logAdminAction(req, 'WEBSITE_SECTION_UPDATED', 'WebsiteSection', saved.id, saved.sectionKey);
    return res.json({ success: true, section: saved });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== 3.11 MUSIC TRACK MODERATION ====================
router.get('/music', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const tracks = await prisma.musicTrack.findMany({
      orderBy: { createdAt: 'desc' },
      take: 80,
    });
    return res.json({ success: true, tracks });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.patch('/music/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;
    const updated = await prisma.musicTrack.update({
      where: { id },
      data: { isActive: Boolean(isActive) },
    });
    await logAdminAction(req, 'MUSIC_TRACK_TOGGLED', 'MusicTrack', id, `isActive=${updated.isActive}`);
    return res.json({ success: true, track: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
