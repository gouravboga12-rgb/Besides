import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Ban,
  Check,
  Clock,
  Lock,
  MessageCircle,
  RefreshCw,
  Search,
  UserPlus,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import {
  acceptFollowRequestApi,
  cancelFollowRequestApi,
  fetchFollowers,
  fetchFollowing,
  fetchFollowRequests,
  followUser,
  getSyncSocket,
  rejectFollowRequestApi,
  removeFollowerApi,
  unfollowUser,
} from '../services/api';
import { chatApi } from '../services/chatApi';
import { MobileModal } from './MobileModal';

export type FollowersModalTab = 'followers' | 'following' | 'requests';

interface FollowersListModalProps {
  visible: boolean;
  targetUserId: string;
  targetUsername?: string;
  isSelf: boolean;
  initialTab: FollowersModalTab;
  onClose: () => void;
  onOpenProfile?: (userId: string) => void;
  onMessageUser?: (userId: string) => void;
  onCountsChanged?: () => void;
}

const formatReqTime = (iso?: string) => {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
};

export const FollowersListModal: React.FC<FollowersListModalProps> = ({
  visible,
  targetUserId,
  targetUsername,
  isSelf,
  initialTab,
  onClose,
  onOpenProfile,
  onMessageUser,
  onCountsChanged,
}) => {
  const { colors, isDark } = useTheme();
  const [tab, setTab] = useState<FollowersModalTab>(initialTab);
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [isPrivateLocked, setIsPrivateLocked] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmUnfollow, setConfirmUnfollow] = useState<any | null>(null);
  const [confirmRemoveFollower, setConfirmRemoveFollower] = useState<any | null>(null);

  useEffect(() => {
    if (visible) {
      setTab(initialTab);
      setSearch('');
      setConfirmUnfollow(null);
      setConfirmRemoveFollower(null);
    }
  }, [visible, initialTab]);

  const loadData = useCallback(
    async (nextPage = 1, append = false) => {
      if (!visible || !targetUserId) return;
      if (nextPage === 1) setLoading(true);
      else setLoadingMore(true);
      setErrorMsg('');

      try {
        if (tab === 'requests') {
          const data = await fetchFollowRequests(nextPage, 20);
          const list = Array.isArray(data?.requests) ? data.requests : [];
          setRequests((prev) => (append ? [...prev, ...list] : list));
          setHasMore(Boolean(data?.hasMore));
          setPage(nextPage);
          setIsPrivateLocked(false);
        } else if (tab === 'followers') {
          const data = await fetchFollowers(targetUserId, nextPage, search.trim(), 20);
          setIsPrivateLocked(Boolean(data?.isPrivateLocked));
          const list = Array.isArray(data?.followers) ? data.followers : [];
          setItems((prev) => (append ? [...prev, ...list] : list));
          setHasMore(Boolean(data?.hasMore));
          setPage(nextPage);
          if (isSelf) {
            fetchFollowRequests(1, 20)
              .then((rq) => {
                if (Array.isArray(rq?.requests)) setRequests(rq.requests);
              })
              .catch(() => {});
          }
        } else {
          const data = await fetchFollowing(targetUserId, nextPage, search.trim(), 20);
          setIsPrivateLocked(Boolean(data?.isPrivateLocked));
          const list = Array.isArray(data?.following) ? data.following : [];
          setItems((prev) => (append ? [...prev, ...list] : list));
          setHasMore(Boolean(data?.hasMore));
          setPage(nextPage);
        }
      } catch (err: any) {
        setErrorMsg(err?.response?.data?.message || 'Unable to load list right now.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [visible, targetUserId, tab, search, isSelf]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData(1, false);
    }, search ? 280 : 0);
    return () => clearTimeout(t);
  }, [loadData, search]);

  useEffect(() => {
    if (!visible) return;
    let socket: any;
    try {
      socket = getSyncSocket();
      const refresh = () => void loadData(1, false);
      socket.on('follow:new', refresh);
      socket.on('follow:removed', refresh);
      socket.on('follow_request:new', refresh);
      socket.on('follow_request:accepted', refresh);
      socket.on('follow_request:rejected', refresh);
      socket.on('relationship:updated', refresh);
      return () => {
        socket.off('follow:new', refresh);
        socket.off('follow:removed', refresh);
        socket.off('follow_request:new', refresh);
        socket.off('follow_request:accepted', refresh);
        socket.off('follow_request:rejected', refresh);
        socket.off('relationship:updated', refresh);
      };
    } catch {
      return;
    }
  }, [visible, loadData]);

  const handleFollowAction = async (row: any) => {
    if (!row?.id || row.relationshipStatus === 'SELF' || row.relationshipStatus === 'BLOCKED') return;

    if (row.relationshipStatus === 'FOLLOWING' || row.relationshipStatus === 'MUTUAL') {
      setConfirmUnfollow(row);
      return;
    }

    try {
      if (row.relationshipStatus === 'REQUESTED' && row.requestId) {
        await cancelFollowRequestApi(row.requestId);
        setItems((prev) =>
          prev.map((it) =>
            it.id === row.id ? { ...it, relationshipStatus: 'NOT_FOLLOWING', requestId: null, isFollowing: false } : it
          )
        );
      } else {
        const res = await followUser(row.id);
        setItems((prev) =>
          prev.map((it) =>
            it.id === row.id
              ? {
                  ...it,
                  relationshipStatus: res.relationshipStatus || (res.isFollowing ? 'FOLLOWING' : 'REQUESTED'),
                  requestId: res.requestId || null,
                  isFollowing: Boolean(res.isFollowing),
                }
              : it
          )
        );
      }
      onCountsChanged?.();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Action failed');
    }
  };

  const handleConfirmUnfollow = async () => {
    if (!confirmUnfollow) return;
    const target = confirmUnfollow;
    setConfirmUnfollow(null);
    try {
      await unfollowUser(target.id);
      setItems((prev) => {
        if (isSelf && tab === 'following') {
          return prev.filter((it) => it.id !== target.id);
        }
        return prev.map((it) =>
          it.id === target.id
            ? { ...it, relationshipStatus: 'NOT_FOLLOWING', isFollowing: false, requestId: null }
            : it
        );
      });
      onCountsChanged?.();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Unfollow failed');
    }
  };

  const handleConfirmRemoveFollower = async () => {
    if (!confirmRemoveFollower) return;
    const target = confirmRemoveFollower;
    setConfirmRemoveFollower(null);
    try {
      await removeFollowerApi(target.id);
      setItems((prev) => prev.filter((it) => it.id !== target.id));
      onCountsChanged?.();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Could not remove follower');
    }
  };

  const handleAcceptReq = async (reqId: string) => {
    try {
      await acceptFollowRequestApi(reqId);
      setRequests((prev) => prev.filter((r) => r.id !== reqId));
      onCountsChanged?.();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Could not accept request');
    }
  };

  const handleRejectReq = async (reqId: string) => {
    try {
      await rejectFollowRequestApi(reqId);
      setRequests((prev) => prev.filter((r) => r.id !== reqId));
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Could not reject request');
    }
  };

  const handleBlockRequester = async (reqItem: any) => {
    try {
      await chatApi.blockUser(reqItem.requester.id);
      setRequests((prev) => prev.filter((r) => r.id !== reqItem.id));
      onCountsChanged?.();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Could not block user');
    }
  };

  const renderRelButton = (row: any) => {
    const st = row.relationshipStatus;
    if (st === 'SELF' || st === 'BLOCKED') return null;
    const isActiveFollow = st === 'FOLLOWING' || st === 'MUTUAL';
    const isRequested = st === 'REQUESTED';
    const label = isActiveFollow
      ? 'Following'
      : isRequested
        ? 'Requested'
        : st === 'FOLLOWED_BY'
          ? 'Follow Back'
          : 'Follow';

    return (
      <TouchableOpacity
        onPress={() => handleFollowAction(row)}
        style={[
          styles.relBtn,
          {
            backgroundColor: isActiveFollow
              ? isDark
                ? 'rgba(255,255,255,0.12)'
                : '#F1F5F9'
              : isRequested
                ? isDark
                  ? 'rgba(245,158,11,0.16)'
                  : 'rgba(245,158,11,0.12)'
                : colors.primary,
            borderColor: isActiveFollow
              ? isDark
                ? 'rgba(255,255,255,0.16)'
                : colors.cardBorder
              : isRequested
                ? '#F59E0B'
                : 'transparent',
            borderWidth: isActiveFollow || isRequested ? 1 : 0,
          },
        ]}
      >
        <Text
          style={{
            color: isActiveFollow
              ? isDark
                ? '#FFFFFF'
                : colors.text
              : isRequested
                ? isDark
                  ? '#FDE68A'
                  : '#B45309'
                : '#FFFFFF',
            fontSize: 11.5,
            fontWeight: '700',
          }}
        >
          {label}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <MobileModal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
              @{targetUsername || 'profile'}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <TouchableOpacity onPress={() => loadData(1, false)}>
                <RefreshCw size={17} color={colors.textSecondary} />
              </TouchableOpacity>
              <TouchableOpacity onPress={onClose}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Tabs */}
          <View style={styles.tabRow}>
            {(
              [
                { id: 'followers', label: 'Audience' },
                { id: 'following', label: 'Interests' },
                ...(isSelf
                  ? [{ id: 'requests' as const, label: `Requests${requests.length > 0 ? ` (${requests.length})` : ''}` }]
                  : []),
              ] as { id: FollowersModalTab; label: string }[]
            ).map((t) => {
              const active = tab === t.id;
              return (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => setTab(t.id)}
                  style={[styles.tabBtn, active && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
                >
                  <Text
                    style={{
                      color: active ? colors.primary : colors.textSecondary,
                      fontWeight: active ? '800' : '600',
                      fontSize: 13,
                    }}
                  >
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {tab !== 'requests' && !isPrivateLocked && (
            <View style={[styles.searchBox, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
              <Search size={15} color={colors.textMuted} style={{ marginRight: 8 }} />
              <TextInput
                style={[styles.searchInput, { color: colors.text }]}
                placeholder="Search @username..."
                placeholderTextColor={colors.textMuted}
                value={search}
                onChangeText={setSearch}
                autoCapitalize="none"
              />
            </View>
          )}

          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

          {confirmUnfollow && (
            <View style={[styles.confirmBox, { backgroundColor: colors.surface, borderColor: colors.cardBorder }]}>
              <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 8 }}>
                Unfollow @{confirmUnfollow.username}?
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  onPress={() => setConfirmUnfollow(null)}
                  style={[styles.confirmBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0' }]}
                >
                  <Text style={{ color: isDark ? colors.textSecondary : colors.text, fontSize: 12, fontWeight: '700' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleConfirmUnfollow}
                  style={[styles.confirmBtn, { backgroundColor: '#EF4444' }]}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Unfollow</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {confirmRemoveFollower && (
            <View style={[styles.confirmBox, { backgroundColor: colors.surface, borderColor: colors.cardBorder }]}>
              <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 4 }}>
                Remove @{confirmRemoveFollower.username} from your Audience?
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 11.5, marginBottom: 8 }}>
                They will no longer follow you.
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  onPress={() => setConfirmRemoveFollower(null)}
                  style={[styles.confirmBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0' }]}
                >
                  <Text style={{ color: isDark ? colors.textSecondary : colors.text, fontSize: 12, fontWeight: '700' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleConfirmRemoveFollower}
                  style={[styles.confirmBtn, { backgroundColor: '#EF4444' }]}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Remove</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginVertical: 28 }} />
          ) : isPrivateLocked ? (
            <View style={styles.emptyWrap}>
              <Lock size={28} color={colors.primary} style={{ marginBottom: 8 }} />
              <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }}>This account is private</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 12, textAlign: 'center', marginTop: 4 }}>
                Follow @{targetUsername} to view their Audience and Interests.
              </Text>
            </View>
          ) : tab === 'requests' ? (
            <ScrollView style={styles.list}>
              {requests.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <UserPlus size={26} color={colors.textMuted} style={{ marginBottom: 8 }} />
                  <Text style={{ color: colors.textSecondary, fontSize: 13 }}>No pending follow requests</Text>
                </View>
              ) : (
                requests.map((r) => (
                  <View key={r.id} style={styles.row}>
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}
                      onPress={() => {
                        onClose();
                        onOpenProfile?.(r.requester.id);
                      }}
                    >
                      <Image
                        source={{
                          uri:
                            r.requester.avatarUrl ||
                            'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
                        }}
                        style={styles.avatar}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                          {r.requester.fullName}
                        </Text>
                        <Text style={{ color: colors.textSecondary, fontSize: 11.5 }}>
                          @{r.requester.username} • {formatReqTime(r.createdAt)}
                        </Text>
                      </View>
                    </TouchableOpacity>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        onPress={() => handleAcceptReq(r.id)}
                        style={[styles.reqIconBtn, { backgroundColor: '#10B981' }]}
                      >
                        <Check size={14} color="#FFF" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => handleRejectReq(r.id)}
                        style={[styles.reqIconBtn, { backgroundColor: '#EF4444' }]}
                        accessibilityLabel="Reject follow request"
                      >
                        <X size={14} color="#FFF" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setRequests((prev) => prev.filter((item) => item.id !== r.id))}
                        style={[
                          styles.reqIconBtn,
                          { width: 'auto', paddingHorizontal: 8, backgroundColor: 'rgba(255,255,255,0.08)' },
                        ]}
                        accessibilityLabel="Ignore follow request"
                      >
                        <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '600' }}>Ignore</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => handleBlockRequester(r)}
                        style={[styles.reqIconBtn, { backgroundColor: 'rgba(255,255,255,0.12)' }]}
                        accessibilityLabel="Block requester"
                      >
                        <Ban size={13} color="#FCA5A5" />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
              {hasMore && (
                <TouchableOpacity onPress={() => loadData(page + 1, true)} style={styles.loadMoreBtn}>
                  {loadingMore ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12.5 }}>Load more</Text>
                  )}
                </TouchableOpacity>
              )}
            </ScrollView>
          ) : (
            <ScrollView style={styles.list}>
              {items.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <Clock size={26} color={colors.textMuted} style={{ marginBottom: 8 }} />
                  <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                    {tab === 'followers' ? 'No followers yet' : 'Not following anyone yet'}
                  </Text>
                </View>
              ) : (
                items.map((u) => (
                  <View key={u.id} style={styles.row}>
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 }}
                      onPress={() => {
                        onClose();
                        onOpenProfile?.(u.id);
                      }}
                    >
                      <Image
                        source={{
                          uri:
                            u.avatarUrl ||
                            'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
                        }}
                        style={styles.avatar}
                      />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                          {u.fullName}
                        </Text>
                        <Text style={{ color: colors.textSecondary, fontSize: 11.5 }} numberOfLines={1}>
                          @{u.username}
                        </Text>
                      </View>
                    </TouchableOpacity>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      {renderRelButton(u)}
                      {isSelf && tab === 'followers' && (
                        <TouchableOpacity
                          onPress={() => {
                            setConfirmUnfollow(null);
                            setConfirmRemoveFollower(u);
                          }}
                          style={[
                            styles.removeBtn,
                            {
                              backgroundColor: isDark ? 'rgba(239,68,68,0.14)' : 'rgba(239,68,68,0.09)',
                              borderColor: 'rgba(239,68,68,0.35)',
                            },
                          ]}
                        >
                          <Text style={{ color: '#EF4444', fontSize: 11.5, fontWeight: '700' }}>Remove</Text>
                        </TouchableOpacity>
                      )}
                      {tab === 'followers' && u.canMessage && onMessageUser ? (
                        <TouchableOpacity
                          onPress={() => {
                            onClose();
                            onMessageUser(u.id);
                          }}
                          style={[styles.msgBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9' }]}
                        >
                          <MessageCircle size={14} color={colors.text} />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                ))
              )}
              {hasMore && (
                <TouchableOpacity onPress={() => loadData(page + 1, true)} style={styles.loadMoreBtn}>
                  {loadingMore ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12.5 }}>Load more</Text>
                  )}
                </TouchableOpacity>
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </MobileModal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 4, 11, 0.78)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    padding: 16,
    maxHeight: '85%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  title: { fontSize: 16, fontWeight: '800' },
  tabRow: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: 'rgba(255,255,255,0.1)', marginBottom: 10 },
  tabBtn: { flex: 1, paddingVertical: 9, alignItems: 'center' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 38,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 13 },
  errorText: { color: '#EF4444', fontSize: 12, marginBottom: 6 },
  confirmBox: { padding: 12, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
  confirmBtn: { flex: 1, paddingVertical: 7, borderRadius: 9, alignItems: 'center' },
  list: { maxHeight: 340 },
  emptyWrap: { alignItems: 'center', paddingVertical: 30, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  avatar: { width: 40, height: 40, borderRadius: 20, marginRight: 10 },
  name: { fontSize: 13.5, fontWeight: '700' },
  relBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  removeBtn: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 14, borderWidth: 1 },
  msgBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  reqIconBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  loadMoreBtn: { alignItems: 'center', paddingVertical: 12 },
});
