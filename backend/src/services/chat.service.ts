import prisma from '../prisma';
import { createPresignedDownloadUrl } from '../utils/s3';
import { getCachedAppConfig } from './configCache';

export interface CreateMessageInput {
  conversationId: string;
  senderId: string;
  messageType?: string;
  text?: string | null;
  s3Key?: string | null;
  mediaId?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  mediaMimeType?: string | null;
  mediaSize?: number | null;
  mediaFileName?: string | null;
  videoReferenceId?: string | null;
  replyToMessageId?: string | null;
  clientMessageId?: string | null;
}

export const MESSAGE_INCLUDE = {
  sender: {
    select: {
      id: true,
      username: true,
      fullName: true,
      profile: { select: { avatarUrl: true } },
    },
  },
  sharedVideo: {
    select: {
      id: true,
      videoUrl: true,
      thumbnailUrl: true,
      caption: true,
      mediaType: true,
      duration: true,
      likeCount: true,
      commentCount: true,
      viewCount: true,
      user: {
        select: {
          id: true,
          username: true,
          fullName: true,
          profile: { select: { avatarUrl: true } },
        },
      },
    },
  },
  replyToMessage: {
    select: {
      id: true,
      senderId: true,
      messageType: true,
      text: true,
      deletedAt: true,
      sender: {
        select: { id: true, username: true, fullName: true },
      },
    },
  },
  receipts: {
    select: {
      userId: true,
      deliveredAt: true,
      readAt: true,
    },
  },
  chatMedia: {
    select: {
      id: true,
      s3Key: true,
      mediaType: true,
      mimeType: true,
      fileName: true,
      sizeBytes: true,
    },
  },
} as const;

export const isBlockedBetween = async (userA: string, userB: string): Promise<boolean> => {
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

export const getMembership = async (conversationId: string, userId: string) => {
  return prisma.conversationMember.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
  });
};

export const formatMessageDto = async (msg: any, viewerId?: string) => {
  const isDeleted = Boolean(msg.deletedAt);
  let resolvedMediaUrl: string | null = null;
  const mediaRecord = Array.isArray(msg.chatMedia) && msg.chatMedia.length > 0 ? msg.chatMedia[0] : null;
  const s3Key = msg.s3Key || mediaRecord?.s3Key || null;

  if (!isDeleted && s3Key) {
    try {
      resolvedMediaUrl = await createPresignedDownloadUrl(s3Key, 900);
    } catch {
      resolvedMediaUrl = msg.mediaUrl || null;
    }
  } else if (!isDeleted && msg.mediaUrl) {
    resolvedMediaUrl = msg.mediaUrl;
  }

  const receipts = Array.isArray(msg.receipts) ? msg.receipts : [];
  const deliveredTo = receipts.filter((r: any) => r.deliveredAt).map((r: any) => r.userId);
  const readBy = receipts.filter((r: any) => r.readAt).map((r: any) => r.userId);

  return {
    id: msg.id,
    conversationId: msg.conversationId,
    senderId: msg.senderId,
    sender: msg.sender,
    messageType: isDeleted ? 'deleted' : msg.messageType || 'text',
    text: isDeleted ? 'This message was deleted' : msg.text,
    mediaId: mediaRecord?.id || null,
    mediaUrl: resolvedMediaUrl,
    mediaType: isDeleted ? null : msg.mediaType || mediaRecord?.mediaType || null,
    mediaMimeType: isDeleted ? null : msg.mediaMimeType || mediaRecord?.mimeType || null,
    mediaSize: isDeleted ? null : msg.mediaSize || mediaRecord?.sizeBytes || null,
    mediaFileName: isDeleted ? null : msg.mediaFileName || mediaRecord?.fileName || null,
    videoReferenceId: isDeleted ? null : msg.videoReferenceId || null,
    sharedVideo: isDeleted ? null : msg.sharedVideo || null,
    replyToMessageId: msg.replyToMessageId || null,
    replyToMessage: msg.replyToMessage
      ? {
          id: msg.replyToMessage.id,
          senderId: msg.replyToMessage.senderId,
          sender: msg.replyToMessage.sender,
          messageType: msg.replyToMessage.deletedAt ? 'deleted' : msg.replyToMessage.messageType,
          text: msg.replyToMessage.deletedAt ? 'This message was deleted' : msg.replyToMessage.text,
        }
      : null,
    clientMessageId: msg.clientMessageId || null,
    deliveredTo,
    readBy,
    isSelf: viewerId ? msg.senderId === viewerId : false,
    editedAt: msg.editedAt || null,
    deletedAt: msg.deletedAt || null,
    createdAt: msg.createdAt,
  };
};

/**
 * Validates membership, block rules, idempotency, and persists a new message atomically before broadcasting.
 */
export const persistChatMessage = async (input: CreateMessageInput) => {
  const {
    conversationId,
    senderId,
    text,
    s3Key,
    mediaId,
    mediaUrl,
    mediaType,
    mediaMimeType,
    mediaSize,
    mediaFileName,
    videoReferenceId,
    replyToMessageId,
    clientMessageId,
  } = input;

  const trimmedText = text ? String(text).trim() : '';
  if (!trimmedText && !s3Key && !mediaUrl && !videoReferenceId) {
    const err: any = new Error('Message cannot be empty');
    err.statusCode = 400;
    throw err;
  }
  if (trimmedText.length > 4000) {
    const err: any = new Error('Message exceeds maximum length of 4000 characters');
    err.statusCode = 400;
    throw err;
  }

  // Enforce Admin Chat Controls
  const appCfg = await getCachedAppConfig();
  if (!appCfg.platform.chatServiceEnabled) {
    const err: any = new Error('Messaging is temporarily paused by the administrator.');
    err.statusCode = 503;
    throw err;
  }
  if (!appCfg.platform.chatMediaEnabled && (s3Key || mediaUrl || mediaType)) {
    const err: any = new Error('Media attachments in chat are temporarily disabled by the administrator.');
    err.statusCode = 403;
    throw err;
  }
  if (appCfg.platform.chatKeywordFilterEnabled && trimmedText) {
    const banned = await prisma.bannedKeyword.findMany({
      where: { isActive: true },
      select: { keyword: true },
    });
    const lowerText = trimmedText.toLowerCase();
    const matched = banned.find((b) => {
      const kw = b.keyword.trim().toLowerCase();
      return kw && lowerText.includes(kw);
    });
    if (matched) {
      const err: any = new Error('Your message contains a restricted word or phrase and cannot be sent.');
      err.statusCode = 400;
      throw err;
    }
  }

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { members: true },
  });
  if (!conversation) {
    const err: any = new Error('Conversation not found');
    err.statusCode = 404;
    throw err;
  }

  const isMember = conversation.members.some((m) => m.userId === senderId);
  if (!isMember) {
    const err: any = new Error('You are not a member of this conversation');
    err.statusCode = 403;
    throw err;
  }

  // Enforce direct-chat blocking & declined message request protections
  if (!conversation.isGroup) {
    const otherMember = conversation.members.find((m) => m.userId !== senderId);
    if (otherMember && (await isBlockedBetween(senderId, otherMember.userId))) {
      const err: any = new Error('You cannot send messages to this user');
      err.statusCode = 403;
      throw err;
    }
    const declinedReq = await prisma.messageRequest.findFirst({
      where: { conversationId, status: 'declined' },
      select: { id: true },
    });
    if (declinedReq) {
      const err: any = new Error('Message request was declined');
      err.statusCode = 403;
      throw err;
    }
  }

  // Idempotency check if clientMessageId was already persisted
  if (clientMessageId) {
    const existing = await prisma.message.findFirst({
      where: { conversationId, senderId, clientMessageId },
      include: MESSAGE_INCLUDE,
    });
    if (existing) {
      return { message: await formatMessageDto(existing, senderId), duplicate: true, members: conversation.members };
    }
  }

  // Verify referenced Reel exists when sharing
  if (videoReferenceId) {
    const videoExists = await prisma.video.findUnique({
      where: { id: videoReferenceId },
      select: { id: true },
    });
    if (!videoExists) {
      const err: any = new Error('Shared Reel was not found');
      err.statusCode = 404;
      throw err;
    }
  }

  // Verify reply target belongs to same conversation
  if (replyToMessageId) {
    const target = await prisma.message.findFirst({
      where: { id: replyToMessageId, conversationId },
      select: { id: true },
    });
    if (!target) {
      const err: any = new Error('Replied message not found in this conversation');
      err.statusCode = 404;
      throw err;
    }
  }

  const resolvedType =
    input.messageType ||
    (videoReferenceId ? 'reel' : mediaType || (s3Key || mediaUrl ? 'image' : 'text'));

  const created = await prisma.$transaction(async (tx) => {
    const msg = await tx.message.create({
      data: {
        conversationId,
        senderId,
        messageType: resolvedType,
        text: trimmedText || null,
        mediaUrl: mediaUrl || null,
        s3Key: s3Key || null,
        mediaType: mediaType || null,
        mediaMimeType: mediaMimeType || null,
        mediaSize: mediaSize || null,
        mediaFileName: mediaFileName || null,
        videoReferenceId: videoReferenceId || null,
        replyToMessageId: replyToMessageId || null,
        clientMessageId: clientMessageId || null,
      },
      include: MESSAGE_INCLUDE,
    });

    if (mediaId) {
      await tx.chatMedia.updateMany({
        where: { id: mediaId, uploaderId: senderId, conversationId },
        data: { messageId: msg.id },
      });
    } else if (s3Key) {
      await tx.chatMedia.create({
        data: {
          uploaderId: senderId,
          conversationId,
          messageId: msg.id,
          s3Key,
          mediaType: mediaType || 'image',
          mimeType: mediaMimeType || 'application/octet-stream',
          fileName: mediaFileName || null,
          sizeBytes: mediaSize || 0,
        },
      });
    }

    const now = new Date();
    await tx.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: now, updatedAt: now },
    });

    await tx.conversationMember.updateMany({
      where: { conversationId, userId: { not: senderId } },
      data: { unreadCount: { increment: 1 } },
    });

    return msg;
  });

  // Auto-accept pending message request if the recipient replies
  await prisma.messageRequest.updateMany({
    where: { conversationId, recipientId: senderId, status: 'pending' },
    data: { status: 'accepted' },
  });

  return {
    message: await formatMessageDto(created, senderId),
    duplicate: false,
    members: conversation.members,
    conversation,
  };
};

export const markConversationDelivered = async (conversationId: string, userId: string) => {
  const member = await getMembership(conversationId, userId);
  if (!member) return [];

  const undelivered = await prisma.message.findMany({
    where: {
      conversationId,
      senderId: { not: userId },
      receipts: { none: { userId } },
    },
    select: { id: true },
  });

  const now = new Date();
  for (const m of undelivered) {
    await prisma.messageReceipt.upsert({
      where: { messageId_userId: { messageId: m.id, userId } },
      update: { deliveredAt: now },
      create: { messageId: m.id, userId, deliveredAt: now },
    });
  }

  await prisma.conversationMember.update({
    where: { id: member.id },
    data: { lastDeliveredAt: now },
  });

  return undelivered.map((m) => m.id);
};

export const markConversationRead = async (conversationId: string, userId: string) => {
  const member = await getMembership(conversationId, userId);
  if (!member) return { messageIds: [], readReceiptsEnabled: true };

  const settings = await prisma.userChatSettings.findUnique({ where: { userId } });
  const readReceiptsEnabled = settings?.readReceiptsEnabled ?? true;

  const now = new Date();
  await prisma.conversationMember.update({
    where: { id: member.id },
    data: { unreadCount: 0, lastReadAt: now },
  });

  if (!readReceiptsEnabled) {
    return { messageIds: [], readReceiptsEnabled: false };
  }

  const unreadMessages = await prisma.message.findMany({
    where: {
      conversationId,
      senderId: { not: userId },
      OR: [
        { receipts: { none: { userId } } },
        { receipts: { some: { userId, readAt: null } } },
      ],
    },
    select: { id: true },
  });

  for (const m of unreadMessages) {
    await prisma.messageReceipt.upsert({
      where: { messageId_userId: { messageId: m.id, userId } },
      update: { deliveredAt: now, readAt: now },
      create: { messageId: m.id, userId, deliveredAt: now, readAt: now },
    });
  }

  return {
    messageIds: unreadMessages.map((m) => m.id),
    readReceiptsEnabled: true,
    readAt: now,
  };
};
