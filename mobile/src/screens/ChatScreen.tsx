import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Animated,
  PanResponder,
  Platform,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ScrollView,
  TextInput,
  Switch,
  ActivityIndicator,
} from 'react-native';
import { MobileModal } from '../components/MobileModal';
import {
  Search,
  Edit3,
  Globe,
  ArrowLeft,
  Users,
  UserPlus,
  Check,
  X,
  BellOff,
  MapPin,
  Trash2,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import api, { getSyncSocket } from '../services/api';
import { chatApi, ChatUserSummary } from '../services/chatApi';
import { loadCachedConversations, saveCachedConversations } from '../services/chatStorage';

interface ChatScreenProps {
  onBack?: () => void;
  onOpenConversation: (conversation: any) => void;
  onOpenMap?: () => void;
  onOpenProfile?: (userId: string) => void;
  lastMessageEvent?: { conversationId: string; text: string; timestamp: number } | null;
}

const formatRelativeTime = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return 'Now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

const SwipeableChatRow: React.FC<{
  onDeleteRequest: () => void;
  children: React.ReactNode;
}> = ({ onDeleteRequest, children }) => {
  const translateX = useRef(new Animated.Value(0)).current;
  const offset = useRef(0);

  const reset = () => {
    offset.current = 0;
    Animated.spring(translateX, { toValue: 0, useNativeDriver: true, bounciness: 5 }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderMove: (_evt, gesture) => {
        const next = Math.min(0, Math.max(-100, offset.current + gesture.dx));
        translateX.setValue(next);
      },
      onPanResponderRelease: (_evt, gesture) => {
        const finalX = Math.min(0, Math.max(-100, offset.current + gesture.dx));
        if (finalX < -42) {
          offset.current = -84;
          Animated.spring(translateX, { toValue: -84, useNativeDriver: true, bounciness: 4 }).start();
        } else {
          reset();
        }
      },
      onPanResponderTerminate: reset,
    })
  ).current;

  return (
    <View style={{ position: 'relative', overflow: 'hidden' }}>
      <View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          right: 0,
          width: 86,
          backgroundColor: '#EF4444',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <TouchableOpacity
          onPress={() => {
            reset();
            onDeleteRequest();
          }}
          style={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', gap: 2 }}
          activeOpacity={0.8}
        >
          <Trash2 size={17} color="#FFFFFF" />
          <Text style={{ color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' }}>Delete</Text>
        </TouchableOpacity>
      </View>
      <Animated.View style={{ transform: [{ translateX }] }} {...panResponder.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
};

export const ChatScreen: React.FC<ChatScreenProps> = ({
  onBack,
  onOpenConversation,
  onOpenMap,
  onOpenProfile,
  lastMessageEvent,
}) => {
  const { colors, isDark } = useTheme();
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState<'all' | 'direct' | 'groups' | 'requests'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [conversations, setConversations] = useState<any[]>(() => loadCachedConversations(user?.id));
  const [loading, setLoading] = useState(false);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());

  // "Your Note" composer
  const [myNote, setMyNote] = useState<string>('Share a note...');
  const [locationLive, setLocationLive] = useState<boolean>(user?.profile?.locationVisibility ?? false);
  const [showNoteModal, setShowNoteModal] = useState<boolean>(false);
  const [noteInput, setNoteInput] = useState<string>('');

  // Compose New Chat / New Group Modal
  const [showComposeModal, setShowComposeModal] = useState(false);
  const [composeMode, setComposeMode] = useState<'direct' | 'group'>('direct');
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ChatUserSummary[]>([]);
  const [nearbyPeople, setNearbyPeople] = useState<any[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedGroupMembers, setSelectedGroupMembers] = useState<ChatUserSummary[]>([]);
  const [composeError, setComposeError] = useState('');
  const [creatingConv, setCreatingConv] = useState(false);
  const [deleteTargetConv, setDeleteTargetConv] = useState<any | null>(null);
  const [deletingConv, setDeletingConv] = useState(false);

  const handleConfirmDeleteConversation = async () => {
    if (!deleteTargetConv || deletingConv) return;
    setDeletingConv(true);
    try {
      await chatApi.deleteConversation(deleteTargetConv.id);
      setConversations((prev) => prev.filter((c) => c.id !== deleteTargetConv.id));
      saveCachedConversations(
        user?.id,
        conversations.filter((c) => c.id !== deleteTargetConv.id)
      );
    } catch {} finally {
      setDeletingConv(false);
      setDeleteTargetConv(null);
    }
  };

  const loadConversations = useCallback(async () => {
    if (!user?.id) return;
    setLoading((prev) => (conversations.length === 0 ? true : prev));
    try {
      const list = await chatApi.getConversations(activeTab, searchQuery);
      setConversations(list);
      if (activeTab === 'all' && !searchQuery.trim()) {
        saveCachedConversations(user.id, list);
      }
    } catch {
      // Keep cached conversations if offline
    } finally {
      setLoading(false);
    }
  }, [user?.id, activeTab, searchQuery]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations, lastMessageEvent]);

  // Real-time socket updates for conversation list & online presence
  useEffect(() => {
    if (!user?.id) return;
    let socket: any;
    try {
      socket = getSyncSocket();
      socket.emit('user_connected', user.id);

      const onOnlineList = (ids: string[]) => {
        if (Array.isArray(ids)) setOnlineIds(new Set(ids));
      };
      const onConvUpdated = () => {
        void loadConversations();
      };
      const onPresence = ({ userId: uid, isOnline }: { userId: string; isOnline: boolean }) => {
        setOnlineIds((prev) => {
          const next = new Set(prev);
          if (isOnline) next.add(uid);
          else next.delete(uid);
          return next;
        });
      };

      socket.on('online_users_list', onOnlineList);
      socket.on('conversation:updated', onConvUpdated);
      socket.on('presence:update', onPresence);

      return () => {
        socket.off('online_users_list', onOnlineList);
        socket.off('conversation:updated', onConvUpdated);
        socket.off('presence:update', onPresence);
      };
    } catch {}
  }, [user?.id, loadConversations]);

  // Search users inside New Chat / Group Modal
  useEffect(() => {
    if (!showComposeModal) return;
    setSearchingUsers(true);
    const t = setTimeout(() => {
      chatApi
        .searchUsers(userSearchQuery)
        .then(setSearchResults)
        .catch(() => setSearchResults([]))
        .finally(() => setSearchingUsers(false));
    }, 250);
    return () => clearTimeout(t);
  }, [showComposeModal, userSearchQuery]);

  // Also fetch nearby people for quick chat shortcut in Compose modal
  useEffect(() => {
    if (!showComposeModal) return;
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          api
            .post('/maps/nearby', {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              radiusMeters: 2000,
            })
            .then((r) => {
              if (r.data?.nearbyUsers) setNearbyPeople(r.data.nearbyUsers);
            })
            .catch(() => {});
        },
        () => {},
        { timeout: 3000 }
      );
    }
  }, [showComposeModal]);

  const handleSaveNote = async () => {
    const trimmed = noteInput.trim() || 'Share a note...';
    setMyNote(trimmed);
    setShowNoteModal(false);
    try {
      await api.put('/users/note', { note: trimmed, locationLive });
    } catch {}
  };

  const handleStartDirectChat = async (targetId: string) => {
    setComposeError('');
    setCreatingConv(true);
    try {
      const conv = await chatApi.openDirect(targetId);
      setShowComposeModal(false);
      setUserSearchQuery('');
      if (conv) onOpenConversation(conv);
    } catch (err: any) {
      setComposeError(err?.response?.data?.message || 'Unable to start conversation');
    } finally {
      setCreatingConv(false);
    }
  };

  const handleCreateGroup = async () => {
    setComposeError('');
    if (!groupName.trim()) {
      setComposeError('Please enter a group name');
      return;
    }
    if (selectedGroupMembers.length === 0) {
      setComposeError('Select at least 1 member');
      return;
    }
    setCreatingConv(true);
    try {
      const conv = await chatApi.createGroup(
        groupName.trim(),
        selectedGroupMembers.map((m) => m.id)
      );
      setShowComposeModal(false);
      setGroupName('');
      setSelectedGroupMembers([]);
      if (conv) onOpenConversation(conv);
    } catch (err: any) {
      setComposeError(err?.response?.data?.message || 'Failed to create group');
    } finally {
      setCreatingConv(false);
    }
  };

  const handleRespondRequest = async (requestId: string, action: 'accept' | 'decline') => {
    try {
      await chatApi.respondRequest(requestId, action);
      void loadConversations();
    } catch {}
  };

  const requestCount = conversations.filter((c) => c.isRequest).length;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* 1. Header */}
      <View
        style={[
          styles.header,
          { borderBottomColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)' },
        ]}
      >
        <View style={styles.headerLeft}>
          {onBack ? (
            <TouchableOpacity onPress={onBack} style={styles.headerBtn}>
              <ArrowLeft size={22} color={colors.text} />
            </TouchableOpacity>
          ) : null}
          <Text style={[styles.headerUsername, { color: colors.text }]} numberOfLines={1}>
            {user?.fullName || 'Chats'}
          </Text>
        </View>

        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.headerBtn}
            onPress={() => {
              setComposeMode('group');
              setComposeError('');
              setShowComposeModal(true);
            }}
          >
            <Users size={20} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerBtn}
            onPress={() => {
              setComposeMode('direct');
              setComposeError('');
              setShowComposeModal(true);
            }}
          >
            <Edit3 size={20} color={colors.primary} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* 2. Search Bar */}
        <View style={styles.searchRow}>
          <View
            style={[
              styles.searchBar,
              {
                backgroundColor: isDark ? '#1C1C26' : '#F1F5F9',
                borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)',
              },
            ]}
          >
            <Search size={17} color={colors.textSecondary} style={{ marginRight: 8 }} />
            <TextInput
              style={[styles.searchInput, { color: colors.text }]}
              placeholder="Search chats..."
              placeholderTextColor={colors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCapitalize="none"
            />
          </View>
        </View>

        {/* 3. Notes & Nearby Radar Shortcut */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.notesContainer}
        >
          <TouchableOpacity
            style={styles.noteItem}
            onPress={() => {
              setNoteInput(myNote === 'Share a note...' ? '' : myNote);
              setShowNoteModal(true);
            }}
            activeOpacity={0.8}
          >
            <View
              style={[
                styles.thoughtBubble,
                {
                  backgroundColor: isDark ? '#2D2D3D' : '#F1F5F9',
                  borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)',
                },
              ]}
            >
              <Text style={[styles.thoughtBubbleText, { color: colors.text }]} numberOfLines={2}>
                {myNote}
              </Text>
            </View>
            <Image
              source={{
                uri:
                  user?.profile?.avatarUrl ||
                  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
              }}
              style={styles.noteAvatar}
            />
            <Text style={[styles.noteName, { color: colors.text }]}>Your note</Text>
            <Text style={[styles.locationOffText, { color: locationLive ? '#10B981' : colors.textMuted }]}>
              {locationLive ? '● Live' : 'Location off'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.noteItem} onPress={onOpenMap} activeOpacity={0.8}>
            <View
              style={[
                styles.thoughtBubble,
                {
                  backgroundColor: isDark ? '#2D2D3D' : '#F1F5F9',
                  borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)',
                },
              ]}
            >
              <Text style={[styles.thoughtBubbleText, { color: colors.text }]}>Nearby Radar</Text>
            </View>
            <View style={[styles.mapGlobeWrapper, { backgroundColor: '#38BDF8' }]}>
              <Globe size={28} color="#FFFFFF" strokeWidth={1.8} />
            </View>
            <Text style={[styles.noteName, { color: colors.text }]}>Nearby Map</Text>
            <Text style={[styles.locationOffText, { color: '#38BDF8' }]}>Find close</Text>
          </TouchableOpacity>
        </ScrollView>

        {/* 4. Filter Tabs */}
        <View style={styles.filterTabsRow}>
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'direct', label: 'Direct' },
              { id: 'groups', label: 'Groups' },
              { id: 'requests', label: requestCount > 0 ? `Requests (${requestCount})` : 'Requests' },
            ] as const
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[
                  styles.tabPill,
                  isActive && { backgroundColor: isDark ? '#282836' : '#E0E7FF' },
                ]}
                onPress={() => setActiveTab(tab.id)}
              >
                <Text
                  style={[
                    styles.tabPillText,
                    { color: isActive ? (isDark ? '#FFFFFF' : '#4F46E5') : colors.textSecondary },
                  ]}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* 5. Conversations List */}
        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 32 }} />
        ) : conversations.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No conversations yet</Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
              Search people or tap Nearby Map to message people around you.
            </Text>
            <TouchableOpacity
              onPress={() => {
                setComposeMode('direct');
                setShowComposeModal(true);
              }}
              style={[styles.emptyBtn, { backgroundColor: colors.primary }]}
            >
              <UserPlus size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.emptyBtnText}>Start a Chat</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.chatListContainer}>
            {conversations.map((item) => {
              const isOnline =
                !item.isGroup &&
                (item.isOnline || (item.otherUser?.id && onlineIds.has(item.otherUser.id)));
              const lastMsgText = item.lastMessage
                ? `${item.lastMessage.isSelf ? 'You: ' : ''}${item.lastMessage.text || ''}`
                : item.isGroup
                  ? `${item.members?.length || 0} members`
                  : 'Tap to say hello';
              const timeStr = formatRelativeTime(item.lastMessage?.createdAt || item.lastMessageAt);

              return (
                <SwipeableChatRow
                  key={item.id}
                  onDeleteRequest={() => setDeleteTargetConv(item)}
                >
                <TouchableOpacity
                  style={[
                    styles.chatRow,
                    {
                      backgroundColor: colors.background,
                      borderBottomColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)',
                    },
                  ]}
                  onPress={() => onOpenConversation(item)}
                  onLongPress={() => setDeleteTargetConv(item)}
                  activeOpacity={0.75}
                >
                  <View style={styles.avatarWrap}>
                    <Image
                      source={{
                        uri:
                          item.avatarUrl ||
                          'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
                      }}
                      style={styles.chatAvatar}
                    />
                    {isOnline && <View style={styles.onlineDot} />}
                  </View>

                  <View style={styles.chatInfo}>
                    <View style={styles.chatTopRow}>
                      <Text style={[styles.chatName, { color: colors.text }]} numberOfLines={1}>
                        {item.name}
                      </Text>
                      {item.isMuted ? (
                        <BellOff size={13} color={colors.textMuted} style={{ marginLeft: 5 }} />
                      ) : null}
                    </View>

                    <Text
                      style={[
                        styles.chatLastMessage,
                        {
                          color: item.unreadCount > 0 ? colors.text : colors.textSecondary,
                          fontWeight: item.unreadCount > 0 ? '700' : '400',
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {lastMsgText}
                    </Text>

                    {item.isRequest && item.requestId ? (
                      <View style={styles.reqActionsRow}>
                        <TouchableOpacity
                          onPress={() => handleRespondRequest(item.requestId, 'accept')}
                          style={[styles.reqBtn, { backgroundColor: '#10B981' }]}
                        >
                          <Check size={12} color="#FFF" />
                          <Text style={styles.reqBtnText}>Accept</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleRespondRequest(item.requestId, 'decline')}
                          style={[styles.reqBtn, { backgroundColor: '#EF4444' }]}
                        >
                          <X size={12} color="#FFF" />
                          <Text style={styles.reqBtnText}>Decline</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.chatRight}>
                    {timeStr ? (
                      <Text style={[styles.timeText, { color: colors.textMuted }]}>{timeStr}</Text>
                    ) : null}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      {item.unreadCount > 0 ? (
                        <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
                          <Text style={styles.unreadBadgeText}>
                            {item.unreadCount > 99 ? '99+' : item.unreadCount}
                          </Text>
                        </View>
                      ) : null}
                      {Platform.OS === 'web' && (
                        <TouchableOpacity
                          onPress={(e) => {
                            e.stopPropagation?.();
                            setDeleteTargetConv(item);
                          }}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Trash2 size={14} color={colors.textMuted} />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                </TouchableOpacity>
                </SwipeableChatRow>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Delete Chat Confirmation Modal */}
      <MobileModal
        visible={Boolean(deleteTargetConv)}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteTargetConv(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Delete Chat?</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13.5, marginBottom: 16 }}>
              Delete your conversation with {deleteTargetConv?.name || 'this user'}?
            </Text>
            <View style={styles.modalBtnRow}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setDeleteTargetConv(null)}>
                <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryModalBtn, { backgroundColor: '#EF4444', opacity: deletingConv ? 0.6 : 1 }]}
                disabled={deletingConv}
                onPress={handleConfirmDeleteConversation}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
                  {deletingConv ? 'Deleting...' : 'Delete'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </MobileModal>

      {/* "Your Note" Composer Modal */}
      <MobileModal visible={showNoteModal} transparent animationType="fade" onRequestClose={() => setShowNoteModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Share a Note</Text>
            <TextInput
              style={[styles.modalInput, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.inputBorder }]}
              placeholder="What's on your mind? (max 60 chars)"
              placeholderTextColor={colors.textMuted}
              maxLength={60}
              value={noteInput}
              onChangeText={setNoteInput}
            />
            <View style={styles.switchRow}>
              <Text style={[styles.switchLabel, { color: colors.textSecondary }]}>Share Live 300m Location</Text>
              <Switch value={locationLive} onValueChange={setLocationLive} />
            </View>
            <View style={styles.modalBtnRow}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setShowNoteModal(false)}>
                <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryModalBtn, { backgroundColor: colors.primary }]}
                onPress={handleSaveNote}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Share</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </MobileModal>

      {/* New Chat / Group Creator Modal */}
      <MobileModal
        visible={showComposeModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowComposeModal(false)}
      >
        <View style={styles.composeBackdrop}>
          <View style={[styles.composeSheet, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.composeHeader}>
              <Text style={[styles.modalTitle, { color: colors.text, marginBottom: 0 }]}>
                {composeMode === 'group' ? 'New Group Chat' : 'New Message'}
              </Text>
              <TouchableOpacity onPress={() => setShowComposeModal(false)}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Switch Direct vs Group */}
            <View style={styles.modeSwitchRow}>
              <TouchableOpacity
                onPress={() => setComposeMode('direct')}
                style={[
                  styles.modeBtn,
                  composeMode === 'direct' && { backgroundColor: colors.primary },
                ]}
              >
                <Text style={[styles.modeBtnText, { color: composeMode === 'direct' ? '#FFF' : colors.textSecondary }]}>
                  Direct (@user)
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setComposeMode('group')}
                style={[
                  styles.modeBtn,
                  composeMode === 'group' && { backgroundColor: colors.primary },
                ]}
              >
                <Text style={[styles.modeBtnText, { color: composeMode === 'group' ? '#FFF' : colors.textSecondary }]}>
                  Group Chat
                </Text>
              </TouchableOpacity>
            </View>

            {composeError ? <Text style={styles.errorText}>{composeError}</Text> : null}

            {composeMode === 'group' && (
              <TextInput
                style={[styles.modalInput, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.inputBorder }]}
                placeholder="Group Name (e.g. Weekend Trip)"
                placeholderTextColor={colors.textMuted}
                value={groupName}
                onChangeText={setGroupName}
              />
            )}

            <View style={[styles.searchBar, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder, marginBottom: 10 }]}>
              <Search size={16} color={colors.textSecondary} style={{ marginRight: 8 }} />
              <TextInput
                style={[styles.searchInput, { color: colors.text }]}
                placeholder="Search people by name..."
                placeholderTextColor={colors.textMuted}
                value={userSearchQuery}
                onChangeText={setUserSearchQuery}
                autoCapitalize="none"
              />
            </View>

            {composeMode === 'group' && selectedGroupMembers.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 38, marginBottom: 8 }}>
                {selectedGroupMembers.map((m) => (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() =>
                      setSelectedGroupMembers((prev) => prev.filter((x) => x.id !== m.id))
                    }
                    style={[styles.memberChip, { backgroundColor: 'rgba(224,40,125,0.2)', borderColor: colors.primary }]}
                  >
                    <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                      {m.fullName} ✕
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            <ScrollView style={{ maxHeight: 280 }} showsVerticalScrollIndicator={false}>
              {composeMode === 'direct' && nearbyPeople.length > 0 && !userSearchQuery.trim() && (
                <>
                  <View style={styles.sectionHeaderRow}>
                    <MapPin size={13} color="#38BDF8" style={{ marginRight: 4 }} />
                    <Text style={[styles.sectionSubLabel, { color: '#38BDF8' }]}>Nearby Location Users</Text>
                  </View>
                  {nearbyPeople.map((p) => (
                    <TouchableOpacity
                      key={`near_${p.id}`}
                      style={styles.userResultRow}
                      onPress={() => handleStartDirectChat(p.id)}
                      disabled={creatingConv}
                    >
                      <Image
                        source={{
                          uri:
                            p.avatarUrl ||
                            'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
                        }}
                        style={styles.userResultAvatar}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.userResultName, { color: colors.text }]}>{p.fullName}</Text>
                        <Text style={[styles.userResultHandle, { color: colors.textSecondary }]}>
                          {p.distanceMeters}m away
                        </Text>
                      </View>
                      <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>Chat</Text>
                    </TouchableOpacity>
                  ))}
                </>
              )}

              <Text style={[styles.sectionSubLabel, { color: colors.textMuted, marginTop: 6 }]}>
                {userSearchQuery.trim() ? 'Search Results' : 'All Users'}
              </Text>

              {searchingUsers ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: 16 }} />
              ) : searchResults.length === 0 ? (
                <Text style={{ color: colors.textMuted, fontSize: 12.5, paddingVertical: 12 }}>
                  No users found matching "{userSearchQuery}".
                </Text>
              ) : (
                searchResults.map((u) => {
                  const isSelected = selectedGroupMembers.some((m) => m.id === u.id);
                  return (
                    <TouchableOpacity
                      key={u.id}
                      style={styles.userResultRow}
                      onPress={() => {
                        if (composeMode === 'direct') {
                          void handleStartDirectChat(u.id);
                        } else {
                          setSelectedGroupMembers((prev) =>
                            isSelected ? prev.filter((x) => x.id !== u.id) : [...prev, u]
                          );
                        }
                      }}
                      disabled={creatingConv}
                    >
                      <Image
                        source={{
                          uri:
                            u.avatarUrl ||
                            'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
                        }}
                        style={styles.userResultAvatar}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.userResultName, { color: colors.text }]}>{u.fullName}</Text>
                      </View>
                      {composeMode === 'group' ? (
                        <View
                          style={[
                            styles.checkCircle,
                            {
                              borderColor: isSelected ? colors.primary : colors.textMuted,
                              backgroundColor: isSelected ? colors.primary : 'transparent',
                            },
                          ]}
                        >
                          {isSelected && <Check size={12} color="#FFF" />}
                        </View>
                      ) : (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          {onOpenProfile && (
                            <TouchableOpacity
                              onPress={() => {
                                setShowComposeModal(false);
                                onOpenProfile(u.id);
                              }}
                              style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.08)' }}
                            >
                              <Text style={{ color: colors.textSecondary, fontSize: 11.5, fontWeight: '700' }}>Profile</Text>
                            </TouchableOpacity>
                          )}
                          <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>Chat</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>

            {composeMode === 'group' && (
              <TouchableOpacity
                style={[styles.createGroupBtn, { backgroundColor: colors.primary }]}
                onPress={handleCreateGroup}
                disabled={creatingConv}
              >
                {creatingConv ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.createGroupBtnText}>
                    Create Group ({selectedGroupMembers.length} selected)
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      </MobileModal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    borderBottomWidth: 1,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerBtn: { padding: 6 },
  headerUsername: { fontSize: 18, fontWeight: '800' },
  scrollArea: { flex: 1 },
  scrollContent: { paddingBottom: 100 },
  searchRow: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8 },
  searchBar: {
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchInput: { flex: 1, fontSize: 13.5 },
  notesContainer: { paddingHorizontal: 14, paddingVertical: 10, gap: 14 },
  noteItem: { alignItems: 'center', width: 78 },
  thoughtBubble: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 4,
    maxWidth: 78,
  },
  thoughtBubbleText: { fontSize: 10.5, fontWeight: '600', textAlign: 'center' },
  noteAvatar: { width: 52, height: 52, borderRadius: 26 },
  mapGlobeWrapper: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteName: { fontSize: 11.5, fontWeight: '600', marginTop: 4 },
  locationOffText: { fontSize: 10 },
  filterTabsRow: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    gap: 8,
    marginVertical: 6,
  },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  tabPillText: { fontSize: 12.5, fontWeight: '700' },
  chatListContainer: { paddingTop: 4 },
  chatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  avatarWrap: { position: 'relative', marginRight: 12 },
  chatAvatar: { width: 50, height: 50, borderRadius: 25 },
  onlineDot: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: '#10B981',
    borderWidth: 2,
    borderColor: '#0B0814',
  },
  chatInfo: { flex: 1 },
  chatTopRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  chatName: { fontSize: 14.5, fontWeight: '700', marginRight: 6 },
  handleInline: { fontSize: 12 },
  chatLastMessage: { fontSize: 13 },
  chatRight: { alignItems: 'flex-end', justifyContent: 'center', marginLeft: 8 },
  timeText: { fontSize: 11, marginBottom: 4 },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  reqActionsRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  reqBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  reqBtnText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  emptyState: { alignItems: 'center', paddingHorizontal: 28, paddingTop: 44 },
  emptyTitle: { fontSize: 17, fontWeight: '800', marginBottom: 6 },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19, marginBottom: 16 },
  emptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
  },
  emptyBtnText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 4, 11, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', marginBottom: 12 },
  modalInput: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
    marginBottom: 12,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  switchLabel: { fontSize: 13 },
  modalBtnRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12 },
  cancelBtn: { paddingVertical: 8, paddingHorizontal: 14 },
  primaryModalBtn: { paddingVertical: 8, paddingHorizontal: 18, borderRadius: 10 },
  composeBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 4, 11, 0.8)',
    justifyContent: 'flex-end',
  },
  composeSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    padding: 18,
    maxHeight: '86%',
  },
  composeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modeSwitchRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  modeBtnText: { fontSize: 13, fontWeight: '700' },
  errorText: { color: '#EF4444', fontSize: 12, marginBottom: 8 },
  memberChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    marginRight: 6,
  },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4, marginBottom: 4 },
  sectionSubLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginBottom: 4 },
  userResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  userResultAvatar: { width: 40, height: 40, borderRadius: 20, marginRight: 10 },
  userResultName: { fontSize: 14, fontWeight: '700' },
  userResultHandle: { fontSize: 12 },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createGroupBtn: {
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  createGroupBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
});
