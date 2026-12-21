import { Router, Response } from 'express';
import prisma from '../prisma';
import { AuthenticatedRequest, optionalAuthenticateToken } from '../middleware/auth';
import { getBatchRelationshipMap, getBlockedUserIds } from '../services/follow.service';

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

    // Videos search / explore grid (public + self + accepted private follows)
    const visibleAuthors: any[] = [{ accountType: 'public' }];
    if (currentUserId) {
      visibleAuthors.push({ id: currentUserId });
      if (followingIds.length > 0) visibleAuthors.push({ id: { in: followingIds } });
    }

    const videoWhere: any = {
      status: 'published',
      ...(blockedList.length > 0 ? { userId: { notIn: blockedList } } : {}),
      user: { OR: visibleAuthors },
      ...(q
        ? {
            OR: [
              { caption: { contains: q } },
              { hashtags: { some: { hashtag: { name: { contains: q.replace('#', '') } } } } },
            ],
          }
        : {}),
    };

    const videos = await prisma.video.findMany({
      where: videoWhere,
      take: 24,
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

export default router;
