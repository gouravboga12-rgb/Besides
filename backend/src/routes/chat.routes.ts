import { Router, Request, Response, NextFunction } from 'express';
import prisma from '../prisma';
import { authenticateToken, AuthenticatedRequest } from '../middleware/auth';
import { upload } from '../utils/upload';
import {
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  deleteManyFromS3,
  isS3Configured,
  uploadFileToStorage,
  uploadPrivateChatFileToS3,
  validateChatMedia,
} from '../utils/s3';
import { normalizeUsername } from '../utils/username';
import { getCachedAppConfig, getCachedUserAuthState } from '../services/configCache';
import {
  formatMessageDto,
  getMembership,
  isBlockedBetween,
  markConversationDelivered,
  markConversationRead,
  MESSAGE_INCLUDE,
  persistChatMessage,
} from '../services/chat.service';
import { blockUserAndCleanupFollows } from '../services/follow.service';
import { isUserActivelyViewing, pushMessageNotification } from '../sockets/chat.socket';

const router = Router();

// Lightweight sliding-window rate limiter per authenticated user
const rateWindows = new Map<string, number[]>();
const rateLimit = (maxRequests: number, windowMs: number) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const key = `${req.userId || req.ip}:${req.baseUrl}${req.route?.path || ''}`;
    const now = Date.now();
    const recent = (rateWindows.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      return res.status(429).json({ success: false, message: 'Too many requests, please slow down' });
    }
    recent.push(now);
    rateWindows.set(key, recent);
    return next();
  };
};

const formatConversationForUser = (conv: any, userId: string, onlineIds?: Set<string>) => {
  const currentMember = conv.members.find((m: any) => m.userId === userId);
  const otherMembers = conv.members.filter((m: any) => m.userId !== userId);
  const isDirect = !conv.isGroup;
  const otherUser = isDirect && otherMembers.length > 0 ? otherMembers[0].user : null;
  const lastMsg = conv.messages?.[0] || null;
  const pendingReq = conv.messageRequests?.find(
    (r: any) => r.recipientId === userId && r.status === 'pending'
  );
  const outgoingPendingReq = conv.messageRequests?.find(
    (r: any) => r.senderId === userId && r.status === 'pending'
  );

  const otherCanShowOnline = otherUser?.chatSettings?.showOnlineStatus ?? true;
  const isOtherOnline =
    Boolean(otherUser && otherCanShowOnline && onlineIds?.has(otherUser.id));

  let lastMessagePreview = null;
  if (lastMsg) {
    const deleted = Boolean(lastMsg.deletedAt);
    lastMessagePreview = {
      id: lastMsg.id,
      messageType: deleted ? 'deleted' : lastMsg.messageType,
      text: deleted
        ? 'Message deleted'
        : lastMsg.text ||
          (lastMsg.videoReferenceId
            ? 'Shared a Reel'
            : lastMsg.mediaType
              ? `Sent a ${lastMsg.mediaType}`
              : ''),
      mediaType: deleted ? null : lastMsg.mediaType,
      videoReferenceId: deleted ? null : lastMsg.videoReferenceId,
      createdAt: lastMsg.createdAt,
      senderName: lastMsg.sender?.fullName || lastMsg.sender?.username || 'User',
      isSelf: lastMsg.senderId === userId,
    };
  }

  return {
    id: conv.id,
    isGroup: conv.isGroup,
    name: conv.isGroup ? conv.name || 'Group Chat' : otherUser?.fullName || 'User',
    avatarUrl: conv.isGroup ? conv.avatarUrl : otherUser?.profile?.avatarUrl || null,
    unreadCount: currentMember?.unreadCount || 0,
    isMuted: Boolean(currentMember?.isMuted),
    role: currentMember?.role || 'member',
    isRequest: Boolean(pendingReq),
    requestId: pendingReq?.id || null,
    isOutgoingRequest: Boolean(outgoingPendingReq),
    isOnline: isOtherOnline,
    otherUser: otherUser
      ? {
          id: otherUser.id,
          username: otherUser.username,
          fullName: otherUser.fullName,
          avatarUrl: otherUser.profile?.avatarUrl || null,
          isOnline: isOtherOnline,
          lastSeenAt:
            otherUser.chatSettings?.showLastSeen !== false
              ? otherUser.chatSettings?.lastSeenAt || null
              : null,
        }
      : null,
    members: conv.members.map((m: any) => ({
      id: m.user.id,
      username: m.user.username,
      fullName: m.user.fullName,
      avatarUrl: m.user.profile?.avatarUrl || null,
      role: m.role,
    })),
    lastMessage: lastMessagePreview,
    lastMessageAt: conv.lastMessageAt || conv.updatedAt,
    updatedAt: conv.updatedAt,
  };
};

// ==================== 1. CHAT PRIVACY SETTINGS ====================
router.get('/settings', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const settings = await prisma.userChatSettings.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });
    return res.json({ success: true, settings });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load chat settings' });
  }
});

router.put('/settings', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const {
      showOnlineStatus,
      showLastSeen,
      readReceiptsEnabled,
      allowMessageRequests,
      showMessagePreviewInPush,
      followNotificationsEnabled,
    } = req.body || {};

    const settings = await prisma.userChatSettings.upsert({
      where: { userId },
      update: {
        ...(showOnlineStatus !== undefined ? { showOnlineStatus: Boolean(showOnlineStatus) } : {}),
        ...(showLastSeen !== undefined ? { showLastSeen: Boolean(showLastSeen) } : {}),
        ...(readReceiptsEnabled !== undefined ? { readReceiptsEnabled: Boolean(readReceiptsEnabled) } : {}),
        ...(allowMessageRequests !== undefined ? { allowMessageRequests: Boolean(allowMessageRequests) } : {}),
        ...(showMessagePreviewInPush !== undefined
          ? { showMessagePreviewInPush: Boolean(showMessagePreviewInPush) }
          : {}),
        ...(followNotificationsEnabled !== undefined
          ? { followNotificationsEnabled: Boolean(followNotificationsEnabled) }
          : {}),
      },
      create: {
        userId,
        showOnlineStatus: showOnlineStatus !== undefined ? Boolean(showOnlineStatus) : true,
        showLastSeen: showLastSeen !== undefined ? Boolean(showLastSeen) : true,
        readReceiptsEnabled: readReceiptsEnabled !== undefined ? Boolean(readReceiptsEnabled) : true,
        allowMessageRequests: allowMessageRequests !== undefined ? Boolean(allowMessageRequests) : true,
        showMessagePreviewInPush:
          showMessagePreviewInPush !== undefined ? Boolean(showMessagePreviewInPush) : true,
        followNotificationsEnabled:
          followNotificationsEnabled !== undefined ? Boolean(followNotificationsEnabled) : true,
      },
    });
    return res.json({ success: true, settings });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update chat settings' });
  }
});

// ==================== 2. BLOCK / UNBLOCK USERS ====================
router.get('/blocked', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const rows = await prisma.blockedUser.findMany({
      where: { blockerId: userId },
      include: {
        blocked: {
          select: {
            id: true,
            username: true,
            fullName: true,
            profile: { select: { avatarUrl: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({
      success: true,
      blockedUsers: rows.map((r) => ({
        id: r.blocked.id,
        username: r.blocked.username,
        fullName: r.blocked.fullName,
        avatarUrl: r.blocked.profile?.avatarUrl || null,
        blockedAt: r.createdAt,
      })),
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to fetch blocked users' });
  }
});

router.post('/block/:targetUserId', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { targetUserId } = req.params;
    await blockUserAndCleanupFollows(userId, targetUserId, req.app.locals.io);
    return res.json({ success: true, blocked: true, message: 'User blocked' });
  } catch (err: any) {
    return res
      .status(err?.statusCode || 500)
      .json({ success: false, message: err?.message || 'Failed to block user' });
  }
});

router.delete('/block/:targetUserId', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { targetUserId } = req.params;
    await prisma.blockedUser.deleteMany({
      where: { blockerId: userId, blockedId: targetUserId },
    });
    req.app.locals.io?.to(`user:${userId}`).emit('relationship:updated', {
      type: 'unblocked',
      blockerId: userId,
      blockedId: targetUserId,
    });
    req.app.locals.io?.to(`user:${targetUserId}`).emit('relationship:updated', {
      type: 'unblocked',
      blockerId: userId,
      blockedId: targetUserId,
    });
    return res.json({ success: true, blocked: false, message: 'User unblocked' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to unblock user' });
  }
});

// ==================== 3. MESSAGE REQUESTS ====================
router.get('/requests', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const requests = await prisma.messageRequest.findMany({
      where: { recipientId: userId, status: 'pending' },
      include: {
        sender: {
          select: {
            id: true,
            username: true,
            fullName: true,
            profile: { select: { avatarUrl: true } },
          },
        },
        conversation: {
          include: {
            messages: { take: 1, orderBy: { createdAt: 'desc' } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ success: true, requests });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load message requests' });
  }
});

router.post('/requests/:requestId/respond', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { requestId } = req.params;
    const action = req.body?.action === 'decline' ? 'declined' : 'accepted';

    const existing = await prisma.messageRequest.findFirst({
      where: { id: requestId, recipientId: userId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Message request not found' });
    }

    const updated = await prisma.messageRequest.update({
      where: { id: requestId },
      data: { status: action },
    });
    return res.json({ success: true, request: updated });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to respond to request' });
  }
});

// Sender cancels an outgoing pending message request before acceptance
router.delete('/requests/:conversationId/cancel', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { conversationId } = req.params;
    const pending = await prisma.messageRequest.findFirst({
      where: { conversationId, senderId: userId, status: 'pending' },
    });
    if (!pending) {
      return res.status(404).json({ success: false, message: 'Pending request not found' });
    }

    await prisma.$transaction(async (tx) => {
      await tx.messageRequest.update({
        where: { id: pending.id },
        data: { status: 'declined' },
      });
      await tx.conversationMember.deleteMany({ where: { conversationId } });
      await tx.conversation.deleteMany({ where: { id: conversationId } });
    });

    req.app.locals.io?.to(`user:${pending.recipientId}`).emit('conversation:updated', { conversationId });
    return res.json({ success: true, message: 'Message request cancelled' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to cancel message request' });
  }
});

// ==================== 4. PRE-SIGNED PRIVATE S3 MEDIA UPLOAD & DOWNLOAD ====================
router.post(
  '/media/presign',
  authenticateToken,
  rateLimit(30, 60_000),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const appCfg = await getCachedAppConfig();
      if (!appCfg.platform.chatServiceEnabled) {
        return res.status(503).json({
          success: false,
          code: 'CHAT_DISABLED',
          message: 'Messaging is temporarily paused by the administrator.',
        });
      }
      if (!appCfg.platform.chatMediaEnabled) {
        return res.status(403).json({
          success: false,
          code: 'CHAT_MEDIA_DISABLED',
          message: 'Media attachments in chat are temporarily disabled.',
        });
      }
      const userId = req.userId!;
      const { conversationId, filename, contentType, sizeBytes, mediaType } = req.body || {};
      if (!conversationId || !filename || !contentType) {
        return res.status(400).json({
          success: false,
          message: 'conversationId, filename, and contentType are required',
        });
      }

      const member = await getMembership(String(conversationId), userId);
      if (!member) {
        return res.status(403).json({ success: false, message: 'You are not a member of this conversation' });
      }

      const validation = validateChatMedia(String(contentType), Number(sizeBytes || 1), mediaType);
      if (!validation.valid) {
        return res.status(400).json({ success: false, message: validation.reason });
      }

      if (!isS3Configured()) {
        return res.status(503).json({
          success: false,
          s3Configured: false,
          message: 'Direct S3 presign unavailable; use multipart upload fallback',
        });
      }

      const presigned = await createPresignedUploadUrl(
        `chat/${conversationId}`,
        String(filename),
        String(contentType)
      );

      const mediaRecord = await prisma.chatMedia.create({
        data: {
          uploaderId: userId,
          conversationId: String(conversationId),
          s3Key: presigned.key,
          mediaType: validation.mediaType,
          mimeType: String(contentType).split(';')[0].trim().toLowerCase(),
          fileName: String(filename),
          sizeBytes: Number(sizeBytes || 0),
        },
      });

      return res.json({
        success: true,
        mediaId: mediaRecord.id,
        uploadUrl: presigned.uploadUrl,
        s3Key: presigned.key,
        mediaType: validation.mediaType,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error?.message || 'Failed to create upload URL' });
    }
  }
);

router.get('/media/:mediaId/url', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { mediaId } = req.params;

    const media = await prisma.chatMedia.findUnique({ where: { id: mediaId } });
    if (!media) {
      return res.status(404).json({ success: false, message: 'Media not found' });
    }

    const member = await getMembership(media.conversationId, userId);
    if (!member) {
      return res.status(403).json({ success: false, message: 'Unauthorized media access' });
    }

    const signedUrl = await createPresignedDownloadUrl(media.s3Key, 900);
    return res.json({
      success: true,
      url: signedUrl,
      mediaType: media.mediaType,
      mimeType: media.mimeType,
      fileName: media.fileName,
      expiresInSeconds: 900,
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to generate media download URL' });
  }
});

// ==================== 5. CONVERSATIONS LIST & DIRECT/GROUP MANAGEMENT ====================
router.get('/conversations', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const now = new Date();
    void prisma.userChatSettings
      .upsert({
        where: { userId },
        update: { lastSeenAt: now },
        create: { userId, lastSeenAt: now },
      })
      .catch(() => {});
    const filter = (req.query.filter as string) || 'all'; // 'all' | 'direct' | 'groups' | 'requests'
    const search = ((req.query.q as string) || '').trim().toLowerCase();

    const blockedRows = await prisma.blockedUser.findMany({
      where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
      select: { blockerId: true, blockedId: true },
    });
    const blockedSet = new Set<string>();
    for (const r of blockedRows) {
      blockedSet.add(r.blockerId === userId ? r.blockedId : r.blockerId);
    }

    const whereClause: any = {
      members: { some: { userId } },
      ...(filter === 'direct' ? { isGroup: false } : {}),
      ...(filter === 'groups' ? { isGroup: true } : {}),
    };

    const conversations = await prisma.conversation.findMany({
      where: whereClause,
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
      include: {
        members: {
          include: {
            user: {
              select: {
                id: true,
                username: true,
                fullName: true,
                profile: true,
                chatSettings: true,
              },
            },
          },
        },
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: {
            sender: { select: { id: true, username: true, fullName: true } },
          },
        },
        messageRequests: {
          where: { recipientId: userId },
        },
      },
    });

    const onlineIds: Set<string> = req.app.locals.onlineUserIds || new Set<string>();

    const formatted = conversations
      .filter((conv) => {
        if (!conv.isGroup) {
          const other = conv.members.find((m) => m.userId !== userId);
          if (other && blockedSet.has(other.userId)) return false;
          const declined = conv.messageRequests.some(
            (r) => r.recipientId === userId && r.status === 'declined'
          );
          if (declined) return false;
        }
        const isPendingRequest = conv.messageRequests.some(
          (r) => r.recipientId === userId && r.status === 'pending'
        );
        if (filter === 'requests') return isPendingRequest;
        if (filter !== 'all' && isPendingRequest) return false;
        return true;
      })
      .map((conv) => formatConversationForUser(conv, userId, onlineIds))
      .filter((c) => {
        if (!search) return true;
        return (
          c.name.toLowerCase().includes(search) ||
          (c.otherUser?.username || '').toLowerCase().includes(search) ||
          (c.lastMessage?.text || '').toLowerCase().includes(search)
        );
      });

    return res.json({ success: true, conversations: formatted });
  } catch (error: any) {
    console.error('List conversations error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Create or open 1-to-1 conversation by userId OR @username
router.post('/direct/:target', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const rawTarget = req.params.target;
    const cleanHandle = normalizeUsername(rawTarget);

    const targetUser = await prisma.user.findFirst({
      where: {
        OR: [{ id: rawTarget }, ...(cleanHandle ? [{ username: cleanHandle }] : [])],
      },
      include: { chatSettings: true, profile: true },
    });

    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (targetUser.id === userId) {
      return res.status(400).json({ success: false, message: 'Cannot chat with yourself' });
    }

    if (await isBlockedBetween(userId, targetUser.id)) {
      return res.status(403).json({ success: false, message: 'Messaging unavailable with this user' });
    }

    const existing = await prisma.conversation.findFirst({
      where: {
        isGroup: false,
        AND: [
          { members: { some: { userId } } },
          { members: { some: { userId: targetUser.id } } },
        ],
      },
      include: {
        members: {
          include: {
            user: {
              select: { id: true, username: true, fullName: true, profile: true, chatSettings: true },
            },
          },
        },
        messages: { take: 1, orderBy: { createdAt: 'desc' }, include: { sender: true } },
        messageRequests: true,
      },
    });

    const onlineIds: Set<string> = req.app.locals.onlineUserIds || new Set<string>();
    if (existing) {
      return res.json({
        success: true,
        conversation: formatConversationForUser(existing, userId, onlineIds),
      });
    }

    // Check if sender follows recipient (or recipient follows sender) to determine Message Request status
    const isConnected = await prisma.follow.findFirst({
      where: {
        OR: [
          { followerId: userId, followingId: targetUser.id },
          { followerId: targetUser.id, followingId: userId },
        ],
      },
      select: { id: true },
    });

    if (!isConnected && targetUser.chatSettings && targetUser.chatSettings.allowMessageRequests === false) {
      return res.status(403).json({
        success: false,
        message: `@${targetUser.username} only accepts messages from connections`,
      });
    }

    const newConv = await prisma.$transaction(async (tx) => {
      const conv = await tx.conversation.create({
        data: {
          isGroup: false,
          createdById: userId,
          members: {
            create: [
              { userId, role: 'member' },
              { userId: targetUser.id, role: 'member' },
            ],
          },
        },
        include: {
          members: {
            include: {
              user: {
                select: { id: true, username: true, fullName: true, profile: true, chatSettings: true },
              },
            },
          },
          messages: true,
          messageRequests: true,
        },
      });

      if (!isConnected) {
        await tx.messageRequest.create({
          data: {
            conversationId: conv.id,
            senderId: userId,
            recipientId: targetUser.id,
            status: 'pending',
          },
        });
      }

      return conv;
    });

    return res.status(201).json({
      success: true,
      conversation: formatConversationForUser(newConv, userId, onlineIds),
    });
  } catch (error: any) {
    console.error('Direct conversation error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Create Group Chat
router.post('/groups', authenticateToken, upload.single('avatar'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const appCfg = await getCachedAppConfig();
    if (!appCfg.platform.chatServiceEnabled) {
      return res.status(503).json({
        success: false,
        code: 'CHAT_DISABLED',
        message: 'Messaging is temporarily paused by the administrator.',
      });
    }
    if (!appCfg.platform.chatGroupsEnabled) {
      return res.status(403).json({
        success: false,
        code: 'CHAT_GROUPS_DISABLED',
        message: 'Creating new group chats is temporarily disabled by the administrator.',
      });
    }
    const userId = req.userId!;
    const { name, memberIds: rawMemberIds } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Group name is required' });
    }

    let memberIds: string[] = [];
    if (typeof rawMemberIds === 'string') {
      try {
        memberIds = JSON.parse(rawMemberIds);
      } catch {
        memberIds = rawMemberIds.split(',').map((id) => id.trim()).filter(Boolean);
      }
    } else if (Array.isArray(rawMemberIds)) {
      memberIds = rawMemberIds.map(String);
    }

    if (!memberIds.includes(userId)) {
      memberIds.push(userId);
    }

    // Filter out blocked users
    const allowedMemberIds: string[] = [userId];
    for (const mId of memberIds) {
      if (mId === userId) continue;
      if (!(await isBlockedBetween(userId, mId))) {
        if (!allowedMemberIds.includes(mId)) allowedMemberIds.push(mId);
      }
    }

    let avatarUrl = req.body.avatarUrl;
    if (req.file) {
      avatarUrl = await uploadFileToStorage(req.file, 'avatars');
    }

    const group = await prisma.conversation.create({
      data: {
        isGroup: true,
        name: String(name).trim(),
        createdById: userId,
        avatarUrl: avatarUrl || 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=300',
        members: {
          create: allowedMemberIds.map((mId) => ({
            userId: mId,
            role: mId === userId ? 'admin' : 'member',
          })),
        },
      },
      include: {
        members: {
          include: {
            user: {
              select: { id: true, username: true, fullName: true, profile: true, chatSettings: true },
            },
          },
        },
        messages: true,
        messageRequests: true,
      },
    });

    const onlineIds: Set<string> = req.app.locals.onlineUserIds || new Set<string>();
    return res.status(201).json({
      success: true,
      group: formatConversationForUser(group, userId, onlineIds),
      conversation: formatConversationForUser(group, userId, onlineIds),
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to create group' });
  }
});

// Update Group Details (Admin only)
router.patch(
  '/groups/:conversationId',
  authenticateToken,
  upload.single('avatar'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const { conversationId } = req.params;
      const authState = await getCachedUserAuthState(userId);
      if (authState?.chatRestrictedUntil && new Date(authState.chatRestrictedUntil).getTime() > Date.now()) {
        return res.status(403).json({
          success: false,
          code: 'CHAT_RESTRICTED',
          message: 'Messaging is temporarily restricted on your account by moderation.',
        });
      }
      const member = await getMembership(conversationId, userId);
      if (!member) {
        return res.status(403).json({ success: false, message: 'Not a group member' });
      }
      if (member.role !== 'admin') {
        return res.status(403).json({ success: false, message: 'Only group admins can update group details' });
      }

      let avatarUrl = req.body.avatarUrl;
      if (req.file) {
        avatarUrl = await uploadFileToStorage(req.file, 'avatars');
      }

      const updated = await prisma.conversation.update({
        where: { id: conversationId },
        data: {
          ...(req.body.name ? { name: String(req.body.name).trim() } : {}),
          ...(avatarUrl ? { avatarUrl } : {}),
        },
        include: {
          members: {
            include: {
              user: { select: { id: true, username: true, fullName: true, profile: true, chatSettings: true } },
            },
          },
          messages: { take: 1, orderBy: { createdAt: 'desc' }, include: { sender: true } },
          messageRequests: true,
        },
      });

      const onlineIds: Set<string> = req.app.locals.onlineUserIds || new Set<string>();
      return res.json({
        success: true,
        conversation: formatConversationForUser(updated, userId, onlineIds),
      });
    } catch {
      return res.status(500).json({ success: false, message: 'Failed to update group' });
    }
  }
);

// Add Group Members (Admin only)
router.post('/groups/:conversationId/members', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { conversationId } = req.params;
    const { userId: newUserId, username } = req.body || {};

    const requester = await getMembership(conversationId, userId);
    if (!requester || requester.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Only group admins can add members' });
    }

    const conv = await prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conv || !conv.isGroup) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    const cleanHandle = username ? normalizeUsername(String(username)) : '';
    const target = await prisma.user.findFirst({
      where: {
        OR: [...(newUserId ? [{ id: String(newUserId) }] : []), ...(cleanHandle ? [{ username: cleanHandle }] : [])],
      },
      select: { id: true, username: true, fullName: true },
    });

    if (!target) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (await isBlockedBetween(userId, target.id)) {
      return res.status(403).json({ success: false, message: 'Cannot add blocked user' });
    }

    await prisma.conversationMember.upsert({
      where: { conversationId_userId: { conversationId, userId: target.id } },
      update: {},
      create: { conversationId, userId: target.id, role: 'member' },
    });

    return res.json({ success: true, message: `@${target.username} added to group`, addedUser: target });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to add member' });
  }
});

// Remove Group Member (Admin only)
router.delete(
  '/groups/:conversationId/members/:memberId',
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const { conversationId, memberId } = req.params;

      const requester = await getMembership(conversationId, userId);
      if (!requester || requester.role !== 'admin') {
        return res.status(403).json({ success: false, message: 'Only group admins can remove members' });
      }
      if (memberId === userId) {
        return res.status(400).json({ success: false, message: 'Use leave endpoint to exit group' });
      }

      await prisma.conversationMember.deleteMany({
        where: { conversationId, userId: memberId },
      });
      return res.json({ success: true, message: 'Member removed from group' });
    } catch {
      return res.status(500).json({ success: false, message: 'Failed to remove member' });
    }
  }
);

// Leave Group
router.post('/groups/:conversationId/leave', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { conversationId } = req.params;

    const membership = await getMembership(conversationId, userId);
    if (!membership) {
      return res.status(404).json({ success: false, message: 'Not a member of this group' });
    }

    await prisma.conversationMember.delete({ where: { id: membership.id } });

    // Promote oldest remaining member to admin if last admin left
    if (membership.role === 'admin') {
      const nextAdmin = await prisma.conversationMember.findFirst({
        where: { conversationId },
        orderBy: { joinedAt: 'asc' },
      });
      if (nextAdmin) {
        await prisma.conversationMember.update({
          where: { id: nextAdmin.id },
          data: { role: 'admin' },
        });
      }
    }

    return res.json({ success: true, message: 'Left group successfully' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to leave group' });
  }
});

// Mute / Unmute Conversation
router.patch('/:conversationId/mute', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { conversationId } = req.params;
    const member = await getMembership(conversationId, userId);
    if (!member) {
      return res.status(403).json({ success: false, message: 'Not a conversation member' });
    }
    const isMuted = req.body?.isMuted !== undefined ? Boolean(req.body.isMuted) : !member.isMuted;
    await prisma.conversationMember.update({
      where: { id: member.id },
      data: { isMuted },
    });
    return res.json({ success: true, isMuted });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update mute setting' });
  }
});

// ==================== 6. MESSAGE EDIT & SOFT DELETE (BEFORE /:conversationId) ====================
router.patch('/messages/:messageId', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { messageId } = req.params;
    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ success: false, message: 'Message text cannot be empty' });
    }

    const msg = await prisma.message.findUnique({ where: { id: messageId } });
    if (!msg) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }
    if (msg.senderId !== userId) {
      return res.status(403).json({ success: false, message: 'You can only edit your own messages' });
    }
    if (msg.deletedAt) {
      return res.status(400).json({ success: false, message: 'Cannot edit a deleted message' });
    }

    const updated = await prisma.message.update({
      where: { id: messageId },
      data: { text, editedAt: new Date() },
      include: MESSAGE_INCLUDE,
    });
    const dto = await formatMessageDto(updated, userId);
    req.app.locals.io?.to(msg.conversationId).emit('message:edit', dto);

    return res.json({ success: true, message: dto });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to edit message' });
  }
});

router.delete('/messages/:messageId', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { messageId } = req.params;
    const msg = await prisma.message.findUnique({ where: { id: messageId } });
    if (!msg) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }

    const member = await getMembership(msg.conversationId, userId);
    const isAdmin = member?.role === 'admin';
    if (msg.senderId !== userId && !isAdmin) {
      return res.status(403).json({ success: false, message: 'Unauthorized to delete this message' });
    }

    const updated = await prisma.message.update({
      where: { id: messageId },
      data: { deletedAt: new Date(), text: null, mediaUrl: null, s3Key: null },
      include: MESSAGE_INCLUDE,
    });
    if (msg.s3Key || msg.mediaUrl) {
      deleteManyFromS3([msg.s3Key, msg.mediaUrl]).catch(() => {});
    }
    const dto = await formatMessageDto(updated, userId);
    req.app.locals.io?.to(msg.conversationId).emit('message:delete', {
      id: msg.id,
      conversationId: msg.conversationId,
      deletedAt: updated.deletedAt,
    });

    return res.json({ success: true, message: dto });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to delete message' });
  }
});

// Delete / hide a conversation for current user (removes empty conversation)
router.delete('/conversations/:conversationId', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { conversationId } = req.params;
    const membership = await getMembership(conversationId, userId);
    if (!membership) {
      return res.status(404).json({ success: false, message: 'Conversation not found' });
    }

    let s3RefsToDelete: Array<string | null> = [];
    await prisma.$transaction(async (tx) => {
      await tx.messageRequest.deleteMany({
        where: {
          conversationId,
          OR: [{ senderId: userId }, { recipientId: userId }],
        },
      });
      await tx.conversationMember.delete({ where: { id: membership.id } });
      const remaining = await tx.conversationMember.count({ where: { conversationId } });
      if (remaining === 0) {
        const mediaMsgs = await tx.message.findMany({
          where: {
            conversationId,
            OR: [{ s3Key: { not: null } }, { mediaUrl: { not: null } }],
          },
          select: { s3Key: true, mediaUrl: true },
        });
        s3RefsToDelete = mediaMsgs.flatMap((m) => [m.s3Key, m.mediaUrl]);
        await tx.conversation.delete({ where: { id: conversationId } });
      }
    });
    if (s3RefsToDelete.length > 0) {
      deleteManyFromS3(s3RefsToDelete).catch(() => {});
    }

    return res.json({ success: true, message: 'Conversation deleted' });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to delete conversation' });
  }
});

// ==================== 7. CONVERSATION DETAILS & PAGINATED MESSAGES ====================
router.get('/:conversationId', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { conversationId } = req.params;
    const member = await getMembership(conversationId, userId);
    if (!member) {
      return res.status(403).json({ success: false, message: 'You are not a member of this conversation' });
    }

    const conv = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        members: {
          include: {
            user: { select: { id: true, username: true, fullName: true, profile: true, chatSettings: true } },
          },
        },
        messages: { take: 1, orderBy: { createdAt: 'desc' }, include: { sender: true } },
        messageRequests: true,
      },
    });
    if (!conv) {
      return res.status(404).json({ success: false, message: 'Conversation not found' });
    }

    const onlineIds: Set<string> = req.app.locals.onlineUserIds || new Set<string>();
    return res.json({ success: true, conversation: formatConversationForUser(conv, userId, onlineIds) });
  } catch {
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.get('/:conversationId/messages', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { conversationId } = req.params;
    const limit = Math.min(50, Math.max(1, parseInt((req.query.limit as string) || '30', 10)));
    const before = req.query.before as string | undefined; // ISO timestamp or messageId cursor

    const membership = await getMembership(conversationId, userId);
    if (!membership) {
      return res.status(403).json({ success: false, message: 'You are not a member of this conversation' });
    }

    let beforeDate: Date | undefined;
    if (before) {
      const parsed = new Date(before);
      if (!Number.isNaN(parsed.getTime())) {
        beforeDate = parsed;
      } else {
        const cursorMsg = await prisma.message.findUnique({
          where: { id: before },
          select: { createdAt: true },
        });
        beforeDate = cursorMsg?.createdAt;
      }
    }

    const rows = await prisma.message.findMany({
      where: {
        conversationId,
        ...(beforeDate ? { createdAt: { lt: beforeDate } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      include: MESSAGE_INCLUDE,
    });

    const hasMore = rows.length > limit;
    const pageRows = (hasMore ? rows.slice(0, limit) : rows).reverse();
    const messages = await Promise.all(pageRows.map((m) => formatMessageDto(m, userId)));

    // Mark read & notify senders
    const readResult = await markConversationRead(conversationId, userId);
    if (readResult.messageIds.length > 0) {
      req.app.locals.io?.to(conversationId).emit('message:read', {
        conversationId,
        userId,
        messageIds: readResult.messageIds,
        readAt: readResult.readAt,
      });
    }

    return res.json({
      success: true,
      messages,
      hasMore,
      nextCursor: pageRows.length > 0 ? pageRows[0].createdAt : null,
    });
  } catch (error: any) {
    console.error('Fetch messages error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.post('/:conversationId/delivered', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { conversationId } = req.params;
    const messageIds = await markConversationDelivered(conversationId, userId);
    if (messageIds.length > 0) {
      req.app.locals.io?.to(conversationId).emit('message:delivered', {
        conversationId,
        userId,
        messageIds,
        deliveredAt: new Date().toISOString(),
      });
    }
    return res.json({ success: true, messageIds });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to mark delivered' });
  }
});

router.post('/:conversationId/read', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { conversationId } = req.params;
    const readResult = await markConversationRead(conversationId, userId);
    if (readResult.messageIds.length > 0) {
      req.app.locals.io?.to(conversationId).emit('message:read', {
        conversationId,
        userId,
        messageIds: readResult.messageIds,
        readAt: readResult.readAt,
      });
    }
    return res.json({ success: true, ...readResult });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to mark read' });
  }
});

// Send a message (Text, S3 Key, Multipart Fallback Upload, Reply, or Shared Reel)
router.post(
  '/:conversationId/messages',
  authenticateToken,
  rateLimit(60, 60_000),
  upload.single('media'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const { conversationId } = req.params;
      const authState = await getCachedUserAuthState(userId);
      if (authState?.chatRestrictedUntil && new Date(authState.chatRestrictedUntil).getTime() > Date.now()) {
        return res.status(403).json({
          success: false,
          code: 'CHAT_RESTRICTED',
          message: 'Messaging is temporarily restricted on your account by moderation.',
        });
      }
      const {
        text,
        messageType,
        s3Key: bodyS3Key,
        mediaId,
        mediaUrl: bodyMediaUrl,
        mediaType: bodyMediaType,
        mediaMimeType,
        mediaSize,
        mediaFileName,
        videoReferenceId,
        replyToMessageId,
        clientMessageId,
      } = req.body || {};

      let s3Key = bodyS3Key || null;
      let mediaUrl = bodyMediaUrl || null;
      let resolvedMediaType = bodyMediaType || null;
      let resolvedMime = mediaMimeType || null;
      let resolvedSize = mediaSize ? Number(mediaSize) : null;
      let resolvedFileName = mediaFileName || null;

      if (req.file) {
        const validation = validateChatMedia(
          req.file.mimetype || '',
          req.file.size,
          bodyMediaType
        );
        if (!validation.valid) {
          return res.status(400).json({ success: false, message: validation.reason });
        }
        const uploaded = await uploadPrivateChatFileToS3(req.file, conversationId);
        s3Key = uploaded.s3Key;
        mediaUrl = uploaded.fallbackUrl || null;
        resolvedMediaType = validation.mediaType;
        resolvedMime = req.file.mimetype;
        resolvedSize = req.file.size;
        resolvedFileName = req.file.originalname;
      }

      const result = await persistChatMessage({
        conversationId,
        senderId: userId,
        messageType,
        text,
        s3Key,
        mediaId,
        mediaUrl,
        mediaType: resolvedMediaType,
        mediaMimeType: resolvedMime,
        mediaSize: resolvedSize,
        mediaFileName: resolvedFileName,
        videoReferenceId,
        replyToMessageId,
        clientMessageId,
      });

      const io = req.app.locals.io;
      if (!result.duplicate && io) {
        io.to(conversationId).emit('message:new', result.message);
        io.to(conversationId).emit('new_message', result.message);

        // Notify members who are NOT actively viewing this conversation
        for (const m of result.members) {
          if (m.userId === userId) continue;
          io.to(`user:${m.userId}`).emit('conversation:updated', {
            conversationId,
            lastMessage: result.message,
          });
          if (!m.isMuted && !isUserActivelyViewing(m.userId, conversationId)) {
            void pushMessageNotification(io, m.userId, result.message);
          }
        }
      }

      return res.status(result.duplicate ? 200 : 201).json({
        success: true,
        duplicate: result.duplicate,
        message: result.message,
      });
    } catch (error: any) {
      const code = error?.statusCode || 500;
      return res.status(code).json({
        success: false,
        message: error?.message || 'Failed to send message',
      });
    }
  }
);

export default router;
