import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  FlatList,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { MobileModal } from '../components/MobileModal';
import {
  ArrowLeft,
  Send,
  Image as ImageIcon,
  Paperclip,
  Mic,
  Square,
  Check,
  CheckCheck,
  Clock,
  MoreVertical,
  Reply,
  Copy,
  Edit2,
  Trash2,
  X,
  BellOff,
  Bell,
  Ban,
  LogOut,
  UserPlus,
  ChevronDown,
} from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { Audio } from 'expo-av';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { getSyncSocket } from '../services/api';
import { chatApi } from '../services/chatApi';
import {
  enqueueOutboxMessage,
  loadCachedMessages,
  loadOutbox,
  removeOutboxMessage,
  saveCachedMessages,
} from '../services/chatStorage';
import { ChatMediaAttachment } from '../components/ChatMediaAttachment';

interface ChatDetailScreenProps {
  conversation: any;
  onBack: () => void;
  onMessageSent?: (conversationId: string, text: string) => void;
  onOpenReel?: (videoId: string) => void;
  onOpenProfile?: (userId: string) => void;
}

const formatTime = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const formatLastSeen = (iso?: string | null) => {
  if (!iso) return 'Offline';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Offline';
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) return `Last seen today at ${time}`;
  const yesterday = new Date(now.getTime() - 86400000);
  if (d.toDateString() === yesterday.toDateString()) return `Last seen yesterday at ${time}`;
  return `Last seen ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${time}`;
};

export const ChatDetailScreen: React.FC<ChatDetailScreenProps> = ({
  conversation: initialConversation,
  onBack,
  onMessageSent,
  onOpenReel,
  onOpenProfile,
}) => {
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  const convId = initialConversation.id;

  const [convInfo, setConvInfo] = useState<any>(initialConversation);
  const [messages, setMessages] = useState<any[]>(() => loadCachedMessages(user?.id, convId));
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  // Presence & Typing
  const [isOtherOnline, setIsOtherOnline] = useState<boolean>(Boolean(initialConversation.isOnline));
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const typingTimeoutRef = useRef<any>(null);

  // Reply, Edit, Action Menu
  const [replyTo, setReplyTo] = useState<any | null>(null);
  const [editingMsg, setEditingMsg] = useState<any | null>(null);
  const [actionMsg, setActionMsg] = useState<any | null>(null);
  const [confirmDeleteMsg, setConfirmDeleteMsg] = useState<any | null>(null);
  const [confirmDeleteChat, setConfirmDeleteChat] = useState(false);
  const [deletingChat, setDeletingChat] = useState(false);

  // Media Attachment & Voice Recording
  const [pendingMedia, setPendingMedia] = useState<{
    uri: string;
    name: string;
    mimeType: string;
    sizeBytes?: number;
    mediaType: 'image' | 'video' | 'voice' | 'audio' | 'document';
    blob?: Blob;
  } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const webRecorderRef = useRef<any>(null);
  const webChunksRef = useRef<Blob[]>([]);
  const nativeRecRef = useRef<Audio.Recording | null>(null);
  const docInputRef = useRef<any>(null);

  // Info / Group Settings Modal
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [newMemberHandle, setNewMemberHandle] = useState('');
  const [editGroupName, setEditGroupName] = useState(initialConversation.name || '');
  const [infoStatusMsg, setInfoStatusMsg] = useState('');

  const flatListRef = useRef<FlatList>(null);
  const isNearBottomRef = useRef(true);
  const isLoadingOlderRef = useRef(false);
  const hasDoneInitialScrollRef = useRef(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const scrollToBottom = (animated = false) => {
    const run = () => {
      try {
        flatListRef.current?.scrollToOffset({ offset: 0, animated });
      } catch {}
    };
    run();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    }
    setTimeout(run, 60);
  };

  const invertedMessages = React.useMemo(() => [...messages].reverse(), [messages]);

  useEffect(() => {
    hasDoneInitialScrollRef.current = false;
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
  }, [convId]);

  const mergeAndCacheMessages = (incoming: any[]) => {
    setMessages((prev) => {
      const byId = new Map<string, any>();
      for (const m of prev) {
        const key = m.id || m.clientMessageId;
        if (key) byId.set(key, m);
      }
      for (const m of incoming) {
        if (m.clientMessageId) {
          // Replace optimistic pending message matching clientMessageId
          for (const [k, v] of byId.entries()) {
            if (v.clientMessageId === m.clientMessageId && k !== m.id) {
              byId.delete(k);
            }
          }
        }
        byId.set(m.id, m);
      }
      const sorted = Array.from(byId.values()).sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      saveCachedMessages(user?.id, convId, sorted);
      return sorted;
    });
  };

  const flushOutbox = async () => {
    if (!user?.id) return;
    const queued = loadOutbox(user.id).filter((q) => q.conversationId === convId);
    for (const item of queued) {
      try {
        const sent = await chatApi.sendMessage(convId, {
          text: item.text || undefined,
          messageType: item.messageType,
          videoReferenceId: item.videoReferenceId || undefined,
          replyToMessageId: item.replyToMessageId || undefined,
          clientMessageId: item.clientMessageId,
        });
        removeOutboxMessage(user.id, item.clientMessageId);
        if (sent) mergeAndCacheMessages([sent]);
      } catch {
        break;
      }
    }
  };

  const loadLatest = async () => {
    try {
      const [conv, page] = await Promise.all([
        chatApi.getConversation(convId),
        chatApi.getMessages(convId, undefined, 30),
      ]);
      if (conv) {
        setConvInfo(conv);
        setIsOtherOnline(Boolean(conv.isOnline));
        setEditGroupName(conv.name || '');
      }
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor);
      if (Array.isArray(page.messages)) {
        mergeAndCacheMessages(page.messages);
        if (isNearBottomRef.current && !isLoadingOlderRef.current) {
          scrollToBottom(false);
          hasDoneInitialScrollRef.current = true;
        }
      }
      void flushOutbox();
    } catch {}
  };

  const loadOlder = async () => {
    if (!hasMore || !nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    isLoadingOlderRef.current = true;
    try {
      const page = await chatApi.getMessages(convId, nextCursor, 30);
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor);
      if (Array.isArray(page.messages) && page.messages.length > 0) {
        mergeAndCacheMessages(page.messages);
      }
    } catch {} finally {
      setLoadingOlder(false);
      setTimeout(() => {
        isLoadingOlderRef.current = false;
      }, 300);
    }
  };

  useEffect(() => {
    void loadLatest();
    let socket: any;
    try {
      socket = getSyncSocket();
      if (user?.id) socket.emit('user_connected', user.id);
      socket.emit('conversation:join', convId);

      const onNewMessage = (msg: any) => {
        if (msg?.conversationId !== convId) return;
        mergeAndCacheMessages([msg]);
        if (msg.senderId !== user?.id) {
          socket.emit('message:read', { conversationId: convId });
        }
      };

      const onMessageEdit = (msg: any) => {
        if (msg?.conversationId !== convId) return;
        mergeAndCacheMessages([msg]);
      };

      const onMessageDelete = ({ id, conversationId, deletedAt }: any) => {
        if (conversationId !== convId) return;
        setMessages((prev) => {
          const next = prev.map((m) =>
            m.id === id
              ? { ...m, deletedAt, messageType: 'deleted', text: 'This message was deleted', mediaUrl: null }
              : m
          );
          saveCachedMessages(user?.id, convId, next);
          return next;
        });
      };

      const onDelivered = ({ conversationId, userId: recipientId, messageIds }: any) => {
        if (conversationId !== convId || !Array.isArray(messageIds)) return;
        setMessages((prev) =>
          prev.map((m) =>
            messageIds.includes(m.id)
              ? { ...m, deliveredTo: Array.from(new Set([...(m.deliveredTo || []), recipientId])) }
              : m
          )
        );
      };

      const onRead = ({ conversationId, userId: readerId, messageIds }: any) => {
        if (conversationId !== convId || !Array.isArray(messageIds)) return;
        setMessages((prev) =>
          prev.map((m) =>
            messageIds.includes(m.id)
              ? {
                  ...m,
                  deliveredTo: Array.from(new Set([...(m.deliveredTo || []), readerId])),
                  readBy: Array.from(new Set([...(m.readBy || []), readerId])),
                }
              : m
          )
        );
      };

      const onTypingStart = ({ conversationId, username, userId: tid }: any) => {
        if (conversationId === convId && tid !== user?.id) {
          setTypingUser(username || 'Typing');
        }
      };
      const onTypingStop = ({ conversationId, userId: tid }: any) => {
        if (conversationId === convId && tid !== user?.id) {
          setTypingUser(null);
        }
      };

      const onPresence = ({ userId: pid, isOnline, lastSeenAt }: any) => {
        if (convInfo?.otherUser?.id === pid) {
          setIsOtherOnline(Boolean(isOnline));
          if (lastSeenAt) {
            setConvInfo((prev: any) => ({
              ...prev,
              otherUser: prev?.otherUser ? { ...prev.otherUser, lastSeenAt } : prev?.otherUser,
            }));
          }
        }
      };

      const onReconnect = () => {
        if (user?.id) socket.emit('user_connected', user.id);
        socket.emit('conversation:join', convId);
        void loadLatest();
      };

      socket.on('message:new', onNewMessage);
      socket.on('message:edit', onMessageEdit);
      socket.on('message:delete', onMessageDelete);
      socket.on('message:delivered', onDelivered);
      socket.on('message:read', onRead);
      socket.on('typing:start', onTypingStart);
      socket.on('typing:stop', onTypingStop);
      socket.on('presence:update', onPresence);
      socket.on('connect', onReconnect);

      return () => {
        socket.emit('conversation:leave', convId);
        socket.off('message:new', onNewMessage);
        socket.off('message:edit', onMessageEdit);
        socket.off('message:delete', onMessageDelete);
        socket.off('message:delivered', onDelivered);
        socket.off('message:read', onRead);
        socket.off('typing:start', onTypingStart);
        socket.off('typing:stop', onTypingStop);
        socket.off('presence:update', onPresence);
        socket.off('connect', onReconnect);
      };
    } catch {}
  }, [convId, user?.id]);

  const handleTypingChange = (val: string) => {
    setInputText(val);
    const displayName = user?.fullName || 'Someone';
    try {
      const socket = getSyncSocket();
      socket.emit('typing:start', { conversationId: convId, username: displayName });
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        socket.emit('typing:stop', { conversationId: convId, username: displayName });
      }, 1500);
    } catch {}
  };

  const handlePickMedia = async () => {
    setErrorBanner('');
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.All,
        quality: 0.85,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const isVid = asset.type === 'video';
      setPendingMedia({
        uri: asset.uri,
        name: asset.fileName || `chat_${Date.now()}.${isVid ? 'mp4' : 'jpg'}`,
        mimeType: asset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
        sizeBytes: asset.fileSize,
        mediaType: isVid ? 'video' : 'image',
      });
    } catch {
      setErrorBanner('Could not open media picker');
    }
  };

  const handlePickDocumentWeb = () => {
    if (Platform.OS === 'web' && docInputRef.current) {
      docInputRef.current.click();
    }
  };

  const handleWebDocSelected = (evt: any) => {
    const file = evt?.target?.files?.[0];
    if (!file) return;
    const isAudio = file.type.startsWith('audio/');
    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');
    setPendingMedia({
      uri: URL.createObjectURL(file),
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      mediaType: isImage ? 'image' : isVideo ? 'video' : isAudio ? 'audio' : 'document',
      blob: file,
    });
    evt.target.value = '';
  };

  const toggleVoiceRecording = async () => {
    setErrorBanner('');
    if (isRecording) {
      setIsRecording(false);
      if (Platform.OS === 'web' && webRecorderRef.current) {
        webRecorderRef.current.stop();
        return;
      }
      if (nativeRecRef.current) {
        await nativeRecRef.current.stopAndUnloadAsync();
        const uri = nativeRecRef.current.getURI();
        nativeRecRef.current = null;
        if (uri) {
          setPendingMedia({
            uri,
            name: `voice_${Date.now()}.m4a`,
            mimeType: 'audio/m4a',
            mediaType: 'voice',
          });
        }
      }
      return;
    }

    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.mediaDevices) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        webChunksRef.current = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) webChunksRef.current.push(e.data);
        };
        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(webChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          setPendingMedia({
            uri: URL.createObjectURL(blob),
            name: `voice_${Date.now()}.webm`,
            mimeType: (recorder.mimeType || 'audio/webm').split(';')[0],
            sizeBytes: blob.size,
            mediaType: 'voice',
            blob,
          });
        };
        recorder.start();
        webRecorderRef.current = recorder;
        setIsRecording(true);
      } catch {
        setErrorBanner('Microphone permission denied');
      }
    } else {
      try {
        await Audio.requestPermissionsAsync();
        await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
        const { recording } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
        nativeRecRef.current = recording;
        setIsRecording(true);
      } catch {
        setErrorBanner('Could not start voice recording');
      }
    }
  };

  const handleSend = async () => {
    setErrorBanner('');
    const trimmed = inputText.trim();

    // Edit existing message
    if (editingMsg) {
      if (!trimmed) return;
      setSending(true);
      try {
        const updated = await chatApi.editMessage(editingMsg.id, trimmed);
        if (updated) mergeAndCacheMessages([updated]);
        setEditingMsg(null);
        setInputText('');
      } catch (err: any) {
        setErrorBanner(err?.response?.data?.message || 'Failed to edit message');
      } finally {
        setSending(false);
      }
      return;
    }

    if (!trimmed && !pendingMedia) return;
    const clientMessageId = `msg_${user?.id || 'u'}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    // Upload media attachment (direct-to-S3 presign + multipart fallback)
    if (pendingMedia) {
      const mediaToSend = pendingMedia;
      setPendingMedia(null);
      setInputText('');
      const savedReply = replyTo;
      setReplyTo(null);
      setSending(true);
      try {
        const savedMsg = await chatApi.sendMediaAttachment(convId, mediaToSend, {
          caption: trimmed || undefined,
          replyToMessageId: savedReply?.id,
          clientMessageId,
        });
        isNearBottomRef.current = true;
        if (savedMsg) mergeAndCacheMessages([savedMsg]);
        scrollToBottom(true);
        onMessageSent?.(convId, trimmed || `Sent a ${mediaToSend.mediaType}`);
      } catch (err: any) {
        setErrorBanner(err?.response?.data?.message || 'Media upload failed');
      } finally {
        setSending(false);
      }
      return;
    }

    // Text message (optimistic + Socket.IO ack + REST/outbox fallback)
    const savedReply = replyTo;
    setReplyTo(null);
    setInputText('');

    const optimistic = {
      id: clientMessageId,
      clientMessageId,
      conversationId: convId,
      senderId: user?.id,
      sender: { id: user?.id, username: user?.username, fullName: user?.fullName },
      messageType: 'text',
      text: trimmed,
      replyToMessageId: savedReply?.id || null,
      replyToMessage: savedReply || null,
      deliveredTo: [],
      readBy: [],
      pending: true,
      createdAt: new Date().toISOString(),
    };

    isNearBottomRef.current = true;
    mergeAndCacheMessages([optimistic]);
    scrollToBottom(true);
    onMessageSent?.(convId, trimmed);

    try {
      const displayName = user?.fullName || 'Someone';
      getSyncSocket().emit('typing:stop', { conversationId: convId, username: displayName });
    } catch {}

    try {
      const savedMsg = await chatApi.sendMessage(convId, {
        text: trimmed,
        messageType: 'text',
        replyToMessageId: savedReply?.id,
        clientMessageId,
      });
      if (savedMsg) mergeAndCacheMessages([savedMsg]);
    } catch (err: any) {
      if (err?.response?.status >= 400 && err?.response?.status < 500) {
        // Authorization/block error: remove optimistic bubble and display error
        setMessages((prev) => prev.filter((m) => m.clientMessageId !== clientMessageId));
        setErrorBanner(err?.response?.data?.message || 'Cannot send message');
      } else {
        // Network offline: queue in outbox for auto-sync on reconnect
        enqueueOutboxMessage(user?.id, {
          clientMessageId,
          conversationId: convId,
          senderId: user?.id || '',
          text: trimmed,
          messageType: 'text',
          replyToMessageId: savedReply?.id || null,
          replyToMessage: savedReply || null,
          createdAt: optimistic.createdAt,
        });
      }
    }
  };

  const handleCopyText = async (msg: any) => {
    if (msg?.text && Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(msg.text).catch(() => {});
    }
    setActionMsg(null);
  };

  const handleDeleteMsg = async (msg: any) => {
    setActionMsg(null);
    setConfirmDeleteMsg(null);
    try {
      const deleted = await chatApi.deleteMessage(msg.id);
      if (deleted) mergeAndCacheMessages([deleted]);
    } catch (err: any) {
      setErrorBanner(err?.response?.data?.message || 'Could not delete message');
    }
  };

  const handleConfirmDeleteChat = async () => {
    if (deletingChat) return;
    setDeletingChat(true);
    try {
      await chatApi.deleteConversation(convId);
      setConfirmDeleteChat(false);
      setShowInfoModal(false);
      onBack();
    } catch (err: any) {
      setErrorBanner(err?.response?.data?.message || 'Could not delete conversation');
      setConfirmDeleteChat(false);
    } finally {
      setDeletingChat(false);
    }
  };

  const handleToggleMute = async () => {
    try {
      const nextMuted = await chatApi.toggleMute(convId);
      setConvInfo((prev: any) => ({ ...prev, isMuted: nextMuted }));
      setInfoStatusMsg(nextMuted ? 'Notifications muted' : 'Notifications unmuted');
    } catch {}
  };

  const handleBlockOther = async () => {
    if (!convInfo?.otherUser?.id) return;
    try {
      await chatApi.blockUser(convInfo.otherUser.id);
      setShowInfoModal(false);
      onBack();
    } catch {}
  };

  const handleAddGroupMember = async () => {
    if (!newMemberHandle.trim()) return;
    setInfoStatusMsg('');
    try {
      const res = await chatApi.addGroupMember(convId, { username: newMemberHandle.trim() });
      setInfoStatusMsg(res.message || 'Member added');
      setNewMemberHandle('');
      void loadLatest();
    } catch (err: any) {
      setInfoStatusMsg(err?.response?.data?.message || 'Failed to add member');
    }
  };

  const handleRenameGroup = async () => {
    if (!editGroupName.trim()) return;
    try {
      const updated = await chatApi.updateGroup(convId, editGroupName.trim());
      if (updated) setConvInfo(updated);
      setInfoStatusMsg('Group name updated');
    } catch (err: any) {
      setInfoStatusMsg(err?.response?.data?.message || 'Failed to update group');
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    try {
      await chatApi.removeGroupMember(convId, memberId);
      void loadLatest();
    } catch {}
  };

  const handleLeaveGroup = async () => {
    try {
      await chatApi.leaveGroup(convId);
      setShowInfoModal(false);
      onBack();
    } catch {}
  };

  const isGroup = Boolean(convInfo?.isGroup);
  const isGroupAdmin = isGroup && convInfo?.role === 'admin';

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Hidden Web File Input for Documents/Audio */}
      {Platform.OS === 'web' && (
        <input
          ref={docInputRef}
          type="file"
          accept=".pdf,.txt,.doc,.docx,.xls,.xlsx,.zip,audio/*,image/*,video/*"
          style={{ display: 'none' }}
          onChange={handleWebDocSelected}
        />
      )}

      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.tabBarBorder }]}>
        <TouchableOpacity onPress={onBack} style={styles.backButton}>
          <ArrowLeft size={20} color={colors.text} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.headerProfileTouch}
          onPress={() => {
            if (!isGroup && convInfo?.otherUser?.id && onOpenProfile) {
              onOpenProfile(convInfo.otherUser.id);
            } else {
              setShowInfoModal(true);
            }
          }}
        >
          <Image
            source={{
              uri:
                convInfo?.avatarUrl ||
                'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
            }}
            style={styles.headerAvatar}
          />
          <View style={styles.headerTitleContainer}>
            <Text style={[styles.headerName, { color: colors.text }]} numberOfLines={1}>
              {convInfo?.name || 'Chat'}
            </Text>
            <Text
              style={[
                styles.onlineStatus,
                {
                  color: typingUser
                    ? colors.primary
                    : isOtherOnline
                      ? '#10B981'
                      : colors.textSecondary,
                },
              ]}
              numberOfLines={1}
            >
              {typingUser
                ? `${typingUser} is typing...`
                : isGroup
                  ? `${convInfo?.members?.length || 0} members`
                  : isOtherOnline
                    ? 'Online'
                    : formatLastSeen(convInfo?.otherUser?.lastSeenAt)}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setShowInfoModal(true)} style={{ padding: 6 }}>
          <MoreVertical size={20} color={colors.text} />
        </TouchableOpacity>
      </View>

      {errorBanner ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{errorBanner}</Text>
        </View>
      ) : null}

      {convInfo?.isOutgoingRequest ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: isDark ? 'rgba(245, 158, 11, 0.14)' : '#FEF3C7',
            borderBottomWidth: 1,
            borderBottomColor: isDark ? 'rgba(245, 158, 11, 0.3)' : '#F59E0B',
            paddingHorizontal: 14,
            paddingVertical: 8,
          }}
        >
          <Text style={{ color: isDark ? '#FDE68A' : '#92400E', fontSize: 12, fontWeight: '600', flex: 1 }}>
            Message request pending acceptance
          </Text>
          <TouchableOpacity
            onPress={async () => {
              try {
                await chatApi.cancelOutgoingRequest(convInfo.id);
                onBack();
              } catch (err: any) {
                setErrorBanner(err?.response?.data?.message || 'Could not cancel request');
              }
            }}
            style={{
              backgroundColor: isDark ? 'rgba(239, 68, 68, 0.2)' : '#FEE2E2',
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 8,
            }}
          >
            <Text style={{ color: isDark ? '#FCA5A5' : '#991B1B', fontSize: 11.5, fontWeight: '700' }}>Cancel Request</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Messages Thread */}
      <View style={{ flex: 1, position: 'relative' }}>
      <FlatList
        ref={flatListRef}
        data={invertedMessages}
        inverted
        keyExtractor={(item) => item.id || item.clientMessageId}
        style={styles.messagesList}
        contentContainerStyle={{ paddingTop: 14, paddingBottom: 8 }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={100}
        onScroll={(e) => {
          const { contentOffset } = e.nativeEvent;
          const near = contentOffset.y < 120;
          isNearBottomRef.current = near;
          setShowScrollToBottom(!near && messages.length > 6);
        }}
        ListFooterComponent={
          hasMore ? (
            <TouchableOpacity onPress={loadOlder} style={styles.loadOlderBtn} disabled={loadingOlder}>
              {loadingOlder ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Text style={{ color: colors.primary, fontSize: 12.5, fontWeight: '700' }}>
                  Load older messages
                </Text>
              )}
            </TouchableOpacity>
          ) : null
        }
        renderItem={({ item }) => {
          const isSelf = item.senderId === user?.id;
          const isDeleted = Boolean(item.deletedAt) || item.messageType === 'deleted';
          const isRead = Array.isArray(item.readBy) && item.readBy.length > 0;
          const isDelivered = Array.isArray(item.deliveredTo) && item.deliveredTo.length > 0;

          return (
            <TouchableOpacity
              onLongPress={() => !isDeleted && setActionMsg(item)}
              onPress={() => {
                if (!isDeleted) setActionMsg(item);
              }}
              activeOpacity={0.9}
              style={[
                styles.messageBubbleWrapper,
                isSelf ? styles.selfWrapper : styles.otherWrapper,
              ]}
            >
              {isGroup && !isSelf && (item.sender?.fullName || item.sender?.username) ? (
                <Text style={[styles.senderHandleLabel, { color: colors.textMuted }]}>
                  {item.sender.fullName || 'Member'}
                </Text>
              ) : null}

              <View
                style={[
                  styles.messageBubble,
                  {
                    backgroundColor: isDeleted
                      ? isDark
                        ? '#1C1926'
                        : '#E2E8F0'
                      : isSelf
                        ? colors.primary
                        : colors.surface,
                    borderBottomRightRadius: isSelf ? 4 : 16,
                    borderBottomLeftRadius: isSelf ? 16 : 4,
                  },
                ]}
              >
                {/* Reply Quote */}
                {!isDeleted && item.replyToMessage ? (
                  <View style={styles.replyQuote}>
                    <Text style={styles.replyQuoteAuthor} numberOfLines={1}>
                      {item.replyToMessage.sender?.fullName || 'User'}
                    </Text>
                    <Text style={styles.replyQuoteText} numberOfLines={1}>
                      {item.replyToMessage.text || 'Media attachment'}
                    </Text>
                  </View>
                ) : null}

                {/* Media or Shared Reel */}
                {!isDeleted && (
                  <ChatMediaAttachment
                    message={item}
                    isSelf={isSelf}
                    onOpenReel={onOpenReel}
                    canDelete={isSelf || isGroupAdmin}
                    onDelete={() => handleDeleteMsg(item)}
                  />
                )}

                {/* Text Content */}
                {item.text ? (
                  <Text
                    style={[
                      styles.messageText,
                      {
                        color: isDeleted ? colors.textMuted : isSelf ? '#FFFFFF' : colors.text,
                        fontStyle: isDeleted ? 'italic' : 'normal',
                      },
                    ]}
                  >
                    {item.text}
                  </Text>
                ) : null}
              </View>

              {/* Timestamp + Edited + Receipt Status */}
              <View style={styles.metaRow}>
                {item.editedAt && !isDeleted ? (
                  <Text style={[styles.timestampText, { color: colors.textMuted }]}>edited • </Text>
                ) : null}
                <Text style={[styles.timestampText, { color: colors.textMuted }]}>
                  {formatTime(item.createdAt)}
                </Text>
                {isSelf && !isDeleted ? (
                  <View style={{ marginLeft: 4 }}>
                    {item.pending ? (
                      <Clock size={11} color={colors.textMuted} />
                    ) : isRead ? (
                      <CheckCheck size={13} color="#00F2FE" />
                    ) : isDelivered ? (
                      <CheckCheck size={13} color={colors.textMuted} />
                    ) : (
                      <Check size={12} color={colors.textMuted} />
                    )}
                  </View>
                ) : null}
                {!isDeleted && item.messageType !== 'text' ? (
                  <TouchableOpacity
                    onPress={() => setActionMsg(item)}
                    style={{ marginLeft: 6, paddingHorizontal: 4, paddingVertical: 1 }}
                  >
                    <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '800' }}>⋯</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </TouchableOpacity>
          );
        }}
      />
      {showScrollToBottom && (
        <TouchableOpacity
          onPress={() => {
            isNearBottomRef.current = true;
            setShowScrollToBottom(false);
            scrollToBottom(true);
          }}
          activeOpacity={0.85}
          style={[
            styles.scrollDownBtn,
            {
              backgroundColor: isDark ? '#1E1B2E' : '#FFFFFF',
              borderColor: colors.cardBorder,
            },
          ]}
        >
          <ChevronDown size={20} color={colors.text} />
        </TouchableOpacity>
      )}
      </View>

      {/* Reply / Edit / Attachment Preview Bars */}
      {replyTo || editingMsg ? (
        <View style={[styles.contextBar, { backgroundColor: colors.surface, borderTopColor: colors.cardBorder }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.primary, fontSize: 11.5, fontWeight: '700' }}>
              {editingMsg
                ? 'Editing message'
                : `Replying to ${replyTo?.sender?.fullName || 'User'}`}
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 12 }} numberOfLines={1}>
              {(editingMsg || replyTo)?.text || 'Media attachment'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              setReplyTo(null);
              setEditingMsg(null);
              if (editingMsg) setInputText('');
            }}
          >
            <X size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      ) : null}

      {pendingMedia ? (
        <View style={[styles.contextBar, { backgroundColor: colors.surface, borderTopColor: colors.cardBorder }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#00F2FE', fontSize: 11.5, fontWeight: '700' }}>
              Ready to upload ({pendingMedia.mediaType})
            </Text>
            <Text style={{ color: colors.text, fontSize: 12 }} numberOfLines={1}>
              {pendingMedia.name}
            </Text>
          </View>
          <TouchableOpacity onPress={() => setPendingMedia(null)}>
            <X size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Input Composer Bar */}
      <View
        style={[
          styles.inputContainer,
          { backgroundColor: colors.tabBar, borderTopColor: colors.tabBarBorder },
        ]}
      >
        <TouchableOpacity style={styles.mediaButton} onPress={handlePickMedia}>
          <ImageIcon size={20} color={colors.textSecondary} />
        </TouchableOpacity>

        {Platform.OS === 'web' && (
          <TouchableOpacity style={styles.mediaButton} onPress={handlePickDocumentWeb}>
            <Paperclip size={19} color={colors.textSecondary} />
          </TouchableOpacity>
        )}

        <TouchableOpacity style={styles.mediaButton} onPress={toggleVoiceRecording}>
          {isRecording ? (
            <Square size={18} color="#EF4444" />
          ) : (
            <Mic size={19} color={colors.textSecondary} />
          )}
        </TouchableOpacity>

        <TextInput
          style={[
            styles.input,
            { color: colors.text, backgroundColor: colors.inputBg, borderColor: colors.inputBorder },
          ]}
          placeholder={isRecording ? 'Recording voice... tap ■ to attach' : 'Type a message...'}
          placeholderTextColor={colors.textMuted}
          value={inputText}
          onChangeText={handleTypingChange}
          onSubmitEditing={handleSend}
        />

        <TouchableOpacity
          style={[styles.sendButton, { backgroundColor: colors.primary }]}
          onPress={handleSend}
          disabled={sending}
        >
          {sending ? <ActivityIndicator size="small" color="#FFF" /> : <Send size={16} color="#FFFFFF" />}
        </TouchableOpacity>
      </View>

      {/* Message Action Modal (Reply / Copy / Edit / Delete) */}
      <MobileModal
        visible={Boolean(actionMsg)}
        transparent
        animationType="fade"
        onRequestClose={() => setActionMsg(null)}
      >
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setActionMsg(null)}>
          <View style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => {
                setReplyTo(actionMsg);
                setEditingMsg(null);
                setActionMsg(null);
              }}
            >
              <Reply size={18} color={colors.text} />
              <Text style={[styles.actionText, { color: colors.text }]}>Reply</Text>
            </TouchableOpacity>

            {actionMsg?.text ? (
              <TouchableOpacity style={styles.actionRow} onPress={() => handleCopyText(actionMsg)}>
                <Copy size={18} color={colors.text} />
                <Text style={[styles.actionText, { color: colors.text }]}>Copy Text</Text>
              </TouchableOpacity>
            ) : null}

            {actionMsg?.senderId === user?.id && actionMsg?.messageType === 'text' ? (
              <TouchableOpacity
                style={styles.actionRow}
                onPress={() => {
                  setEditingMsg(actionMsg);
                  setReplyTo(null);
                  setInputText(actionMsg.text || '');
                  setActionMsg(null);
                }}
              >
                <Edit2 size={18} color={colors.text} />
                <Text style={[styles.actionText, { color: colors.text }]}>Edit Message</Text>
              </TouchableOpacity>
            ) : null}

            {(actionMsg?.senderId === user?.id || isGroupAdmin) && (
              <TouchableOpacity
                style={styles.actionRow}
                onPress={() => {
                  const target = actionMsg;
                  setActionMsg(null);
                  setConfirmDeleteMsg(target);
                }}
              >
                <Trash2 size={18} color="#EF4444" />
                <Text style={[styles.actionText, { color: '#EF4444' }]}>Delete Message</Text>
              </TouchableOpacity>
            )}
          </View>
        </TouchableOpacity>
      </MobileModal>

      {/* Conversation / Group Settings Modal */}
      <MobileModal visible={showInfoModal} transparent animationType="slide" onRequestClose={() => setShowInfoModal(false)}>
        <View style={styles.infoBackdrop}>
          <View style={[styles.infoSheet, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.infoHeader}>
              <Text style={[styles.infoTitle, { color: colors.text }]}>
                {isGroup ? 'Group Settings' : 'Chat Options'}
              </Text>
              <TouchableOpacity onPress={() => setShowInfoModal(false)}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {infoStatusMsg ? <Text style={styles.infoMsg}>{infoStatusMsg}</Text> : null}

            <TouchableOpacity style={styles.infoRow} onPress={handleToggleMute}>
              {convInfo?.isMuted ? (
                <Bell size={18} color={colors.primary} />
              ) : (
                <BellOff size={18} color={colors.text} />
              )}
              <Text style={[styles.infoRowText, { color: colors.text }]}>
                {convInfo?.isMuted ? 'Unmute Notifications' : 'Mute Notifications'}
              </Text>
            </TouchableOpacity>

            {!isGroup && convInfo?.otherUser ? (
              <>
                <TouchableOpacity style={styles.infoRow} onPress={handleBlockOther}>
                  <Ban size={18} color="#EF4444" />
                  <Text style={[styles.infoRowText, { color: '#EF4444' }]}>
                    Block {convInfo.otherUser.fullName || convInfo.name || 'User'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.infoRow}
                  onPress={() => {
                    setShowInfoModal(false);
                    setConfirmDeleteChat(true);
                  }}
                >
                  <Trash2 size={18} color="#EF4444" />
                  <Text style={[styles.infoRowText, { color: '#EF4444' }]}>Delete Chat</Text>
                </TouchableOpacity>
              </>
            ) : null}

            {isGroup ? (
              <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
                {isGroupAdmin && (
                  <>
                    <Text style={[styles.subTitle, { color: colors.textSecondary }]}>Rename Group</Text>
                    <View style={styles.inlineRow}>
                      <TextInput
                        style={[styles.inlineInput, { color: colors.text, backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}
                        value={editGroupName}
                        onChangeText={setEditGroupName}
                      />
                      <TouchableOpacity
                        style={[styles.smallBtn, { backgroundColor: colors.primary }]}
                        onPress={handleRenameGroup}
                      >
                        <Text style={styles.smallBtnText}>Save</Text>
                      </TouchableOpacity>
                    </View>

                    <Text style={[styles.subTitle, { color: colors.textSecondary }]}>Add Member</Text>
                    <View style={styles.inlineRow}>
                      <TextInput
                        style={[styles.inlineInput, { color: colors.text, backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}
                        placeholder="Enter user ID or name"
                        placeholderTextColor={colors.textMuted}
                        value={newMemberHandle}
                        onChangeText={setNewMemberHandle}
                        autoCapitalize="none"
                      />
                      <TouchableOpacity
                        style={[styles.smallBtn, { backgroundColor: colors.primary }]}
                        onPress={handleAddGroupMember}
                      >
                        <UserPlus size={15} color="#FFF" />
                      </TouchableOpacity>
                    </View>
                  </>
                )}

                <Text style={[styles.subTitle, { color: colors.textSecondary }]}>
                  Members ({convInfo?.members?.length || 0})
                </Text>
                {(convInfo?.members || []).map((m: any) => (
                  <View key={m.id} style={styles.memberRow}>
                    <Image
                      source={{
                        uri:
                          m.avatarUrl ||
                          'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
                      }}
                      style={styles.memberAvatar}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.memberName, { color: colors.text }]}>{m.fullName}</Text>
                      <Text style={{ color: colors.textSecondary, fontSize: 11.5 }}>
                        {m.role}
                      </Text>
                    </View>
                    {isGroupAdmin && m.id !== user?.id && (
                      <TouchableOpacity onPress={() => handleRemoveMember(m.id)}>
                        <Text style={{ color: '#EF4444', fontSize: 12, fontWeight: '700' }}>Remove</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ))}

                <TouchableOpacity style={styles.leaveBtn} onPress={handleLeaveGroup}>
                  <LogOut size={16} color="#EF4444" style={{ marginRight: 6 }} />
                  <Text style={{ color: '#EF4444', fontWeight: '700' }}>Leave Group</Text>
                </TouchableOpacity>
              </ScrollView>
            ) : null}
          </View>
        </View>
      </MobileModal>
      {/* Confirm Delete Message Modal */}
      <MobileModal
        visible={Boolean(confirmDeleteMsg)}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmDeleteMsg(null)}
      >
        <View style={styles.infoBackdrop}>
          <View style={[styles.infoSheet, { backgroundColor: colors.card, borderColor: colors.cardBorder, maxWidth: 360, alignSelf: 'center', width: '90%' }]}>
            <Text style={[styles.infoTitle, { color: colors.text, marginBottom: 8 }]}>Delete Message?</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13.5, marginBottom: 18 }}>
              This message will be permanently deleted for everyone in this chat.
            </Text>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setConfirmDeleteMsg(null)}
                style={{ paddingHorizontal: 16, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: colors.cardBorder }}
              >
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => confirmDeleteMsg && handleDeleteMsg(confirmDeleteMsg)}
                style={{ paddingHorizontal: 16, paddingVertical: 9, borderRadius: 10, backgroundColor: '#EF4444' }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </MobileModal>

      {/* Confirm Delete Chat Modal */}
      <MobileModal
        visible={confirmDeleteChat}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmDeleteChat(false)}
      >
        <View style={styles.infoBackdrop}>
          <View style={[styles.infoSheet, { backgroundColor: colors.card, borderColor: colors.cardBorder, maxWidth: 360, alignSelf: 'center', width: '90%' }]}>
            <Text style={[styles.infoTitle, { color: colors.text, marginBottom: 8 }]}>Delete Chat?</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13.5, marginBottom: 18 }}>
              Are you sure you want to delete your conversation with{' '}
              {convInfo?.otherUser?.fullName || convInfo?.name || 'this user'}?
            </Text>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setConfirmDeleteChat(false)}
                style={{ paddingHorizontal: 16, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: colors.cardBorder }}
              >
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmDeleteChat}
                disabled={deletingChat}
                style={{ paddingHorizontal: 16, paddingVertical: 9, borderRadius: 10, backgroundColor: '#EF4444', opacity: deletingChat ? 0.6 : 1 }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>
                  {deletingChat ? 'Deleting...' : 'Delete Chat'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </MobileModal>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: 1,
  },
  backButton: { padding: 6, marginRight: 4 },
  headerProfileTouch: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  headerAvatar: { width: 38, height: 38, borderRadius: 19, marginRight: 10 },
  headerTitleContainer: { flex: 1 },
  headerName: { fontSize: 15, fontWeight: '700' },
  onlineStatus: { fontSize: 11.5, fontWeight: '600' },
  errorBanner: { backgroundColor: 'rgba(239,68,68,0.16)', padding: 8 },
  errorBannerText: { color: '#FCA5A5', fontSize: 12, textAlign: 'center', fontWeight: '600' },
  messagesList: { flex: 1, paddingHorizontal: 14, paddingTop: 10 },
  loadOlderBtn: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 14, marginBottom: 8 },
  messageBubbleWrapper: { marginBottom: 10, maxWidth: '78%' },
  selfWrapper: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  otherWrapper: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  senderHandleLabel: { fontSize: 10.5, fontWeight: '700', marginBottom: 2, marginLeft: 4 },
  messageBubble: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 16 },
  replyQuote: {
    borderLeftWidth: 3,
    borderLeftColor: '#00F2FE',
    paddingLeft: 8,
    marginBottom: 6,
    backgroundColor: 'rgba(0,0,0,0.18)',
    borderRadius: 6,
    paddingVertical: 4,
    paddingRight: 8,
  },
  replyQuoteAuthor: { color: '#00F2FE', fontSize: 10.5, fontWeight: '700' },
  replyQuoteText: { color: '#E2E8F0', fontSize: 11.5 },
  messageText: { fontSize: 14, lineHeight: 19 },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 3, paddingHorizontal: 4 },
  timestampText: { fontSize: 10 },
  contextBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  mediaButton: { padding: 5 },
  input: {
    flex: 1,
    minWidth: 0,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
    marginHorizontal: 4,
  },
  sendButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 4, 11, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  actionCard: { width: '100%', maxWidth: 280, borderRadius: 16, borderWidth: 1, padding: 8 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  actionText: { fontSize: 14, fontWeight: '600' },
  infoBackdrop: { flex: 1, backgroundColor: 'rgba(6,4,11,0.8)', justifyContent: 'flex-end' },
  infoSheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, padding: 18, maxHeight: '82%' },
  infoHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  infoTitle: { fontSize: 17, fontWeight: '800' },
  infoMsg: { color: '#10B981', fontSize: 12, fontWeight: '600', marginBottom: 8 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  infoRowText: { fontSize: 14, fontWeight: '600' },
  subTitle: { fontSize: 11.5, fontWeight: '700', textTransform: 'uppercase', marginTop: 12, marginBottom: 6 },
  inlineRow: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  inlineInput: { flex: 1, height: 40, borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, fontSize: 13 },
  smallBtn: { height: 40, paddingHorizontal: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  smallBtnText: { color: '#FFF', fontWeight: '700', fontSize: 13 },
  memberRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  memberAvatar: { width: 36, height: 36, borderRadius: 18, marginRight: 10 },
  memberName: { fontSize: 13.5, fontWeight: '700' },
  leaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  scrollDownBtn: {
    position: 'absolute',
    right: 14,
    bottom: 12,
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
    zIndex: 20,
  },
});
