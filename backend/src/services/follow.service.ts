import { Server } from 'socket.io';
import prisma from '../prisma';
import { normalizeUsername } from '../utils/username';
import { sendExpoPushToUsers } from '../utils/push';

export type RelationshipStatus =
  | 'SELF'
  | 'BLOCKED'
  | 'MUTUAL'
  | 'FOLLOWING'
  | 'FOLLOWED_BY'
  | 'REQUESTED'
  | 'NOT_FOLLOWING';

export const createSlideRateLimiter = (maxRequests: number, windowMs: number) => {
  const buckets = new Map<string, number[]>();
  return (key: string): boolean => {
    const now = Date.now();
    const list = (buckets.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= maxRequests) {
      buckets.set(key, list);
      return false;
    }
    list.push(now);
    buckets.set(key, list);
    return true;
  };
};

export const resolveUserByIdentifier = async (identifier: string) => {
  const cleanHandle = normalizeUsername(identifier);
  return prisma.user.findFirst({
    where: {
      OR: [{ id: identifier }, ...(cleanHandle ? [{ username: cleanHandle }] : [])],
    },
    select: {
      id: true,
      username: true,
      fullName: true,
      accountType: true,
      followerCount: true,
      followingCount: true,
      isVerified: true,
      profile: {
        select: { avatarUrl: true, bio: true, locationVisibility: true },
      },
      chatSettings: {
        select: { allowMessageRequests: true },
      },
    },
  });
};

export const getBlockedUserIds = async (userId?: string | null): Promise<Set<string>> => {
  if (!userId) return new Set();
  const rows = await prisma.blockedUser.findMany({
    where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    select: { blockerId: true, blockedId: true },
  });
  const set = new Set<string>();
  for (const r of rows) {
    set.add(r.blockerId === userId ? r.blockedId : r.blockerId);
  }
  return set;
};

export const isBlockedPair = async (userA: string, userB: string): Promise<boolean> => {
  const row = await prisma.blockedUser.findFirst({
    where: {
      OR: [
        { blockerId: userA, blockedId: userB },
        { blockerId: userB, blockedId: userA },
      ],
    },
    select: { id: true },
  });
  return Boolean(row);
};

export const getBatchRelationshipMap = async (
  viewerId: string | null | undefined,
  targetIds: string[]
): Promise<Map<string, { status: RelationshipStatus; requestId: string | null; isFollowing: boolean; isFollower: boolean; canMessage: boolean }>> => {
  const result = new Map<
    string,
    { status: RelationshipStatus; requestId: string | null; isFollowing: boolean; isFollower: boolean; canMessage: boolean }
  >();
  const uniqueIds = Array.from(new Set(targetIds.filter(Boolean)));
  if (uniqueIds.length === 0) return result;

  if (!viewerId) {
    for (const id of uniqueIds) {
      result.set(id, {
        status: 'NOT_FOLLOWING',
        requestId: null,
        isFollowing: false,
        isFollower: false,
        canMessage: false,
      });
    }
    return result;
  }

  const [blocks, outgoingFollows, incomingFollows, pendingRequests] = await Promise.all([
    prisma.blockedUser.findMany({
      where: {
        OR: [
          { blockerId: viewerId, blockedId: { in: uniqueIds } },
          { blockerId: { in: uniqueIds }, blockedId: viewerId },
        ],
      },
      select: { blockerId: true, blockedId: true },
    }),
    prisma.follow.findMany({
      where: { followerId: viewerId, followingId: { in: uniqueIds } },
      select: { followingId: true },
    }),
    prisma.follow.findMany({
      where: { followerId: { in: uniqueIds }, followingId: viewerId },
      select: { followerId: true },
    }),
    prisma.followRequest.findMany({
      where: { requesterId: viewerId, targetUserId: { in: uniqueIds }, status: 'pending' },
      select: { id: true, targetUserId: true },
    }),
  ]);

  const blockedSet = new Set<string>();
  for (const b of blocks) {
    blockedSet.add(b.blockerId === viewerId ? b.blockedId : b.blockerId);
  }
  const followingSet = new Set(outgoingFollows.map((f) => f.followingId));
  const followerSet = new Set(incomingFollows.map((f) => f.followerId));
  const requestMap = new Map(pendingRequests.map((r) => [r.targetUserId, r.id]));

  for (const id of uniqueIds) {
    if (id === viewerId) {
      result.set(id, {
        status: 'SELF',
        requestId: null,
        isFollowing: false,
        isFollower: false,
        canMessage: false,
      });
      continue;
    }
    if (blockedSet.has(id)) {
      result.set(id, {
        status: 'BLOCKED',
        requestId: null,
        isFollowing: false,
        isFollower: false,
        canMessage: false,
      });
      continue;
    }

    const isFollowing = followingSet.has(id);
    const isFollower = followerSet.has(id);
    const pendingReqId = requestMap.get(id) || null;

    let status: RelationshipStatus = 'NOT_FOLLOWING';
    if (isFollowing && isFollower) status = 'MUTUAL';
    else if (isFollowing) status = 'FOLLOWING';
    else if (pendingReqId) status = 'REQUESTED';
    else if (isFollower) status = 'FOLLOWED_BY';

    result.set(id, {
      status,
      requestId: pendingReqId,
      isFollowing,
      isFollower,
      canMessage: true,
    });
  }

  return result;
};

export const getRelationshipStatus = async (
  viewerId: string | null | undefined,
  targetUserId: string
) => {
  const map = await getBatchRelationshipMap(viewerId, [targetUserId]);
  return (
    map.get(targetUserId) || {
      status: 'NOT_FOLLOWING' as RelationshipStatus,
      requestId: null,
      isFollowing: false,
      isFollower: false,
      canMessage: Boolean(viewerId && viewerId !== targetUserId),
    }
  );
};

export const canViewerAccessPrivateAccount = async (
  viewerId: string | null | undefined,
  targetUserId: string,
  accountType?: string
): Promise<boolean> => {
  if (viewerId && viewerId === targetUserId) return true;
  let resolvedType = accountType;
  if (!resolvedType) {
    const u = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { accountType: true },
    });
    resolvedType = u?.accountType || 'public';
  }
  if (resolvedType !== 'private') return true;
  if (!viewerId) return false;
  if (await isBlockedPair(viewerId, targetUserId)) return false;

  const follow = await prisma.follow.findUnique({
    where: { followerId_followingId: { followerId: viewerId, followingId: targetUserId } },
    select: { id: true },
  });
  return Boolean(follow);
};

const emitDeduplicatedFollowNotification = async (
  io: Server | undefined,
  params: {
    userId: string;
    actorId: string;
    type: 'follow' | 'follow_request' | 'follow_accepted';
    title: string;
    body: string;
    referenceId: string;
  }
) => {
  try {
    const recipientPrefs = await prisma.userChatSettings.findUnique({
      where: { userId: params.userId },
      select: { followNotificationsEnabled: true },
    });
    if (recipientPrefs && recipientPrefs.followNotificationsEnabled === false) {
      return;
    }

    const existing = await prisma.notification.findFirst({
      where: {
        userId: params.userId,
        actorId: params.actorId,
        type: params.type,
        isRead: false,
      },
    });
    const notif = existing
      ? await prisma.notification.update({
          where: { id: existing.id },
          data: { title: params.title, body: params.body, referenceId: params.referenceId, createdAt: new Date() },
        })
      : await prisma.notification.create({
          data: {
            userId: params.userId,
            actorId: params.actorId,
            type: params.type,
            title: params.title,
            body: params.body,
            referenceId: params.referenceId,
          },
        });
    io?.to(`user:${params.userId}`).emit('notification:new', notif);
    void sendExpoPushToUsers([params.userId], {
      title: params.title,
      body: params.body,
      data: { type: params.type, referenceId: params.referenceId },
    });
  } catch (err) {
    console.warn('Follow notification error:', err);
  }
};

export const followOrRequestUser = async (
  actorId: string,
  targetIdentifier: string,
  io?: Server
) => {
  const target = await resolveUserByIdentifier(targetIdentifier);
  if (!target) {
    throw Object.assign(new Error('User not found'), { statusCode: 404 });
  }
  if (target.id === actorId) {
    throw Object.assign(new Error('You cannot follow yourself'), { statusCode: 400 });
  }
  if (await isBlockedPair(actorId, target.id)) {
    throw Object.assign(new Error('Action unavailable for blocked accounts'), { statusCode: 403 });
  }

  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: { id: true, username: true, fullName: true, followerCount: true, followingCount: true },
  });
  if (!actor) {
    throw Object.assign(new Error('Authenticated user not found'), { statusCode: 401 });
  }

  const existingFollow = await prisma.follow.findUnique({
    where: { followerId_followingId: { followerId: actorId, followingId: target.id } },
    select: { id: true },
  });
  if (existingFollow) {
    const rel = await getRelationshipStatus(actorId, target.id);
    return {
      action: 'already_following' as const,
      isFollowing: true,
      relationshipStatus: rel.status,
      requestId: null,
      followerCount: target.followerCount,
      followingCount: actor.followingCount,
    };
  }

  // Private account -> create/re-open pending FollowRequest
  if (target.accountType === 'private') {
    const request = await prisma.$transaction(async (tx) => {
      const existingReq = await tx.followRequest.findUnique({
        where: { requesterId_targetUserId: { requesterId: actorId, targetUserId: target.id } },
      });
      if (existingReq) {
        if (existingReq.status === 'pending') return existingReq;
        return tx.followRequest.update({
          where: { id: existingReq.id },
          data: { status: 'pending' },
        });
      }
      return tx.followRequest.create({
        data: {
          requesterId: actorId,
          targetUserId: target.id,
          status: 'pending',
        },
      });
    });

    await emitDeduplicatedFollowNotification(io, {
      userId: target.id,
      actorId,
      type: 'follow_request',
      title: 'Follow Request',
      body: `@${actor.username} requested to follow you.`,
      referenceId: request.id,
    });

    io?.to(`user:${target.id}`).emit('follow_request:new', {
      requestId: request.id,
      requesterId: actorId,
      targetUserId: target.id,
    });

    return {
      action: 'requested' as const,
      isFollowing: false,
      relationshipStatus: 'REQUESTED' as RelationshipStatus,
      requestId: request.id,
      followerCount: target.followerCount,
      followingCount: actor.followingCount,
    };
  }

  // Public account -> follow immediately inside transaction
  const counts = await prisma.$transaction(async (tx) => {
    const check = await tx.follow.findUnique({
      where: { followerId_followingId: { followerId: actorId, followingId: target.id } },
      select: { id: true },
    });
    if (!check) {
      await tx.follow.create({
        data: { followerId: actorId, followingId: target.id },
      });
      const updatedTarget = await tx.user.update({
        where: { id: target.id },
        data: { followerCount: { increment: 1 } },
        select: { followerCount: true },
      });
      const updatedActor = await tx.user.update({
        where: { id: actorId },
        data: { followingCount: { increment: 1 } },
        select: { followingCount: true },
      });
      await tx.followRequest.updateMany({
        where: { requesterId: actorId, targetUserId: target.id, status: 'pending' },
        data: { status: 'accepted' },
      });
      return {
        followerCount: updatedTarget.followerCount,
        followingCount: updatedActor.followingCount,
      };
    }
    return {
      followerCount: target.followerCount,
      followingCount: actor.followingCount,
    };
  });

  const rel = await getRelationshipStatus(actorId, target.id);

  await emitDeduplicatedFollowNotification(io, {
    userId: target.id,
    actorId,
    type: 'follow',
    title: 'New Follower',
    body: `@${actor.username} started following you.`,
    referenceId: actorId,
  });

  const payload = {
    followerId: actorId,
    followingId: target.id,
    followerCount: counts.followerCount,
    followingCount: counts.followingCount,
    relationshipStatus: rel.status,
  };
  io?.to(`user:${target.id}`).emit('follow:new', payload);
  io?.to(`user:${actorId}`).emit('follow:new', payload);

  return {
    action: 'followed' as const,
    isFollowing: true,
    relationshipStatus: rel.status,
    requestId: null,
    followerCount: counts.followerCount,
    followingCount: counts.followingCount,
  };
};

export const unfollowOrCancelRequest = async (
  actorId: string,
  targetIdentifier: string,
  io?: Server
) => {
  const target = await resolveUserByIdentifier(targetIdentifier);
  if (!target) {
    throw Object.assign(new Error('User not found'), { statusCode: 404 });
  }
  if (target.id === actorId) {
    throw Object.assign(new Error('Invalid action on yourself'), { statusCode: 400 });
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const deletedFollow = await tx.follow.deleteMany({
      where: { followerId: actorId, followingId: target.id },
    });

    let targetCount = target.followerCount;
    const actorRow = await tx.user.findUnique({
      where: { id: actorId },
      select: { followingCount: true },
    });
    let actorCount = actorRow?.followingCount || 0;

    if (deletedFollow.count > 0) {
      targetCount = Math.max(0, target.followerCount - 1);
      actorCount = Math.max(0, actorCount - 1);
      await tx.user.update({
        where: { id: target.id },
        data: { followerCount: targetCount },
      });
      await tx.user.update({
        where: { id: actorId },
        data: { followingCount: actorCount },
      });
    }

    const cancelledReq = await tx.followRequest.updateMany({
      where: { requesterId: actorId, targetUserId: target.id, status: 'pending' },
      data: { status: 'cancelled' },
    });

    return {
      removedFollow: deletedFollow.count > 0,
      cancelledRequest: cancelledReq.count > 0,
      followerCount: targetCount,
      followingCount: actorCount,
    };
  });

  const rel = await getRelationshipStatus(actorId, target.id);

  if (outcome.removedFollow) {
    const payload = {
      followerId: actorId,
      followingId: target.id,
      followerCount: outcome.followerCount,
      followingCount: outcome.followingCount,
    };
    io?.to(`user:${target.id}`).emit('follow:removed', payload);
    io?.to(`user:${actorId}`).emit('follow:removed', payload);
  }
  if (outcome.cancelledRequest) {
    io?.to(`user:${target.id}`).emit('follow_request:rejected', {
      requesterId: actorId,
      targetUserId: target.id,
      cancelled: true,
    });
  }

  return {
    action: outcome.removedFollow ? 'unfollowed' : outcome.cancelledRequest ? 'cancelled' : 'noop',
    isFollowing: false,
    relationshipStatus: rel.status,
    followerCount: outcome.followerCount,
    followingCount: outcome.followingCount,
  };
};

export const acceptFollowRequest = async (
  targetUserId: string,
  requestId: string,
  io?: Server
) => {
  const existing = await prisma.followRequest.findUnique({
    where: { id: requestId },
    include: {
      requester: { select: { id: true, username: true, fullName: true, followingCount: true } },
      targetUser: { select: { id: true, username: true, fullName: true, followerCount: true } },
    },
  });
  if (!existing || existing.targetUserId !== targetUserId) {
    throw Object.assign(new Error('Follow request not found'), { statusCode: 404 });
  }
  if (existing.status !== 'pending') {
    throw Object.assign(new Error(`Follow request already ${existing.status}`), { statusCode: 409 });
  }
  if (await isBlockedPair(existing.requesterId, existing.targetUserId)) {
    throw Object.assign(new Error('Cannot accept request from blocked user'), { statusCode: 403 });
  }

  const counts = await prisma.$transaction(async (tx) => {
    const updatedReq = await tx.followRequest.updateMany({
      where: { id: requestId, targetUserId, status: 'pending' },
      data: { status: 'accepted' },
    });
    if (updatedReq.count === 0) {
      throw Object.assign(new Error('Follow request already handled'), { statusCode: 409 });
    }

    const already = await tx.follow.findUnique({
      where: {
        followerId_followingId: {
          followerId: existing.requesterId,
          followingId: existing.targetUserId,
        },
      },
      select: { id: true },
    });

    if (!already) {
      await tx.follow.create({
        data: {
          followerId: existing.requesterId,
          followingId: existing.targetUserId,
        },
      });
      const tUser = await tx.user.update({
        where: { id: existing.targetUserId },
        data: { followerCount: { increment: 1 } },
        select: { followerCount: true },
      });
      const rUser = await tx.user.update({
        where: { id: existing.requesterId },
        data: { followingCount: { increment: 1 } },
        select: { followingCount: true },
      });
      return {
        followerCount: tUser.followerCount,
        followingCount: rUser.followingCount,
      };
    }

    return {
      followerCount: existing.targetUser.followerCount,
      followingCount: existing.requester.followingCount,
    };
  });

  await emitDeduplicatedFollowNotification(io, {
    userId: existing.requesterId,
    actorId: existing.targetUserId,
    type: 'follow_accepted',
    title: 'Request Accepted',
    body: `@${existing.targetUser.username} accepted your follow request.`,
    referenceId: existing.targetUserId,
  });

  const payload = {
    requestId,
    followerId: existing.requesterId,
    followingId: existing.targetUserId,
    followerCount: counts.followerCount,
    followingCount: counts.followingCount,
  };
  io?.to(`user:${existing.requesterId}`).emit('follow_request:accepted', payload);
  io?.to(`user:${existing.targetUserId}`).emit('follow_request:accepted', payload);
  io?.to(`user:${existing.requesterId}`).emit('follow:new', payload);
  io?.to(`user:${existing.targetUserId}`).emit('follow:new', payload);

  return { success: true, ...payload };
};

export const rejectFollowRequest = async (
  targetUserId: string,
  requestId: string,
  io?: Server
) => {
  const existing = await prisma.followRequest.findUnique({
    where: { id: requestId },
  });
  if (!existing || existing.targetUserId !== targetUserId) {
    throw Object.assign(new Error('Follow request not found'), { statusCode: 404 });
  }
  if (existing.status === 'pending') {
    await prisma.followRequest.update({
      where: { id: requestId },
      data: { status: 'rejected' },
    });
  }

  io?.to(`user:${existing.requesterId}`).emit('follow_request:rejected', {
    requestId,
    requesterId: existing.requesterId,
    targetUserId: existing.targetUserId,
  });
  io?.to(`user:${existing.targetUserId}`).emit('follow_request:rejected', {
    requestId,
    requesterId: existing.requesterId,
    targetUserId: existing.targetUserId,
  });

  return { success: true };
};

export const cancelFollowRequest = async (
  requesterId: string,
  requestId: string,
  io?: Server
) => {
  const existing = await prisma.followRequest.findUnique({
    where: { id: requestId },
  });
  if (!existing || existing.requesterId !== requesterId) {
    throw Object.assign(new Error('Follow request not found'), { statusCode: 404 });
  }
  if (existing.status === 'pending') {
    await prisma.followRequest.update({
      where: { id: requestId },
      data: { status: 'cancelled' },
    });
  }

  io?.to(`user:${existing.targetUserId}`).emit('follow_request:rejected', {
    requestId,
    requesterId: existing.requesterId,
    targetUserId: existing.targetUserId,
    cancelled: true,
  });

  return { success: true };
};

export const blockUserAndCleanupFollows = async (
  blockerId: string,
  blockedId: string,
  io?: Server
) => {
  if (blockerId === blockedId) {
    throw Object.assign(new Error('Cannot block yourself'), { statusCode: 400 });
  }

  const cleanup = await prisma.$transaction(async (tx) => {
    await tx.blockedUser.upsert({
      where: { blockerId_blockedId: { blockerId, blockedId } },
      update: {},
      create: { blockerId, blockedId },
    });

    const aFollowsB = await tx.follow.deleteMany({
      where: { followerId: blockerId, followingId: blockedId },
    });
    const bFollowsA = await tx.follow.deleteMany({
      where: { followerId: blockedId, followingId: blockerId },
    });

    if (aFollowsB.count > 0 || bFollowsA.count > 0) {
      const [blockerCounts, blockedCounts] = await Promise.all([
        tx.user.findUnique({ where: { id: blockerId }, select: { followerCount: true, followingCount: true } }),
        tx.user.findUnique({ where: { id: blockedId }, select: { followerCount: true, followingCount: true } }),
      ]);
      if (blockerCounts) {
        await tx.user.update({
          where: { id: blockerId },
          data: {
            followingCount: Math.max(0, blockerCounts.followingCount - aFollowsB.count),
            followerCount: Math.max(0, blockerCounts.followerCount - bFollowsA.count),
          },
        });
      }
      if (blockedCounts) {
        await tx.user.update({
          where: { id: blockedId },
          data: {
            followerCount: Math.max(0, blockedCounts.followerCount - aFollowsB.count),
            followingCount: Math.max(0, blockedCounts.followingCount - bFollowsA.count),
          },
        });
      }
    }

    await tx.followRequest.updateMany({
      where: {
        OR: [
          { requesterId: blockerId, targetUserId: blockedId, status: 'pending' },
          { requesterId: blockedId, targetUserId: blockerId, status: 'pending' },
        ],
      },
      data: { status: 'cancelled' },
    });

    return { removedAny: aFollowsB.count > 0 || bFollowsA.count > 0 };
  });

  if (cleanup.removedAny) {
    io?.to(`user:${blockerId}`).emit('follow:removed', { followerId: blockerId, followingId: blockedId });
    io?.to(`user:${blockedId}`).emit('follow:removed', { followerId: blockedId, followingId: blockerId });
  }
  io?.to(`user:${blockerId}`).emit('relationship:updated', { type: 'blocked', blockerId, blockedId });
  io?.to(`user:${blockedId}`).emit('relationship:updated', { type: 'blocked', blockerId, blockedId });
};

export const removeFollower = async (
  ownerUserId: string,
  followerIdentifier: string,
  io?: Server
) => {
  const target = await resolveUserByIdentifier(followerIdentifier);
  if (!target) {
    throw Object.assign(new Error('User not found'), { statusCode: 404 });
  }
  if (target.id === ownerUserId) {
    throw Object.assign(new Error('Cannot remove yourself'), { statusCode: 400 });
  }

  const result = await prisma.$transaction(async (tx) => {
    const deleted = await tx.follow.deleteMany({
      where: { followerId: target.id, followingId: ownerUserId },
    });

    if (deleted.count > 0) {
      const [ownerUser, followerUser] = await Promise.all([
        tx.user.findUnique({ where: { id: ownerUserId }, select: { followerCount: true } }),
        tx.user.findUnique({ where: { id: target.id }, select: { followingCount: true } }),
      ]);
      const nextFollowerCount = Math.max(0, (ownerUser?.followerCount ?? 1) - deleted.count);
      const nextFollowingCount = Math.max(0, (followerUser?.followingCount ?? 1) - deleted.count);
      await tx.user.update({
        where: { id: ownerUserId },
        data: { followerCount: nextFollowerCount },
      });
      await tx.user.update({
        where: { id: target.id },
        data: { followingCount: nextFollowingCount },
      });
      return { removed: true, followerCount: nextFollowerCount, followingCount: nextFollowingCount };
    }

    const ownerUser = await tx.user.findUnique({
      where: { id: ownerUserId },
      select: { followerCount: true },
    });
    return {
      removed: false,
      followerCount: ownerUser?.followerCount ?? 0,
      followingCount: target.followingCount ?? 0,
    };
  });

  if (result.removed) {
    const payload = {
      followerId: target.id,
      followingId: ownerUserId,
      followerCount: result.followerCount,
      followingCount: result.followingCount,
      removedByOwner: true,
    };
    io?.to(`user:${ownerUserId}`).emit('follow:removed', payload);
    io?.to(`user:${target.id}`).emit('follow:removed', payload);
  }

  return { success: true, ...result };
};

/**
 * Ensure denormalized followerCount / followingCount match actual Follow rows on startup.
 */
export const syncAllFollowCounters = async () => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        followerCount: true,
        followingCount: true,
        _count: { select: { followers: true, following: true } },
      },
    });
    for (const u of users) {
      if (u.followerCount !== u._count.followers || u.followingCount !== u._count.following) {
        await prisma.user.update({
          where: { id: u.id },
          data: {
            followerCount: u._count.followers,
            followingCount: u._count.following,
          },
        });
      }
    }
  } catch (err) {
    console.warn('Follow counter backfill warning:', (err as any)?.message || err);
  }
};
