import { Router, Response } from 'express';
import prisma from '../prisma';
import { AuthenticatedRequest, optionalAuthenticateToken } from '../middleware/auth';
import { getBatchRelationshipMap, getBlockedUserIds } from '../services/follow.service';
import { getCachedAppConfig } from '../services/configCache';
import { getUserAffinityProfile, searchVideoIdsFullText } from '../services/recommendation.service';

const router = Router();

// Explore / Search endpoint (returns server relationship status & enforces private-account video gating)
router.get('/', optionalAuthenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const q = ((req.query.q as string) || '').trim().toLowerCase();
    const tab = (req.query.tab as string) || 'trending'; // 'trending' | 'hashtags' | 'users' | 'videos'
    const currentUserId = req.userId || null;

    const [rawTrendingHashtags, bannedKeywordRows, blockedIds, followingRows] = await Promise.all([
      prisma.hashtag.findMany({
        take: 25,
        orderBy: { videoCount: 'desc' },
      }),
      prisma.bannedKeyword.findMany({
        where: { isActive: true },
        select: { keyword: true },
      }),
      getBlockedUserIds(currentUserId),
      currentUserId
        ? prisma.follow.findMany({
            where: { followerId: currentUserId },
            select: { followingId: true },
          })
        : Promise.resolve([]),
    ]);

    const bannedSet = new Set(bannedKeywordRows.map((b) => b.keyword.toLowerCase()));
    const trendingHashtags = rawTrendingHashtags
      .filter((h) => !bannedSet.has(h.name.toLowerCase()))
      .slice(0, 10);

    const blockedList = Array.from(blockedIds);
    const followingIds = followingRows.map((f) => f.followingId);

    // Users search (normalize @handle prefix)
    const userQuery = q.replace(/^@+/, '');
    let formattedUsers: any[] = [];
    if (q || tab === 'users') {
      const users = await prisma.user.findMany({
        where: {
          status: 'active',
          ...(blockedList.length > 0 ? { id: { notIn: blockedList } } : {}),
          ...(userQuery
            ? {
                OR: [
                  { username: { contains: userQuery } },
                  { fullName: { contains: q } },
                ],
              }
            : {}),
        },
        take: 25,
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
          _count: { select: { videos: true } },
        },
      });

      const relMap = await getBatchRelationshipMap(
        currentUserId,
        users.map((u) => u.id)
      );

      formattedUsers = users.map((u) => {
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
          _count: { followers: u.followerCount, videos: u._count.videos },
          relationshipStatus: rel?.status || 'NOT_FOLLOWING',
          requestId: rel?.requestId || null,
          isFollowing: Boolean(rel?.isFollowing),
        };
      });
    }

    // Videos search / explore grid (public + self + accepted private follows) with PostgreSQL Full-Text Search + exact intent priority
    const visibleAuthors: any[] = [{ accountType: 'public' }];
    if (currentUserId) {
      visibleAuthors.push({ id: currentUserId });
      if (followingIds.length > 0) visibleAuthors.push({ id: { in: followingIds } });
    }

    const [ftsRankMap, affinityProfile, appConfig] = await Promise.all([
      q ? searchVideoIdsFullText(q, 30) : Promise.resolve(new Map<string, number>()),
      getUserAffinityProfile(currentUserId),
      getCachedAppConfig(),
    ]);
    const ftsIds = Array.from(ftsRankMap.keys());
    const cleanTag = q.replace(/^#+/, '');

    const videoWhere: any = {
      status: 'published',
      ...(blockedList.length > 0 ? { userId: { notIn: blockedList } } : {}),
      user: { OR: visibleAuthors },
      ...(q
        ? {
            OR: [
              ...(ftsIds.length > 0 ? [{ id: { in: ftsIds } }] : []),
              { caption: { contains: q, mode: 'insensitive' } },
              { title: { contains: q, mode: 'insensitive' } },
              { category: { contains: q, mode: 'insensitive' } },
              { hashtags: { some: { hashtag: { name: { contains: cleanTag, mode: 'insensitive' } } } } },
              { user: { username: { contains: userQuery, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const rawVideos = await prisma.video.findMany({
      where: videoWhere,
      take: 36,
      orderBy: [{ likeCount: 'desc' }, { viewCount: 'desc' }, { createdAt: 'desc' }],
      include: {
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
            profile: { select: { avatarUrl: true } },
          },
        },
        hashtags: {
          include: { hashtag: true },
        },
      },
    });

    const algo = appConfig.algorithm;
    const kwW = (algo as any).searchKeywordWeight ?? 2.0;
    const exactW = (algo as any).searchExactMatchBoost ?? 5.0;
    const freshW = (algo as any).searchFreshnessWeight ?? 0.8;

    const videos = rawVideos
      .map((v) => {
        const ftsScore = (ftsRankMap.get(v.id) || 0) * 50 * kwW;
        const captionLow = (v.caption || '').toLowerCase();
        const catLow = (v.category || '').toLowerCase();
        const hasExactTag = cleanTag && v.hashtags.some((vh) => vh.hashtag.name.toLowerCase() === cleanTag);
        const exactIntent =
          q && (captionLow.includes(q) || v.user.username.toLowerCase() === userQuery || hasExactTag)
            ? 40 * exactW
            : 0;
        const personalBoost = (affinityProfile.categoryScores.get(catLow) || 0) * 4;
        const ageHours = Math.max(0, (Date.now() - new Date(v.createdAt).getTime()) / (1000 * 60 * 60));
        const freshness = Math.max(0, 20 - ageHours * 0.2) * freshW;
        const eng = v.likeCount * 1.2 + v.viewCount * 0.1;
        return { v, score: exactIntent + ftsScore + personalBoost + freshness + eng };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 24)
      .map((x) => x.v);

    if (q && currentUserId) {
      prisma.searchHistory
        .create({ data: { userId: currentUserId, query: q, type: tab } })
        .catch(() => {});
    }

    return res.json({
      success: true,
      query: q,
      tab,
      trendingHashtags,
      users: formattedUsers,
      videos,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Search suggestions & trending queries
router.get('/suggestions', optionalAuthenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const q = ((req.query.q as string) || '').trim().toLowerCase();
    const [hashtags, recentSearches] = await Promise.all([
      prisma.hashtag.findMany({
        where: q ? { name: { contains: q.replace(/^#+/, ''), mode: 'insensitive' } } : undefined,
        take: 8,
        orderBy: { videoCount: 'desc' },
        select: { name: true, videoCount: true },
      }),
      prisma.searchHistory.findMany({
        where: q ? { query: { contains: q, mode: 'insensitive' } } : undefined,
        take: 20,
        orderBy: { createdAt: 'desc' },
        select: { query: true },
      }),
    ]);

    const trendingQueries = Array.from(new Set(recentSearches.map((s) => s.query))).slice(0, 6);
    return res.json({ success: true, hashtags, trendingQueries });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load suggestions' });
  }
});

export default router;
