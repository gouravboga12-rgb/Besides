import { Router, Request, Response } from 'express';
import prisma from '../prisma';
import {
  authenticateToken,
  AuthenticatedRequest,
  optionalAuthenticateToken,
} from '../middleware/auth';
import { upload } from '../utils/upload';
import { uploadFileToStorage, deleteFromS3ByUrl } from '../utils/s3';
import { normalizeUsername, validateUsername } from '../utils/username';
import { generateTokens } from './auth.routes';
import {
  blockUserAndCleanupFollows,
  canViewerAccessPrivateAccount,
  createSlideRateLimiter,
  followOrRequestUser,
  getBatchRelationshipMap,
  getBlockedUserIds,
  getRelationshipStatus,
  removeFollower,
  resolveUserByIdentifier,
  unfollowOrCancelRequest,
} from '../services/follow.service';

const router = Router();
const followLimiter = createSlideRateLimiter(40, 60_000);

// Free TTS audio stream for native mobile Profile Voice Greeting (no API key required)
router.get('/tts', async (req: Request, res: Response) => {
  try {
    const text = String(req.query.text || '').trim().slice(0, 180);
    if (!text) return res.status(400).send('Missing text');
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=${encodeURIComponent(text)}`;
    const upstream = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Referer: 'https://translate.google.com/',
      },
    });
    if (!upstream.ok) {
      return res.status(502).send('TTS unavailable');
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(buf);
  } catch {
    return res.status(500).send('TTS error');
  }
});

// Update authenticated user's public/private privacy setting
router.patch('/me/privacy', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const accountType = req.body?.accountType === 'private' ? 'private' : 'public';

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { accountType },
      select: {
        id: true,
        accountType: true,
        followerCount: true,
        followingCount: true,
      },
    });

    // Note: switching public -> private preserves existing followers and enforces requests only for new ones.
    return res.json({
      success: true,
      accountType: updated.accountType,
      followerCount: updated.followerCount,
      followingCount: updated.followingCount,
      message:
        updated.accountType === 'private'
          ? 'Your account is now Private. New followers require approval.'
          : 'Your account is now Public.',
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update privacy setting' });
  }
});

// Search users globally by @username or fullName (with relationship status)
router.get(
  '/search',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const currentUserId = req.userId!;
      const rawQ = String(req.query.q || '').trim();
      const cleanHandle = normalizeUsername(rawQ);
      const limit = Math.min(30, Math.max(1, parseInt((req.query.limit as string) || '25', 10)));

      const blockedIds = Array.from(await getBlockedUserIds(currentUserId));

      const users = await prisma.user.findMany({
        where: {
          id: { notIn: [currentUserId, ...blockedIds] },
          status: 'active',
          ...(rawQ
            ? {
                OR: [
                  ...(cleanHandle ? [{ username: { contains: cleanHandle } }] : []),
                  { fullName: { contains: rawQ } },
                ],
              }
            : {}),
        },
        take: limit,
        orderBy: { followerCount: 'desc' },
        select: {
          id: true,
          username: true,
          fullName: true,
          isVerified: true,
          accountType: true,
          followerCount: true,
          followingCount: true,
          profile: { select: { avatarUrl: true, bio: true } },
        },
      });

      const relMap = await getBatchRelationshipMap(
        currentUserId,
        users.map((u) => u.id)
      );

      return res.json({
        success: true,
        users: users.map((u) => {
          const rel = relMap.get(u.id);
          return {
            id: u.id,
            username: u.username,
            fullName: u.fullName,
            isVerified: u.isVerified,
            accountType: u.accountType,
            followerCount: u.followerCount,
            followingCount: u.followingCount,
            avatarUrl: u.profile?.avatarUrl || null,
            bio: u.profile?.bio || '',
            relationshipStatus: rel?.status || 'NOT_FOLLOWING',
            requestId: rel?.requestId || null,
            isFollowing: Boolean(rel?.isFollowing),
          };
        }),
      });
    } catch {
      return res.status(500).json({ success: false, message: 'Failed to search users' });
    }
  }
);

// Update profile details (including Unique User ID @username & Location coordinates/address)
router.put(
  '/profile',
  authenticateToken,
  upload.single('avatar'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const { fullName, bio, themePreference, username, accountType, location } = req.body;
      let avatarUrl = req.body.avatarUrl;

      let previousAvatarUrl: string | null = null;
      if (req.file) {
        const currentProfile = await prisma.userProfile
          .findUnique({ where: { userId }, select: { avatarUrl: true } })
          .catch(() => null);
        previousAvatarUrl = currentProfile?.avatarUrl || null;
        avatarUrl = await uploadFileToStorage(req.file, 'avatars');
      }

      const userUpdates: { fullName?: string; username?: string; accountType?: string } = {};
      if (fullName && String(fullName).trim().length >= 2) {
        userUpdates.fullName = String(fullName).trim();
      }
      if (accountType === 'public' || accountType === 'private') {
        userUpdates.accountType = accountType;
      }

      if (username !== undefined) {
        const check = validateUsername(String(username));
        if (!check.valid) {
          return res.status(400).json({ success: false, message: check.reason });
        }
        const taken = await prisma.user.findFirst({
          where: { username: check.username, id: { not: userId } },
          select: { id: true },
        });
        if (taken) {
          return res.status(409).json({ success: false, message: 'This User ID is already taken' });
        }
        userUpdates.username = check.username;
      }

      if (Object.keys(userUpdates).length > 0) {
        await prisma.user.update({
          where: { id: userId },
          data: userUpdates,
        });
      }

      const updatedProfile = await prisma.userProfile.upsert({
        where: { userId },
        update: {
          bio: bio !== undefined ? bio : undefined,
          avatarUrl: avatarUrl !== undefined ? avatarUrl : undefined,
          themePreference: themePreference !== undefined ? themePreference : undefined,
        },
        create: {
          userId,
          bio: bio || '',
          avatarUrl: avatarUrl || '',
          themePreference: themePreference || 'dark',
        },
      });

      if (previousAvatarUrl && avatarUrl && previousAvatarUrl !== avatarUrl) {
        deleteFromS3ByUrl(previousAvatarUrl).catch(() => {});
      }

      if (location && typeof location === 'object') {
        const lat = Number(location.latitude);
        const lng = Number(location.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
          await prisma.userLocation.upsert({
            where: { userId },
            update: {
              latitude: lat,
              longitude: lng,
              address: location.address ? String(location.address).trim().slice(0, 250) : null,
              city: location.city ? String(location.city).trim().slice(0, 120) : null,
              state: location.state ? String(location.state).trim().slice(0, 120) : null,
              country: location.country ? String(location.country).trim().slice(0, 120) : null,
            },
            create: {
              userId,
              latitude: lat,
              longitude: lng,
              address: location.address ? String(location.address).trim().slice(0, 250) : null,
              city: location.city ? String(location.city).trim().slice(0, 120) : null,
              state: location.state ? String(location.state).trim().slice(0, 120) : null,
              country: location.country ? String(location.country).trim().slice(0, 120) : null,
            },
          });
        }
      }

      const refreshedUser = await prisma.user.findUnique({
        where: { id: userId },
        include: { profile: true, voiceBio: true, userLocation: true },
      });

      const newTokens = refreshedUser
        ? generateTokens(refreshedUser.id, refreshedUser.username, refreshedUser.email)
        : null;

      return res.json({
        success: true,
        message: 'Profile updated successfully',
        profile: updatedProfile,
        ...(refreshedUser
          ? {
              user: {
                id: refreshedUser.id,
                fullName: refreshedUser.fullName,
                username: refreshedUser.username,
                email: refreshedUser.email,
                accountType: refreshedUser.accountType,
                followerCount: refreshedUser.followerCount,
                followingCount: refreshedUser.followingCount,
                profile: refreshedUser.profile,
                voiceBio: refreshedUser.voiceBio,
                userLocation: refreshedUser.userLocation,
              },
            }
          : {}),
        ...(newTokens ? { tokens: newTokens } : {}),
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        return res.status(409).json({ success: false, message: 'This User ID is already taken' });
      }
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
);

// Update "Your Note" & Live Location Visibility
router.put('/note', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { note, locationLive } = req.body || {};

    const updatedProfile = await prisma.userProfile.upsert({
      where: { userId },
      update: {
        statusNote: note !== undefined ? String(note) : undefined,
        locationVisibility: locationLive !== undefined ? Boolean(locationLive) : undefined,
      },
      create: {
        userId,
        statusNote: note ? String(note) : '',
        locationVisibility: Boolean(locationLive),
      },
    });

    return res.json({
      success: true,
      statusNote: updatedProfile.statusNote,
      locationVisibility: updatedProfile.locationVisibility,
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update note' });
  }
});

// Upload or replace Voice Bio (Strict max 30s)
router.post(
  '/voice-bio',
  authenticateToken,
  upload.single('audio'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const duration = parseFloat(req.body.duration || '0');

      if (duration > 30.5) {
        return res.status(400).json({ success: false, message: 'Voice Bio duration cannot exceed 30 seconds' });
      }

      let audioUrl = req.body.audioUrl;
      if (req.file) {
        audioUrl = await uploadFileToStorage(req.file, 'voice');
      }

      if (!audioUrl) {
        return res.status(400).json({ success: false, message: 'Audio file or audio URL is required' });
      }

      const existingVoiceBio = await prisma.voiceBio
        .findUnique({ where: { userId }, select: { audioUrl: true } })
        .catch(() => null);
      const voiceBio = await prisma.voiceBio.upsert({
        where: { userId },
        update: {
          audioUrl,
          duration: duration || 7.0,
          waveform: req.body.waveform || JSON.stringify([0.2, 0.5, 0.8, 0.6, 0.9, 0.4, 0.7, 0.3]),
        },
        create: {
          userId,
          audioUrl,
          duration: duration || 7.0,
          waveform: req.body.waveform || JSON.stringify([0.2, 0.5, 0.8, 0.6, 0.9, 0.4, 0.7, 0.3]),
        },
      });

      if (existingVoiceBio?.audioUrl && existingVoiceBio.audioUrl !== audioUrl) {
        deleteFromS3ByUrl(existingVoiceBio.audioUrl).catch(() => {});
      }

      return res.json({
        success: true,
        message: 'Voice Bio saved successfully',
        voiceBio,
      });
    } catch {
      return res.status(500).json({ success: false, message: 'Failed to upload voice bio' });
    }
  }
);

router.delete('/voice-bio', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const existing = await prisma.voiceBio
      .findUnique({ where: { userId: req.userId! }, select: { audioUrl: true } })
      .catch(() => null);
    await prisma.voiceBio.deleteMany({ where: { userId: req.userId! } });
    if (existing?.audioUrl) {
      deleteFromS3ByUrl(existing.audioUrl).catch(() => {});
    }
    return res.json({ success: true, message: 'Voice Bio deleted' });
  } catch {
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Remove a follower from the current user's Audience list
router.delete(
  '/me/followers/:followerId',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await removeFollower(
        req.userId!,
        req.params.followerId,
        req.app.locals.io
      );
      return res.json(result);
    } catch (error: any) {
      return res
        .status(error?.statusCode || 500)
        .json({ success: false, message: error?.message || 'Failed to remove follower' });
    }
  }
);

// Get user profile by username or id (with server relationship state & privacy awareness)
router.get(
  '/:identifier',
  optionalAuthenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { identifier } = req.params;
      const cleanHandle = normalizeUsername(identifier);
      const currentUserId = req.userId;

      const user = await prisma.user.findFirst({
        where: {
          OR: [{ id: identifier }, ...(cleanHandle ? [{ username: cleanHandle }] : [])],
        },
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

      const rel = await getRelationshipStatus(currentUserId, user.id);
      if (rel.status === 'BLOCKED') {
        return res.status(403).json({ success: false, message: 'Profile unavailable' });
      }

      const isSelf = currentUserId === user.id;
      const canViewPrivateContent =
        user.accountType !== 'private' || isSelf || rel.isFollowing;

      return res.json({
        success: true,
        user: {
          id: user.id,
          fullName: user.fullName,
          username: user.username,
          ...(isSelf ? { email: user.email } : {}),
          accountType: user.accountType,
          isVerified: user.isVerified,
          profile: user.profile,
          voiceBio: user.voiceBio,
          userLocation: isSelf
            ? user.userLocation
            : user.userLocation && user.profile?.locationVisibility
              ? { city: user.userLocation.city, country: user.userLocation.country }
              : null,
          stats: {
            videos: user._count.videos,
            audience: user.followerCount ?? user._count.followers,
            interests: user.followingCount ?? user._count.following,
          },
          isFollowing: rel.isFollowing,
          relationshipStatus: rel.status,
          requestId: rel.requestId,
          canMessage: rel.canMessage,
          canViewPrivateContent,
          isSelf,
        },
      });
    } catch {
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
);

// Follow user (public -> immediate; private -> pending follow request)
router.post('/:id/follow', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actorId = req.userId!;
    if (!followLimiter(`follow:${actorId}`)) {
      return res.status(429).json({ success: false, message: 'Too many follow requests. Slow down.' });
    }
    const result = await followOrRequestUser(actorId, req.params.id, req.app.locals.io);
    return res.json({ success: true, ...result });
  } catch (error: any) {
    return res
      .status(error?.statusCode || 500)
      .json({ success: false, message: error?.message || 'Failed to follow user' });
  }
});

// Unfollow user or cancel pending follow request
router.delete('/:id/follow', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const actorId = req.userId!;
    if (!followLimiter(`unfollow:${actorId}`)) {
      return res.status(429).json({ success: false, message: 'Too many requests. Slow down.' });
    }
    const result = await unfollowOrCancelRequest(actorId, req.params.id, req.app.locals.io);
    return res.json({ success: true, ...result });
  } catch (error: any) {
    return res
      .status(error?.statusCode || 500)
      .json({ success: false, message: error?.message || 'Failed to unfollow user' });
  }
});

// Current relationship status between viewer and target user
router.get('/:id/follow-status', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const target = await resolveUserByIdentifier(req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    const rel = await getRelationshipStatus(req.userId!, target.id);
    return res.json({
      success: true,
      targetUserId: target.id,
      accountType: target.accountType,
      followerCount: target.followerCount,
      followingCount: target.followingCount,
      relationshipStatus: rel.status,
      requestId: rel.requestId,
      isFollowing: rel.isFollowing,
      isFollower: rel.isFollower,
      canMessage: rel.canMessage,
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to inspect follow status' });
  }
});

// Paginated & searchable Followers (Audience) list
router.get(
  '/:id/followers',
  optionalAuthenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const target = await resolveUserByIdentifier(req.params.id);
      if (!target) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      const viewerId = req.userId || null;
      const canAccess = await canViewerAccessPrivateAccount(viewerId, target.id, target.accountType);
      if (!canAccess) {
        return res.json({
          success: true,
          isPrivateLocked: true,
          followers: [],
          total: target.followerCount,
          hasMore: false,
        });
      }

      const q = String(req.query.q || '').trim().toLowerCase().replace(/^@+/, '');
      const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
      const limit = Math.min(30, Math.max(1, parseInt((req.query.limit as string) || '20', 10)));
      const skip = (page - 1) * limit;

      const blockedSet = await getBlockedUserIds(viewerId);
      const whereClause: any = {
        followingId: target.id,
        ...(blockedSet.size > 0 ? { followerId: { notIn: Array.from(blockedSet) } } : {}),
        ...(q
          ? {
              follower: {
                OR: [{ username: { contains: q } }, { fullName: { contains: q } }],
              },
            }
          : {}),
      };

      const [rows, total] = await Promise.all([
        prisma.follow.findMany({
          where: whereClause,
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip,
          include: {
            follower: {
              select: {
                id: true,
                username: true,
                fullName: true,
                isVerified: true,
                accountType: true,
                followerCount: true,
                followingCount: true,
                profile: { select: { avatarUrl: true, bio: true } },
                chatSettings: { select: { allowMessageRequests: true } },
              },
            },
          },
        }),
        prisma.follow.count({ where: whereClause }),
      ]);

      const relMap = await getBatchRelationshipMap(
        viewerId,
        rows.map((r) => r.follower.id)
      );

      return res.json({
        success: true,
        isPrivateLocked: false,
        page,
        limit,
        total,
        hasMore: skip + rows.length < total,
        followers: rows.map((r) => {
          const u = r.follower;
          const rel = relMap.get(u.id);
          const allowMsg =
            rel?.status !== 'BLOCKED' &&
            Boolean(viewerId && viewerId !== u.id) &&
            (Boolean(rel?.isFollowing || rel?.isFollower) ||
              u.chatSettings?.allowMessageRequests !== false);
          return {
            id: u.id,
            username: u.username,
            fullName: u.fullName,
            isVerified: u.isVerified,
            accountType: u.accountType,
            avatarUrl: u.profile?.avatarUrl || null,
            bio: u.profile?.bio || '',
            relationshipStatus: rel?.status || 'NOT_FOLLOWING',
            requestId: rel?.requestId || null,
            isFollowing: Boolean(rel?.isFollowing),
            canMessage: allowMsg,
          };
        }),
      });
    } catch {
      return res.status(500).json({ success: false, message: 'Failed to fetch followers' });
    }
  }
);

// Paginated & searchable Following (Interests) list
router.get(
  '/:id/following',
  optionalAuthenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const target = await resolveUserByIdentifier(req.params.id);
      if (!target) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      const viewerId = req.userId || null;
      const canAccess = await canViewerAccessPrivateAccount(viewerId, target.id, target.accountType);
      if (!canAccess) {
        return res.json({
          success: true,
          isPrivateLocked: true,
          following: [],
          total: target.followingCount,
          hasMore: false,
        });
      }

      const q = String(req.query.q || '').trim().toLowerCase().replace(/^@+/, '');
      const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
      const limit = Math.min(30, Math.max(1, parseInt((req.query.limit as string) || '20', 10)));
      const skip = (page - 1) * limit;

      const blockedSet = await getBlockedUserIds(viewerId);
      const whereClause: any = {
        followerId: target.id,
        ...(blockedSet.size > 0 ? { followingId: { notIn: Array.from(blockedSet) } } : {}),
        ...(q
          ? {
              following: {
                OR: [{ username: { contains: q } }, { fullName: { contains: q } }],
              },
            }
          : {}),
      };

      const [rows, total] = await Promise.all([
        prisma.follow.findMany({
          where: whereClause,
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip,
          include: {
            following: {
              select: {
                id: true,
                username: true,
                fullName: true,
                isVerified: true,
                accountType: true,
                followerCount: true,
                followingCount: true,
                profile: { select: { avatarUrl: true, bio: true } },
                chatSettings: { select: { allowMessageRequests: true } },
              },
            },
          },
        }),
        prisma.follow.count({ where: whereClause }),
      ]);

      const relMap = await getBatchRelationshipMap(
        viewerId,
        rows.map((r) => r.following.id)
      );

      return res.json({
        success: true,
        isPrivateLocked: false,
        page,
        limit,
        total,
        hasMore: skip + rows.length < total,
        following: rows.map((r) => {
          const u = r.following;
          const rel = relMap.get(u.id);
          return {
            id: u.id,
            username: u.username,
            fullName: u.fullName,
            isVerified: u.isVerified,
            accountType: u.accountType,
            avatarUrl: u.profile?.avatarUrl || null,
            bio: u.profile?.bio || '',
            relationshipStatus: rel?.status || 'NOT_FOLLOWING',
            requestId: rel?.requestId || null,
            isFollowing: Boolean(rel?.isFollowing),
          };
        }),
      });
    } catch {
      return res.status(500).json({ success: false, message: 'Failed to fetch following list' });
    }
  }
);

// Get user videos / moments (enforces private account access gate + per-account isolation)
router.get(
  '/:id/videos',
  optionalAuthenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const targetUser = await resolveUserByIdentifier(req.params.id);
      if (!targetUser) {
        return res.json({ success: true, videos: [] });
      }

      const viewerId = req.userId || null;
      const blockedSet = await getBlockedUserIds(viewerId);
      if (blockedSet.has(targetUser.id)) {
        return res.json({ success: true, isBlocked: true, videos: [] });
      }
      const canView = await canViewerAccessPrivateAccount(
        viewerId,
        targetUser.id,
        targetUser.accountType
      );
      if (!canView) {
        return res.json({ success: true, isPrivateLocked: true, videos: [] });
      }

      const videos = await prisma.video.findMany({
        where: { userId: targetUser.id, status: 'published' },
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              username: true,
              fullName: true,
              profile: { select: { avatarUrl: true } },
            },
          },
          _count: {
            select: { likes: true, comments: true },
          },
        },
      });

      return res.json({ success: true, isPrivateLocked: false, videos });
    } catch {
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
);

// Get videos liked by target user (enforces private account gate)
router.get(
  '/:id/liked',
  optionalAuthenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const targetUser = await resolveUserByIdentifier(req.params.id);
      if (!targetUser) {
        return res.json({ success: true, videos: [] });
      }

      const viewerId = req.userId || null;
      const blockedSet = await getBlockedUserIds(viewerId);
      if (blockedSet.has(targetUser.id)) {
        return res.json({ success: true, isBlocked: true, videos: [] });
      }
      const canView = await canViewerAccessPrivateAccount(
        viewerId,
        targetUser.id,
        targetUser.accountType
      );
      if (!canView) {
        return res.json({ success: true, isPrivateLocked: true, videos: [] });
      }

      const likes = await prisma.videoLike.findMany({
        where: { userId: targetUser.id },
        orderBy: { createdAt: 'desc' },
        take: 40,
        include: {
          video: {
            include: {
              user: {
                select: {
                  id: true,
                  username: true,
                  fullName: true,
                  accountType: true,
                  profile: { select: { avatarUrl: true } },
                },
              },
            },
          },
        },
      });

      const visible: any[] = [];
      for (const l of likes) {
        if (!l.video || l.video.status !== 'published') continue;
        if (blockedSet.has(l.video.userId)) continue;
        if (
          l.video.user?.accountType === 'private' &&
          !(await canViewerAccessPrivateAccount(viewerId, l.video.userId, 'private'))
        ) {
          continue;
        }
        visible.push(l.video);
      }

      return res.json({ success: true, videos: visible });
    } catch {
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
);

// Get video replies posted by target user (enforces private account gate)
router.get(
  '/:id/video-replies',
  optionalAuthenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const targetUser = await resolveUserByIdentifier(req.params.id);
      if (!targetUser) {
        return res.json({ success: true, replies: [] });
      }

      const viewerId = req.userId || null;
      const canView = await canViewerAccessPrivateAccount(
        viewerId,
        targetUser.id,
        targetUser.accountType
      );
      if (!canView) {
        return res.json({ success: true, isPrivateLocked: true, replies: [] });
      }

      const blockedSet = await getBlockedUserIds(viewerId);
      const blockedList = Array.from(blockedSet);
      if (blockedList.includes(targetUser.id)) {
        return res.json({ success: true, replies: [] });
      }

      const replies = await prisma.videoReply.findMany({
        where: {
          // Only video comments authored by this profile user
          userId: targetUser.id,
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
        include: {
          comment: {
            select: {
              id: true,
              videoId: true,
              content: true,
              video: {
                select: {
                  id: true,
                  thumbnailUrl: true,
                  videoUrl: true,
                  user: {
                    select: {
                      username: true,
                      profile: { select: { avatarUrl: true } },
                    },
                  },
                },
              },
            },
          },
          user: {
            select: {
              id: true,
              username: true,
              fullName: true,
              profile: { select: { avatarUrl: true } },
            },
          },
        },
      });

      const replyIds = replies.map((r) => r.id);
      const allReplyLikes = replyIds.length > 0
        ? await prisma.videoReplyLike.findMany({
            where: { videoReplyId: { in: replyIds } },
            select: { videoReplyId: true, userId: true },
          })
        : [];
      const likeCountMap = new Map<string, number>();
      const likedByViewer = new Set<string>();
      allReplyLikes.forEach((l) => {
        likeCountMap.set(l.videoReplyId, (likeCountMap.get(l.videoReplyId) || 0) + 1);
        if (viewerId && l.userId === viewerId) likedByViewer.add(l.videoReplyId);
      });

      return res.json({
        success: true,
        replies: replies.map((r) => ({
          id: r.id,
          videoId: r.comment.videoId,
          commentId: r.commentId,
          videoUrl: r.videoUrl,
          thumbnailUrl: r.thumbnailUrl,
          caption: r.comment.content,
          duration: r.duration,
          createdAt: r.createdAt,
          likeCount: likeCountMap.get(r.id) || 0,
          isLiked: likedByViewer.has(r.id),
          parentThumbnailUrl: r.comment.video?.thumbnailUrl || null,
          parentVideoUrl: r.comment.video?.videoUrl || null,
          parentUsername: r.comment.video?.user?.username || null,
          parentAvatarUrl: r.comment.video?.user?.profile?.avatarUrl || null,
          user: {
            id: r.user.id,
            username: r.user.username,
            fullName: r.user.fullName,
            avatarUrl: r.user.profile?.avatarUrl || null,
          },
        })),
      });
    } catch {
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
);

// Block a user (removes follow & pending request links in both directions)
router.post('/:id/block', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const blockerId = req.userId!;
    const target = await resolveUserByIdentifier(req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    await blockUserAndCleanupFollows(blockerId, target.id, req.app.locals.io);
    return res.json({ success: true, message: `@${target.username} has been blocked` });
  } catch (error: any) {
    return res
      .status(error?.statusCode || 500)
      .json({ success: false, message: error?.message || 'Failed to block user' });
  }
});

// Unblock a user
router.delete('/:id/block', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const blockerId = req.userId!;
    const target = await resolveUserByIdentifier(req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    await prisma.blockedUser.deleteMany({
      where: { blockerId, blockedId: target.id },
    });
    req.app.locals.io?.to(`user:${blockerId}`).emit('relationship:updated', {
      type: 'unblocked',
      blockerId,
      blockedId: target.id,
    });
    req.app.locals.io?.to(`user:${target.id}`).emit('relationship:updated', {
      type: 'unblocked',
      blockerId,
      blockedId: target.id,
    });
    return res.json({ success: true, message: `@${target.username} unblocked` });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to unblock user' });
  }
});

// Request / perform account deletion for current authenticated user
router.delete('/me', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    await prisma.$transaction([
      prisma.userLocation.deleteMany({ where: { userId } }),
      prisma.user.update({
        where: { id: userId },
        data: {
          status: 'blocked',
          deletionRequestedAt: new Date(),
          tokenVersion: { increment: 1 },
        },
      }),
    ]);
    return res.json({
      success: true,
      message: 'Your account has been deactivated and scheduled for deletion.',
    });
  } catch (error: any) {
    return res
      .status(500)
      .json({ success: false, message: error?.message || 'Failed to delete account' });
  }
});

// Submit Help & Support enquiry (stored in ContactEnquiry for Admin Panel)
router.post('/support', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const subject = String(req.body?.subject || '').trim();
    const message = String(req.body?.message || '').trim();
    if (!subject || !message) {
      return res.status(400).json({ success: false, message: 'Subject and message are required' });
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true, username: true, email: true },
    });
    const enquiry = await prisma.contactEnquiry.create({
      data: {
        name: user?.fullName || user?.username || 'Besides User',
        email: user?.email || 'user@besides.app',
        subject,
        message,
        status: 'open',
      },
    });
    return res.status(201).json({ success: true, enquiry });
  } catch (error: any) {
    return res
      .status(500)
      .json({ success: false, message: error?.message || 'Failed to submit support request' });
  }
});

// Get current user's saved interests / categories
router.get('/me/interests', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const rows = await prisma.userInterest.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { category: true, weight: true },
    });
    return res.json({ success: true, interests: rows.map((r) => r.category) });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Failed to load interests' });
  }
});

// Replace current user's interests / categories (synced from Settings)
router.put('/me/interests', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const raw = Array.isArray(req.body?.interests) ? req.body.interests : [];
    const clean = Array.from(
      new Set(
        raw
          .map((item: any) => String(item || '').trim())
          .filter((item: string) => item.length > 0 && item.length <= 40)
      )
    ).slice(0, 15) as string[];

    await prisma.$transaction([
      prisma.userInterest.deleteMany({ where: { userId } }),
      ...(clean.length > 0
        ? [
            prisma.userInterest.createMany({
              data: clean.map((category) => ({ userId, category, weight: 1.0 })),
              skipDuplicates: true,
            }),
          ]
        : []),
    ]);

    return res.json({ success: true, interests: clean });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Failed to update interests' });
  }
});

export default router;
