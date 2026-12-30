import { Platform } from 'react-native';
import api from './api';

export interface ChatUserSummary {
  id: string;
  username: string;
  fullName: string;
  avatarUrl?: string | null;
  bio?: string;
  isVerified?: boolean;
}

export const chatApi = {
  searchUsers: async (q: string): Promise<ChatUserSummary[]> => {
    const res = await api.get('/users/search', { params: { q, _t: Date.now() } });
    return res.data?.users || [];
  },

  getConversations: async (
    filter: 'all' | 'direct' | 'groups' | 'requests' = 'all',
    q = ''
  ) => {
    const res = await api.get('/chat/conversations', {
      params: { filter, ...(q ? { q } : {}), _t: Date.now() },
    });
    return res.data?.conversations || [];
  },

  openDirect: async (targetIdOrUsername: string) => {
    const res = await api.post(`/chat/direct/${encodeURIComponent(targetIdOrUsername)}`);
    return res.data?.conversation;
  },

  getConversation: async (conversationId: string) => {
    const res = await api.get(`/chat/${conversationId}`, { params: { _t: Date.now() } });
    return res.data?.conversation;
  },

  getMessages: async (conversationId: string, before?: string, limit = 30) => {
    const res = await api.get(`/chat/${conversationId}/messages`, {
      params: { limit, ...(before ? { before } : {}), _t: Date.now() },
    });
    return {
      messages: res.data?.messages || [],
      hasMore: Boolean(res.data?.hasMore),
      nextCursor: res.data?.nextCursor || null,
    };
  },

  sendMessage: async (
    conversationId: string,
    payload: {
      text?: string;
      messageType?: string;
      s3Key?: string;
      mediaId?: string;
      mediaType?: string;
      mediaMimeType?: string;
      mediaSize?: number;
      mediaFileName?: string;
      videoReferenceId?: string;
      replyToMessageId?: string;
      clientMessageId?: string;
    }
  ) => {
    const res = await api.post(`/chat/${conversationId}/messages`, payload);
    return res.data?.message;
  },

  /**
   * Uploads media directly to private AWS S3 via pre-signed PUT URL first;
   * automatically falls back to multipart EC2->S3 upload if browser S3 CORS isn't enabled yet.
   */
  sendMediaAttachment: async (
    conversationId: string,
    file: {
      uri: string;
      name: string;
      mimeType: string;
      sizeBytes?: number;
      mediaType: 'image' | 'video' | 'voice' | 'audio' | 'document';
      blob?: Blob;
    },
    options?: {
      caption?: string;
      replyToMessageId?: string;
      clientMessageId?: string;
    }
  ) => {
    let blobToUpload: Blob | null = file.blob || null;
    if (!blobToUpload && Platform.OS === 'web') {
      const resp = await fetch(file.uri);
      blobToUpload = await resp.blob();
    }
    const sizeBytes = file.sizeBytes || blobToUpload?.size || 1024;
    const cleanMime = (file.mimeType || blobToUpload?.type || 'application/octet-stream')
      .split(';')[0]
      .trim();

    // Attempt 1: Direct client-to-S3 pre-signed PUT upload
    if (blobToUpload) {
      try {
        const presignRes = await api.post('/chat/media/presign', {
          conversationId,
          filename: file.name,
          contentType: cleanMime,
          sizeBytes,
          mediaType: file.mediaType,
        });

        if (presignRes.data?.success && presignRes.data?.uploadUrl) {
          const putRes = await fetch(presignRes.data.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': cleanMime },
            body: blobToUpload,
          });

          if (putRes.ok) {
            return await chatApi.sendMessage(conversationId, {
              text: options?.caption || undefined,
              messageType: file.mediaType,
              s3Key: presignRes.data.s3Key,
              mediaId: presignRes.data.mediaId,
              mediaType: file.mediaType,
              mediaMimeType: cleanMime,
              mediaSize: sizeBytes,
              mediaFileName: file.name,
              replyToMessageId: options?.replyToMessageId,
              clientMessageId: options?.clientMessageId,
            });
          }
        }
      } catch {
        // Fallback to multipart upload below if S3 CORS blocks direct PUT
      }
    }

    // Attempt 2: Multipart upload fallback through EC2 to private S3
    const formData = new FormData();
    if (options?.caption) formData.append('text', options.caption);
    formData.append('mediaType', file.mediaType);
    formData.append('mediaMimeType', cleanMime);
    formData.append('mediaFileName', file.name);
    if (options?.replyToMessageId) formData.append('replyToMessageId', options.replyToMessageId);
    if (options?.clientMessageId) formData.append('clientMessageId', options.clientMessageId);

    if (blobToUpload) {
      formData.append('media', blobToUpload as any, file.name);
    } else {
      formData.append('media', {
        uri: file.uri,
        name: file.name,
        type: cleanMime,
      } as any);
    }

    const res = await api.post(`/chat/${conversationId}/messages`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    });
    return res.data?.message;
  },

  refreshMediaUrl: async (mediaId: string): Promise<string | null> => {
    const res = await api.get(`/chat/media/${mediaId}/url`);
    return res.data?.url || null;
  },

  editMessage: async (messageId: string, text: string) => {
    const res = await api.patch(`/chat/messages/${messageId}`, { text });
    return res.data?.message;
  },

  deleteMessage: async (messageId: string) => {
    const res = await api.delete(`/chat/messages/${messageId}`);
    return res.data?.message;
  },

  deleteConversation: async (conversationId: string) => {
    const res = await api.delete(`/chat/conversations/${encodeURIComponent(conversationId)}`);
    return res.data;
  },

  markDelivered: async (conversationId: string) => {
    await api.post(`/chat/${conversationId}/delivered`);
  },

  markRead: async (conversationId: string) => {
    await api.post(`/chat/${conversationId}/read`);
  },

  createGroup: async (name: string, memberIds: string[]) => {
    const res = await api.post('/chat/groups', { name, memberIds });
    return res.data?.conversation;
  },

  updateGroup: async (conversationId: string, name: string) => {
    const res = await api.patch(`/chat/groups/${conversationId}`, { name });
    return res.data?.conversation;
  },

  addGroupMember: async (conversationId: string, usernameOrId: { username?: string; userId?: string }) => {
    const res = await api.post(`/chat/groups/${conversationId}/members`, usernameOrId);
    return res.data;
  },

  removeGroupMember: async (conversationId: string, memberId: string) => {
    const res = await api.delete(`/chat/groups/${conversationId}/members/${memberId}`);
    return res.data;
  },

  leaveGroup: async (conversationId: string) => {
    const res = await api.post(`/chat/groups/${conversationId}/leave`);
    return res.data;
  },

  toggleMute: async (conversationId: string, isMuted?: boolean) => {
    const res = await api.patch(`/chat/${conversationId}/mute`, { isMuted });
    return Boolean(res.data?.isMuted);
  },

  respondRequest: async (requestId: string, action: 'accept' | 'decline') => {
    const res = await api.post(`/chat/requests/${requestId}/respond`, { action });
    return res.data;
  },

  cancelOutgoingRequest: async (conversationId: string) => {
    const res = await api.delete(`/chat/requests/${conversationId}/cancel`);
    return res.data;
  },

  getSettings: async () => {
    const res = await api.get('/chat/settings');
    return res.data?.settings;
  },

  updateSettings: async (settings: {
    showOnlineStatus?: boolean;
    showLastSeen?: boolean;
    readReceiptsEnabled?: boolean;
    allowMessageRequests?: boolean;
    showMessagePreviewInPush?: boolean;
    followNotificationsEnabled?: boolean;
  }) => {
    const res = await api.put('/chat/settings', settings);
    return res.data?.settings;
  },

  getBlockedUsers: async () => {
    const res = await api.get('/chat/blocked');
    return res.data?.blockedUsers || [];
  },

  blockUser: async (targetUserId: string) => {
    const res = await api.post(`/chat/block/${targetUserId}`);
    return res.data;
  },

  unblockUser: async (targetUserId: string) => {
    const res = await api.delete(`/chat/block/${targetUserId}`);
    return res.data;
  },
};
