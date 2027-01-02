import axios from 'axios';
import { Platform } from 'react-native';
import { io, Socket } from 'socket.io-client';
import * as FileSystem from 'expo-file-system';

const rawEnvApiUrl = process.env.EXPO_PUBLIC_API_URL || '';
const ENV_API_URL = rawEnvApiUrl ? rawEnvApiUrl.replace(/\/$/, '') : null;

const getWebApiUrl = () => {
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    return `${window.location.origin}/api`;
  }
  return 'http://localhost:5000/api';
};

// On Web/Desktop: EXPO_PUBLIC_API_URL, same-origin /api, or localhost:5000.
export const API_BASE_URL =
  ENV_API_URL ||
  Platform.select({
    android: 'https://besides.co.in/api',
    ios: 'https://besides.co.in/api',
    web: getWebApiUrl(),
    default: 'http://localhost:5000/api',
  }) ||
  'http://localhost:5000/api';

export const SOCKET_URL = API_BASE_URL.replace(/\/api$/, '');

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache',
  },
});

// Let Axios / browser XHR compute the multipart boundary automatically for FormData
api.interceptors.request.use((config) => {
  if (typeof FormData !== 'undefined' && config.data instanceof FormData && config.headers) {
    delete (config.headers as any)['Content-Type'];
    delete (config.headers as any)['content-type'];
  }
  return config;
});

let storedToken: string | null = null;
let storedAdminKey: string = '';
let sessionRevokedHandler: (() => void) | null = null;

export const setSessionRevokedHandler = (handler: (() => void) | null) => {
  sessionRevokedHandler = handler;
};

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const code = error?.response?.data?.code;
    if (
      sessionRevokedHandler &&
      storedToken &&
      ((status === 401 && (code === 'SESSION_REVOKED' || code === 'ACCOUNT_NOT_FOUND')) ||
        (status === 403 && (code === 'ACCOUNT_BLOCKED' || code === 'ACCOUNT_SUSPENDED')))
    ) {
      sessionRevokedHandler();
    }
    return Promise.reject(error);
  }
);

export const setAuthToken = (token: string | null) => {
  storedToken = token;
  if (token) {
    api.defaults.headers.common['Authorization'] = `Bearer ${token}`;
  } else {
    delete api.defaults.headers.common['Authorization'];
  }
  if (socketInstance) {
    socketInstance.auth = token ? { token } : {};
    if (socketInstance.connected) {
      socketInstance.disconnect();
    }
    if (token) {
      socketInstance.connect();
    }
  }
};

export const getAuthToken = () => storedToken;

export const setAdminPasskey = (key: string) => {
  storedAdminKey = key;
};

export const verifyAdminPasskey = async (password: string): Promise<boolean> => {
  const res = await api.post('/admin/login', { password });
  return Boolean(res.data?.success);
};

let socketInstance: Socket | null = null;

export const getSyncSocket = (): Socket => {
  if (!socketInstance) {
    socketInstance = io(SOCKET_URL, {
      transports: Platform.OS === 'web' ? ['polling'] : ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
      auth: storedToken ? { token: storedToken } : {},
    });
  } else if (storedToken && (socketInstance.auth as any)?.token !== storedToken) {
    socketInstance.auth = { token: storedToken };
    if (socketInstance.connected) {
      socketInstance.disconnect();
    }
    socketInstance.connect();
  }
  return socketInstance;
};

// ==================== PUBLIC FEED & STORIES ====================
export const fetchLiveFeed = async (
  type: 'for_you' | 'following' = 'for_you',
  topic?: string,
  randomize = false,
  demoteIds?: string[]
) => {
  const cleanDemote = Array.isArray(demoteIds)
    ? demoteIds.map((id) => String(id).trim()).filter(Boolean).slice(0, 40)
    : [];
  const res = await api.get(`/videos/feed`, {
    params: {
      type,
      limit: 30,
      ...(topic && topic !== 'All' ? { topic } : {}),
      ...(randomize ? { randomize: '1' } : {}),
      ...(cleanDemote.length > 0 ? { demoteIds: cleanDemote.join(',') } : {}),
      _t: Date.now(),
    },
  });
  return res.data?.videos || [];
};

export const fetchUserVideos = async (identifier: string) => {
  const res = await api.get(`/users/${encodeURIComponent(identifier)}/videos`, {
    params: { _t: Date.now() },
  });
  return res.data?.videos || [];
};

export const fetchUserLikedVideos = async (identifier: string) => {
  const res = await api.get(`/users/${encodeURIComponent(identifier)}/liked`, {
    params: { _t: Date.now() },
  });
  return res.data?.videos || [];
};

export const fetchUserVideoReplies = async (identifier: string) => {
  const res = await api.get(`/users/${encodeURIComponent(identifier)}/video-replies`, {
    params: { _t: Date.now() },
  });
  return res.data?.replies || [];
};

export const fetchVideoById = async (videoId: string) => {
  const res = await api.get(`/videos/${encodeURIComponent(videoId)}`, {
    params: { _t: Date.now() },
  });
  return res.data?.video || null;
};

export const fetchVideoReplies = async (videoId: string) => {
  const res = await api.get(`/videos/${encodeURIComponent(videoId)}/replies`, {
    params: { _t: Date.now() },
  });
  return res.data?.replies || [];
};

export const postVideoReply = async (videoId: string, payload: FormData | Record<string, any>) => {
  const res = await api.post(`/videos/${encodeURIComponent(videoId)}/replies`, payload, {
    timeout: 120000,
  });
  return res.data;
};

export const updateVideoReply = async (videoId: string, replyId: string, caption: string) => {
  const res = await api.patch(
    `/videos/${encodeURIComponent(videoId)}/replies/${encodeURIComponent(replyId)}`,
    { caption }
  );
  return res.data;
};

export const deleteVideoReply = async (videoId: string, replyId: string) => {
  const res = await api.delete(
    `/videos/${encodeURIComponent(videoId)}/replies/${encodeURIComponent(replyId)}`
  );
  return res.data;
};

export const fetchChallenges = async () => {
  const res = await api.get('/videos/challenges');
  return res.data?.challenges || [];
};

export const presignReelUpload = async (
  videoContentType = 'video/mp4',
  thumbnailContentType = 'image/jpeg'
) => {
  const res = await api.post('/videos/presign', { videoContentType, thumbnailContentType });
  return res.data;
};

/**
 * Direct-to-S3 parallel multipart upload for Web Blobs/Files > 5 MB.
 * Slices into 5 MB parts, batch-signs part URLs in one request, uploads 3 chunks concurrently
 * with per-chunk retries and aggregated byte progress, then completes (or aborts on failure).
 */
export const uploadBlobMultipartToS3 = async (
  blob: Blob | File,
  contentType: string,
  onProgress?: (fraction: number) => void,
  folder: 'videos' | 'thumbnails' | 'stories' = 'videos'
): Promise<{ ok: boolean; publicUrl: string; key: string }> => {
  const PART_SIZE = 5 * 1024 * 1024; // 5 MB (S3 minimum non-final part size)
  const CONCURRENCY = 3;
  const totalSize = blob.size;
  const numParts = Math.max(1, Math.ceil(totalSize / PART_SIZE));

  const initRes = await api.post('/videos/multipart/init', {
    folder,
    contentType,
    filename: `reel_${Date.now()}.mp4`,
  });
  const { uploadId, key, publicUrl } = initRes.data || {};
  if (!uploadId || !key || !publicUrl) {
    throw new Error('Failed to initialize multipart S3 upload');
  }

  try {
    const partNumbers = Array.from({ length: numParts }, (_, idx) => idx + 1);
    const signRes = await api.post('/videos/multipart/sign-parts', {
      key,
      uploadId,
      partNumbers,
    });
    const urls: Record<string, string> = signRes.data?.urls || {};

    const loadedByPart = new Array<number>(numParts).fill(0);
    const reportTotal = () => {
      if (!onProgress || totalSize <= 0) return;
      const sum = loadedByPart.reduce((acc, n) => acc + n, 0);
      onProgress(Math.min(1, Math.max(0, sum / totalSize)));
    };

    const uploadPartWithRetry = async (partNumber: number): Promise<{ PartNumber: number; ETag: string }> => {
      const partUrl = urls[String(partNumber)];
      if (!partUrl) throw new Error(`Missing presigned URL for part ${partNumber}`);
      const start = (partNumber - 1) * PART_SIZE;
      const end = Math.min(totalSize, start + PART_SIZE);
      const chunk = blob.slice(start, end);

      let lastErr: any = null;
      for (let attempt = 0; attempt <= 2; attempt++) {
        try {
          const etag = await new Promise<string>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('PUT', partUrl, true);
            xhr.timeout = 120000;
            if (xhr.upload) {
              xhr.upload.onprogress = (ev) => {
                if (ev.lengthComputable) {
                  loadedByPart[partNumber - 1] = ev.loaded;
                  reportTotal();
                }
              };
            }
            xhr.onload = () => {
              if (xhr.status >= 200 && xhr.status < 300) {
                const rawEtag = xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag');
                if (!rawEtag) {
                  reject(new Error('Missing ETag header in S3 multipart response'));
                  return;
                }
                loadedByPart[partNumber - 1] = chunk.size;
                reportTotal();
                resolve(rawEtag);
              } else {
                reject(new Error(`S3 part ${partNumber} failed (HTTP ${xhr.status})`));
              }
            };
            xhr.onerror = () => reject(new Error(`Network error uploading part ${partNumber}`));
            xhr.ontimeout = () => reject(new Error(`Timeout uploading part ${partNumber}`));
            xhr.send(chunk);
          });
          return { PartNumber: partNumber, ETag: etag };
        } catch (err: any) {
          lastErr = err;
          loadedByPart[partNumber - 1] = 0;
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
          }
        }
      }
      throw lastErr || new Error(`Failed to upload part ${partNumber}`);
    };

    const results: Array<{ PartNumber: number; ETag: string }> = [];
    let cursor = 0;
    const workers = Array.from({ length: Math.min(CONCURRENCY, numParts) }, async () => {
      while (cursor < partNumbers.length) {
        const pn = partNumbers[cursor++];
        const uploaded = await uploadPartWithRetry(pn);
        results.push(uploaded);
      }
    });
    await Promise.all(workers);

    const completeRes = await api.post('/videos/multipart/complete', {
      key,
      uploadId,
      parts: results,
    });
    if (!completeRes.data?.success) {
      throw new Error(completeRes.data?.message || 'Failed to complete multipart upload');
    }
    return { ok: true, publicUrl: completeRes.data.publicUrl || publicUrl, key };
  } catch (err) {
    await api.post('/videos/multipart/abort', { key, uploadId }).catch(() => {});
    throw err;
  }
};

export const publishReel = async (payload: Record<string, any>) => {
  const res = await api.post('/videos/publish', payload, { timeout: 120000 });
  return res.data;
};

export const updateReelMetadata = async (videoId: string, payload: Record<string, any>) => {
  const res = await api.patch(`/videos/${encodeURIComponent(videoId)}`, payload);
  return res.data;
};

export const fetchLiveStories = async () => {
  const res = await api.get(`/stories`, {
    params: { _t: Date.now() },
  });
  return res.data?.stories || [];
};

export const toggleLikeVideo = async (videoId: string) => {
  const res = await api.post(`/likes/${videoId}/toggle`);
  return res.data;
};

export const toggleLikeVideoReply = async (videoId: string, replyId: string) => {
  const res = await api.post(`/videos/${encodeURIComponent(videoId)}/replies/${encodeURIComponent(replyId)}/like`);
  return res.data;
};

export const toggleSaveVideo = async (videoId: string) => {
  const res = await api.post(`/videos/${videoId}/save`);
  return res.data;
};

export const deleteMyVideo = async (videoId: string) => {
  const res = await api.delete(`/videos/${encodeURIComponent(videoId)}`);
  return res.data;
};

export const fetchMyDrafts = async () => {
  const res = await api.get('/videos/drafts', { params: { _t: Date.now() } });
  return res.data?.drafts || [];
};

export const resolveMusicStreamUrl = (track?: { id?: string; audioUrl?: string; streamPath?: string; directStreamUrl?: string } | null): string => {
  if (!track) return '';
  if (track.directStreamUrl && track.directStreamUrl.startsWith('https://')) {
    return track.directStreamUrl;
  }
  const streamPath = track.streamPath || (track.id ? `/api/music/stream/${encodeURIComponent(track.id)}` : '');
  const base = String(api.defaults.baseURL || '/api').replace(/\/+$/, '');
  if (base.startsWith('http://') || base.startsWith('https://')) {
    const origin = base.replace(/\/api$/, '');
    return streamPath ? `${origin}${streamPath}` : track.audioUrl || '';
  }
  // Relative '/api' on Vercel HTTPS: keep same-origin relative path to avoid Mixed Content blocks
  return streamPath || track.audioUrl || '';
};

export const fetchMusicTracks = async (q?: string, genre?: string) => {
  const res = await api.get('/music', {
    params: {
      ...(q ? { q } : {}),
      ...(genre && genre !== 'Trending' && genre !== 'All' ? { genre } : {}),
    },
  });
  return res.data?.tracks || [];
};

export const ensureMusicTrack = async (track: {
  id: string;
  title: string;
  artist?: string;
  audioUrl?: string;
  duration?: number;
  coverUrl?: string | null;
}) => {
  const res = await api.post('/music/ensure', track);
  return res.data?.track || track;
};

export const trackVideoView = async (videoId: string, watchDuration?: number, userId?: string) => {
  const res = await api.post(`/videos/${encodeURIComponent(videoId)}/view`, { watchDuration, userId });
  return res.data;
};

export const reportVideo = async (videoId: string, reason: string) => {
  const res = await api.post(`/videos/${videoId}/report`, { reason });
  return res.data;
};

export const blockUser = async (userId: string) => {
  const res = await api.post(`/users/${encodeURIComponent(userId)}/block`);
  return res.data;
};

export const unblockUser = async (userId: string) => {
  const res = await api.delete(`/users/${encodeURIComponent(userId)}/block`);
  return res.data;
};

export const followUser = async (userId: string) => {
  const res = await api.post(`/users/${encodeURIComponent(userId)}/follow`);
  return res.data;
};

export const unfollowUser = async (userId: string) => {
  const res = await api.delete(`/users/${encodeURIComponent(userId)}/follow`);
  return res.data;
};

export const removeFollowerApi = async (followerId: string) => {
  const res = await api.delete(`/users/me/followers/${encodeURIComponent(followerId)}`);
  return res.data;
};

export const getFollowStatus = async (userId: string) => {
  const res = await api.get(`/users/${encodeURIComponent(userId)}/follow-status`, {
    params: { _t: Date.now() },
  });
  return res.data;
};

export const fetchFollowers = async (userId: string, page = 1, q = '', limit = 20) => {
  const res = await api.get(`/users/${encodeURIComponent(userId)}/followers`, {
    params: { page, limit, ...(q ? { q } : {}), _t: Date.now() },
  });
  return res.data;
};

export const fetchFollowing = async (userId: string, page = 1, q = '', limit = 20) => {
  const res = await api.get(`/users/${encodeURIComponent(userId)}/following`, {
    params: { page, limit, ...(q ? { q } : {}), _t: Date.now() },
  });
  return res.data;
};

export const updateAccountPrivacy = async (accountType: 'public' | 'private') => {
  const res = await api.patch('/users/me/privacy', { accountType });
  return res.data;
};

export const fetchFollowRequests = async (page = 1, limit = 20) => {
  const res = await api.get('/follow-requests', {
    params: { page, limit, _t: Date.now() },
  });
  return res.data;
};

export const acceptFollowRequestApi = async (requestId: string) => {
  const res = await api.post(`/follow-requests/${encodeURIComponent(requestId)}/accept`);
  return res.data;
};

export const rejectFollowRequestApi = async (requestId: string) => {
  const res = await api.post(`/follow-requests/${encodeURIComponent(requestId)}/reject`);
  return res.data;
};

export const cancelFollowRequestApi = async (requestId: string) => {
  const res = await api.delete(`/follow-requests/${encodeURIComponent(requestId)}`);
  return res.data;
};

export const fetchNotifications = async () => {
  const res = await api.get('/notifications', { params: { _t: Date.now() } });
  return res.data?.notifications || [];
};

export const markAllNotificationsRead = async () => {
  const res = await api.post('/notifications/read-all');
  return res.data;
};

export const markNotificationRead = async (id: string) => {
  const res = await api.patch(`/notifications/${encodeURIComponent(id)}/read`);
  return res.data;
};

export const deleteNotification = async (id: string) => {
  const res = await api.delete(`/notifications/${encodeURIComponent(id)}`);
  return res.data;
};

export const uploadVoiceBio = async (payload: {
  uri?: string;
  blob?: Blob | File;
  durationSec: number;
  waveform?: number[];
}) => {
  const formData = new FormData();
  formData.append('duration', String(Math.max(1, Math.min(30, payload.durationSec))));
  if (payload.waveform?.length) {
    formData.append('waveform', JSON.stringify(payload.waveform));
  }
  if (payload.blob) {
    const ext = (payload.blob.type || '').includes('webm') ? 'webm' : 'm4a';
    formData.append('audio', payload.blob as any, `voice_bio_${Date.now()}.${ext}`);
  } else if (payload.uri) {
    formData.append('audio', {
      uri: payload.uri,
      name: `voice_bio_${Date.now()}.m4a`,
      type: 'audio/m4a',
    } as any);
  }
  const res = await api.post('/users/voice-bio', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60000,
  });
  return res.data?.voiceBio;
};

export const deleteMyVoiceBio = async () => {
  const res = await api.delete('/users/voice-bio');
  return res.data;
};

// ==================== ADMIN REAL-TIME SYNC API ====================
const adminHeaders = () => ({
  'X-Admin-Key': storedAdminKey,
});

export const adminApi = {
  getOverview: async () => {
    const res = await api.get('/admin/overview', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data?.stats;
  },
  getUsers: async () => {
    const res = await api.get('/admin/users', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data?.users || [];
  },
  updateUser: async (id: string, data: { status?: string; isVerified?: boolean; role?: string }) => {
    const res = await api.patch(`/admin/users/${id}`, data, { headers: adminHeaders() });
    return res.data?.user;
  },
  getVideos: async () => {
    const res = await api.get('/admin/videos', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data?.videos || [];
  },
  createVideo: async (payload: {
    caption: string;
    category?: string;
    hashtags?: string;
    mediaType?: 'video' | 'image';
    isFeatured?: boolean;
    videoUrl?: string;
    thumbnailUrl?: string;
    videoFile?: File | null;
    thumbnailFile?: File | null;
  }) => {
    if (payload.videoFile || payload.thumbnailFile) {
      const formData = new FormData();
      formData.append('caption', payload.caption);
      if (payload.category) formData.append('category', payload.category);
      if (payload.hashtags) formData.append('hashtags', payload.hashtags);
      if (payload.mediaType) formData.append('mediaType', payload.mediaType);
      formData.append('isFeatured', String(Boolean(payload.isFeatured)));
      if (payload.videoUrl) formData.append('videoUrl', payload.videoUrl);
      if (payload.thumbnailUrl) formData.append('thumbnailUrl', payload.thumbnailUrl);
      if (payload.videoFile) formData.append('video', payload.videoFile);
      if (payload.thumbnailFile) formData.append('thumbnail', payload.thumbnailFile);

      const res = await api.post('/admin/videos', formData, {
        headers: {
          ...adminHeaders(),
          'Content-Type': 'multipart/form-data',
        },
        timeout: 120000,
      });
      return res.data?.video;
    }

    const res = await api.post('/admin/videos', payload, { headers: adminHeaders() });
    return res.data?.video;
  },
  updateVideo: async (
    id: string,
    data: { caption?: string; category?: string; status?: string; isFeatured?: boolean }
  ) => {
    const res = await api.patch(`/admin/videos/${id}`, data, { headers: adminHeaders() });
    return res.data?.video;
  },
  deleteVideo: async (id: string) => {
    const res = await api.delete(`/admin/videos/${id}`, { headers: adminHeaders() });
    return res.data;
  },
  getStories: async () => {
    const res = await api.get('/admin/stories', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data?.stories || [];
  },
  createStory: async (payload: {
    caption?: string;
    mediaType?: 'image' | 'video';
    mediaUrl?: string;
    mediaFile?: File | null;
  }) => {
    if (payload.mediaFile) {
      const formData = new FormData();
      if (payload.caption) formData.append('caption', payload.caption);
      if (payload.mediaType) formData.append('mediaType', payload.mediaType);
      formData.append('media', payload.mediaFile);
      const res = await api.post('/admin/stories', formData, {
        headers: {
          ...adminHeaders(),
          'Content-Type': 'multipart/form-data',
        },
        timeout: 60000,
      });
      return res.data?.story;
    }
    const res = await api.post('/admin/stories', payload, { headers: adminHeaders() });
    return res.data?.story;
  },
  deleteStory: async (id: string) => {
    const res = await api.delete(`/admin/stories/${id}`, { headers: adminHeaders() });
    return res.data;
  },
  revokeUserSessions: async (id: string) => {
    const res = await api.post(`/admin/users/${id}/revoke-sessions`, {}, { headers: adminHeaders() });
    return res.data;
  },
  warnUser: async (id: string, reason?: string) => {
    const res = await api.post(`/admin/users/${id}/warn`, { reason }, { headers: adminHeaders() });
    return res.data;
  },
  getUserActivity: async (id: string) => {
    const res = await api.get(`/admin/users/${id}/activity`, { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data;
  },
  impersonateUser: async (id: string) => {
    const res = await api.post(`/admin/users/${id}/impersonate`, {}, { headers: adminHeaders() });
    return res.data;
  },
  getAvatars: async (q = '') => {
    const res = await api.get('/admin/avatars', { headers: adminHeaders(), params: { q, _t: Date.now() } });
    return res.data?.avatars || [];
  },
  resetUserAvatar: async (userId: string) => {
    const res = await api.post(`/admin/avatars/${userId}/reset`, {}, { headers: adminHeaders() });
    return res.data;
  },
  getMapsConfig: async () => {
    const res = await api.get('/admin/maps-config', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data;
  },
  updateMapsConfig: async (data: {
    isEnabled?: boolean;
    defaultRadiusMeters?: number;
    minRadiusMeters?: number;
    maxRadiusMeters?: number;
  }) => {
    const res = await api.put('/admin/maps-config', data, { headers: adminHeaders() });
    return res.data;
  },
  addMapsRadius: async (data: {
    label: string;
    radiusMeters: number;
    mapboxZoom?: number;
    sortOrder?: number;
    isActive?: boolean;
  }) => {
    const res = await api.post('/admin/maps-radius', data, { headers: adminHeaders() });
    return res.data;
  },
  updateMapsRadius: async (
    id: string,
    data: { label?: string; radiusMeters?: number; mapboxZoom?: number; sortOrder?: number; isActive?: boolean }
  ) => {
    const res = await api.patch(`/admin/maps-radius/${id}`, data, { headers: adminHeaders() });
    return res.data;
  },
  deleteMapsRadius: async (id: string) => {
    const res = await api.delete(`/admin/maps-radius/${id}`, { headers: adminHeaders() });
    return res.data;
  },
  getAlgorithm: async () => {
    const res = await api.get('/admin/algorithm', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data;
  },
  updateAlgorithm: async (data: Record<string, any>) => {
    const res = await api.put('/admin/algorithm', data, { headers: adminHeaders() });
    return res.data;
  },
  restoreAlgorithm: async (id: string) => {
    const res = await api.post(`/admin/algorithm/restore/${id}`, {}, { headers: adminHeaders() });
    return res.data;
  },
  getSettings: async () => {
    const res = await api.get('/admin/settings', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data;
  },
  updateSettings: async (data: Record<string, any>) => {
    const res = await api.put('/admin/settings', data, { headers: adminHeaders() });
    return res.data;
  },
  getStaff: async () => {
    const res = await api.get('/admin/staff', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data?.staff || [];
  },
  createStaff: async (data: { email: string; fullName: string; password: string; role: string }) => {
    const res = await api.post('/admin/staff', data, { headers: adminHeaders() });
    return res.data;
  },
  updateStaff: async (id: string, data: { role?: string; isActive?: boolean; fullName?: string }) => {
    const res = await api.patch(`/admin/staff/${id}`, data, { headers: adminHeaders() });
    return res.data;
  },
  deleteStaff: async (id: string) => {
    const res = await api.delete(`/admin/staff/${id}`, { headers: adminHeaders() });
    return res.data;
  },
  getAuditLogs: async (limit = 100) => {
    const res = await api.get('/admin/audit-logs', { headers: adminHeaders(), params: { limit, _t: Date.now() } });
    return res.data?.logs || [];
  },
  deleteAuditLog: async (id: string) => {
    const res = await api.delete(`/admin/audit-logs/${id}`, { headers: adminHeaders() });
    return res.data;
  },
  clearAllAuditLogs: async () => {
    const res = await api.delete('/admin/audit-logs', { headers: adminHeaders() });
    return res.data;
  },
  getReplies: async () => {
    const res = await api.get('/admin/replies', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data;
  },
  deleteAdminReply: async (id: string) => {
    const res = await api.delete(`/admin/replies/${id}`, { headers: adminHeaders() });
    return res.data;
  },
  deleteAdminComment: async (id: string) => {
    const res = await api.delete(`/admin/comments/${id}`, { headers: adminHeaders() });
    return res.data;
  },
  getVoiceBios: async () => {
    const res = await api.get('/admin/voice-bios', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data?.voiceBios || [];
  },
  deleteVoiceBio: async (id: string) => {
    const res = await api.delete(`/admin/voice-bios/${id}`, { headers: adminHeaders() });
    return res.data;
  },
  getReports: async () => {
    const res = await api.get('/admin/reports', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data;
  },
  actionReport: async (id: string, action: string, notes?: string) => {
    const res = await api.post(`/admin/reports/${id}/action`, { action, notes }, { headers: adminHeaders() });
    return res.data;
  },
  getChatReports: async () => {
    const res = await api.get('/admin/chat-reports', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data;
  },
  restrictUserChat: async (userId: string, hours = 24) => {
    const res = await api.post(`/admin/chat-restrict/${userId}`, { hours }, { headers: adminHeaders() });
    return res.data;
  },
  restrictUserChatByUsername: async (username: string, hours = 24, reason = '') => {
    const res = await api.post(
      '/admin/chat-restrict-by-username',
      { username, hours, reason },
      { headers: adminHeaders() }
    );
    return res.data;
  },
  unrestrictUserChat: async (userId: string) => {
    const res = await api.post(`/admin/chat-unrestrict/${userId}`, {}, { headers: adminHeaders() });
    return res.data;
  },
  deleteAdminChatMessage: async (messageId: string) => {
    const res = await api.delete(`/admin/chat-messages/${messageId}`, { headers: adminHeaders() });
    return res.data;
  },
  getExploreHashtags: async () => {
    const res = await api.get('/admin/explore-hashtags', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data;
  },
  addBannedKeyword: async (keyword: string, severity = 'medium') => {
    const res = await api.post('/admin/banned-keywords', { keyword, severity }, { headers: adminHeaders() });
    return res.data;
  },
  deleteBannedKeyword: async (id: string) => {
    const res = await api.delete(`/admin/banned-keywords/${id}`, { headers: adminHeaders() });
    return res.data;
  },
  getAnalytics: async (range = '30d', from?: string, to?: string) => {
    const res = await api.get('/admin/analytics', {
      headers: adminHeaders(),
      params: { range, ...(from ? { from } : {}), ...(to ? { to } : {}), _t: Date.now() },
    });
    return res.data;
  },
  downloadExport: async (
    type: 'users' | 'analytics',
    format: 'xlsx' | 'pdf',
    range = 'all',
    from?: string,
    to?: string
  ) => {
    const res = await api.get('/admin/export', {
      headers: adminHeaders(),
      params: { type, format, range, ...(from ? { from } : {}), ...(to ? { to } : {}) },
      responseType: 'blob',
    });
    return res.data;
  },
  getNotificationAudience: async (type = 'ALL', q = '') => {
    const res = await api.get('/admin/notifications/audience', {
      headers: adminHeaders(),
      params: { type, q, _t: Date.now() },
    });
    return res.data?.users || [];
  },
  getAdminNotifications: async (range = 'all', from?: string, to?: string) => {
    const res = await api.get('/admin/notifications', {
      headers: adminHeaders(),
      params: { range, ...(from ? { from } : {}), ...(to ? { to } : {}), _t: Date.now() },
    });
    return res.data;
  },
  sendAdminNotification: async (data: {
    title: string;
    message: string;
    audienceType: string;
    notificationType: string;
    targetUserIds?: string[];
  }) => {
    const res = await api.post('/admin/notifications', data, { headers: adminHeaders() });
    return res.data;
  },
  deleteAdminNotification: async (id: string) => {
    const res = await api.delete(`/admin/notifications/${id}`, { headers: adminHeaders() });
    return res.data;
  },
  clearAllAdminNotifications: async () => {
    const res = await api.delete('/admin/notifications', { headers: adminHeaders() });
    return res.data;
  },
  getWebsiteCms: async () => {
    const res = await api.get('/admin/website', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data;
  },
  saveWebsiteSection: async (data: {
    sectionKey: string;
    title: string;
    subtitle?: string;
    bodyText: string;
    ctaLabel?: string;
    ctaUrl?: string;
    imageUrl?: string;
    isActive?: boolean;
  }) => {
    const res = await api.put('/admin/website', data, { headers: adminHeaders() });
    return res.data;
  },
  uploadWebsiteHeroVideo: async (file: File | { uri: string; name: string; type: string }) => {
    const formData = new FormData();
    if (typeof File !== 'undefined' && file instanceof File) {
      formData.append('video', file, file.name || `hero_${Date.now()}.mp4`);
    } else {
      formData.append('video', file as any);
    }
    const res = await api.post('/admin/website/hero-video', formData, {
      headers: adminHeaders(),
      timeout: 180000,
    });
    return res.data;
  },
  updateWebsiteEnquiry: async (id: string, data: { status?: string; adminNote?: string }) => {
    const res = await api.patch(`/admin/website/enquiries/${id}`, data, { headers: adminHeaders() });
    return res.data;
  },
  deleteWebsiteEnquiry: async (id: string) => {
    const res = await api.delete(`/admin/website/enquiries/${id}`, { headers: adminHeaders() });
    return res.data;
  },
  getAdminMusicTracks: async () => {
    const res = await api.get('/admin/music', { headers: adminHeaders(), params: { _t: Date.now() } });
    return res.data;
  },
  searchAdminAudius: async (q = '') => {
    const res = await api.get('/admin/music/audius-search', {
      headers: adminHeaders(),
      params: { q, _t: Date.now() },
    });
    return res.data?.tracks || [];
  },
  audiusMusicAction: async (payload: {
    id: string;
    title: string;
    artist: string;
    duration?: number;
    coverUrl?: string | null;
    audioUrl?: string | null;
    isActive?: boolean;
    isFeatured?: boolean;
  }) => {
    const res = await api.post('/admin/music/audius-action', payload, { headers: adminHeaders() });
    return res.data;
  },
  toggleAdminMusicTrack: async (id: string, data: boolean | { isActive?: boolean; isFeatured?: boolean }) => {
    const body = typeof data === 'boolean' ? { isActive: data } : data;
    const res = await api.patch(`/admin/music/${id}`, body, { headers: adminHeaders() });
    return res.data;
  },
  deleteAdminMusicTrack: async (id: string) => {
    const res = await api.delete(`/admin/music/${id}`, { headers: adminHeaders() });
    return res.data;
  },
};

export const registerPushToken = async (expoPushToken: string) => {
  const res = await api.post('/notifications/register-token', { expoPushToken });
  return res.data;
};

export const fetchAppConfig = async () => {
  const res = await api.get('/app/config', { params: { _t: Date.now() } });
  return res.data;
};

/**
 * Direct-to-S3 PUT upload using XMLHttpRequest with real-time progress (0..1)
 * and automatic retry on transient 4G/5G mobile network drops.
 */
export const uploadToPresignedUrlWithRetry = async (
  uploadUrl: string,
  body: Blob | File | string,
  contentType: string,
  onProgress?: (fraction: number) => void,
  maxRetries = 3
): Promise<{ ok: boolean; status: number }> => {
  let lastError: any = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (Platform.OS !== 'web' && typeof body === 'string') {
        let uploadUri = body;
        let tempCopyUri: string | null = null;
        try {
          if (uploadUri.startsWith('content://') && FileSystem.cacheDirectory) {
            const ext = contentType.includes('image') ? 'jpg' : 'mp4';
            tempCopyUri = `${FileSystem.cacheDirectory}besides_upload_${Date.now()}_${attempt}.${ext}`;
            await FileSystem.copyAsync({ from: uploadUri, to: tempCopyUri });
            uploadUri = tempCopyUri;
          }
          const info: any = await FileSystem.getInfoAsync(uploadUri).catch(() => null);
          const fallbackSize = typeof info?.size === 'number' && info.size > 0 ? info.size : 0;

          const task = FileSystem.createUploadTask(
            uploadUrl,
            uploadUri,
            {
              httpMethod: 'PUT',
              uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
              headers: { 'Content-Type': contentType },
            },
            (data) => {
              const total =
                data.totalBytesExpectedToSend > 0 ? data.totalBytesExpectedToSend : fallbackSize;
              if (onProgress && total > 0) {
                onProgress(Math.min(1, Math.max(0, data.totalBytesSent / total)));
              }
            }
          );

          const res: any = await Promise.race([
            task.uploadAsync(),
            new Promise((_, reject) =>
              setTimeout(() => {
                void task.cancelAsync().catch(() => {});
                reject(new Error('Upload timed out on slow mobile network'));
              }, 180000)
            ),
          ]);
          const status = res?.status ?? 0;
          const result = { ok: status >= 200 && status < 300, status };
          if (result.ok || (result.status >= 400 && result.status < 500)) {
            return result;
          }
          lastError = new Error(`S3 upload failed (HTTP ${status})`);
          continue;
        } finally {
          if (tempCopyUri) {
            void FileSystem.deleteAsync(tempCopyUri, { idempotent: true }).catch(() => {});
          }
        }
      }

      const result = await new Promise<{ ok: boolean; status: number }>((resolve, reject) => {
        if (typeof XMLHttpRequest === 'undefined') {
          fetch(uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': contentType },
            body: body as any,
          })
            .then((r) => resolve({ ok: r.ok, status: r.status }))
            .catch(reject);
          return;
        }
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', uploadUrl, true);
        xhr.timeout = 180000;
        xhr.setRequestHeader('Content-Type', contentType);
        if (xhr.upload && onProgress) {
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable && ev.total > 0) {
              onProgress(Math.min(1, Math.max(0, ev.loaded / ev.total)));
            }
          };
        }
        xhr.onload = () => {
          resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status });
        };
        xhr.onerror = () => reject(new Error('Network connection lost during upload'));
        xhr.ontimeout = () => reject(new Error('Upload timed out on slow network'));
        xhr.send(body as any);
      });
      if (result.ok || (result.status >= 400 && result.status < 500)) {
        return result;
      }
      lastError = new Error(`S3 upload failed (HTTP ${result.status})`);
    } catch (err: any) {
      lastError = err;
    }
    if (attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
    }
  }
  throw lastError || new Error('Direct S3 upload failed');
};

export const trackInteractionEvent = (event: {
  targetType?: 'video' | 'reply' | 'comment' | 'user' | 'search' | 'hashtag';
  targetId: string;
  eventType:
    | 'impression'
    | 'start'
    | 'watch_duration'
    | 'skip'
    | 'complete'
    | 'rewatch'
    | 'like'
    | 'save'
    | 'share'
    | 'follow'
    | 'reply_open'
    | 'reply_watch'
    | 'reply_create'
    | 'search_query'
    | 'search_click'
    | 'not_interested'
    | 'report';
  watchDuration?: number;
  videoDuration?: number;
  metadata?: any;
}) => {
  if (!event?.targetId) return;
  api.post('/events/track', event).catch(() => {});
};

export const fetchMyInterests = async (): Promise<string[]> => {
  const res = await api.get('/users/me/interests');
  return Array.isArray(res.data?.interests) ? res.data.interests : [];
};

export const updateMyInterests = async (interests: string[]): Promise<string[]> => {
  const res = await api.put('/users/me/interests', { interests });
  return Array.isArray(res.data?.interests) ? res.data.interests : interests;
};

export const recordVideoShare = async (videoId: string): Promise<number | null> => {
  try {
    const res = await api.post(`/videos/${videoId}/share`);
    return typeof res.data?.shareCount === 'number' ? res.data.shareCount : null;
  } catch {
    return null;
  }
};

export interface PublicLegalPayload {
  terms: string;
  privacy: string;
  guidelines: string;
  updatedAt?: string;
}

export const fetchPublicLegal = async (): Promise<PublicLegalPayload | null> => {
  try {
    const res = await api.get('/public/legal', { params: { _t: Date.now() } });
    return res.data?.legal || null;
  } catch {
    return null;
  }
};

export default api;
