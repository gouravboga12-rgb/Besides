import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import prisma from '../prisma';
import { sendExpoPushToUsers } from '../utils/push';
import {
  formatMessageDto,
  getMembership,
  markConversationDelivered,
  markConversationRead,
  MESSAGE_INCLUDE,
  persistChatMessage,
} from '../services/chat.service';

// Track active sockets and currently viewed conversation per user
const userSockets = new Map<string, Set<string>>(); // userId -> Set<socketId>
const activeViewerMap = new Map<string, Set<string>>(); // userId -> Set<conversationId>

export const isUserActivelyViewing = (userId: string, conversationId: string): boolean => {
  return Boolean(activeViewerMap.get(userId)?.has(conversationId));
};

export const pushMessageNotification = async (io: Server, recipientId: string, message: any) => {
  try {
    const settings = await prisma.userChatSettings.findUnique({ where: { userId: recipientId } });
    const allowPreview = settings?.showMessagePreviewInPush ?? true;
    const senderHandle = message.sender?.username ? `@${message.sender.username}` : 'Someone';

    const body = allowPreview
      ? message.text ||
        (message.videoReferenceId ? 'Shared a Reel with you' : `Sent a ${message.mediaType || 'media'} file`)
      : 'Sent you a new message';

    const notification = await prisma.notification.create({
      data: {
        userId: recipientId,
        actorId: message.senderId,
        type: 'message',
        title: `New message from ${senderHandle}`,
        body,
        referenceId: message.conversationId,
      },
    });

    io.to(`user:${recipientId}`).emit('notification:new', notification);
    void sendExpoPushToUsers([recipientId], {
      title: `New message from ${senderHandle}`,
      body,
      data: { type: 'message', conversationId: message.conversationId },
    });
  } catch (err) {
    console.error('Push notification hook error:', err);
  }
};

export const setupSocketHandlers = (io: Server) => {
  const onlineUserIds = new Set<string>();

  const broadcastOnlineList = () => {
    io.emit('online_users_list', Array.from(onlineUserIds));
  };

  // Optional JWT handshake verification
  io.use((socket, next) => {
    try {
      const token =
        (socket.handshake.auth?.token as string) ||
        (socket.handshake.headers?.authorization?.split(' ')[1] as string);
      const secret = process.env.JWT_ACCESS_SECRET;
      if (token && secret) {
        const decoded = jwt.verify(token, secret) as { userId?: string };
        if (decoded?.userId) {
          socket.data.userId = decoded.userId;
        }
      }
    } catch {
      // Allow anonymous public feed sync listeners (admin:content_updated); chat actions enforce userId
    }
    next();
  });

  io.on('connection', (socket: Socket) => {
    const registerUser = async (userId: string) => {
      if (!userId) return;
      socket.data.userId = userId;
      socket.join(`user:${userId}`);

      if (!userSockets.has(userId)) userSockets.set(userId, new Set());
      userSockets.get(userId)!.add(socket.id);

      const settings = await prisma.userChatSettings.findUnique({ where: { userId } });
      if (settings?.showOnlineStatus !== false) {
        onlineUserIds.add(userId);
        io.emit('presence:update', { userId, isOnline: true, lastSeenAt: null });
      }
      broadcastOnlineList();
    };

    if (socket.data.userId) {
      void registerUser(socket.data.userId);
    }

    socket.on('user_connected', (userId: string) => {
      if (typeof userId === 'string' && userId.trim()) {
        void registerUser(userId.trim());
      }
    });

    socket.on('presence:update', async (payload: { showOnline?: boolean }) => {
      const userId = socket.data.userId as string | undefined;
      if (!userId) return;
      const showOnline = payload?.showOnline !== false;
      if (showOnline) {
        onlineUserIds.add(userId);
      } else {
        onlineUserIds.delete(userId);
      }
      io.emit('presence:update', { userId, isOnline: showOnline, lastSeenAt: new Date().toISOString() });
      broadcastOnlineList();
    });

    const handleJoin = async (conversationId: string) => {
      if (!conversationId) return;
      const userId = socket.data.userId as string | undefined;
      if (userId) {
        const member = await getMembership(conversationId, userId);
        if (!member) return;
        if (!activeViewerMap.has(userId)) activeViewerMap.set(userId, new Set());
        activeViewerMap.get(userId)!.add(conversationId);
        await markConversationDelivered(conversationId, userId);
      }
      socket.join(conversationId);
    };

    const handleLeave = (conversationId: string) => {
      if (!conversationId) return;
      const userId = socket.data.userId as string | undefined;
      if (userId) {
        activeViewerMap.get(userId)?.delete(conversationId);
      }
      socket.leave(conversationId);
    };

    socket.on('conversation:join', handleJoin);
    socket.on('join_conversation', handleJoin);
    socket.on('conversation:leave', handleLeave);
    socket.on('leave_conversation', handleLeave);

    // Typing indicators
    const emitTyping = (conversationId: string, username: string | undefined, isTyping: boolean) => {
      if (!conversationId) return;
      const userId = socket.data.userId;
      socket.to(conversationId).emit(isTyping ? 'typing:start' : 'typing:stop', {
        conversationId,
        userId,
        username,
        isTyping,
      });
      socket.to(conversationId).emit('user_typing', {
        conversationId,
        userId,
        username,
        isTyping,
      });
    };

    socket.on('typing:start', ({ conversationId, username }) => emitTyping(conversationId, username, true));
    socket.on('typing_start', ({ conversationId, username }) => emitTyping(conversationId, username, true));
    socket.on('typing:stop', ({ conversationId, username }) => emitTyping(conversationId, username, false));
    socket.on('typing_stop', ({ conversationId, username }) => emitTyping(conversationId, username, false));

    // Persisted-before-broadcast message:send with ack callback
    const handleSendMessage = async (data: any, ack?: (resp: any) => void) => {
      try {
        const senderId = (socket.data.userId as string) || data?.senderId;
        if (!senderId || !data?.conversationId) {
          ack?.({ success: false, message: 'Unauthorized or missing conversationId' });
          return;
        }

        const result = await persistChatMessage({
          conversationId: data.conversationId,
          senderId,
          messageType: data.messageType,
          text: data.text,
          s3Key: data.s3Key,
          mediaId: data.mediaId,
          mediaUrl: data.mediaUrl,
          mediaType: data.mediaType,
          mediaMimeType: data.mediaMimeType,
          mediaSize: data.mediaSize,
          mediaFileName: data.mediaFileName,
          videoReferenceId: data.videoReferenceId,
          replyToMessageId: data.replyToMessageId,
          clientMessageId: data.clientMessageId,
        });

        if (!result.duplicate) {
          io.to(data.conversationId).emit('message:new', result.message);
          io.to(data.conversationId).emit('new_message', result.message);

          for (const m of result.members) {
            if (m.userId === senderId) continue;
            io.to(`user:${m.userId}`).emit('conversation:updated', {
              conversationId: data.conversationId,
              lastMessage: result.message,
            });
            if (!m.isMuted && !isUserActivelyViewing(m.userId, data.conversationId)) {
              void pushMessageNotification(io, m.userId, result.message);
            }
          }
        }

        ack?.({ success: true, duplicate: result.duplicate, message: result.message });
      } catch (err: any) {
        ack?.({ success: false, message: err?.message || 'Failed to send message' });
      }
    };

    socket.on('message:send', handleSendMessage);
    socket.on('send_message', handleSendMessage);

    socket.on('message:delivered', async ({ conversationId }) => {
      const userId = socket.data.userId as string | undefined;
      if (!userId || !conversationId) return;
      const messageIds = await markConversationDelivered(conversationId, userId);
      if (messageIds.length > 0) {
        io.to(conversationId).emit('message:delivered', {
          conversationId,
          userId,
          messageIds,
          deliveredAt: new Date().toISOString(),
        });
      }
    });

    socket.on('message:read', async ({ conversationId }) => {
      const userId = socket.data.userId as string | undefined;
      if (!userId || !conversationId) return;
      const result = await markConversationRead(conversationId, userId);
      if (result.messageIds.length > 0) {
        io.to(conversationId).emit('message:read', {
          conversationId,
          userId,
          messageIds: result.messageIds,
          readAt: result.readAt,
        });
      }
    });

    socket.on('message:edit', async ({ messageId, text }, ack?: (resp: any) => void) => {
      try {
        const userId = socket.data.userId as string | undefined;
        if (!userId || !messageId || !String(text || '').trim()) {
          ack?.({ success: false, message: 'Invalid edit request' });
          return;
        }
        const existing = await prisma.message.findUnique({ where: { id: messageId } });
        if (!existing || existing.senderId !== userId || existing.deletedAt) {
          ack?.({ success: false, message: 'Unauthorized to edit message' });
          return;
        }
        const updated = await prisma.message.update({
          where: { id: messageId },
          data: { text: String(text).trim(), editedAt: new Date() },
          include: MESSAGE_INCLUDE,
        });
        const dto = await formatMessageDto(updated, userId);
        io.to(existing.conversationId).emit('message:edit', dto);
        ack?.({ success: true, message: dto });
      } catch {
        ack?.({ success: false, message: 'Failed to edit message' });
      }
    });

    socket.on('message:delete', async ({ messageId }, ack?: (resp: any) => void) => {
      try {
        const userId = socket.data.userId as string | undefined;
        if (!userId || !messageId) {
          ack?.({ success: false, message: 'Invalid delete request' });
          return;
        }
        const existing = await prisma.message.findUnique({ where: { id: messageId } });
        if (!existing) {
          ack?.({ success: false, message: 'Message not found' });
          return;
        }
        const member = await getMembership(existing.conversationId, userId);
        if (existing.senderId !== userId && member?.role !== 'admin') {
          ack?.({ success: false, message: 'Unauthorized to delete message' });
          return;
        }
        const updated = await prisma.message.update({
          where: { id: messageId },
          data: { deletedAt: new Date(), text: null, mediaUrl: null, s3Key: null },
        });
        io.to(existing.conversationId).emit('message:delete', {
          id: existing.id,
          conversationId: existing.conversationId,
          deletedAt: updated.deletedAt,
        });
        ack?.({ success: true });
      } catch {
        ack?.({ success: false, message: 'Failed to delete message' });
      }
    });

    socket.on('disconnect', async () => {
      const userId = socket.data.userId as string | undefined;
      if (!userId) return;

      activeViewerMap.delete(userId);
      const set = userSockets.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          userSockets.delete(userId);
          onlineUserIds.delete(userId);
          const now = new Date();
          await prisma.userChatSettings
            .upsert({
              where: { userId },
              update: { lastSeenAt: now },
              create: { userId, lastSeenAt: now },
            })
            .catch(() => {});

          const settings = await prisma.userChatSettings.findUnique({ where: { userId } }).catch(() => null);
          io.emit('presence:update', {
            userId,
            isOnline: false,
            lastSeenAt: settings?.showLastSeen !== false ? now.toISOString() : null,
          });
          broadcastOnlineList();
        }
      }
    });
  });

  return { onlineUserIds };
};
