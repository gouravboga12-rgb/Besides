import { Router, Request, Response } from 'express';
import prisma from '../prisma';
import {
  authenticateToken,
  AuthenticatedRequest,
  optionalAuthenticateToken,
} from '../middleware/auth';
import { upload } from '../utils/upload';
import {
  uploadFileToStorage,
  createPresignedUploadUrl,
  deleteFromS3ByUrl,
  deleteManyFromS3,
  initMultipartUpload,
  signMultipartPart,
  completeMultipartUpload,
  abortMultipartUpload,
} from '../utils/s3';
import { getBatchRelationshipMap, getBlockedUserIds, isBlockedPair } from '../services/follow.service';
import { getCachedAppConfig } from '../services/configCache';
import { mixVideoWithMusic } from '../utils/mediaMixer';
import { enqueueVideoOptimization } from '../utils/videoOptimizer';
import { sendExpoPushToUsers } from '../utils/push';
import {
  getUserAffinityProfile,
  rankForYouFeed,
  rankVideoReplies,
} from '../services/recommendation.service';

const router = Router();

// Get Video Feed (For You & Following) — enforces private-account visibility & blocks
router.get('/feed', optionalAuthenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const feedType = (req.query.type as string) || (req.query.feedType as string) || 'for_you';
    const topic = ((req.query.topic as string) || '').trim();
    const randomize = req.query.randomize === '1' || req.query.randomize === 'true';
    const rawDemoteIds = typeof req.query.demoteIds === 'string' ? req.query.demoteIds : '';
    const demoteVideoIds = new Set(
      rawDemoteIds
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
        .slice(0, 60)
    );
    const currentUserId = req.userId || null;
    const limit = Math.min(40, Math.max(1, parseInt(req.query.limit as string) || 20));
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const skip = (page - 1) * limit;

    const [blockedIds, followingRows] = await Promise.all([
      getBlockedUserIds(currentUserId),
      currentUserId
        ? prisma.follow.findMany({
          where: { followerId: currentUserId },
          select: { followingId: true },
        })
        : Promise.resolve([]),
    ]);

    const followingSet = new Set(followingRows.map((f) => f.followingId));
    const followingIds = Array.from(followingSet);
    const blockedList = Array.from(blockedIds);

    let whereClause: any = { status: 'published', mediaType: { in: ['video', 'image'] } };

    if (blockedList.length > 0) {
      whereClause.userId = { notIn: blockedList };
    }

    if (feedType === 'following') {
      if (!currentUserId || followingIds.length === 0) {
        return res.json({ success: true, videos: [], page, hasMore: false });
      }
      const allowedIds = followingIds.filter((id) => !blockedIds.has(id));
      whereClause.userId = { in: allowedIds };
    } else {
      // Eligible candidate pool: public accounts + self + accepted private accounts
      const visibleAuthorRules: any[] = [{ accountType: 'public' }];
      if (currentUserId) {
        visibleAuthorRules.push({ id: currentUserId });
        if (followingIds.length > 0) {
          visibleAuthorRules.push({ id: { in: followingIds } });
        }
      }
      whereClause.user = { OR: visibleAuthorRules };
    }

    if (topic && topic.toLowerCase() !== 'all') {
      whereClause.OR = [
        { category: { contains: topic } },
        { caption: { contains: topic } },
        { hashtags: { some: { hashtag: { name: { contains: topic.toLowerCase() } } } } },
      ];
    }

    const candidateTake = feedType === 'for_you' ? Math.max(limit * 3, 90) : limit;
    const videos = await prisma.video.findMany({
      where: whereClause,
      take: candidateTake,
      skip: feedType === 'for_you' ? 0 : skip,
      orderBy: { createdAt: 'desc' },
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
        hashtags: {
          include: { hashtag: true },
        },
        tags: {
          include: {
            taggedUser: { select: { id: true, username: true, fullName: true } },
          },
        },
        _count: {
          select: { likes: true, comments: true },
        },
      },
    });

    const videoIds = videos.map((v) => v.id);
    const musicIds = Array.from(
      new Set(videos.map((v) => v.musicTrackId).filter((id): id is string => Boolean(id)))
    );

    const [userLikes, userSaves, musicRows, relationshipMap, appConfig, affinityProfile] = await Promise.all([
      currentUserId && videoIds.length > 0
        ? prisma.videoLike.findMany({
            where: { userId: currentUserId, videoId: { in: videoIds } },
            select: { videoId: true },
          })
        : Promise.resolve([]),
      currentUserId && videoIds.length > 0
        ? prisma.savedVideo.findMany({
            where: { userId: currentUserId, videoId: { in: videoIds } },
            select: { videoId: true },
          })
        : Promise.resolve([]),
      musicIds.length > 0
        ? prisma.musicTrack.findMany({
            where: { id: { in: musicIds } },
            select: { id: true, title: true, artist: true },
          })
        : Promise.resolve([]),
      getBatchRelationshipMap(
        currentUserId,
        videos.map((v) => v.userId)
      ),
      getCachedAppConfig(),
      feedType === 'following' ? Promise.resolve(null) : getUserAffinityProfile(currentUserId),
    ]);

    const likedVideoIds = new Set(userLikes.map((l) => l.videoId));
    const savedVideoIds = new Set(userSaves.map((s) => s.videoId));
    const followingUserIds = followingSet;
    const musicMap = new Map(musicRows.map((m) => [m.id, m]));
    const algo = appConfig.algorithm;
    const rankedRawVideos =
      feedType === 'following' || !affinityProfile || algo.forYouEnabled === false
        ? randomize && demoteVideoIds.size > 0
          ? [
              ...videos.filter((v) => !demoteVideoIds.has(v.id)),
              ...videos.filter((v) => demoteVideoIds.has(v.id)),
            ]
          : videos
        : rankForYouFeed(videos, affinityProfile, algo, followingUserIds, randomize, demoteVideoIds);
    const decayRate = 100 / Math.max(1, algo.recencyDecayHours || 48);

    const formatted = rankedRawVideos.map((v) => {
      const ageHours = Math.max(0, (Date.now() - new Date(v.createdAt).getTime()) / (1000 * 60 * 60));
      const freshnessBoost = Math.max(0, 100 - ageHours * decayRate);
      const followBoost = followingUserIds.has(v.userId) ? 25 * (algo.locationBoostWeight || 1) : 0;
      const featuredBoost = v.isFeatured ? 1000 : 0;
      const engagementScore =
        v.likeCount * algo.likeWeight +
        v.commentCount * algo.replyWeight +
        v.shareCount * algo.shareWeight +
        v.viewCount * algo.viewWeight;
      const randomJitter = randomize ? Math.random() * 25 : 0;
      const recommendationScore =
        typeof (v as any)._algoScore === 'number'
          ? (v as any)._algoScore
          : featuredBoost + followBoost + freshnessBoost + engagementScore + randomJitter;
      const rel = relationshipMap.get(v.userId);

      return {
        id: v.id,
        videoUrl: v.videoUrl,
        thumbnailUrl: v.thumbnailUrl,
        title: v.title,
        caption: v.caption,
        category: v.category,
        mediaType: v.mediaType,
        locationName: v.locationName,
        challengeId: v.challengeId,
        musicTrackId: v.musicTrackId,
        music: v.musicTrackId ? musicMap.get(v.musicTrackId) || null : null,
        audience: v.audience,
        commentsEnabled: v.commentsEnabled,
        sharingEnabled: v.sharingEnabled,
        downloadsEnabled: v.downloadsEnabled,
        remixEnabled: v.remixEnabled,
        isFeatured: v.isFeatured,
        duration: v.duration,
        viewCount: v.viewCount,
        likeCount: v.likeCount,
        commentCount: v.commentCount,
        shareCount: v.shareCount,
        createdAt: v.createdAt,
        user: v.user,
        hashtags: v.hashtags.map((h: any) => h.hashtag.name),
        taggedUsers: (v.tags || []).map((t: any) => t.taggedUser),
        isLiked: likedVideoIds.has(v.id),
        isSaved: savedVideoIds.has(v.id),
        isFollowing: rel?.isFollowing ?? followingUserIds.has(v.userId),
        relationshipStatus: rel?.status ?? (followingUserIds.has(v.userId) ? 'FOLLOWING' : 'NOT_FOLLOWING'),
        requestId: rel?.requestId ?? null,
        recommendationScore,
      };
    });

    const visibleFormatted = formatted.filter(
      (item) =>
        item.audience !== 'followers' ||
        item.user.id === currentUserId ||
        followingUserIds.has(item.user.id)
    );

    const pagedVideos =
      feedType === 'for_you' ? visibleFormatted.slice(skip, skip + limit) : visibleFormatted;

    return res.json({
      success: true,
      videos: pagedVideos,
      page,
      hasMore:
        feedType === 'for_you'
          ? visibleFormatted.length > skip + limit
          : videos.length === limit,
    });
  } catch (error: any) {
    console.error('Feed error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// List authenticated user's saved draft Reels
router.get('/drafts', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const drafts = await prisma.video.findMany({
      where: { userId, status: 'draft', mediaType: 'video' },
      orderBy: { updatedAt: 'desc' },
      take: 25,
    });
    return res.json({ success: true, drafts });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load drafts' });
  }
});

// List active challenges (auto-seeds defaults if empty)
router.get('/challenges', async (_req: Request, res: Response) => {
  try {
    let challenges = await prisma.challenge.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
    });
    if (challenges.length === 0) {
      const defaults = [
        { title: 'Besides 2026', slug: 'besides-2026', description: 'Show your best daily moment on Besides', hashtag: 'besides2026' },
        { title: 'Street Food Hunt', slug: 'street-food-hunt', description: 'Share your favorite local food spot', hashtag: 'streetfood' },
        { title: 'City After Dark', slug: 'city-after-dark', description: 'Nightlife, neon & cityscapes', hashtag: 'cityafterdark' },
        { title: 'Fit Check', slug: 'fit-check', description: 'Daily style & outfit transitions', hashtag: 'fitcheck' },
      ];
      for (const c of defaults) {
        await prisma.challenge.upsert({ where: { slug: c.slug }, update: {}, create: c });
      }
      challenges = await prisma.challenge.findMany({ where: { isActive: true }, orderBy: { createdAt: 'desc' } });
    }
    return res.json({ success: true, challenges });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load challenges' });
  }
});

// Generate S3 pre-signed PUT URLs for direct Reel + thumbnail upload
router.post('/presign', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { videoContentType = 'video/mp4', thumbnailContentType = 'image/jpeg' } = req.body || {};
    const videoPresign = await createPresignedUploadUrl('videos', `reel_${Date.now()}.mp4`, String(videoContentType));
    const thumbPresign = await createPresignedUploadUrl('thumbnails', `thumb_${Date.now()}.jpg`, String(thumbnailContentType));
    return res.json({
      success: true,
      video: videoPresign,
      thumbnail: thumbPresign,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to generate upload URLs' });
  }
});

// Direct-to-S3 Parallel Multipart Upload endpoints (faster uploads over 4G/5G/high-RTT links)
router.post('/multipart/init', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { folder = 'videos', contentType = 'video/mp4', filename = `reel_${Date.now()}.mp4` } = req.body || {};
    const safeFolder: 'videos' | 'thumbnails' | 'stories' =
      folder === 'thumbnails' || folder === 'stories' ? folder : 'videos';
    const data = await initMultipartUpload(safeFolder, String(filename), String(contentType));
    return res.json({ success: true, ...data });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Failed to initialize multipart upload' });
  }
});

router.post('/multipart/sign-parts', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { key, uploadId, partNumbers } = req.body || {};
    if (!key || !uploadId || !Array.isArray(partNumbers) || partNumbers.length === 0) {
      return res.status(400).json({ success: false, message: 'key, uploadId, and partNumbers are required' });
    }
    const cleanNums = Array.from(
      new Set(partNumbers.map((n: any) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 10000))
    ).slice(0, 100);
    const urls: Record<string, string> = {};
    await Promise.all(
      cleanNums.map(async (partNumber) => {
        urls[String(partNumber)] = await signMultipartPart(String(key), String(uploadId), partNumber);
      })
    );
    return res.json({ success: true, urls });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Failed to sign upload parts' });
  }
});

router.post('/multipart/complete', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { key, uploadId, parts } = req.body || {};
    if (!key || !uploadId || !Array.isArray(parts) || parts.length === 0) {
      return res.status(400).json({ success: false, message: 'key, uploadId, and parts are required' });
    }
    const completed = await completeMultipartUpload(String(key), String(uploadId), parts);
    return res.json({ success: true, ...completed });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Failed to complete multipart upload' });
  }
});

router.post('/multipart/abort', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { key, uploadId } = req.body || {};
    if (key && uploadId) {
      await abortMultipartUpload(String(key), String(uploadId));
    }
    return res.json({ success: true });
  } catch {
    return res.json({ success: true });
  }
});

// Publish or save draft Reel metadata after S3 upload
router.post('/publish', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const {
      videoUrl,
      thumbnailUrl,
      originalS3Key,
      thumbnailS3Key,
      title,
      caption,
      category,
      duration,
      width,
      height,
      locationName,
      latitude,
      longitude,
      challengeId,
      musicTrackId,
      musicAudioUrl,
      musicTitle,
      musicArtist,
      musicCoverUrl,
      musicDuration,
      musicStartOffset,
      musicVolume,
      originalVolume,
      trimStart,
      trimEnd,
      filterId,
      beautyEnabled,
      mediaType = 'video',
      audience = 'public',
      commentsEnabled = true,
      sharingEnabled = true,
      downloadsEnabled = true,
      remixEnabled = true,
      taggedUserIds = [],
      hashtags: rawHashtags = [],
      status = 'published',
      alreadyCompressed = false,
    } = req.body || {};

    if (!videoUrl) {
      return res.status(400).json({ success: false, message: 'videoUrl is required' });
    }

    const finalStatus = status === 'draft' ? 'draft' : 'published';
    let resolvedVideoUrl = String(videoUrl);
    let resolvedOriginalS3Key = originalS3Key ? String(originalS3Key) : null;
    const cleanMusicTrackId = musicTrackId ? String(musicTrackId).trim() : null;

    let resolvedMusicStreamUrl: string | undefined = musicAudioUrl ? String(musicAudioUrl) : undefined;
    if (cleanMusicTrackId) {
      if (musicTitle) {
        await prisma.musicTrack
          .upsert({
            where: { id: cleanMusicTrackId },
            update: {
              title: String(musicTitle).slice(0, 200),
              artist: String(musicArtist || 'Unknown Artist').slice(0, 200),
              ...(resolvedMusicStreamUrl ? { audioUrl: resolvedMusicStreamUrl } : {}),
              ...(musicDuration ? { duration: Number(musicDuration) } : {}),
              ...(musicCoverUrl ? { coverUrl: String(musicCoverUrl) } : {}),
            },
            create: {
              id: cleanMusicTrackId,
              title: String(musicTitle).slice(0, 200),
              artist: String(musicArtist || 'Unknown Artist').slice(0, 200),
              audioUrl:
                resolvedMusicStreamUrl ||
                `http://127.0.0.1:${process.env.PORT || 5000}/api/music/stream/${encodeURIComponent(cleanMusicTrackId)}`,
              duration: Number(musicDuration) > 0 ? Number(musicDuration) : 30,
              coverUrl: musicCoverUrl ? String(musicCoverUrl) : null,
            },
          })
          .catch(() => { });
      }
      if (!resolvedMusicStreamUrl) {
        const dbTrack = await prisma.musicTrack.findUnique({ where: { id: cleanMusicTrackId } }).catch(() => null);
        resolvedMusicStreamUrl =
          dbTrack?.audioUrl ||
          `http://127.0.0.1:${process.env.PORT || 5000}/api/music/stream/${encodeURIComponent(cleanMusicTrackId)}`;
      }
    }

    const isImageMedia = String(mediaType) === 'image';
    const hasFilter = Boolean(filterId && String(filterId) !== 'normal') || Boolean(beautyEnabled);
    const hasAudioMix = Boolean(resolvedMusicStreamUrl && Number(musicVolume ?? 80) > 0);
    const hasTrim = Number(trimStart || 0) > 0 || (Number(trimEnd || 0) > 0 && Number(duration || 0) > 0 && Number(trimEnd) < Number(duration) - 0.5);
    const hasVolChange = originalVolume !== undefined && Number(originalVolume) < 100;
    const isClientCompressed = alreadyCompressed === true || alreadyCompressed === 'true';
    const needsMix = !isImageMedia && (!isClientCompressed || hasFilter || hasAudioMix || hasTrim || hasVolChange);

    const captionStr = String(caption || '').trim();
    const extractedFromCaption = (captionStr.match(/#([a-zA-Z0-9_]+)/g) || []).map((t) =>
      t.slice(1).toLowerCase()
    );
    const extraTags = Array.isArray(rawHashtags)
      ? rawHashtags.map((h: any) => String(h).trim().replace(/^#/, '').toLowerCase()).filter(Boolean)
      : [];
    const uniqueHashtags = Array.from(new Set([...extractedFromCaption, ...extraTags])).slice(0, 15);

    const video = await prisma.video.create({
      data: {
        userId,
        videoUrl: resolvedVideoUrl,
        thumbnailUrl: thumbnailUrl ? String(thumbnailUrl) : null,
        originalS3Key: resolvedOriginalS3Key,
        thumbnailS3Key: thumbnailS3Key ? String(thumbnailS3Key) : null,
        title: title ? String(title).trim().slice(0, 120) : null,
        caption: captionStr,
        category: category ? String(category) : 'General',
        mediaType: isImageMedia ? 'image' : 'video',
        status: finalStatus,
        publishedAt: finalStatus === 'published' ? new Date() : null,
        duration: duration ? Number(duration) : null,
        width: width ? Number(width) : null,
        height: height ? Number(height) : null,
        locationName: locationName ? String(locationName).slice(0, 180) : null,
        latitude: latitude !== undefined && latitude !== null ? Number(latitude) : null,
        longitude: longitude !== undefined && longitude !== null ? Number(longitude) : null,
        challengeId: challengeId ? String(challengeId) : null,
        musicTrackId: musicTrackId ? String(musicTrackId) : null,
        audience: audience === 'followers' ? 'followers' : 'public',
        commentsEnabled: Boolean(commentsEnabled),
        sharingEnabled: Boolean(sharingEnabled),
        downloadsEnabled: Boolean(downloadsEnabled),
        remixEnabled: Boolean(remixEnabled),
      },
      include: {
        user: {
          select: { id: true, username: true, fullName: true, profile: { select: { avatarUrl: true } } },
        },
      },
    });

    for (const tagName of uniqueHashtags) {
      const hashtag = await prisma.hashtag.upsert({
        where: { name: tagName },
        update: { videoCount: { increment: 1 } },
        create: { name: tagName, videoCount: 1 },
      });
      await prisma.videoHashtag.create({ data: { videoId: video.id, hashtagId: hashtag.id } }).catch(() => { });
    }

    if (Array.isArray(taggedUserIds) && taggedUserIds.length > 0) {
      const cleanIds = Array.from(new Set(taggedUserIds.map((id: any) => String(id)))).filter(
        (id) => id !== userId
      );
      for (const tid of cleanIds.slice(0, 15)) {
        await prisma.videoTag.create({ data: { videoId: video.id, taggedUserId: tid } }).catch(() => { });
        if (finalStatus === 'published') {
          const tagNotif = await prisma.notification
            .create({
              data: {
                userId: tid,
                actorId: userId,
                type: 'tag',
                title: 'Tagged in a Reel',
                body: `@${video.user.username} tagged you in a Reel.`,
                referenceId: video.id,
              },
            })
            .catch(() => null);
          if (tagNotif) {
            req.app.locals.io?.to(`user:${tid}`).emit('notification:new', tagNotif);
            void sendExpoPushToUsers([tid], {
              title: 'Tagged in a Reel',
              body: `@${video.user.username} tagged you in a Reel.`,
              data: { type: 'tag', videoId: video.id },
            });
          }
        }
      }
    }

    if (finalStatus === 'published') {
      req.app.locals.io?.emit('feed:new', {
        videoId: video.id,
        userId,
        username: video.user.username,
        caption: video.caption,
      });
      req.app.locals.io?.emit('admin:content_updated', {
        type: 'video',
        action: 'created',
        id: video.id,
      });
    }

    if (needsMix) {
      setImmediate(() => {
        mixVideoWithMusic({
          videoUrl: resolvedVideoUrl,
          musicUrl: resolvedMusicStreamUrl,
          musicStartOffset: Number(musicStartOffset || 0),
          originalVolume: originalVolume !== undefined ? Number(originalVolume) : 100,
          musicVolume: musicVolume !== undefined ? Number(musicVolume) : 80,
          trimStart: Number(trimStart || 0),
          trimEnd: Number(trimEnd || 0),
          sourceDuration: Number(duration || 0),
          filterId: filterId ? String(filterId) : undefined,
          beautyEnabled: Boolean(beautyEnabled),
          compressForMobile: true,
        })
          .then(async (mixed) => {
            if (mixed?.videoUrl) {
              await prisma.video.update({
                where: { id: video.id },
                data: {
                  videoUrl: mixed.videoUrl,
                  ...(mixed.s3Key ? { originalS3Key: mixed.s3Key } : {}),
                },
              });
              if (resolvedVideoUrl && resolvedVideoUrl !== mixed.videoUrl) {
                await deleteFromS3ByUrl(resolvedVideoUrl).catch(() => { });
              }
            }
          })
          .catch((e) => console.error('Background mix update failed:', e));
      });
    } else if (video.mediaType === 'video' && (!isClientCompressed || !video.thumbnailUrl)) {
      setImmediate(() => {
        enqueueVideoOptimization({
          targetType: 'video',
          targetId: video.id,
          sourceUrl: resolvedVideoUrl,
          needsThumbnail: !video.thumbnailUrl,
          thumbnailOnly: isClientCompressed && !video.thumbnailUrl,
        });
      });
    }

    return res.status(201).json({ success: true, video });
  } catch (error: any) {
    console.error('Publish reel error:', error);
    return res.status(500).json({ success: false, message: 'Failed to publish reel' });
  }
});

// Edit Reel metadata after publishing (owner-only)
router.patch('/:id', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { id } = req.params;
    const existing = await prisma.video.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ success: false, message: 'Reel not found' });
    if (existing.userId !== userId) {
      return res.status(403).json({ success: false, message: 'Not authorized to edit this reel' });
    }

    const {
      title,
      caption,
      category,
      audience,
      commentsEnabled,
      sharingEnabled,
      downloadsEnabled,
      remixEnabled,
      status,
    } = req.body || {};

    const updated = await prisma.video.update({
      where: { id },
      data: {
        ...(title !== undefined ? { title: title ? String(title).trim().slice(0, 120) : null } : {}),
        ...(caption !== undefined ? { caption: String(caption).trim() } : {}),
        ...(category !== undefined ? { category: String(category) } : {}),
        ...(audience === 'public' || audience === 'followers' ? { audience } : {}),
        ...(commentsEnabled !== undefined ? { commentsEnabled: Boolean(commentsEnabled) } : {}),
        ...(sharingEnabled !== undefined ? { sharingEnabled: Boolean(sharingEnabled) } : {}),
        ...(downloadsEnabled !== undefined ? { downloadsEnabled: Boolean(downloadsEnabled) } : {}),
        ...(remixEnabled !== undefined ? { remixEnabled: Boolean(remixEnabled) } : {}),
        ...(status === 'published' ? { status: 'published', publishedAt: new Date() } : {}),
      },
    });

    return res.json({ success: true, video: updated });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update reel' });
  }
});

// Upload Video Reel (supports full Reel metadata + S3 upload + hashtags + people tags)
router.post('/upload', authenticateToken, upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const {
      title,
      caption,
      hashtags: rawHashtags,
      duration,
      width,
      height,
      category,
      locationName,
      latitude,
      longitude,
      challengeId,
      musicTrackId,
      musicAudioUrl,
      musicTitle,
      musicArtist,
      musicCoverUrl,
      musicDuration,
      musicStartOffset,
      musicVolume,
      originalVolume,
      trimStart,
      trimEnd,
      filterId,
      beautyEnabled,
      mediaType = 'video',
      audience = 'public',
      commentsEnabled = 'true',
      sharingEnabled = 'true',
      downloadsEnabled = 'true',
      remixEnabled = 'true',
      taggedUserIds: rawTaggedUserIds,
      status = 'published',
    } = req.body;

    let videoUrl = req.body.videoUrl;
    let thumbnailUrl = req.body.thumbnailUrl || null;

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

    const cleanMusicTrackId = musicTrackId ? String(musicTrackId).trim() : null;
    let resolvedMusicStreamUrl: string | undefined = musicAudioUrl ? String(musicAudioUrl) : undefined;
    if (cleanMusicTrackId) {
      if (musicTitle) {
        await prisma.musicTrack
          .upsert({
            where: { id: cleanMusicTrackId },
            update: {
              title: String(musicTitle).slice(0, 200),
              artist: String(musicArtist || 'Unknown Artist').slice(0, 200),
              ...(resolvedMusicStreamUrl ? { audioUrl: resolvedMusicStreamUrl } : {}),
            },
            create: {
              id: cleanMusicTrackId,
              title: String(musicTitle).slice(0, 200),
              artist: String(musicArtist || 'Unknown Artist').slice(0, 200),
              audioUrl:
                resolvedMusicStreamUrl ||
                `http://127.0.0.1:${process.env.PORT || 5000}/api/music/stream/${encodeURIComponent(cleanMusicTrackId)}`,
              duration: Number(musicDuration) > 0 ? Number(musicDuration) : 30,
              coverUrl: musicCoverUrl ? String(musicCoverUrl) : null,
            },
          })
          .catch(() => { });
      }
      if (!resolvedMusicStreamUrl) {
        resolvedMusicStreamUrl = `http://127.0.0.1:${process.env.PORT || 5000}/api/music/stream/${encodeURIComponent(cleanMusicTrackId)}`;
      }
    }

    const isImageMedia = String(req.body?.mediaType || 'video') === 'image';
    const hasFilter = Boolean(filterId && String(filterId) !== 'normal') || String(beautyEnabled) === 'true';
    const needsMix =
      !isImageMedia &&
      (Boolean(resolvedMusicStreamUrl && Number(musicVolume ?? 80) > 0) ||
        Number(trimStart || 0) > 0 ||
        (originalVolume !== undefined && Number(originalVolume) < 100) ||
        hasFilter);

    const finalStatus = status === 'draft' ? 'draft' : 'published';
    const captionStr = String(caption || '').trim();
    const parseBool = (val: any, fallback = true) =>
      val === undefined ? fallback : val === true || val === 'true';

    const video = await prisma.video.create({
      data: {
        userId,
        videoUrl,
        thumbnailUrl: thumbnailUrl || null,
        title: title ? String(title).trim().slice(0, 120) : null,
        caption: captionStr,
        category: category || 'General',
        mediaType: 'video',
        status: finalStatus,
        publishedAt: finalStatus === 'published' ? new Date() : null,
        duration: duration ? parseFloat(duration) : 15.0,
        width: width ? parseInt(width, 10) : null,
        height: height ? parseInt(height, 10) : null,
        locationName: locationName ? String(locationName).slice(0, 180) : null,
        latitude: latitude !== undefined && latitude !== '' ? Number(latitude) : null,
        longitude: longitude !== undefined && longitude !== '' ? Number(longitude) : null,
        challengeId: challengeId ? String(challengeId) : null,
        musicTrackId: cleanMusicTrackId,
        audience: audience === 'followers' ? 'followers' : 'public',
        commentsEnabled: parseBool(commentsEnabled, true),
        sharingEnabled: parseBool(sharingEnabled, true),
        downloadsEnabled: parseBool(downloadsEnabled, true),
        remixEnabled: parseBool(remixEnabled, true),
      },
      include: {
        user: {
          select: { id: true, username: true, fullName: true, profile: true },
        },
      },
    });

    const extractedFromCaption = (captionStr.match(/#([a-zA-Z0-9_]+)/g) || []).map((t) =>
      t.slice(1).toLowerCase()
    );
    const extraTags: string[] = rawHashtags
      ? typeof rawHashtags === 'string'
        ? rawHashtags.split(/[,\s#]+/).filter(Boolean)
        : Array.isArray(rawHashtags)
          ? rawHashtags
          : []
      : [];
    const uniqueTags = Array.from(
      new Set([...extractedFromCaption, ...extraTags.map((t) => String(t).trim().replace(/^#/, '').toLowerCase())])
    ).filter(Boolean);

    for (const cleanTag of uniqueTags.slice(0, 15)) {
      const hashtagRecord = await prisma.hashtag.upsert({
        where: { name: cleanTag },
        update: { videoCount: { increment: 1 } },
        create: { name: cleanTag, videoCount: 1 },
      });
      await prisma.videoHashtag.create({
        data: { videoId: video.id, hashtagId: hashtagRecord.id },
      }).catch(() => { });
    }

    let parsedTagIds: string[] = [];
    if (typeof rawTaggedUserIds === 'string' && rawTaggedUserIds.trim()) {
      try {
        const parsed = JSON.parse(rawTaggedUserIds);
        if (Array.isArray(parsed)) parsedTagIds = parsed.map(String);
      } catch { }
    } else if (Array.isArray(rawTaggedUserIds)) {
      parsedTagIds = rawTaggedUserIds.map(String);
    }
    for (const tid of Array.from(new Set(parsedTagIds)).filter((id) => id !== userId).slice(0, 15)) {
      await prisma.videoTag.create({ data: { videoId: video.id, taggedUserId: tid } }).catch(() => { });
    }

    req.app.locals.io?.emit('feed:new', {
      videoId: video.id,
      userId,
      username: video.user?.username || 'besides',
      caption: video.caption,
    });
    req.app.locals.io?.emit('admin:content_updated', {
      type: 'video',
      action: 'created',
      id: video.id,
    });

    if (needsMix) {
      const srcUrl = videoUrl;
      setImmediate(() => {
        mixVideoWithMusic({
          videoUrl: srcUrl,
          musicUrl: resolvedMusicStreamUrl,
          musicStartOffset: Number(musicStartOffset || 0),
          originalVolume: originalVolume !== undefined ? Number(originalVolume) : 100,
          musicVolume: musicVolume !== undefined ? Number(musicVolume) : 80,
          trimStart: Number(trimStart || 0),
          trimEnd: Number(trimEnd || 0),
          sourceDuration: Number(duration || 0),
          filterId: filterId ? String(filterId) : undefined,
          beautyEnabled: String(beautyEnabled) === 'true' || beautyEnabled === true,
        })
          .then((mixed) => {
            if (mixed?.videoUrl) {
              return prisma.video.update({
                where: { id: video.id },
                data: {
                  videoUrl: mixed.videoUrl,
                  ...(mixed.s3Key ? { originalS3Key: mixed.s3Key } : {}),
                },
              });
            }
          })
          .catch((e) => console.error('Background upload mix failed:', e));
      });
    }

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

    const childReplies = await prisma.videoReply.findMany({
      where: { comment: { videoId: id } },
      select: { videoUrl: true, thumbnailUrl: true },
    });

    await prisma.video.delete({ where: { id } });
    deleteManyFromS3([
      video.videoUrl,
      video.thumbnailUrl,
      video.originalS3Key,
      video.thumbnailS3Key,
      ...childReplies.flatMap((r) => [r.videoUrl, r.thumbnailUrl]),
    ]).catch(() => {});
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

// Increment Share Count for a Video / Reel
router.post('/:id/share', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const video = await prisma.video.findUnique({
      where: { id },
      select: { id: true, sharingEnabled: true },
    });
    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }
    if (video.sharingEnabled === false) {
      return res.status(403).json({ success: false, message: 'Sharing is disabled on this Reel' });
    }

    const updated = await prisma.video.update({
      where: { id },
      data: { shareCount: { increment: 1 } },
      select: { id: true, shareCount: true },
    });

    req.app.locals.io?.emit('video:share_updated', {
      videoId: id,
      shareCount: updated.shareCount,
    });

    return res.json({ success: true, shareCount: updated.shareCount });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to record share' });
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

// Get single Video / Reel by ID (for opening specific moments or video replies outside top 30 feed)
router.get('/:id', optionalAuthenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const currentUserId = req.userId || null;
    const blockedIds = await getBlockedUserIds(currentUserId);

    const v = await prisma.video.findUnique({
      where: { id },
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
        hashtags: { include: { hashtag: true } },
        tags: {
          include: {
            taggedUser: { select: { id: true, username: true, fullName: true } },
          },
        },
      },
    });

    if (!v || v.status !== 'published' || blockedIds.has(v.userId)) {
      return res.status(404).json({ success: false, message: 'Reel not found' });
    }

    const [relMap, likedRow, savedRow, musicRow] = await Promise.all([
      currentUserId ? getBatchRelationshipMap(currentUserId, [v.userId]) : Promise.resolve(new Map()),
      currentUserId
        ? prisma.videoLike.findFirst({ where: { userId: currentUserId, videoId: v.id }, select: { id: true } })
        : Promise.resolve(null),
      currentUserId
        ? prisma.savedVideo.findUnique({
            where: { userId_videoId: { userId: currentUserId, videoId: v.id } },
            select: { id: true },
          })
        : Promise.resolve(null),
      v.musicTrackId
        ? prisma.musicTrack.findUnique({
            where: { id: v.musicTrackId },
            select: { id: true, title: true, artist: true, audioUrl: true, coverUrl: true, duration: true },
          })
        : Promise.resolve(null),
    ]);

    const rel = relMap.get(v.userId);
    const isFollowing = rel?.isFollowing ?? false;
    if (v.user?.accountType === 'private' && v.userId !== currentUserId && !isFollowing) {
      return res.status(403).json({ success: false, message: 'Private account reel' });
    }
    if (v.audience === 'followers' && v.userId !== currentUserId && !isFollowing) {
      return res.status(403).json({ success: false, message: 'Followers-only reel' });
    }

    return res.json({
      success: true,
      video: {
        id: v.id,
        videoUrl: v.videoUrl,
        thumbnailUrl: v.thumbnailUrl,
        title: v.title,
        caption: v.caption,
        category: v.category,
        mediaType: v.mediaType,
        locationName: v.locationName,
        challengeId: v.challengeId,
        musicTrackId: v.musicTrackId,
        music: musicRow || null,
        audience: v.audience,
        commentsEnabled: v.commentsEnabled,
        sharingEnabled: v.sharingEnabled,
        downloadsEnabled: v.downloadsEnabled,
        remixEnabled: v.remixEnabled,
        isFeatured: v.isFeatured,
        duration: v.duration,
        viewCount: v.viewCount,
        likeCount: v.likeCount,
        commentCount: v.commentCount,
        shareCount: v.shareCount,
        createdAt: v.createdAt,
        user: v.user,
        hashtags: v.hashtags.map((h: any) => h.hashtag.name),
        taggedUsers: (v.tags || []).map((t: any) => t.taggedUser),
        isLiked: Boolean(likedRow),
        isSaved: Boolean(savedRow),
        isFollowing,
        relationshipStatus: rel?.status ?? (isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING'),
        requestId: rel?.requestId ?? null,
      },
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load reel' });
  }
});

// List video replies for a reel (sorted newest first)
router.get('/:videoId/replies', optionalAuthenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { videoId } = req.params;
    const viewerId = req.userId || null;
    const blockedIds = Array.from(await getBlockedUserIds(viewerId));

    const replies = await prisma.videoReply.findMany({
      where: {
        comment: { videoId },
        ...(blockedIds.length > 0 ? { userId: { notIn: blockedIds } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: {
        comment: { select: { id: true, content: true } },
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

    const sortMode = String(req.query.sort || 'recommended');
    const replyIds = replies.map((r) => r.id);
    const [relMap, allReplyLikes, parentVideo, appConfig] = await Promise.all([
      getBatchRelationshipMap(
        viewerId,
        replies.map((r) => r.userId)
      ),
      replyIds.length > 0
        ? prisma.videoReplyLike.findMany({
            where: { videoReplyId: { in: replyIds } },
            select: { videoReplyId: true, userId: true },
          })
        : Promise.resolve([]),
      prisma.video.findUnique({
        where: { id: videoId },
        select: { title: true, caption: true, category: true },
      }),
      getCachedAppConfig(),
    ]);
const likeCountMap = new Map<string, number>();
const likedByViewer = new Set<string>();
allReplyLikes.forEach((l) => {
  likeCountMap.set(l.videoReplyId, (likeCountMap.get(l.videoReplyId) || 0) + 1);
  if (viewerId && l.userId === viewerId) likedByViewer.add(l.videoReplyId);
});

const formatted = replies.map((r) => {
  const rel = relMap.get(r.userId);
  return {
    id: r.id,
    videoId,
    commentId: r.commentId,
    videoUrl: r.videoUrl,
    thumbnailUrl: r.thumbnailUrl || null,
    caption: r.comment?.content || 'Video Reply',
    duration: r.duration,
    createdAt: r.createdAt,
    likeCount: likeCountMap.get(r.id) || 0,
    isLiked: likedByViewer.has(r.id),
    isFollowing: Boolean(rel?.isFollowing),
    relationshipStatus: rel?.status || 'NOT_FOLLOWING',
    user: {
      id: r.user.id,
      username: r.user.username,
      fullName: r.user.fullName,
      avatarUrl: r.user.profile?.avatarUrl || null,
    },
  };
});

const parentText = `${parentVideo?.title || ''} ${parentVideo?.caption || ''} ${parentVideo?.category || ''}`;
const rankedReplies = rankVideoReplies(formatted, parentText, appConfig.algorithm, sortMode);

return res.json({ success: true, replies: rankedReplies, sort: sortMode });
  } catch (error: any) {
  return res.status(500).json({ success: false, message: 'Failed to load video replies' });
}
});

// Toggle like on a video reply
router.post(
  '/:videoId/replies/:replyId/like',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const { replyId } = req.params;
      const existingReply = await prisma.videoReply.findUnique({ where: { id: replyId } });
      if (!existingReply) {
        return res.status(404).json({ success: false, message: 'Video reply not found' });
      }

      const existingLike = await prisma.videoReplyLike.findUnique({
        where: { userId_videoReplyId: { userId, videoReplyId: replyId } },
      });

      let isLiked = false;
      if (existingLike) {
        await prisma.videoReplyLike.delete({ where: { id: existingLike.id } });
        isLiked = false;
      } else {
        await prisma.videoReplyLike.create({ data: { userId, videoReplyId: replyId } });
        isLiked = true;
      }

      const likeCount = await prisma.videoReplyLike.count({ where: { videoReplyId: replyId } });
      return res.json({ success: true, isLiked, likeCount });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: 'Failed to toggle video reply like' });
    }
  }
);

// Upload and post a direct video reply to a reel (<= 15 seconds)
router.post(
  '/:videoId/replies',
  authenticateToken,
  upload.fields([
    { name: 'video', maxCount: 1 },
    { name: 'thumbnail', maxCount: 1 },
  ]),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const { videoId } = req.params;
      const caption = String(req.body?.caption || '').trim() || 'Video Reply';
      const duration = Math.max(1, Math.min(60.5, parseFloat(req.body?.duration || '5') || 5));

      const targetVideo = await prisma.video.findUnique({
        where: { id: videoId },
        select: { id: true, userId: true },
      });
      if (!targetVideo) {
        return res.status(404).json({ success: false, message: 'Parent reel not found' });
      }
      if (await isBlockedPair(userId, targetVideo.userId)) {
        return res.status(403).json({ success: false, message: 'You cannot reply to this content' });
      }

      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
      const videoFile = files?.video?.[0];
      const thumbFile = files?.thumbnail?.[0];

      let videoUrl = req.body?.videoUrl ? String(req.body.videoUrl) : '';
      let thumbnailUrl: string | null = req.body?.thumbnailUrl ? String(req.body.thumbnailUrl) : null;

      if (videoFile) {
        videoUrl = await uploadFileToStorage(videoFile, 'videos');
      }
      if (thumbFile) {
        thumbnailUrl = await uploadFileToStorage(thumbFile, 'thumbnails');
      }

      if (!videoUrl) {
        return res.status(400).json({ success: false, message: 'A recorded or uploaded video file is required' });
      }

      const created = await prisma.$transaction(async (tx) => {
        const comment = await tx.comment.create({
          data: {
            userId,
            videoId,
            content: caption.slice(0, 300),
          },
        });
        const videoReply = await tx.videoReply.create({
          data: {
            userId,
            commentId: comment.id,
            videoUrl,
            thumbnailUrl,
            duration,
          },
          include: {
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
        const updatedVideo = await tx.video.update({
          where: { id: videoId },
          data: { commentCount: { increment: 1 } },
          select: { commentCount: true },
        });
        return { comment, videoReply, commentCount: updatedVideo.commentCount };
      });

      const isReplyCompressed =
        req.body?.alreadyCompressed === true || req.body?.alreadyCompressed === 'true';
      if (!isReplyCompressed || !thumbnailUrl) {
        setImmediate(() => {
          enqueueVideoOptimization({
            targetType: 'reply',
            targetId: created.videoReply.id,
            sourceUrl: videoUrl,
            needsThumbnail: !thumbnailUrl,
            thumbnailOnly: isReplyCompressed && !thumbnailUrl,
          });
        });
      }

      req.app.locals.io?.emit('video_reply:new', {
        videoId,
        replyId: created.videoReply.id,
        userId,
      });

      if (targetVideo.userId && targetVideo.userId !== userId) {
        const replyBody = `@${created.videoReply.user.username} replied to your Reel.`;
        const replyNotif = await prisma.notification
          .create({
            data: {
              userId: targetVideo.userId,
              actorId: userId,
              type: 'video_reply',
              title: 'New Video Reply',
              body: replyBody,
              referenceId: videoId,
            },
          })
          .catch(() => null);
        if (replyNotif) {
          req.app.locals.io?.to(`user:${targetVideo.userId}`)?.emit('notification:new', replyNotif);
        }
        void sendExpoPushToUsers([targetVideo.userId], {
          title: 'New Video Reply',
          body: replyBody,
          data: { type: 'video_reply', videoId },
        });
      }

      return res.status(201).json({
        success: true,
        commentCount: created.commentCount,
        reply: {
          id: created.videoReply.id,
          videoId,
          commentId: created.comment.id,
          videoUrl: created.videoReply.videoUrl,
          thumbnailUrl: created.videoReply.thumbnailUrl,
          caption: created.comment.content,
          duration: created.videoReply.duration,
          createdAt: created.videoReply.createdAt,
          likeCount: 0,
          relationshipStatus: 'SELF',
          user: {
            id: created.videoReply.user.id,
            username: created.videoReply.user.username,
            fullName: created.videoReply.user.fullName,
            avatarUrl: created.videoReply.user.profile?.avatarUrl || null,
          },
        },
      });
    } catch (error: any) {
      console.error('Reel video reply upload error:', error);
      return res.status(500).json({ success: false, message: 'Failed to upload video reply' });
    }
  }
);

// Edit a video reply's caption (owner-only)
router.patch(
  '/:videoId/replies/:replyId',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const { videoId, replyId } = req.params;
      const caption = String(req.body?.caption || '').trim();
      if (!caption) {
        return res.status(400).json({ success: false, message: 'Caption cannot be empty' });
      }

      const reply = await prisma.videoReply.findUnique({
        where: { id: replyId },
        include: { comment: { select: { id: true, videoId: true } } },
      });
      if (!reply || reply.comment.videoId !== videoId) {
        return res.status(404).json({ success: false, message: 'Video reply not found' });
      }
      if (reply.userId !== userId) {
        return res.status(403).json({ success: false, message: 'You can only edit your own video reply' });
      }

      const updatedComment = await prisma.comment.update({
        where: { id: reply.commentId },
        data: { content: caption.slice(0, 300) },
      });

      return res.json({
        success: true,
        reply: {
          id: reply.id,
          videoId,
          commentId: reply.commentId,
          caption: updatedComment.content,
        },
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: 'Failed to update video reply' });
    }
  }
);

// Delete a video reply (reply author OR reel owner)
router.delete(
  '/:videoId/replies/:replyId',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const { videoId, replyId } = req.params;

      const reply = await prisma.videoReply.findUnique({
        where: { id: replyId },
        include: {
          comment: {
            select: {
              id: true,
              videoId: true,
              video: { select: { userId: true } },
            },
          },
        },
      });
      if (!reply || reply.comment.videoId !== videoId) {
        return res.status(404).json({ success: false, message: 'Video reply not found' });
      }
      const isReplyAuthor = reply.userId === userId;
      const isReelOwner = reply.comment.video?.userId === userId;
      if (!isReplyAuthor && !isReelOwner) {
        return res.status(403).json({ success: false, message: 'You do not have permission to delete this video reply' });
      }

      const result = await prisma.$transaction(async (tx) => {
        await tx.videoReply.delete({ where: { id: replyId } });
        const remaining = await tx.videoReply.count({ where: { commentId: reply.commentId } });
        if (remaining === 0) {
          await tx.comment.delete({ where: { id: reply.commentId } }).catch(() => { });
        }
        const vid = await tx.video.findUnique({ where: { id: videoId }, select: { commentCount: true } });
        const nextCount = Math.max(0, (vid?.commentCount || 1) - 1);
        await tx.video.update({ where: { id: videoId }, data: { commentCount: nextCount } });
        return { commentCount: nextCount };
      });

      deleteManyFromS3([reply.videoUrl, reply.thumbnailUrl]).catch(() => {});

      req.app.locals.io?.emit('video_reply:deleted', {
        videoId,
        replyId,
      });

      return res.json({ success: true, commentCount: result.commentCount });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: 'Failed to delete video reply' });
    }
  }
);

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
