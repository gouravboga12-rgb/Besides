import { Platform } from 'react-native';

const memoryStore = new Map<string, string>();

const readRaw = (key: string): string | null => {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {}
  return memoryStore.get(key) || null;
};

const writeRaw = (key: string, val: string) => {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, val);
      return;
    }
  } catch {}
  memoryStore.set(key, val);
};

export interface QueuedOutboxItem {
  clientMessageId: string;
  conversationId: string;
  senderId: string;
  text?: string | null;
  messageType?: string;
  videoReferenceId?: string | null;
  replyToMessageId?: string | null;
  replyToMessage?: any;
  createdAt: string;
}

const convsKey = (userId: string) => `besides_chat_convs_${userId}`;
const msgsKey = (userId: string, convId: string) => `besides_chat_msgs_${userId}_${convId}`;
const outboxKey = (userId: string) => `besides_chat_outbox_${userId}`;

export const loadCachedConversations = (userId?: string): any[] => {
  if (!userId) return [];
  try {
    const raw = readRaw(convsKey(userId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const saveCachedConversations = (userId: string | undefined, conversations: any[]) => {
  if (!userId) return;
  try {
    writeRaw(convsKey(userId), JSON.stringify(conversations.slice(0, 50)));
  } catch {}
};

export const loadCachedMessages = (userId: string | undefined, conversationId: string): any[] => {
  if (!userId || !conversationId) return [];
  try {
    const raw = readRaw(msgsKey(userId, conversationId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const saveCachedMessages = (
  userId: string | undefined,
  conversationId: string,
  messages: any[]
) => {
  if (!userId || !conversationId) return;
  try {
    // Keep latest 60 messages locally without caching expired signed URLs permanently
    const sanitized = messages.slice(-60);
    writeRaw(msgsKey(userId, conversationId), JSON.stringify(sanitized));
  } catch {}
};

export const loadOutbox = (userId?: string): QueuedOutboxItem[] => {
  if (!userId) return [];
  try {
    const raw = readRaw(outboxKey(userId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const enqueueOutboxMessage = (userId: string | undefined, item: QueuedOutboxItem) => {
  if (!userId) return;
  const existing = loadOutbox(userId).filter((x) => x.clientMessageId !== item.clientMessageId);
  existing.push(item);
  try {
    writeRaw(outboxKey(userId), JSON.stringify(existing.slice(-50)));
  } catch {}
};

export const removeOutboxMessage = (userId: string | undefined, clientMessageId: string) => {
  if (!userId || !clientMessageId) return;
  const filtered = loadOutbox(userId).filter((x) => x.clientMessageId !== clientMessageId);
  try {
    writeRaw(outboxKey(userId), JSON.stringify(filtered));
  } catch {}
};
