import prisma from '../prisma';

export interface UserAffinityProfile {
  explicitInterests: Set<string>;
  categoryScores: Map<string, number>;
  creatorScores: Map<string, number>;
  seenVideoIds: Set<string>;
  skippedVideoIds: Set<string>;
  notInterestedVideoIds: Set<string>;
}

/**
 * Ensure PostgreSQL Full-Text Search GIN indexes & initial RecommendationModelRun exist.
 */
export const initRecommendationIndexes = async (): Promise<void> => {
  const dbUrl = process.env.DATABASE_URL || '';
  if (!dbUrl.startsWith('postgres')) return;
  try {
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS idx_video_fts ON "Video" USING GIN (to_tsvector('english', coalesce("title",'') || ' ' || coalesce("caption",'') || ' ' || coalesce("category",'')));`
    );
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS idx_user_fts ON "User" USING GIN (to_tsvector('simple', coalesce("username",'') || ' ' || coalesce("fullName",'')));`
    );
    const existingRun = await prisma.recommendationModelRun.findFirst({
      where: { modelName: 'for_you' },
    });
    if (!existingRun) {
      await prisma.recommendationModelRun.createMany({
        data: [
          { modelName: 'for_you', modelVersion: 'rule-v2-pg', status: 'active', metricsJson: JSON.stringify({ engine: 'postgresql-rule-v2' }) },
          { modelName: 'reply_ranking', modelVersion: 'rule-v2-pg', status: 'active', metricsJson: JSON.stringify({ engine: 'postgresql-rule-v2' }) },
          { modelName: 'search_ranking', modelVersion: 'fts-pg-v2', status: 'active', metricsJson: JSON.stringify({ engine: 'postgresql-fts-gin' }) },
        ],
      });
    }
  } catch (err) {
    console.warn('Recommendation index init warning:', (err as any)?.message || err);
  }
};

/**
 * Build a lightweight real-time user affinity profile from explicit UserInterest rows
 * and recent InteractionEvent signals (never using moderation reports as negative preference).
 */
export const getUserAffinityProfile = async (userId: string | null): Promise<UserAffinityProfile> => {
  const profile: UserAffinityProfile = {
    explicitInterests: new Set<string>(),
    categoryScores: new Map<string, number>(),
    creatorScores: new Map<string, number>(),
    seenVideoIds: new Set<string>(),
    skippedVideoIds: new Set<string>(),
    notInterestedVideoIds: new Set<string>(),
  };
  if (!userId) return profile;

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [interests, events, recentViews] = await Promise.all([
    prisma.userInterest.findMany({ where: { userId }, select: { category: true, weight: true } }),
    prisma.interactionEvent.findMany({
      where: { userId, createdAt: { gte: since }, targetType: 'video' },
      orderBy: { createdAt: 'desc' },
      take: 250,
      select: { targetId: true, eventType: true, watchDuration: true, videoDuration: true },
    }),
    prisma.videoView.findMany({
      where: { userId, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
      take: 150,
      select: { videoId: true },
    }),
  ]);

  interests.forEach((i) => {
    const key = i.category.trim().toLowerCase();
    if (key) {
      profile.explicitInterests.add(key);
      profile.categoryScores.set(key, (profile.categoryScores.get(key) || 0) + 4.0 * i.weight);
    }
  });

  recentViews.forEach((v) => profile.seenVideoIds.add(v.videoId));

  const interactedIds = new Set<string>();
  const videoSignalWeights = new Map<string, number>();

  for (const ev of events) {
    // Reports are moderation actions, never ordinary negative preference signals
    if (ev.eventType === 'report') continue;
    if (ev.eventType === 'not_interested') {
      profile.notInterestedVideoIds.add(ev.targetId);
      profile.seenVideoIds.add(ev.targetId);
      continue;
    }
    if (ev.eventType === 'impression' || ev.eventType === 'start' || ev.eventType === 'watch_duration') {
      profile.seenVideoIds.add(ev.targetId);
    }
    if (ev.eventType === 'skip') {
      profile.seenVideoIds.add(ev.targetId);
      profile.skippedVideoIds.add(ev.targetId);
      videoSignalWeights.set(ev.targetId, (videoSignalWeights.get(ev.targetId) || 0) - 1.5);
      interactedIds.add(ev.targetId);
      continue;
    }

    const weightMap: Record<string, number> = {
      complete: 3.0,
      rewatch: 4.0,
      like: 2.5,
      save: 3.0,
      share: 3.5,
      reply_open: 1.5,
      reply_create: 4.0,
      follow: 3.0,
    };
    const w = weightMap[ev.eventType];
    if (w) {
      profile.seenVideoIds.add(ev.targetId);
      videoSignalWeights.set(ev.targetId, (videoSignalWeights.get(ev.targetId) || 0) + w);
      interactedIds.add(ev.targetId);
    }
  }

  if (interactedIds.size > 0) {
    const refVideos = await prisma.video.findMany({
      where: { id: { in: Array.from(interactedIds) } },
      select: { id: true, userId: true, category: true },
    });
    for (const rv of refVideos) {
      const w = videoSignalWeights.get(rv.id) || 0;
      if (rv.category) {
        const cat = rv.category.trim().toLowerCase();
        profile.categoryScores.set(cat, (profile.categoryScores.get(cat) || 0) + w);
      }
      profile.creatorScores.set(rv.userId, (profile.creatorScores.get(rv.userId) || 0) + w);
    }
  }

  return profile;
};

/**
 * Score & rank For You feed candidates with interest match, completion quality,
 * exploration for new creators, unseen-first ordering, and creator diversity.
 */
export const rankForYouFeed = (
  items: any[],
  profile: UserAffinityProfile,
  algo: any,
  followingUserIds: Set<string>,
  randomize: boolean,
  demoteVideoIds: Set<string> = new Set<string>()
): any[] => {
  const decayHours = Math.max(1, algo.recencyDecayHours || 48);
  const decayRate = 100 / decayHours;
  const explorationBoost = algo.explorationBoost ?? 1.4;
  const diversityPenalty = algo.diversityPenalty ?? 0.3;

  const filtered = items.filter((v) => !profile.notInterestedVideoIds.has(v.id));
  const pool = filtered.length > 0 ? filtered : items;

  const scored = pool.map((v) => {
    const isDemoted = demoteVideoIds.has(v.id);
    const ageHours = Math.max(0, (Date.now() - new Date(v.createdAt).getTime()) / (1000 * 60 * 60));
    const freshnessBoost = Math.max(0, 100 - ageHours * decayRate);
    const followBoost = followingUserIds.has(v.userId) ? 25 * (algo.locationBoostWeight || 1) : 0;
    const featuredBoost = v.isFeatured && !isDemoted ? 1000 : 0;
    const engagementScore =
      (v.likeCount || 0) * (algo.likeWeight ?? 1.5) +
      (v.commentCount || 0) * (algo.replyWeight ?? 2.5) +
      (v.shareCount || 0) * (algo.shareWeight ?? 3.0) +
      (v.viewCount || 0) * (algo.viewWeight ?? 0.2);

    const catKey = (v.category || '').trim().toLowerCase();
    const interestBoost = (profile.categoryScores.get(catKey) || 0) * 18;
    const creatorAffinity = (profile.creatorScores.get(v.userId) || 0) * 12;

    // Exploration boost for new creators / low-view reels
    const isExplorationCandidate = (v.viewCount || 0) < 25 && ageHours < 168;
    const newCreatorBoost = isExplorationCandidate ? 22 * explorationBoost : 0;

    // Unseen reels always rank ahead of already-watched/skipped reels when preventDuplicates is enabled
    const isSeen = profile.seenVideoIds.has(v.id);
    const isSkipped = profile.skippedVideoIds.has(v.id);
    const seenPenalty =
      algo.preventDuplicates !== false ? (isSkipped ? -600 : isSeen ? -350 : 120) : 0;
    const demotePenalty = isDemoted ? -900 : 0;

    const jitter = randomize ? (isDemoted ? Math.random() * 25 : Math.random() * 140) : Math.random() * 4;

    return {
      video: v,
      score:
        featuredBoost +
        freshnessBoost +
        followBoost +
        engagementScore +
        interestBoost +
        creatorAffinity +
        newCreatorBoost +
        seenPenalty +
        demotePenalty +
        jitter,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  // Enforce creator diversity so the same creator does not dominate consecutive slots
  const result: any[] = [];
  const creatorCount = new Map<string, number>();
  const deferred: typeof scored = [];

  for (const entry of scored) {
    const withScore = { ...entry.video, _algoScore: entry.score };
    const cid = entry.video.userId;
    const count = creatorCount.get(cid) || 0;
    const prevCreator = result.length > 0 ? result[result.length - 1].userId : null;
    if (prevCreator === cid && diversityPenalty > 0) {
      deferred.push({ ...entry, video: withScore });
    } else if (count >= 2 && diversityPenalty >= 0.3) {
      deferred.push({ ...entry, video: withScore });
    } else {
      result.push(withScore);
      creatorCount.set(cid, count + 1);
    }
  }
  for (const entry of deferred) {
    result.push({ ...entry.video, _algoScore: entry.score });
  }
  return result;
};

/**
 * Score Video Replies by quality, freshness, topic relevance to parent reel, and creator diversity.
 */
export const rankVideoReplies = (
  replies: any[],
  parentText: string,
  algo: any,
  sortMode: string
): any[] => {
  if (sortMode === 'newest') return replies;

  const parentTokens = new Set(
    parentText
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2)
  );
  const likeW = algo?.replyLikeWeight ?? 2.0;
  const freshHours = Math.max(1, algo?.replyFreshnessHours ?? 72);
  const relW = algo?.replyRelevanceWeight ?? 1.8;

  const scored = replies.map((r) => {
    const ageHours = Math.max(0, (Date.now() - new Date(r.createdAt).getTime()) / (1000 * 60 * 60));
    const freshness = Math.max(0, 40 * (1 - ageHours / freshHours));
    const likeScore = (r.likeCount || 0) * likeW;
    const followBoost = r.isFollowing ? 15 : 0;

    const replyTokens = `${r.caption || ''}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2);
    const overlap = replyTokens.filter((t) => parentTokens.has(t)).length;
    const relevanceScore = overlap * 8 * relW;

    return { reply: r, score: freshness + likeScore + followBoost + relevanceScore };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.reply);
};

/**
 * PostgreSQL Full-Text Search video IDs with ranking score.
 */
export const searchVideoIdsFullText = async (query: string, limit = 30): Promise<Map<string, number>> => {
  const rankMap = new Map<string, number>();
  const clean = query.replace(/[@#]/g, ' ').trim();
  if (!clean) return rankMap;
  try {
    const rows = await prisma.$queryRaw<Array<{ id: string; rank: number }>>`
      SELECT id,
        ts_rank(
          to_tsvector('english', coalesce("title",'') || ' ' || coalesce("caption",'') || ' ' || coalesce("category",'')),
          plainto_tsquery('english', ${clean})
        ) AS rank
      FROM "Video"
      WHERE status = 'published'
        AND to_tsvector('english', coalesce("title",'') || ' ' || coalesce("caption",'') || ' ' || coalesce("category",'')) @@ plainto_tsquery('english', ${clean})
      ORDER BY rank DESC
      LIMIT ${limit};
    `;
    rows.forEach((r) => rankMap.set(r.id, Number(r.rank) || 0.1));
  } catch {
    // Fallback gracefully to standard Prisma LIKE matching
  }
  return rankMap;
};
