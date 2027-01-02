import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import prisma from '../prisma';
import { upload } from '../utils/upload';
import { uploadFileToStorage, createPresignedUploadUrl, deleteFromS3ByUrl, deleteManyFromS3 } from '../utils/s3';
import { sendExpoPushToTokens, sendExpoPushToUsers } from '../utils/push';
import jwt from 'jsonwebtoken';
import {
  getCachedAppConfig,
  invalidateAppConfigCache,
  invalidateUserAuthCache,
} from '../services/configCache';
import {
  DEFAULT_TERMS_AND_CONDITIONS,
  DEFAULT_PRIVACY_POLICY,
  DEFAULT_COMMUNITY_GUIDELINES,
} from '../utils/defaultLegalContent';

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

router.post('/users/:id/warn', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const reason =
      String(req.body?.reason || '').trim() ||
      'Official community guidelines warning from Besides Admin.';

    const existing = await prisma.user.findUnique({
      where: { id },
      select: { id: true, username: true },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { warningCount: { increment: 1 } },
      select: { id: true, username: true, warningCount: true },
    });

    await prisma.moderationAction.create({
      data: {
        actionType: 'WARN',
        targetType: 'user',
        targetId: id,
        targetUserId: id,
        notes: reason,
      },
    });

    const notif = await prisma.notification
      .create({
        data: {
          userId: id,
          type: 'warning',
          title: 'Account Warning',
          body: reason,
          referenceId: id,
        },
      })
      .catch(() => null);

    if (notif) {
      try {
        req.app.locals.io?.to(`user:${id}`)?.emit('notification:new', notif);
      } catch {}
    }

    void sendExpoPushToUsers([id], {
      title: 'Account Warning',
      body: reason,
      data: { type: 'warning' },
    });

    await logAdminAction(
      req,
      'USER_WARNED',
      'User',
      id,
      `Warned @${existing.username}: ${reason.slice(0, 120)}`
    );

    return res.json({ success: true, warningCount: updated.warningCount });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== USERS ACTIVITY LEDGER & IMPERSONATION ====================
router.get('/users/:id/activity', requireAdmin, async (req: Request, res: Response) => {
  try {
    noStore(res);
    const { id } = req.params;
    const targetUser = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        username: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        isVerified: true,
        accountType: true,
        warningCount: true,
        suspendedUntil: true,
        chatRestrictedUntil: true,
        followerCount: true,
        followingCount: true,
        createdAt: true,
        updatedAt: true,
        profile: { select: { avatarUrl: true, bio: true, statusNote: true } },
        voiceBio: { select: { id: true, audioUrl: true, duration: true, createdAt: true } },
        userLocation: { select: { city: true, state: true, country: true, address: true } },
      },
    });
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // Strictly isolated queries — every query explicitly scoped to this single userId
    const [
      reels,
      videoReplies,
      textComments,
      likes,
      saves,
      sentMessagesCount,
      reportsMade,
      reportsAgainstUser,
      moderationActions,
      receivedNotifications,
      searchCount,
    ] = await Promise.all([
      prisma.video.findMany({
        where: { userId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          caption: true,
          title: true,
          category: true,
          status: true,
          thumbnailUrl: true,
          videoUrl: true,
          duration: true,
          viewCount: true,
          likeCount: true,
          commentCount: true,
          shareCount: true,
          isFeatured: true,
          createdAt: true,
        },
      }),
      prisma.videoReply.findMany({
        where: { userId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          comment: {
            select: {
              id: true,
              content: true,
              videoId: true,
              video: {
                select: {
                  id: true,
                  title: true,
                  caption: true,
                  thumbnailUrl: true,
                  videoUrl: true,
                  user: { select: { username: true } },
                },
              },
            },
          },
          _count: { select: { likes: true } },
        },
      }),
      prisma.comment.findMany({
        where: { userId: id, videoReplies: { none: {} } },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          video: {
            select: {
              id: true,
              title: true,
              caption: true,
              thumbnailUrl: true,
              videoUrl: true,
              user: { select: { username: true } },
            },
          },
        },
      }),
      prisma.videoLike.findMany({
        where: { userId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          video: {
            select: {
              id: true,
              title: true,
              caption: true,
              thumbnailUrl: true,
              videoUrl: true,
              user: { select: { username: true } },
            },
          },
        },
      }),
      prisma.savedVideo.findMany({
        where: { userId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          video: {
            select: {
              id: true,
              title: true,
              caption: true,
              thumbnailUrl: true,
              videoUrl: true,
              user: { select: { username: true } },
            },
          },
        },
      }),
      prisma.message.count({ where: { senderId: id } }),
      prisma.report.findMany({
        where: { reporterId: id },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      prisma.report.findMany({
        where: { targetType: 'user', targetId: id },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      prisma.moderationAction.findMany({
        where: { targetUserId: id },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      prisma.notification.findMany({
        where: { userId: id },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, type: true, title: true, body: true, isRead: true, createdAt: true },
      }),
      prisma.searchHistory.count({ where: { userId: id } }),
    ]);

    // Build chronological isolated timeline with real media metadata
    const timeline: Array<{
      id: string;
      type: string;
      label: string;
      detail: string;
      createdAt: string;
      refId?: string;
      thumbnailUrl?: string | null;
      videoUrl?: string | null;
      mediaKind?: 'reel' | 'video_reply' | 'liked_reel' | 'saved_reel';
      ownerUsername?: string;
    }> = [];

    for (const r of reels) {
      timeline.push({
        id: `reel_${r.id}`,
        type: 'reel',
        label: 'Uploaded a Reel',
        detail: r.caption?.trim() || r.title?.trim() || `${r.category || 'General'} Reel (${r.status})`,
        createdAt: r.createdAt.toISOString(),
        refId: r.id,
        thumbnailUrl: r.thumbnailUrl || null,
        videoUrl: r.videoUrl || null,
        mediaKind: 'reel',
        ownerUsername: targetUser.username,
      });
    }
    for (const vr of videoReplies) {
      const replyCaption =
        vr.comment?.content && vr.comment.content.trim() && vr.comment.content.trim() !== 'Video Reply'
          ? `"${vr.comment.content.trim()}" • `
          : '';
      timeline.push({
        id: `vreply_${vr.id}`,
        type: 'video_reply',
        label: `Posted a Video Reply (${Math.round(vr.duration || 10)}s)`,
        detail: `${replyCaption}On @${vr.comment?.video?.user?.username || 'creator'}'s Reel`,
        createdAt: vr.createdAt.toISOString(),
        refId: vr.id,
        thumbnailUrl: vr.thumbnailUrl || null,
        videoUrl: vr.videoUrl || null,
        mediaKind: 'video_reply',
        ownerUsername: targetUser.username,
      });
    }
    for (const c of textComments) {
      timeline.push({
        id: `comment_${c.id}`,
        type: 'comment',
        label: 'Posted a Comment',
        detail: c.content.slice(0, 140),
        createdAt: c.createdAt.toISOString(),
        refId: c.id,
        thumbnailUrl: c.video?.thumbnailUrl || null,
        videoUrl: c.video?.videoUrl || null,
        mediaKind: 'reel',
        ownerUsername: c.video?.user?.username || 'creator',
      });
    }
    for (const l of likes) {
      const owner = l.video?.user?.username || 'creator';
      const cap = (l.video?.caption || l.video?.title || '').trim();
      timeline.push({
        id: `like_${l.id}`,
        type: 'like',
        label: 'Liked a Reel',
        detail: `@${owner}'s Reel${cap ? ` — "${cap.slice(0, 70)}"` : ''}`,
        createdAt: l.createdAt.toISOString(),
        refId: l.videoId,
        thumbnailUrl: l.video?.thumbnailUrl || null,
        videoUrl: l.video?.videoUrl || null,
        mediaKind: 'liked_reel',
        ownerUsername: owner,
      });
    }
    for (const s of saves) {
      const owner = s.video?.user?.username || 'creator';
      const cap = (s.video?.caption || s.video?.title || '').trim();
      timeline.push({
        id: `save_${s.id}`,
        type: 'save',
        label: 'Saved a Reel',
        detail: `@${owner}'s Reel${cap ? ` — "${cap.slice(0, 70)}"` : ''}`,
        createdAt: s.createdAt.toISOString(),
        refId: s.videoId,
        thumbnailUrl: s.video?.thumbnailUrl || null,
        videoUrl: s.video?.videoUrl || null,
        mediaKind: 'saved_reel',
        ownerUsername: owner,
      });
    }
    for (const m of moderationActions) {
      timeline.push({
        id: `mod_${m.id}`,
        type: 'moderation',
        label: `Moderation Action: ${m.actionType}`,
        detail: m.notes || `${m.targetType} #${m.targetId.slice(0, 8)}`,
        createdAt: m.createdAt.toISOString(),
        refId: m.id,
      });
    }
    for (const rep of reportsMade) {
      timeline.push({
        id: `repmade_${rep.id}`,
        type: 'report_made',
        label: `Submitted a ${rep.targetType} report`,
        detail: rep.reason,
        createdAt: rep.createdAt.toISOString(),
        refId: rep.id,
      });
    }

    timeline.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return res.json({
      success: true,
      user: targetUser,
      counts: {
        reels: reels.length,
        videoReplies: videoReplies.length,
        textComments: textComments.length,
        likes: likes.length,
        saves: saves.length,
        messagesSent: sentMessagesCount,
        reportsMade: reportsMade.length,
        reportsAgainst: reportsAgainstUser.length,
        searches: searchCount,
      },
      timeline: timeline.slice(0, 120),
      reels,
      videoReplies: videoReplies.map((vr) => ({
        id: vr.id,
        videoUrl: vr.videoUrl,
        thumbnailUrl: vr.thumbnailUrl,
        duration: vr.duration,
        caption: vr.comment?.content || '',
        likeCount: vr._count.likes,
        createdAt: vr.createdAt,
        parentVideoId: vr.comment?.videoId || null,
        parentUsername: vr.comment?.video?.user?.username || 'creator',
        parentTitle: vr.comment?.video?.title || '',
        parentCaption: vr.comment?.video?.caption || '',
        parentThumbnailUrl: vr.comment?.video?.thumbnailUrl || null,
        parentVideoUrl: vr.comment?.video?.videoUrl || null,
      })),
      textComments: textComments.map((c) => ({
        id: c.id,
        content: c.content,
        likeCount: c.likeCount,
        createdAt: c.createdAt,
        parentVideoId: c.videoId,
        parentUsername: c.video?.user?.username || 'creator',
        parentCaption: c.video?.caption || c.video?.title || '',
        parentThumbnailUrl: c.video?.thumbnailUrl || null,
        parentVideoUrl: c.video?.videoUrl || null,
      })),
      likesAndSaves: {
        likes: likes.map((l) => ({
          id: l.id,
          videoId: l.videoId,
          createdAt: l.createdAt,
          title: l.video?.title || '',
          caption: l.video?.caption || '',
          thumbnailUrl: l.video?.thumbnailUrl || null,
          videoUrl: l.video?.videoUrl || null,
          ownerUsername: l.video?.user?.username || 'creator',
        })),
        saves: saves.map((s) => ({
          id: s.id,
          videoId: s.videoId,
          createdAt: s.createdAt,
          title: s.video?.title || '',
          caption: s.video?.caption || '',
          thumbnailUrl: s.video?.thumbnailUrl || null,
          videoUrl: s.video?.videoUrl || null,
          ownerUsername: s.video?.user?.username || 'creator',
        })),
      },
      moderation: {
        warningCount: targetUser.warningCount,
        actions: moderationActions,
        reportsAgainst: reportsAgainstUser,
        reportsMade,
        notifications: receivedNotifications,
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/users/:id/impersonate', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const user = await prisma.user.findUnique({
      where: { id },
      select: { id: true, username: true, email: true, fullName: true, tokenVersion: true, status: true },
    });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret) {
      return res.status(500).json({ success: false, message: 'JWT_ACCESS_SECRET missing' });
    }
    const impersonateToken = jwt.sign(
      {
        userId: user.id,
        username: user.username,
        email: user.email,
        tokenVersion: user.tokenVersion ?? 1,
        impersonatedByAdmin: true,
      },
      secret,
      { expiresIn: '15m' }
    );
    await logAdminAction(
      req,
      'ADMIN_IMPERSONATE',
      'User',
      id,
      `Opened @${user.username}'s account (15m read/view token)`
    );
    return res.json({
      success: true,
      impersonateToken,
      user: { id: user.id, username: user.username, fullName: user.fullName, email: user.email },
      expiresInMinutes: 15,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== VIDEOS / POSTS / REELS ====================
router.get('/videos', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const [videos, allVideoReplies] = await Promise.all([
      prisma.video.findMany({
        orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
        include: {
          user: {
            select: { id: true, username: true, fullName: true, isVerified: true, profile: true },
          },
          hashtags: { include: { hashtag: true } },
        },
      }),
      prisma.videoReply.findMany({
        select: { comment: { select: { videoId: true } } },
      }),
    ]);

    const replyCountByVideoId = new Map<string, number>();
    for (const vr of allVideoReplies) {
      const vid = vr.comment?.videoId;
      if (vid) {
        replyCountByVideoId.set(vid, (replyCountByVideoId.get(vid) || 0) + 1);
      }
    }

    const formatted = videos.map((v) => ({
      ...v,
      replyCount: replyCountByVideoId.get(v.id) || 0,
    }));

    return res.json({ success: true, videos: formatted });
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
    const childReplies = await prisma.videoReply.findMany({
      where: { comment: { videoId: id } },
      select: { videoUrl: true, thumbnailUrl: true },
    });
    await prisma.video.delete({ where: { id } });
    await deleteManyFromS3([
      existing.videoUrl,
      existing.thumbnailUrl,
      existing.originalS3Key,
      existing.thumbnailS3Key,
      ...childReplies.flatMap((r) => [r.videoUrl, r.thumbnailUrl]),
    ]).catch(() => {});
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
    const allOptions = await prisma.mapsRadiusOption.findMany({
      orderBy: [{ radiusMeters: 'asc' }, { sortOrder: 'asc' }],
    });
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
    req.app.locals.io?.emit('admin:maps_updated');
    await logAdminAction(req, 'MAPS_CONFIG_UPDATED', 'MapsConfig', 'default', `default=${updated.defaultRadiusMeters}m, enabled=${updated.isEnabled}`);
    return res.json({ success: true, maps: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/maps-radius', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { label, radiusMeters, mapboxZoom = 14.0, isActive = true } = req.body;
    if (!label || !radiusMeters) {
      return res.status(400).json({ success: false, message: 'label and radiusMeters are required' });
    }
    const numericRadius = Number(radiusMeters);
    const created = await prisma.mapsRadiusOption.create({
      data: {
        label: String(label).trim(),
        radiusMeters: numericRadius,
        mapboxZoom: Number(mapboxZoom),
        sortOrder: numericRadius,
        isActive: Boolean(isActive),
      },
    });
    invalidateAppConfigCache();
    req.app.locals.io?.emit('admin:maps_updated');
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
        ...(sortOrder !== undefined
          ? { sortOrder: Number(sortOrder) }
          : radiusMeters !== undefined
            ? { sortOrder: Number(radiusMeters) }
            : {}),
        ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
      },
    });
    if (updated.isActive === false) {
      const cfg = await prisma.mapsConfig.findUnique({ where: { id: 'default' } });
      if (cfg && cfg.defaultRadiusMeters === updated.radiusMeters) {
        const smallestActive = await prisma.mapsRadiusOption.findFirst({
          where: { isActive: true },
          orderBy: [{ radiusMeters: 'asc' }, { sortOrder: 'asc' }],
        });
        if (smallestActive) {
          await prisma.mapsConfig.update({
            where: { id: 'default' },
            data: { defaultRadiusMeters: smallestActive.radiusMeters },
          });
        }
      }
    }
    invalidateAppConfigCache();
    req.app.locals.io?.emit('admin:maps_updated');
    await logAdminAction(req, 'MAPS_RADIUS_UPDATED', 'MapsRadiusOption', id, `${updated.label} (${updated.radiusMeters}m)`);
    return res.json({ success: true, option: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/maps-radius/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const existing = await prisma.mapsRadiusOption.findUnique({ where: { id } });
    await prisma.mapsRadiusOption.delete({ where: { id } });
    if (existing) {
      const cfg = await prisma.mapsConfig.findUnique({ where: { id: 'default' } });
      if (cfg && cfg.defaultRadiusMeters === existing.radiusMeters) {
        const smallestActive = await prisma.mapsRadiusOption.findFirst({
          where: { isActive: true },
          orderBy: [{ radiusMeters: 'asc' }, { sortOrder: 'asc' }],
        });
        if (smallestActive) {
          await prisma.mapsConfig.update({
            where: { id: 'default' },
            data: { defaultRadiusMeters: smallestActive.radiusMeters },
          });
        }
      }
    }
    invalidateAppConfigCache();
    req.app.locals.io?.emit('admin:maps_updated');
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
      forYouEnabled = true,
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
          forYouEnabled: Boolean(forYouEnabled),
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
    await logAdminAction(req, 'ALGORITHM_UPDATED', 'AlgorithmConfig', created.id, `${created.name} (forYou=${created.forYouEnabled})`);
    return res.json({ success: true, algorithm: created });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/algorithm/restore/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const prev = await prisma.algorithmConfig.findUnique({ where: { id } });
    if (!prev) return res.status(404).json({ success: false, message: 'Algorithm version not found' });

    const restored = await prisma.$transaction(async (tx) => {
      await tx.algorithmConfig.updateMany({ where: { isActive: true }, data: { isActive: false } });
      return tx.algorithmConfig.create({
        data: {
          name: `Restored: ${prev.name}`,
          forYouEnabled: prev.forYouEnabled,
          likeWeight: prev.likeWeight,
          replyWeight: prev.replyWeight,
          shareWeight: prev.shareWeight,
          viewWeight: prev.viewWeight,
          recencyDecayHours: prev.recencyDecayHours,
          locationBoostWeight: prev.locationBoostWeight,
          diversityPenalty: prev.diversityPenalty,
          preventDuplicates: prev.preventDuplicates,
          replyLikeWeight: prev.replyLikeWeight,
          replyFreshnessHours: prev.replyFreshnessHours,
          replyRelevanceWeight: prev.replyRelevanceWeight,
          searchKeywordWeight: prev.searchKeywordWeight,
          searchExactMatchBoost: prev.searchExactMatchBoost,
          searchFreshnessWeight: prev.searchFreshnessWeight,
          explorationBoost: prev.explorationBoost,
          modelVersion: prev.modelVersion,
          isActive: true,
        },
      });
    });

    invalidateAppConfigCache();
    await logAdminAction(req, 'ALGORITHM_RESTORED', 'AlgorithmConfig', restored.id, restored.name);
    return res.json({ success: true, algorithm: restored });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== PLATFORM SYSTEM SETTINGS ====================
router.get('/settings', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const dbStart = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - dbStart;

    const [config, totalReels, totalUsers, totalReplies] = await Promise.all([
      getCachedAppConfig(),
      prisma.video.count({ where: { status: { not: 'removed' } } }),
      prisma.user.count(),
      prisma.videoReply.count(),
    ]);

    return res.json({
      success: true,
      settings: config.platform,
      defaults: {
        termsOfServiceContent: DEFAULT_TERMS_AND_CONDITIONS,
        privacyPolicyContent: DEFAULT_PRIVACY_POLICY,
        communityGuidelines: DEFAULT_COMMUNITY_GUIDELINES,
      },
      system: {
        dbStatus: 'Healthy',
        dbLatencyMs,
        cdnUrl: process.env.AWS_S3_PUBLIC_URL || null,
        s3Bucket: process.env.AWS_S3_BUCKET || null,
        s3Configured: Boolean(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_S3_BUCKET),
        baseUrl: process.env.BASE_URL || 'https://besides.co.in',
        totalReels,
        totalUsers,
        totalReplies,
        nodeVersion: process.version,
        uptimeSec: Math.floor(process.uptime()),
      },
    });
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
      allowNewSignups,
      googleSignInEnabled,
      requireEmailVerification,
      chatServiceEnabled,
      chatMediaEnabled,
      chatGroupsEnabled,
      chatKeywordFilterEnabled,
      audiusEnabled,
      communityGuidelines,
      privacyPolicyContent,
      termsOfServiceContent,
    } = req.body || {};

    // Never overwrite existing upload/media limits unless explicitly provided by caller
    const updateData: any = {
      ...(maintenanceMode !== undefined ? { maintenanceMode: Boolean(maintenanceMode) } : {}),
      ...(maintenanceMessage !== undefined ? { maintenanceMessage: String(maintenanceMessage) } : {}),
      ...(minAppVersionIos !== undefined ? { minAppVersionIos: String(minAppVersionIos).trim() } : {}),
      ...(minAppVersionAndroid !== undefined ? { minAppVersionAndroid: String(minAppVersionAndroid).trim() } : {}),
      ...(maxVideoSizeMb !== undefined ? { maxVideoSizeMb: Number(maxVideoSizeMb) } : {}),
      ...(maxVideoDurationSec !== undefined ? { maxVideoDurationSec: Number(maxVideoDurationSec) } : {}),
      ...(maxReplyDurationSec !== undefined ? { maxReplyDurationSec: Number(maxReplyDurationSec) } : {}),
      ...(allowNewSignups !== undefined ? { allowNewSignups: Boolean(allowNewSignups) } : {}),
      ...(googleSignInEnabled !== undefined ? { googleSignInEnabled: Boolean(googleSignInEnabled) } : {}),
      ...(requireEmailVerification !== undefined
        ? { requireEmailVerification: Boolean(requireEmailVerification) }
        : {}),
      ...(chatServiceEnabled !== undefined ? { chatServiceEnabled: Boolean(chatServiceEnabled) } : {}),
      ...(chatMediaEnabled !== undefined ? { chatMediaEnabled: Boolean(chatMediaEnabled) } : {}),
      ...(chatGroupsEnabled !== undefined ? { chatGroupsEnabled: Boolean(chatGroupsEnabled) } : {}),
      ...(chatKeywordFilterEnabled !== undefined
        ? { chatKeywordFilterEnabled: Boolean(chatKeywordFilterEnabled) }
        : {}),
      ...(audiusEnabled !== undefined ? { audiusEnabled: Boolean(audiusEnabled) } : {}),
      ...(communityGuidelines !== undefined ? { communityGuidelines: String(communityGuidelines) } : {}),
      ...(privacyPolicyContent !== undefined ? { privacyPolicyContent: String(privacyPolicyContent) } : {}),
      ...(termsOfServiceContent !== undefined ? { termsOfServiceContent: String(termsOfServiceContent) } : {}),
    };

    const updated = await prisma.platformSetting.upsert({
      where: { id: 'default' },
      update: updateData,
      create: {
        id: 'default',
        maintenanceMode: Boolean(maintenanceMode),
        ...updateData,
      },
    });
    invalidateAppConfigCache();
    await logAdminAction(
      req,
      'SETTINGS_UPDATED',
      'PlatformSetting',
      'default',
      `keys=${Object.keys(updateData).join(',')}`
    );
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

router.delete('/staff/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.adminUser.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Staff member not found' });
    }
    if (existing.role === 'SUPER_ADMIN') {
      return res.status(400).json({ success: false, message: 'Cannot delete Super Admin account' });
    }
    await prisma.adminUser.delete({ where: { id } });
    await logAdminAction(req, 'STAFF_DELETED', 'AdminUser', id, `${existing.email} (${existing.role})`);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/audit-logs', requireAdmin, async (req: Request, res: Response) => {
  try {
    noStore(res);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit as string) || 100));
    const [logs, total] = await Promise.all([
      prisma.adminAuditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      prisma.adminAuditLog.count(),
    ]);
    return res.json({ success: true, logs, total });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/audit-logs/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    await prisma.adminAuditLog.delete({ where: { id } });
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(error?.code === 'P2025' ? 404 : 500).json({ success: false, message: error.message });
  }
});

router.delete('/audit-logs', requireAdmin, async (_req: Request, res: Response) => {
  try {
    const result = await prisma.adminAuditLog.deleteMany({});
    return res.json({ success: true, deletedCount: result.count });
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

    await deleteManyFromS3([reply.videoUrl, reply.thumbnailUrl]).catch(() => {});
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
    const comment = await prisma.comment.findUnique({
      where: { id },
      include: { videoReplies: { select: { videoUrl: true, thumbnailUrl: true } } },
    });
    if (!comment) return res.status(404).json({ success: false, message: 'Comment not found' });

    await prisma.$transaction(async (tx) => {
      await tx.comment.delete({ where: { id } });
      await tx.video.updateMany({
        where: { id: comment.videoId, commentCount: { gt: 0 } },
        data: { commentCount: { decrement: 1 } },
      });
    });

    if (comment.videoReplies?.length) {
      await deleteManyFromS3(
        comment.videoReplies.flatMap((r) => [r.videoUrl, r.thumbnailUrl])
      ).catch(() => {});
    }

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

// ==================== PROFILE PICTURES MODERATION ====================
router.get('/avatars', requireAdmin, async (req: Request, res: Response) => {
  try {
    noStore(res);
    const q = String(req.query.q || '').trim().toLowerCase();
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        username: true,
        fullName: true,
        status: true,
        createdAt: true,
        profile: { select: { avatarUrl: true, updatedAt: true } },
      },
    });
    const filtered = users
      .filter((u) => Boolean(u.profile?.avatarUrl))
      .filter((u) =>
        !q
          ? true
          : u.username.toLowerCase().includes(q) || u.fullName.toLowerCase().includes(q)
      );
    return res.json({ success: true, avatars: filtered });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/avatars/:userId/reset', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const existing = await prisma.userProfile.findUnique({ where: { userId } });
    if (existing?.avatarUrl) {
      await deleteFromS3ByUrl(existing.avatarUrl).catch(() => {});
    }
    await prisma.userProfile.upsert({
      where: { userId },
      update: { avatarUrl: null },
      create: { userId, avatarUrl: null },
    });
    await prisma.notification
      .create({
        data: {
          userId,
          type: 'admin_announcement',
          title: 'Profile Picture Removed',
          body: 'Your profile picture was reset by moderation for violating community guidelines.',
        },
      })
      .catch(() => {});
    await logAdminAction(req, 'AVATAR_RESET', 'UserProfile', userId);
    emitSync(req, 'user', 'updated', userId);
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

    const ownerSelect = { id: true, username: true, fullName: true, email: true, phone: true, status: true, warningCount: true };

    const [reporters, targetVideos, targetReplies, targetComments, targetUsers, actions] = await Promise.all([
      reporterIds.length
        ? prisma.user.findMany({ where: { id: { in: reporterIds } }, select: { id: true, username: true, fullName: true } })
        : Promise.resolve([]),
      videoIds.length
        ? prisma.video.findMany({
            where: { id: { in: videoIds } },
            select: { id: true, caption: true, title: true, videoUrl: true, thumbnailUrl: true, mediaType: true, status: true, user: { select: ownerSelect } },
          })
        : Promise.resolve([]),
      replyIds.length
        ? prisma.videoReply.findMany({
            where: { id: { in: replyIds } },
            select: { id: true, videoUrl: true, thumbnailUrl: true, user: { select: ownerSelect } },
          })
        : Promise.resolve([]),
      commentIds.length
        ? prisma.comment.findMany({
            where: { id: { in: commentIds } },
            select: { id: true, content: true, user: { select: ownerSelect } },
          })
        : Promise.resolve([]),
      userTargetIds.length
        ? prisma.user.findMany({ where: { id: { in: userTargetIds } }, select: ownerSelect })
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
      let targetOwner: any = null;
      let mediaUrl: string | null = null;
      let thumbnailUrl: string | null = null;

      if (r.targetType === 'video') {
        const v = videoMap.get(r.targetId);
        if (v) {
          targetSummary = v.caption || v.title || 'Reported Reel';
          targetOwner = v.user || null;
          mediaUrl = v.videoUrl;
          thumbnailUrl = v.thumbnailUrl || null;
        }
      } else if (r.targetType === 'reply') {
        const rp = replyMap.get(r.targetId);
        if (rp) {
          targetSummary = `Video Reply by @${rp.user?.username || 'user'}`;
          targetOwner = rp.user || null;
          mediaUrl = rp.videoUrl;
          thumbnailUrl = rp.thumbnailUrl || null;
        }
      } else if (r.targetType === 'comment') {
        const c = commentMap.get(r.targetId);
        if (c) {
          targetSummary = c.content;
          targetOwner = c.user || null;
        }
      } else if (r.targetType === 'user') {
        const tu = targetUserMap.get(r.targetId);
        if (tu) {
          targetSummary = `${tu.fullName} (@${tu.username})`;
          targetOwner = tu;
        }
      }

      return {
        ...r,
        reporterUsername: reporterMap.get(r.reporterId)?.username || 'user',
        targetSummary,
        targetOwnerUsername: targetOwner?.username || null,
        targetOwner,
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
router.get('/chat-reports', requireAdmin, async (req: Request, res: Response) => {
  try {
    noStore(res);
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const now = new Date();
    const onlineIds: Set<string> = req.app.locals.onlineUserIds || new Set<string>();

    const [
      totalMessages,
      messagesLast24h,
      totalConversations,
      pendingReportsCount,
      restrictedUsers,
      reports,
      cfg,
      activeBannedKeywords,
    ] = await Promise.all([
      prisma.message.count({ where: { deletedAt: null } }),
      prisma.message.count({ where: { deletedAt: null, createdAt: { gte: dayAgo } } }),
      prisma.conversation.count(),
      prisma.report.count({ where: { targetType: { in: ['message', 'chat'] }, status: 'open' } }),
      prisma.user.findMany({
        where: { chatRestrictedUntil: { gt: now } },
        orderBy: { chatRestrictedUntil: 'asc' },
        select: {
          id: true,
          username: true,
          fullName: true,
          chatRestrictedUntil: true,
          warningCount: true,
          profile: { select: { avatarUrl: true } },
        },
      }),
      prisma.report.findMany({
        where: { targetType: { in: ['message', 'chat'] } },
        orderBy: { createdAt: 'desc' },
        take: 60,
      }),
      getCachedAppConfig(),
      prisma.bannedKeyword.count({ where: { isActive: true } }),
    ]);

    const msgIds = reports.map((r) => r.targetId);
    const msgs = msgIds.length
      ? await prisma.message.findMany({
          where: { id: { in: msgIds } },
          select: {
            id: true,
            conversationId: true,
            senderId: true,
            text: true,
            deletedAt: true,
            sender: { select: { username: true, fullName: true } },
          },
        })
      : [];
    const msgMap = new Map(msgs.map((m) => [m.id, m]));
    const formattedReports = reports.map((r) => {
      const m = msgMap.get(r.targetId);
      return {
        ...r,
        messageId: m?.id || null,
        conversationId: m?.conversationId || null,
        targetUserId: m?.senderId || r.targetId,
        targetUsername: m?.sender?.username || r.targetId,
        snippet: m?.deletedAt ? '[Deleted by moderation]' : m?.text || r.reason,
        isDeleted: Boolean(m?.deletedAt),
      };
    });

    return res.json({
      success: true,
      stats: {
        totalMessages,
        messagesLast24h,
        totalConversations,
        onlineUsersCount: onlineIds.size,
        pendingReportsCount,
        restrictedUsersCount: restrictedUsers.length,
        activeBannedKeywords,
      },
      chatControls: {
        chatServiceEnabled: cfg.platform.chatServiceEnabled,
        chatMediaEnabled: cfg.platform.chatMediaEnabled,
        chatGroupsEnabled: cfg.platform.chatGroupsEnabled,
        chatKeywordFilterEnabled: cfg.platform.chatKeywordFilterEnabled,
      },
      restrictedUsers,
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
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { chatRestrictedUntil: until },
      select: { id: true, username: true, chatRestrictedUntil: true },
    });
    invalidateUserAuthCache(userId);
    await logAdminAction(req, 'CHAT_RESTRICTED', 'User', userId, `@${updated.username} restricted for ${hours}h`);
    return res.json({ success: true, user: updated, chatRestrictedUntil: until });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/chat-restrict-by-username', requireAdmin, async (req: Request, res: Response) => {
  try {
    const rawUsername = String(req.body?.username || '').trim().replace(/^@/, '').toLowerCase();
    const hours = Math.max(1, Math.min(24 * 365, Number(req.body?.hours || 24)));
    const reason = String(req.body?.reason || '').trim();
    if (!rawUsername) {
      return res.status(400).json({ success: false, message: 'Username is required' });
    }
    const target = await prisma.user.findUnique({
      where: { username: rawUsername },
      select: { id: true, username: true, fullName: true },
    });
    if (!target) {
      return res.status(404).json({ success: false, message: `User @${rawUsername} not found` });
    }
    const until = new Date(Date.now() + hours * 60 * 60 * 1000);
    await prisma.user.update({
      where: { id: target.id },
      data: { chatRestrictedUntil: until },
    });
    await prisma.notification
      .create({
        data: {
          userId: target.id,
          type: 'warning',
          title: 'Messaging Temporarily Restricted',
          body: reason || `Your messaging access has been paused for ${hours} hours by moderation.`,
        },
      })
      .catch(() => {});
    invalidateUserAuthCache(target.id);
    await logAdminAction(
      req,
      'CHAT_RESTRICTED',
      'User',
      target.id,
      `@${target.username} restricted for ${hours}h${reason ? ` — ${reason}` : ''}`
    );
    return res.json({ success: true, user: { ...target, chatRestrictedUntil: until } });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/chat-unrestrict/:userId', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { chatRestrictedUntil: null },
      select: { id: true, username: true },
    });
    invalidateUserAuthCache(userId);
    await logAdminAction(req, 'CHAT_UNRESTRICTED', 'User', userId, `@${updated.username} unrestricted`);
    return res.json({ success: true, user: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/chat-messages/:messageId', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { messageId } = req.params;
    const msg = await prisma.message.findUnique({ where: { id: messageId } });
    if (!msg) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }
    const updated = await prisma.message.update({
      where: { id: messageId },
      data: { deletedAt: new Date(), text: null, mediaUrl: null, s3Key: null },
    });
    if (msg.s3Key || msg.mediaUrl) {
      deleteManyFromS3([msg.s3Key, msg.mediaUrl]).catch(() => {});
    }
    req.app.locals.io?.to(msg.conversationId).emit('message:delete', {
      id: msg.id,
      conversationId: msg.conversationId,
      deletedAt: updated.deletedAt,
    });
    await logAdminAction(req, 'CHAT_MESSAGE_DELETED', 'Message', messageId, `conversationId=${msg.conversationId}`);
    return res.json({ success: true });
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
const resolveDateWindow = (
  range: string,
  fromRaw?: string,
  toRaw?: string
): { start: Date | null; end: Date | null } => {
  if (fromRaw || toRaw) {
    const start = fromRaw ? new Date(`${fromRaw}T00:00:00.000Z`) : null;
    const end = toRaw ? new Date(`${toRaw}T23:59:59.999Z`) : null;
    return {
      start: start && !Number.isNaN(start.getTime()) ? start : null,
      end: end && !Number.isNaN(end.getTime()) ? end : null,
    };
  }
  const now = Date.now();
  if (range === 'today') return { start: new Date(now - 24 * 60 * 60 * 1000), end: null };
  if (range === '7d') return { start: new Date(now - 7 * 24 * 60 * 60 * 1000), end: null };
  if (range === '30d') return { start: new Date(now - 30 * 24 * 60 * 60 * 1000), end: null };
  if (range === '90d') return { start: new Date(now - 90 * 24 * 60 * 60 * 1000), end: null };
  return { start: null, end: null };
};

const buildDateClause = (win: { start: Date | null; end: Date | null }) => {
  if (!win.start && !win.end) return undefined;
  return {
    ...(win.start ? { gte: win.start } : {}),
    ...(win.end ? { lte: win.end } : {}),
  };
};

router.get('/analytics', requireAdmin, async (req: Request, res: Response) => {
  try {
    noStore(res);
    const range = String(req.query.range || '30d');
    const fromRaw = req.query.from ? String(req.query.from).trim() : undefined;
    const toRaw = req.query.to ? String(req.query.to).trim() : undefined;
    const win = resolveDateWindow(range, fromRaw, toRaw);
    const createdFilter = buildDateClause(win);
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const seriesDays = range === 'today' ? 1 : range === '7d' ? 7 : range === '90d' ? 14 : 14;
    const seriesStart = win.start || new Date(Date.now() - seriesDays * 24 * 60 * 60 * 1000);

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
      chatMessages,
      videoAgg,
      topReels,
      topCreatorsRaw,
      chatMediaCount,
      impressions,
      completions,
      skips,
      modelRuns,
      recentUsersDates,
      recentVideosDates,
      recentRepliesDates,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: createdFilter ? { createdAt: createdFilter } : undefined }),
      prisma.user.count({ where: { status: 'suspended' } }),
      prisma.user.count({ where: { status: 'blocked' } }),
      prisma.user.count({ where: { updatedAt: { gte: dayAgo } } }),
      prisma.user.count({ where: { updatedAt: { gte: weekAgo } } }),
      prisma.user.count({ where: { updatedAt: { gte: monthAgo } } }),
      prisma.video.count({
        where: { status: { not: 'removed' }, ...(createdFilter ? { createdAt: createdFilter } : {}) },
      }),
      prisma.videoReply.count({ where: createdFilter ? { createdAt: createdFilter } : undefined }),
      prisma.report.count({
        where: { status: 'open', ...(createdFilter ? { createdAt: createdFilter } : {}) },
      }),
      prisma.message.count({
        where: { deletedAt: null, ...(createdFilter ? { createdAt: createdFilter } : {}) },
      }),
      prisma.video.aggregate({
        where: { status: { not: 'removed' }, ...(createdFilter ? { createdAt: createdFilter } : {}) },
        _sum: { viewCount: true, likeCount: true, shareCount: true },
      }),
      prisma.video.findMany({
        where: { status: { not: 'removed' }, ...(createdFilter ? { createdAt: createdFilter } : {}) },
        orderBy: [{ viewCount: 'desc' }, { likeCount: 'desc' }],
        take: 5,
        select: {
          id: true,
          title: true,
          caption: true,
          videoUrl: true,
          thumbnailUrl: true,
          mediaType: true,
          duration: true,
          category: true,
          status: true,
          audience: true,
          locationName: true,
          viewCount: true,
          likeCount: true,
          commentCount: true,
          shareCount: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              username: true,
              fullName: true,
              email: true,
              status: true,
              profile: { select: { avatarUrl: true } },
            },
          },
          _count: { select: { comments: true, likes: true, saves: true } },
        },
      }),
      prisma.user.findMany({
        take: 8,
        orderBy: { followerCount: 'desc' },
        select: {
          id: true,
          username: true,
          fullName: true,
          email: true,
          status: true,
          followerCount: true,
          profile: { select: { avatarUrl: true } },
          videos: {
            where: { status: { not: 'removed' }, ...(createdFilter ? { createdAt: createdFilter } : {}) },
            select: { viewCount: true, likeCount: true },
          },
        },
      }),
      prisma.chatMedia.count({ where: createdFilter ? { createdAt: createdFilter } : undefined }),
      prisma.interactionEvent.count({
        where: { eventType: 'impression', ...(createdFilter ? { createdAt: createdFilter } : {}) },
      }),
      prisma.interactionEvent.count({
        where: { eventType: 'complete', ...(createdFilter ? { createdAt: createdFilter } : {}) },
      }),
      prisma.interactionEvent.count({
        where: { eventType: 'skip', ...(createdFilter ? { createdAt: createdFilter } : {}) },
      }),
      prisma.recommendationModelRun.findMany({ orderBy: { trainedAt: 'desc' }, take: 6 }),
      prisma.user.findMany({
        where: { createdAt: { gte: seriesStart, ...(win.end ? { lte: win.end } : {}) } },
        select: { createdAt: true },
      }),
      prisma.video.findMany({
        where: {
          status: { not: 'removed' },
          createdAt: { gte: seriesStart, ...(win.end ? { lte: win.end } : {}) },
        },
        select: { createdAt: true },
      }),
      prisma.videoReply.findMany({
        where: { createdAt: { gte: seriesStart, ...(win.end ? { lte: win.end } : {}) } },
        select: { createdAt: true },
      }),
    ]);

    // Build daily activity bar chart series (real database counts)
    const buckets = new Map<string, { date: string; users: number; reels: number; replies: number }>();
    const addDay = (d: Date, field: 'users' | 'reels' | 'replies') => {
      const key = d.toISOString().slice(0, 10);
      if (!buckets.has(key)) buckets.set(key, { date: key, users: 0, reels: 0, replies: 0 });
      buckets.get(key)![field] += 1;
    };
    const nowDay = win.end || new Date();
    const totalSpanDays = Math.min(30, Math.max(1, Math.ceil((nowDay.getTime() - seriesStart.getTime()) / 86400000)));
    for (let i = totalSpanDays - 1; i >= 0; i--) {
      const dt = new Date(nowDay.getTime() - i * 86400000);
      const key = dt.toISOString().slice(0, 10);
      if (!buckets.has(key)) buckets.set(key, { date: key, users: 0, reels: 0, replies: 0 });
    }
    recentUsersDates.forEach((u) => addDay(u.createdAt, 'users'));
    recentVideosDates.forEach((v) => addDay(v.createdAt, 'reels'));
    recentRepliesDates.forEach((r) => addDay(r.createdAt, 'replies'));
    const dailySeries = Array.from(buckets.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-14);

    const topCreators = topCreatorsRaw
      .map((c) => ({
        id: c.id,
        username: c.username,
        fullName: c.fullName,
        email: c.email,
        status: c.status,
        avatarUrl: c.profile?.avatarUrl || null,
        followerCount: c.followerCount,
        reelsInPeriod: c.videos.length,
        viewsInPeriod: c.videos.reduce((s, v) => s + (v.viewCount || 0), 0),
        likesInPeriod: c.videos.reduce((s, v) => s + (v.likeCount || 0), 0),
      }))
      .sort((a, b) => b.viewsInPeriod - a.viewsInPeriod || b.followerCount - a.followerCount)
      .slice(0, 5);

    const topReelIds = topReels.map((r) => r.id);
    const replyCountsByVideo = new Map<string, number>();
    if (topReelIds.length > 0) {
      const commentReplyCounts = await prisma.comment.findMany({
        where: { videoId: { in: topReelIds } },
        select: { videoId: true, _count: { select: { videoReplies: true } } },
      });
      for (const row of commentReplyCounts) {
        replyCountsByVideo.set(
          row.videoId,
          (replyCountsByVideo.get(row.videoId) || 0) + (row._count.videoReplies || 0)
        );
      }
    }
    const enrichedTopReels = topReels.map((r) => ({
      ...r,
      replyCount: replyCountsByVideo.get(r.id) || 0,
    }));

    const completionRate = impressions > 0 ? Math.round((completions / impressions) * 1000) / 10 : 0;
    const skipRate = impressions > 0 ? Math.round((skips / impressions) * 1000) / 10 : 0;

    return res.json({
      success: true,
      range,
      from: win.start ? win.start.toISOString().slice(0, 10) : null,
      to: win.end ? win.end.toISOString().slice(0, 10) : null,
      metrics: {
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
        chatMessages,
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
      dailySeries,
      topReels: enrichedTopReels,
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
    const range = String(req.query.range || 'all');
    const fromRaw = req.query.from ? String(req.query.from).trim() : undefined;
    const toRaw = req.query.to ? String(req.query.to).trim() : undefined;
    const win = resolveDateWindow(range, fromRaw, toRaw);
    const createdFilter = buildDateClause(win);
    const rangeLabel = fromRaw || toRaw ? `${fromRaw || 'start'}_to_${toRaw || 'now'}` : range;

    if (format === 'xlsx') {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'Besides Admin Panel';

      if (type === 'users') {
        const sheet = workbook.addWorksheet('Users Report');
        sheet.columns = [
          { header: 'ID', key: 'id', width: 38 },
          { header: 'Username', key: 'username', width: 20 },
          { header: 'Full Name', key: 'fullName', width: 24 },
          { header: 'Email', key: 'email', width: 28 },
          { header: 'Status', key: 'status', width: 14 },
          { header: 'Followers', key: 'followerCount', width: 12 },
          { header: 'Joined', key: 'createdAt', width: 16 },
        ];
        const users = await prisma.user.findMany({
          where: createdFilter ? { createdAt: createdFilter } : undefined,
          orderBy: { createdAt: 'desc' },
          take: 1000,
        });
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
          { header: 'Metric', key: 'metric', width: 36 },
          { header: 'Value', key: 'value', width: 20 },
        ];
        const [newUsers, totalUsers, totalVideos, totalReplies, videoAgg, chatMessages, openReports] =
          await Promise.all([
            prisma.user.count({ where: createdFilter ? { createdAt: createdFilter } : undefined }),
            prisma.user.count(),
            prisma.video.count({
              where: { status: { not: 'removed' }, ...(createdFilter ? { createdAt: createdFilter } : {}) },
            }),
            prisma.videoReply.count({ where: createdFilter ? { createdAt: createdFilter } : undefined }),
            prisma.video.aggregate({
              where: { status: { not: 'removed' }, ...(createdFilter ? { createdAt: createdFilter } : {}) },
              _sum: { viewCount: true, likeCount: true, shareCount: true },
            }),
            prisma.message.count({
              where: { deletedAt: null, ...(createdFilter ? { createdAt: createdFilter } : {}) },
            }),
            prisma.report.count({
              where: { status: 'open', ...(createdFilter ? { createdAt: createdFilter } : {}) },
            }),
          ]);
        sheet.addRows([
          { metric: 'Date Range', value: rangeLabel },
          { metric: 'Total Registered Users (All Time)', value: totalUsers },
          { metric: 'New Signups (In Range)', value: newUsers },
          { metric: 'Videos Uploaded (In Range)', value: totalVideos },
          { metric: 'Video Replies Posted (In Range)', value: totalReplies },
          { metric: 'Total Video Views (In Range)', value: videoAgg._sum.viewCount || 0 },
          { metric: 'Total Video Likes (In Range)', value: videoAgg._sum.likeCount || 0 },
          { metric: 'Total Video Shares (In Range)', value: videoAgg._sum.shareCount || 0 },
          { metric: 'Chat Messages Sent (In Range)', value: chatMessages },
          { metric: 'Open Moderation Reports (In Range)', value: openReports },
        ]);
      }

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="besides_${type}_${rangeLabel}.xlsx"`);
      await workbook.xlsx.write(res);
      return res.end();
    }

    // PDF Export via pdfkit
    const doc = new PDFDocument({ margin: 40 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="besides_${type}_${rangeLabel}.pdf"`);
    doc.pipe(res);
    doc.fontSize(20).text(`BESIDES — ${type.toUpperCase()} REPORT`, { underline: true });
    doc.moveDown(0.5);
    doc.fontSize(10).text(`Date Filter: ${rangeLabel} • Generated: ${new Date().toISOString()}`);
    doc.moveDown(1);

    if (type === 'users') {
      const users = await prisma.user.findMany({
        where: createdFilter ? { createdAt: createdFilter } : undefined,
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      users.forEach((u, i) => {
        doc.fontSize(10).text(`${i + 1}. @${u.username} (${u.fullName}) — ${u.email} [${u.status}]`);
      });
    } else {
      const [newUsers, totalUsers, totalVideos, totalReplies, videoAgg, chatMessages, openReports] =
        await Promise.all([
          prisma.user.count({ where: createdFilter ? { createdAt: createdFilter } : undefined }),
          prisma.user.count(),
          prisma.video.count({
            where: { status: { not: 'removed' }, ...(createdFilter ? { createdAt: createdFilter } : {}) },
          }),
          prisma.videoReply.count({ where: createdFilter ? { createdAt: createdFilter } : undefined }),
          prisma.video.aggregate({
            where: { status: { not: 'removed' }, ...(createdFilter ? { createdAt: createdFilter } : {}) },
            _sum: { viewCount: true, likeCount: true, shareCount: true },
          }),
          prisma.message.count({
            where: { deletedAt: null, ...(createdFilter ? { createdAt: createdFilter } : {}) },
          }),
          prisma.report.count({
            where: { status: 'open', ...(createdFilter ? { createdAt: createdFilter } : {}) },
          }),
        ]);
      doc.fontSize(12).text(`Total Registered Users (All Time): ${totalUsers}`);
      doc.text(`New Signups (In Range): ${newUsers}`);
      doc.text(`Videos Uploaded (In Range): ${totalVideos}`);
      doc.text(`Video Replies Posted (In Range): ${totalReplies}`);
      doc.text(`Total Video Views (In Range): ${videoAgg._sum.viewCount || 0}`);
      doc.text(`Total Video Likes (In Range): ${videoAgg._sum.likeCount || 0}`);
      doc.text(`Total Video Shares (In Range): ${videoAgg._sum.shareCount || 0}`);
      doc.text(`Chat Messages Sent (In Range): ${chatMessages}`);
      doc.text(`Open Moderation Reports (In Range): ${openReports}`);
    }
    doc.end();
    return;
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== 3.12 NOTIFICATIONS MANAGEMENT ====================
router.get('/notifications/audience', requireAdmin, async (req: Request, res: Response) => {
  try {
    noStore(res);
    const type = String(req.query.type || 'ALL').toUpperCase();
    const q = String(req.query.q || '').trim().toLowerCase();

    const where: any = {};
    if (type === 'WARNED') where.warningCount = { gt: 0 };
    else if (type === 'CREATORS') where.videos = { some: { status: { not: 'removed' } } };
    else if (type === 'ALL' || type === 'SELECTED') {
      where.status = 'active';
    }

    if (q) {
      where.OR = [
        { username: { contains: q, mode: 'insensitive' } },
        { fullName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
      ];
    }

    const users = await prisma.user.findMany({
      where,
      orderBy: [{ warningCount: 'desc' }, { createdAt: 'desc' }],
      take: 100,
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        status: true,
        warningCount: true,
        expoPushToken: true,
        profile: { select: { avatarUrl: true } },
        _count: { select: { videos: true } },
      },
    });

    return res.json({
      success: true,
      users: users.map((u) => ({
        id: u.id,
        username: u.username,
        fullName: u.fullName,
        email: u.email,
        status: u.status,
        warningCount: u.warningCount,
        videoCount: u._count.videos,
        hasPushToken: Boolean(u.expoPushToken),
        avatarUrl: u.profile?.avatarUrl || null,
      })),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/notifications', requireAdmin, async (req: Request, res: Response) => {
  try {
    noStore(res);
    const fromRaw = req.query.from ? String(req.query.from).trim() : undefined;
    const toRaw = req.query.to ? String(req.query.to).trim() : undefined;
    const range = String(req.query.range || 'all');
    const win = resolveDateWindow(range, fromRaw, toRaw);
    const createdFilter = buildDateClause(win);

    const [campaigns, totalAllUsers, totalCreators, totalWarned, totalPushDevices] = await Promise.all([
      prisma.adminNotificationCampaign.findMany({
        where: createdFilter ? { createdAt: createdFilter } : undefined,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.user.count({ where: { status: 'active' } }),
      prisma.user.count({ where: { videos: { some: { status: { not: 'removed' } } } } }),
      prisma.user.count({ where: { warningCount: { gt: 0 } } }),
      prisma.user.count({ where: { expoPushToken: { not: null } } }),
    ]);

    return res.json({
      success: true,
      campaigns,
      stats: { totalAllUsers, totalCreators, totalWarned, totalPushDevices },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/notifications', requireAdmin, async (req: Request, res: Response) => {
  try {
    const {
      title,
      message,
      audienceType = 'ALL',
      notificationType = 'Announcement',
      targetUserIds = [],
    } = req.body || {};
    if (!title || !message) {
      return res.status(400).json({ success: false, message: 'title and message are required' });
    }

    const aud = String(audienceType).toUpperCase();
    let targets: Array<{ id: string; expoPushToken: string | null }> = [];

    if (aud === 'SELECTED') {
      const cleanIds = Array.isArray(targetUserIds)
        ? Array.from(new Set(targetUserIds.map((v: any) => String(v).trim()).filter(Boolean)))
        : [];
      if (cleanIds.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Please select at least one user for Selected Users audience.',
        });
      }
      targets = await prisma.user.findMany({
        where: { id: { in: cleanIds } },
        select: { id: true, expoPushToken: true },
      });
    } else {
      let userWhere: any = { status: 'active' };
      if (aud === 'WARNED') userWhere = { warningCount: { gt: 0 } };
      else if (aud === 'CREATORS') userWhere = { videos: { some: { status: { not: 'removed' } } } };

      targets = await prisma.user.findMany({
        where: userWhere,
        select: { id: true, expoPushToken: true },
        take: 1000,
      });
    }

    const dbType =
      notificationType === 'Warning'
        ? 'warning'
        : notificationType === 'Feature Update'
          ? 'feature_update'
          : 'admin_announcement';

    if (targets.length > 0) {
      await prisma.notification.createMany({
        data: targets.map((t) => ({
          userId: t.id,
          type: dbType,
          title: String(title).trim(),
          body: String(message).trim(),
        })),
      });

      // Emit real-time Socket.IO notification with sound hint
      const io = req.app.locals.io;
      if (io) {
        for (const t of targets) {
          io.to(`user:${t.id}`).emit('notification:new', {
            type: dbType,
            title: String(title).trim(),
            body: String(message).trim(),
            playSound: true,
            createdAt: new Date().toISOString(),
          });
        }
      }

      // Best-effort Expo Push API delivery with default device notification sound & Android channel
      const pushTokens = targets
        .map((t) => t.expoPushToken)
        .filter((tok): tok is string => Boolean(tok && tok.startsWith('ExponentPushToken')));
      if (pushTokens.length > 0) {
        void sendExpoPushToTokens(pushTokens, {
          title: String(title).trim(),
          body: String(message).trim(),
          data: { type: dbType },
        });
      }
    }

    const campaign = await prisma.adminNotificationCampaign.create({
      data: {
        title: String(title).trim(),
        message: String(message).trim(),
        audienceType: aud,
        notificationType: String(notificationType),
        status: 'SENT',
        sentAt: new Date(),
        recipientCount: targets.length,
      },
    });

    await logAdminAction(
      req,
      'NOTIFICATION_SENT',
      'AdminNotificationCampaign',
      campaign.id,
      `type=${dbType}, aud=${aud}, recipients=${targets.length}`
    );
    return res.status(201).json({ success: true, campaign, recipientCount: targets.length });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/notifications/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.adminNotificationCampaign.delete({ where: { id } });
    await logAdminAction(req, 'NOTIFICATION_DELETED', 'AdminNotificationCampaign', id);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/notifications', requireAdmin, async (req: Request, res: Response) => {
  try {
    const result = await prisma.adminNotificationCampaign.deleteMany({});
    await logAdminAction(req, 'NOTIFICATIONS_CLEARED', 'AdminNotificationCampaign', 'all', `deleted=${result.count}`);
    return res.json({ success: true, deletedCount: result.count });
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
    const { sectionKey, title, subtitle, bodyText, ctaLabel, ctaUrl, imageUrl, isActive } = req.body;
    if (!sectionKey || !title || bodyText === undefined) {
      return res.status(400).json({ success: false, message: 'sectionKey, title, and bodyText are required' });
    }
    const updateData: Record<string, any> = {
      title: String(title),
      bodyText: String(bodyText),
    };
    if (subtitle !== undefined) updateData.subtitle = subtitle ? String(subtitle) : null;
    if (ctaLabel !== undefined) updateData.ctaLabel = ctaLabel ? String(ctaLabel) : null;
    if (ctaUrl !== undefined) updateData.ctaUrl = ctaUrl ? String(ctaUrl) : null;
    if (imageUrl !== undefined) updateData.imageUrl = imageUrl ? String(imageUrl) : null;
    if (typeof isActive === 'boolean') updateData.isActive = isActive;

    const saved = await prisma.websiteSection.upsert({
      where: { sectionKey: String(sectionKey) },
      update: updateData,
      create: {
        sectionKey: String(sectionKey),
        title: String(title),
        subtitle: subtitle ? String(subtitle) : null,
        bodyText: String(bodyText),
        ctaLabel: ctaLabel ? String(ctaLabel) : null,
        ctaUrl: ctaUrl ? String(ctaUrl) : null,
        imageUrl: imageUrl ? String(imageUrl) : null,
        isActive: typeof isActive === 'boolean' ? isActive : true,
      },
    });
    await logAdminAction(req, 'WEBSITE_SECTION_UPDATED', 'WebsiteSection', saved.id, saved.sectionKey);
    return res.json({ success: true, section: saved });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/website/hero-video', requireAdmin, upload.single('video'), async (req: Request, res: Response) => {
  try {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ success: false, message: 'No video file uploaded' });
    }
    const mime = (file.mimetype || '').toLowerCase();
    const isVideo = mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.originalname || '');
    if (!isVideo) {
      return res.status(400).json({ success: false, message: 'Only video files (.mp4, .webm, .mov) are allowed' });
    }
    if (file.size > 50 * 1024 * 1024) {
      return res.status(400).json({ success: false, message: 'Hero video must be 50 MB or smaller' });
    }

    const existing = await prisma.websiteSection.findUnique({ where: { sectionKey: 'hero' } });
    const prevUrl = existing?.imageUrl || '';

    const videoUrl = await uploadFileToStorage(file, 'website');

    // Clean up previous S3 hero video if it was uploaded under website/
    if (prevUrl && prevUrl !== videoUrl && prevUrl.includes('/website/')) {
      deleteFromS3ByUrl(prevUrl).catch((err) => {
        console.warn('Old hero video S3 cleanup failed:', err?.message || err);
      });
    }

    const saved = await prisma.websiteSection.upsert({
      where: { sectionKey: 'hero' },
      update: { imageUrl: videoUrl },
      create: {
        sectionKey: 'hero',
        title: 'Share Real Moments, Right Around You.',
        subtitle:
          'Discover nearby video moments, reply with video comments, share voice bios, and chat instantly.',
        bodyText:
          'Discover nearby video moments, reply with video comments, share voice bios, and chat instantly.',
        ctaLabel: 'Besides 2.0',
        imageUrl: videoUrl,
        isActive: true,
      },
    });

    await logAdminAction(req, 'WEBSITE_HERO_VIDEO_UPDATED', 'WebsiteSection', saved.id, videoUrl);
    return res.json({ success: true, videoUrl, section: saved });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.patch('/website/enquiries/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const { status, adminNote } = req.body || {};
    const allowedStatuses = ['open', 'in_progress', 'resolved'];
    const updateData: Record<string, any> = {};
    if (status !== undefined) {
      if (!allowedStatuses.includes(String(status))) {
        return res.status(400).json({ success: false, message: 'Invalid enquiry status' });
      }
      updateData.status = String(status);
    }
    if (adminNote !== undefined) {
      updateData.adminNote = adminNote ? String(adminNote) : null;
    }
    const updated = await prisma.contactEnquiry.update({
      where: { id },
      data: updateData,
    });
    await logAdminAction(req, 'WEBSITE_ENQUIRY_UPDATED', 'ContactEnquiry', updated.id, updated.status);
    return res.json({ success: true, enquiry: updated });
  } catch (error: any) {
    return res.status(error?.code === 'P2025' ? 404 : 500).json({ success: false, message: error.message });
  }
});

router.delete('/website/enquiries/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    await prisma.contactEnquiry.delete({ where: { id } });
    await logAdminAction(req, 'WEBSITE_ENQUIRY_DELETED', 'ContactEnquiry', id, id);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(error?.code === 'P2025' ? 404 : 500).json({ success: false, message: error.message });
  }
});

// ==================== 3.11 MUSIC TRACK MODERATION (AUDIUS-ONLY CONTROL CENTER) ====================
const ADMIN_AUDIUS_APP_NAME = process.env.AUDIUS_APP_NAME || 'BesidesApp';

async function adminGetAudiusHost(): Promise<string> {
  try {
    const resp = await fetch(process.env.AUDIUS_DISCOVERY_API || 'https://api.audius.co');
    if (resp.ok) {
      const json: any = await resp.json();
      if (Array.isArray(json?.data) && json.data.length > 0) {
        return String(json.data[0]).replace(/\/$/, '');
      }
    }
  } catch {}
  return 'https://discoveryprovider.audius.co';
}

router.get('/music', requireAdmin, async (_req: Request, res: Response) => {
  try {
    noStore(res);
    const [cfg, tracks, usageGroups] = await Promise.all([
      getCachedAppConfig(),
      prisma.musicTrack.findMany({
        orderBy: [{ isFeatured: 'desc' }, { isActive: 'desc' }, { createdAt: 'desc' }],
        take: 150,
      }),
      prisma.video.groupBy({
        by: ['musicTrackId'],
        where: { musicTrackId: { not: null }, status: { not: 'removed' } },
        _count: { id: true },
      }),
    ]);

    const usageMap = new Map<string, number>();
    for (const g of usageGroups) {
      if (g.musicTrackId) usageMap.set(g.musicTrackId, g._count.id);
    }

    const enriched = tracks.map((t) => ({
      ...t,
      source: t.id.startsWith('audius_') ? 'audius' : 'local',
      reelsUsingCount: usageMap.get(t.id) || 0,
    }));

    return res.json({
      success: true,
      audiusEnabled: cfg.platform.audiusEnabled !== false,
      stats: {
        totalTracked: enriched.length,
        featuredCount: enriched.filter((t) => t.isFeatured && t.isActive).length,
        blockedCount: enriched.filter((t) => !t.isActive).length,
        totalReelsUsingMusic: enriched.reduce((s, t) => s + t.reelsUsingCount, 0),
      },
      tracks: enriched,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/music/audius-search', requireAdmin, async (req: Request, res: Response) => {
  try {
    noStore(res);
    const q = String(req.query.q || '').trim();
    const host = await adminGetAudiusHost();
    const url = q
      ? `${host}/v1/tracks/search?query=${encodeURIComponent(q)}&limit=20&app_name=${ADMIN_AUDIUS_APP_NAME}`
      : `${host}/v1/tracks/trending?limit=20&app_name=${ADMIN_AUDIUS_APP_NAME}`;

    const resp = await fetch(url);
    if (!resp.ok) {
      return res.status(502).json({ success: false, message: 'Audius API temporarily unavailable' });
    }
    const json: any = await resp.json();
    const rawList: any[] = Array.isArray(json?.data) ? json.data : [];
    const baseUrl = (process.env.BASE_URL || 'https://besides.co.in').replace(/\/$/, '');

    const dbRows = await prisma.musicTrack.findMany({
      where: { id: { in: rawList.map((t) => `audius_${t?.id}`).filter(Boolean) } },
      select: { id: true, isActive: true, isFeatured: true },
    });
    const dbMap = new Map(dbRows.map((d) => [d.id, d]));

    const tracks = rawList
      .filter((t) => t?.id && t?.is_streamable !== false)
      .map((t) => {
        const id = `audius_${t.id}`;
        const existing = dbMap.get(id);
        return {
          id,
          title: String(t.title || 'Untitled Track'),
          artist: String(t?.user?.name || t?.user?.handle || 'Unknown Artist'),
          duration: Number(t.duration || 30),
          genre: String(t.genre || 'Music'),
          playCount: Number(t.play_count || 0),
          coverUrl: t?.artwork?.['150x150'] || t?.artwork?.['480x480'] || null,
          audioUrl: `${baseUrl}/api/music/stream/${encodeURIComponent(id)}`,
          isActive: existing ? existing.isActive : true,
          isFeatured: existing ? existing.isFeatured : false,
          inLibrary: Boolean(existing),
        };
      });

    return res.json({ success: true, tracks });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/music/audius-action', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id, title, artist, duration, coverUrl, audioUrl, isActive = true, isFeatured = false } = req.body || {};
    if (!id || !title) {
      return res.status(400).json({ success: false, message: 'id and title are required' });
    }
    const cleanId = String(id).slice(0, 120);
    const baseUrl = (process.env.BASE_URL || 'https://besides.co.in').replace(/\/$/, '');
    const resolvedAudio =
      audioUrl && String(audioUrl).startsWith('http')
        ? String(audioUrl)
        : `${baseUrl}/api/music/stream/${encodeURIComponent(cleanId)}`;

    const saved = await prisma.musicTrack.upsert({
      where: { id: cleanId },
      update: {
        title: String(title).slice(0, 200),
        artist: String(artist || 'Unknown Artist').slice(0, 200),
        duration: Number(duration) > 0 ? Number(duration) : 30,
        coverUrl: coverUrl ? String(coverUrl) : null,
        audioUrl: resolvedAudio,
        isActive: Boolean(isActive),
        isFeatured: Boolean(isFeatured),
      },
      create: {
        id: cleanId,
        title: String(title).slice(0, 200),
        artist: String(artist || 'Unknown Artist').slice(0, 200),
        duration: Number(duration) > 0 ? Number(duration) : 30,
        coverUrl: coverUrl ? String(coverUrl) : null,
        audioUrl: resolvedAudio,
        isActive: Boolean(isActive),
        isFeatured: Boolean(isFeatured),
      },
    });
    await logAdminAction(
      req,
      'MUSIC_AUDIUS_ACTION',
      'MusicTrack',
      saved.id,
      `active=${saved.isActive}, featured=${saved.isFeatured}`
    );
    return res.json({ success: true, track: saved });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.patch('/music/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { isActive, isFeatured } = req.body || {};
    const updated = await prisma.musicTrack.update({
      where: { id },
      data: {
        ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
        ...(isFeatured !== undefined ? { isFeatured: Boolean(isFeatured) } : {}),
      },
    });
    await logAdminAction(
      req,
      'MUSIC_TRACK_UPDATED',
      'MusicTrack',
      id,
      `isActive=${updated.isActive}, isFeatured=${updated.isFeatured}`
    );
    return res.json({ success: true, track: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/music/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.musicTrack.delete({ where: { id } });
    await logAdminAction(req, 'MUSIC_TRACK_DELETED', 'MusicTrack', id);
    return res.json({ success: true });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
