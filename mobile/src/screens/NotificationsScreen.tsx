import React, { useState, useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  PanResponder,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
  Image,
} from 'react-native';
import * as Updates from 'expo-updates';
import {
  acceptFollowRequestApi,
  deleteNotification,
  fetchFollowRequests,
  fetchNotifications,
  getSyncSocket,
  markAllNotificationsRead,
  markNotificationRead,
  rejectFollowRequestApi,
} from '../services/api';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ArrowLeft,
  Bell,
  Check,
  Sparkles,
  MessageSquare,
  UserPlus,
  Heart,
  CheckCircle2,
  Trash2,
  X,
  RefreshCw,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';

interface NotificationsScreenProps {
  onBack: () => void;
  onOpenProfile?: (userId: string) => void;
  onOpenChat?: () => void;
}

const formatRelativeTime = (iso?: string) => {
  if (!iso) return 'Just now';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const SwipeableNotificationRow: React.FC<{
  onDelete: () => void;
  children: React.ReactNode;
}> = ({ onDelete, children }) => {
  const translateX = useRef(new Animated.Value(0)).current;
  const currentOffset = useRef(0);
  const [isSwipeOpen, setIsSwipeOpen] = useState(false);

  const deleteBgOpacity = translateX.interpolate({
    inputRange: [-36, -6, 0],
    outputRange: [1, 0, 0],
    extrapolate: 'clamp',
  });

  const resetRow = () => {
    currentOffset.current = 0;
    setIsSwipeOpen(false);
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
      bounciness: 6,
    }).start();
  };

  const triggerDelete = () => {
    setIsSwipeOpen(false);
    Animated.timing(translateX, {
      toValue: -360,
      duration: 180,
      useNativeDriver: true,
    }).start(() => onDelete());
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderMove: (_evt, gesture) => {
        const next = Math.min(0, Math.max(-120, currentOffset.current + gesture.dx));
        translateX.setValue(next);
      },
      onPanResponderRelease: (_evt, gesture) => {
        const finalX = Math.min(0, Math.max(-120, currentOffset.current + gesture.dx));
        if (finalX < -85) {
          triggerDelete();
        } else if (finalX < -35) {
          currentOffset.current = -84;
          setIsSwipeOpen(true);
          Animated.spring(translateX, {
            toValue: -84,
            useNativeDriver: true,
            bounciness: 4,
          }).start();
        } else {
          resetRow();
        }
      },
      onPanResponderTerminate: () => {
        resetRow();
      },
    })
  ).current;

  return (
    <View style={{ marginBottom: 8, borderRadius: 16, overflow: 'hidden', position: 'relative' }}>
      <Animated.View
        pointerEvents={isSwipeOpen ? 'auto' : 'none'}
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          right: 0,
          width: 96,
          backgroundColor: '#EF4444',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: deleteBgOpacity,
        }}
      >
        <TouchableOpacity
          onPress={triggerDelete}
          style={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', gap: 2 }}
          activeOpacity={0.8}
        >
          <Trash2 size={17} color="#FFFFFF" />
          <Text style={{ color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' }}>Delete</Text>
        </TouchableOpacity>
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX }] }} {...panResponder.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
};

export const NotificationsScreen: React.FC<NotificationsScreenProps> = ({
  onBack,
  onOpenProfile,
  onOpenChat,
}) => {
  const { colors, isDark } = useTheme();
  const [filterTab, setFilterTab] = useState<'all' | 'requests' | 'mentions'>('all');
  const [notifications, setNotifications] = useState<any[]>([]);
  const [followRequests, setFollowRequests] = useState<any[]>([]);
  const [checkingOta, setCheckingOta] = useState(false);

  const handleCheckOtaUpdate = async () => {
    if (checkingOta) return;
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.location) {
        window.location.reload();
      }
      return;
    }
    try {
      if (!Updates.isEnabled) {
        Alert.alert(
          'OTA Not Active in This Build',
          'Over-The-Air updates only run on the installed release APK.'
        );
        return;
      }
      setCheckingOta(true);
      const res = await Updates.checkForUpdateAsync();
      if (res.isAvailable) {
        await Updates.fetchUpdateAsync();
        Alert.alert(
          'App Update Ready',
          'A new Over-The-Air update has been downloaded. Reload now to apply it?',
          [
            { text: 'Later', style: 'cancel' },
            { text: 'Reload Now', onPress: () => void Updates.reloadAsync() },
          ]
        );
      } else {
        Alert.alert('App Up to Date', 'You already have the latest Over-The-Air update.');
      }
    } catch (err: any) {
      Alert.alert('Update Check Failed', err?.message || 'Could not check for updates.');
    } finally {
      setCheckingOta(false);
    }
  };

  const loadAll = () => {
    fetchNotifications()
      .then((items) => {
        if (Array.isArray(items)) setNotifications(items);
      })
      .catch(() => {});
    fetchFollowRequests(1, 20)
      .then((rq) => {
        if (Array.isArray(rq?.requests)) setFollowRequests(rq.requests);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadAll();
    let socket: any;
    try {
      socket = getSyncSocket();
      socket.on('notification:new', loadAll);
      socket.on('follow_request:new', loadAll);
      socket.on('follow_request:accepted', loadAll);
      socket.on('follow_request:rejected', loadAll);
      return () => {
        socket.off('notification:new', loadAll);
        socket.off('follow_request:new', loadAll);
        socket.off('follow_request:accepted', loadAll);
        socket.off('follow_request:rejected', loadAll);
      };
    } catch {}
  }, []);

  const handleAcceptFollowReq = async (reqId: string) => {
    try {
      await acceptFollowRequestApi(reqId);
      setFollowRequests((prev) => prev.filter((r) => r.id !== reqId));
      loadAll();
    } catch {}
  };

  const handleRejectFollowReq = async (reqId: string) => {
    try {
      await rejectFollowRequestApi(reqId);
      setFollowRequests((prev) => prev.filter((r) => r.id !== reqId));
    } catch {}
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    markAllNotificationsRead().catch(() => {});
  };

  const handleDeleteNotification = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    deleteNotification(id).catch(() => {});
  };

  const handlePressNotification = (item: any) => {
    if (!item.isRead) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n))
      );
      markNotificationRead(item.id).catch(() => {});
    }
    const isMessage = item.type === 'message';
    if (isMessage && onOpenChat) {
      onOpenChat();
    } else if (item.actor?.id && onOpenProfile) {
      onOpenProfile(item.actor.id);
    }
    // Admin announcements / warnings without an actor stay here cleanly marked as read
  };

  const filteredNotifications = notifications.filter((n) => {
    if (filterTab === 'requests') {
      return n.type === 'follow' || n.type === 'follow_request' || n.type === 'follow_accepted';
    }
    if (filterTab === 'mentions') return n.type === 'comment' || n.type === 'mention';
    return true;
  });

  return (
    <View style={[styles.container, !isDark && { backgroundColor: colors.background }]}>
      {/* 1. TOP HEADER (← Notifications) */}
      <View style={[styles.topHeader, !isDark && { borderBottomColor: colors.cardBorder }]}>
        <TouchableOpacity
          style={[styles.backButton, !isDark && { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorder }]}
          onPress={onBack}
          activeOpacity={0.7}
        >
          <ArrowLeft size={22} color={isDark ? '#FFFFFF' : colors.text} strokeWidth={2.4} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, !isDark && { color: colors.text }]}>Notifications</Text>
        {notifications.some((n) => !n.isRead) && (
          <TouchableOpacity onPress={handleMarkAllRead} style={{ marginLeft: 'auto' }}>
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>Mark all read</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* 1.5. UPDATE APP BANNER (Sri Ram Engineering OTA Pattern) */}
      <View
        style={{
          marginHorizontal: 16,
          marginTop: 10,
          marginBottom: 4,
          paddingHorizontal: 14,
          paddingVertical: 11,
          borderRadius: 14,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.card,
          borderWidth: 1,
          borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.cardBorder,
        }}
      >
        <View style={{ flex: 1, paddingRight: 10 }}>
          <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 13.5, fontWeight: '800' }}>
            Besides App Update
          </Text>
          <Text style={{ color: isDark ? '#94A3B8' : colors.textSecondary, fontSize: 11.5, marginTop: 1 }}>
            v1.1.0 • Check for latest features &amp; fixes
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => void handleCheckOtaUpdate()}
          disabled={checkingOta}
          activeOpacity={0.85}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 13,
            paddingVertical: 8,
            borderRadius: 12,
            backgroundColor: colors.primary,
          }}
        >
          {checkingOta ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <RefreshCw size={13} color="#FFFFFF" strokeWidth={2.5} />
          )}
          <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
            {checkingOta ? 'Checking...' : 'Update App'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* 2. FILTER PILLS (All • Requests • Mentions) in Besides Brand Colors */}
      <View style={styles.filterPillsRow}>
        <TouchableOpacity
          style={[
            styles.filterPill,
            !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
            filterTab === 'all' && styles.filterPillActive,
          ]}
          onPress={() => setFilterTab('all')}
          activeOpacity={0.8}
        >
          {filterTab === 'all' ? (
            <LinearGradient
              colors={[colors.gradientStart, colors.gradientEnd]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.activePillGradient}
            >
              <Text style={styles.activePillText}>All</Text>
            </LinearGradient>
          ) : (
            <Text style={[styles.inactivePillText, !isDark && { color: colors.textSecondary }]}>All</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.filterPill,
            !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
            filterTab === 'requests' && styles.filterPillActive,
          ]}
          onPress={() => setFilterTab('requests')}
          activeOpacity={0.8}
        >
          {filterTab === 'requests' ? (
            <LinearGradient
              colors={[colors.gradientStart, colors.gradientEnd]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.activePillGradient}
            >
              <Text style={styles.activePillText}>Audience Requests</Text>
            </LinearGradient>
          ) : (
            <Text style={[styles.inactivePillText, !isDark && { color: colors.textSecondary }]}>Audience Requests</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.filterPill,
            !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
            filterTab === 'mentions' && styles.filterPillActive,
          ]}
          onPress={() => setFilterTab('mentions')}
          activeOpacity={0.8}
        >
          {filterTab === 'mentions' ? (
            <LinearGradient
              colors={[colors.gradientStart, colors.gradientEnd]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.activePillGradient}
            >
              <Text style={styles.activePillText}>Mentions</Text>
            </LinearGradient>
          ) : (
            <Text style={[styles.inactivePillText, !isDark && { color: colors.textSecondary }]}>Mentions</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* 3. LIVE FOLLOW REQUESTS + NOTIFICATIONS OR EMPTY STATE */}
      {followRequests.length > 0 || filteredNotifications.length > 0 ? (
        <ScrollView style={{ flex: 1, paddingHorizontal: 16 }}>
          {(filterTab === 'all' || filterTab === 'requests') &&
            followRequests.map((rq) => (
              <View
                key={`freq_${rq.id}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingVertical: 11,
                  borderBottomWidth: 1,
                  borderBottomColor: isDark ? 'rgba(255,255,255,0.08)' : colors.cardBorder,
                }}
              >
                <TouchableOpacity
                  onPress={() => rq.requester?.id && onOpenProfile?.(rq.requester.id)}
                  style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 }}
                >
                  {rq.requester?.avatarUrl ? (
                    <Image
                      source={{ uri: rq.requester.avatarUrl }}
                      style={{ width: 44, height: 44, borderRadius: 22 }}
                    />
                  ) : (
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 22,
                        backgroundColor: isDark ? '#1E1836' : colors.card,
                        borderWidth: 1.5,
                        borderColor: '#E0287D',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 16, fontWeight: '800' }}>
                        {(rq.requester?.fullName || rq.requester?.username || 'U').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 13.5, fontWeight: '700' }}>
                      @{rq.requester?.username}
                    </Text>
                    <Text style={{ color: isDark ? '#CBD5E1' : colors.textSecondary, fontSize: 12 }}>
                      requested to join your audience
                    </Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleAcceptFollowReq(rq.id)}
                  style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: '#10B981', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Check size={15} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleRejectFollowReq(rq.id)}
                  style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center' }}
                >
                  <X size={15} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            ))}

          {filteredNotifications.map((item) => {
            const actorAvatar = item.actor?.profile?.avatarUrl;
            const actorName = item.actor?.username || 'besides';
            const actorInitial = (item.actor?.fullName || actorName).charAt(0).toUpperCase();
            const isLike = item.type === 'like';
            const isFollow = item.type === 'follow' || item.type === 'follow_request' || item.type === 'follow_accepted';
            const isMessage = item.type === 'message';
            const badgeColor = isLike ? '#E0287D' : isFollow ? '#00F2FE' : '#8A2BE2';
            const rawText = item.body || item.title || 'interacted with you';
            const displayAction = isMessage ? `sent you a message: ${rawText}` : rawText;

            return (
              <SwipeableNotificationRow
                key={item.id}
                onDelete={() => handleDeleteNotification(item.id)}
              >
                <TouchableOpacity
                  onPress={() => handlePressNotification(item)}
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingHorizontal: 12,
                    paddingVertical: 12,
                    borderRadius: 16,
                    backgroundColor: item.isRead
                      ? isDark
                        ? '#120D20'
                        : colors.card
                      : isDark
                      ? '#24122D'
                      : '#FCEEF5',
                    borderWidth: 1,
                    borderColor: item.isRead
                      ? isDark
                        ? 'rgba(255,255,255,0.06)'
                        : colors.cardBorder
                      : 'rgba(224, 40, 125, 0.35)',
                  }}
                >
                  <View style={{ position: 'relative' }}>
                    {actorAvatar ? (
                      <Image
                        source={{ uri: actorAvatar }}
                        style={{ width: 46, height: 46, borderRadius: 23 }}
                      />
                    ) : (
                      <View
                        style={{
                          width: 46,
                          height: 46,
                          borderRadius: 23,
                          backgroundColor: isDark ? '#1E1836' : colors.background,
                          borderWidth: 1.5,
                          borderColor: badgeColor,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 16, fontWeight: '800' }}>
                          {actorInitial}
                        </Text>
                      </View>
                    )}
                    <View
                      style={{
                        position: 'absolute',
                        right: -2,
                        bottom: -2,
                        width: 20,
                        height: 20,
                        borderRadius: 10,
                        backgroundColor: badgeColor,
                        borderWidth: 2,
                        borderColor: isDark ? '#07050E' : '#FFFFFF',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {isLike ? (
                        <Heart size={10} color="#FFFFFF" fill="#FFFFFF" />
                      ) : isFollow ? (
                        <UserPlus size={10} color="#07050E" />
                      ) : (
                        <MessageSquare size={10} color="#FFFFFF" />
                      )}
                    </View>
                  </View>

                  <View style={{ flex: 1 }}>
                    <Text style={{ color: isDark ? '#F8FAFC' : colors.text, fontSize: 13.5, lineHeight: 18 }} numberOfLines={2}>
                      <Text style={{ fontWeight: '800', color: isDark ? '#FFFFFF' : colors.text }}>@{actorName} </Text>
                      <Text style={{ color: isDark ? '#CBD5E1' : colors.textSecondary, fontWeight: '500' }}>{displayAction}</Text>
                    </Text>
                    <Text style={{ color: isDark ? '#64748B' : colors.textMuted, fontSize: 11, fontWeight: '600', marginTop: 3 }}>
                      {formatRelativeTime(item.createdAt)}
                    </Text>
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    {!item.isRead && (
                      <View
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 4,
                          backgroundColor: '#E0287D',
                        }}
                      />
                    )}
                    {Platform.OS === 'web' && (
                      <TouchableOpacity
                        onPress={(e) => {
                          e.stopPropagation?.();
                          handleDeleteNotification(item.id);
                        }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Trash2 size={15} color={isDark ? '#64748B' : colors.textMuted} />
                      </TouchableOpacity>
                    )}
                  </View>
                </TouchableOpacity>
              </SwipeableNotificationRow>
            );
          })}
        </ScrollView>
      ) : (
        <View style={styles.emptyContentContainer}>
          {/* Glow Ring Behind Icon */}
          <View style={styles.glowOuterWrapper}>
            <LinearGradient
              colors={['rgba(224, 40, 125, 0.22)', 'rgba(138, 43, 226, 0.22)']}
              style={styles.bellIconCircle}
            >
              <View style={[styles.bellIconInner, !isDark && { backgroundColor: '#FFFFFF' }]}>
                <Bell size={32} color={colors.primary} strokeWidth={2.2} />
              </View>
            </LinearGradient>
          </View>

          {/* Primary Headline */}
          <Text style={[styles.emptyHeadline, !isDark && { color: colors.text }]}>You're all caught up</Text>

          {/* Subtitle */}
          <Text style={[styles.emptySubtitle, !isDark && { color: colors.textSecondary }]}>
            Messages and Audience requests will appear here.
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#07050E',
    position: 'relative',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: Platform.OS === 'ios' ? 48 : 20,
    paddingBottom: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  filterPillsRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    gap: 8,
  },
  filterPill: {
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  filterPillActive: {
    borderColor: 'transparent',
  },
  activePillGradient: {
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  activePillText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  inactivePillText: {
    color: '#94A3B8',
    fontSize: 12.5,
    fontWeight: '600',
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  emptyContentContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    marginTop: -40,
  },
  glowOuterWrapper: {
    marginBottom: 24,
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
    elevation: 10,
  },
  bellIconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(224, 40, 125, 0.5)',
  },
  bellIconInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: 'rgba(15, 11, 30, 0.95)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(138, 43, 226, 0.4)',
  },
  emptyHeadline: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
    marginBottom: 10,
    textAlign: 'center',
  },
  emptySubtitle: {
    color: '#94A3B8',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 280,
    fontWeight: '500',
  },
});
