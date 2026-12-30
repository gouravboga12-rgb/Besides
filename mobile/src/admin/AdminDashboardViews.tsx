import React, { useState, useEffect } from 'react';
import {
  Alert,
  Modal,
  Platform,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Image,
  ScrollView,
  Switch,
  useWindowDimensions,
} from 'react-native';
import { Video as ExpoVideo, ResizeMode } from 'expo-av';
import {
  Users,
  Video,
  Heart,
  Mic,
  AlertTriangle,
  TrendingUp,
  Activity,
  Search,
  CheckCircle2,
  Ban,
  ShieldAlert,
  Eye,
  Trash2,
  Play,
  Pause,
  Sliders,
  Hash,
  X,
  Edit3,
  Plus,
  Upload,
} from 'lucide-react-native';
import { darkPalette } from '../theme/colors';
import { adminStyles, statusColors } from './adminStyles';
import { adminApi } from '../services/api';
import {
  AdminUserRecord,
  AdminVideoRecord,
  AdminVoiceBioRecord,
  UserStatus,
} from './adminData';

// ============================================================================
// 01. ADMIN DASHBOARD
// ============================================================================
export const DashboardView: React.FC<{
  users: AdminUserRecord[];
  videos: AdminVideoRecord[];
  voiceBios: AdminVoiceBioRecord[];
  openComplaintsCount: number;
  onNavigate: (tab: any) => void;
}> = ({ users, videos, voiceBios, openComplaintsCount, onNavigate }) => {
  const [growthRange, setGrowthRange] = useState<'Daily' | 'Weekly' | 'Monthly'>('Weekly');
  const [liveOverview, setLiveOverview] = useState<any>(null);
  const [liveMetrics, setLiveMetrics] = useState<any>(null);
  const [recentLogs, setRecentLogs] = useState<any[]>([]);

  useEffect(() => {
    const rangeParam = growthRange === 'Daily' ? 'today' : growthRange === 'Weekly' ? '7d' : '30d';
    Promise.all([
      adminApi.getOverview().catch(() => null),
      adminApi.getAnalytics(rangeParam).catch(() => null),
      adminApi.getAuditLogs().catch(() => []),
    ]).then(([ov, an, logs]) => {
      if (ov?.overview) setLiveOverview(ov.overview);
      else if (ov) setLiveOverview(ov);
      if (an?.metrics) setLiveMetrics(an.metrics);
      if (Array.isArray(logs)) setRecentLogs(logs.slice(0, 5));
    });
  }, [growthRange]);

  const totalUsersCount = liveMetrics?.totalUsers ?? liveOverview?.totalUsers ?? users.length;
  const activeUsers24h = liveMetrics?.dau ?? liveOverview?.activeUsers ?? users.filter((u) => u.status === 'active').length;
  const totalVideosCount = liveMetrics?.totalVideos ?? liveOverview?.totalVideos ?? videos.length;
  const totalLikes = liveMetrics?.totalLikes ?? videos.reduce((acc, v) => acc + (v.likes || 0), 0);
  const totalComments = liveOverview?.totalComments ?? videos.reduce((acc, v) => acc + (v.comments || 0), 0);
  const totalReplies = liveMetrics?.totalReplies ?? liveOverview?.totalReplies ?? 0;
  const totalShares = liveMetrics?.totalShares ?? videos.reduce((acc, v) => acc + (v.shares || 0), 0);
  const totalEngagement = totalLikes + totalComments + totalReplies;
  const totalVoiceBiosCount = liveOverview?.totalVoiceBios ?? voiceBios.length;
  const reportedCount = liveMetrics?.openReports ?? openComplaintsCount;

  const chartData = [
    { label: 'Users', val: totalUsersCount },
    { label: '24h Active', val: activeUsers24h },
    { label: 'Reels', val: totalVideosCount },
    { label: 'Replies', val: totalReplies },
    { label: 'Likes', val: totalLikes },
    { label: 'Voice Bios', val: totalVoiceBiosCount },
  ];
  const maxChartVal = Math.max(1, ...chartData.map((b) => b.val));

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Admin Dashboard</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Live PostgreSQL overview of Besides users, Moments, Voice Bios &amp; moderation
          </Text>
        </View>
        <View style={adminStyles.actionRow}>
          {(['Daily', 'Weekly', 'Monthly'] as const).map((r) => (
            <TouchableOpacity
              key={r}
              onPress={() => setGrowthRange(r)}
              style={[adminStyles.chipBtn, growthRange === r && adminStyles.chipBtnActive]}
            >
              <Text style={[adminStyles.chipText, growthRange === r && adminStyles.chipTextActive]}>
                {r}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Primary KPI Grid (100% live PostgreSQL counts) */}
      <View style={adminStyles.statsGrid}>
        <View style={adminStyles.statCard}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Total Registered Users</Text>
            <View style={adminStyles.statIconBox}>
              <Users size={17} color={darkPalette.primaryLight} />
            </View>
          </View>
          <Text style={adminStyles.statValue}>{totalUsersCount.toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>+{liveMetrics?.newUsers ?? 0} in selected range</Text>
        </View>

        <View style={adminStyles.statCard}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Active Users (24h)</Text>
            <View style={[adminStyles.statIconBox, { backgroundColor: 'rgba(0, 242, 254, 0.14)' }]}>
              <Activity size={17} color={darkPalette.accentCyan} />
            </View>
          </View>
          <Text style={adminStyles.statValue}>{activeUsers24h.toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>MAU: {(liveMetrics?.mau ?? activeUsers24h).toLocaleString()}</Text>
        </View>

        <View style={adminStyles.statCard}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Videos &amp; Moments</Text>
            <View style={[adminStyles.statIconBox, { backgroundColor: 'rgba(138, 43, 226, 0.18)' }]}>
              <Video size={17} color="#C084FC" />
            </View>
          </View>
          <Text style={adminStyles.statValue}>{totalVideosCount.toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>{(liveMetrics?.totalViews ?? 0).toLocaleString()} total views</Text>
        </View>

        <View style={adminStyles.statCard}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Likes, Comments &amp; Replies</Text>
            <View style={adminStyles.statIconBox}>
              <Heart size={17} color={darkPalette.primaryLight} />
            </View>
          </View>
          <Text style={adminStyles.statValue}>{totalEngagement.toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>{totalReplies} replies • {totalShares} shares</Text>
        </View>

        <View style={adminStyles.statCard}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Total Voice Bios</Text>
            <View style={[adminStyles.statIconBox, { backgroundColor: 'rgba(16, 185, 129, 0.16)' }]}>
              <Mic size={17} color={darkPalette.success} />
            </View>
          </View>
          <Text style={adminStyles.statValue}>{totalVoiceBiosCount.toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>Active audio bios</Text>
        </View>

        <TouchableOpacity
          style={adminStyles.statCard}
          onPress={() => onNavigate('reports')}
          activeOpacity={0.85}
        >
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Reported Content &amp; Accounts</Text>
            <View style={[adminStyles.statIconBox, { backgroundColor: 'rgba(239, 68, 68, 0.16)' }]}>
              <AlertTriangle size={17} color={darkPalette.danger} />
            </View>
          </View>
          <Text style={[adminStyles.statValue, { color: '#F87171' }]}>{reportedCount}</Text>
          <Text style={[adminStyles.statDelta, { color: '#FBBF24' }]}>Click to review open queue</Text>
        </TouchableOpacity>
      </View>

      {/* Live Metrics Chart + Real-time Activity */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        <View style={[adminStyles.panelCard, { flex: 2, minWidth: 220, maxWidth: '100%' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <View>
              <Text style={adminStyles.panelTitle}>{growthRange} Platform Breakdown</Text>
              <Text style={adminStyles.panelSubtitle}>Live PostgreSQL totals across core features</Text>
            </View>
            <TrendingUp size={18} color={darkPalette.primaryLight} />
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 150, paddingTop: 12 }}>
            {chartData.map((bar) => (
              <View key={bar.label} style={{ alignItems: 'center', flex: 1 }}>
                <Text style={{ color: darkPalette.textSecondary, fontSize: 10, marginBottom: 4 }}>
                  {bar.val}
                </Text>
                <View
                  style={{
                    width: 24,
                    height: Math.max(12, (bar.val / maxChartVal) * 105),
                    borderRadius: 6,
                    backgroundColor: darkPalette.primary,
                  }}
                />
                <Text style={{ color: darkPalette.textMuted, fontSize: 11, marginTop: 6 }}>
                  {bar.label}
                </Text>
              </View>
            ))}
          </View>
        </View>

        <View style={[adminStyles.panelCard, { flex: 1, minWidth: 220, maxWidth: '100%' }]}>
          <Text style={adminStyles.panelTitle}>Recent Admin &amp; Platform Activity</Text>
          <Text style={adminStyles.panelSubtitle}>Live audit &amp; content stream</Text>

          {recentLogs.length > 0 ? (
            recentLogs.map((log, idx) => (
              <View key={log.id || idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.05)' }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: darkPalette.accentCyan }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 12.5 }}>{log.action} • {log.targetType}</Text>
                  <Text style={{ color: darkPalette.textMuted, fontSize: 11 }}>
                    {log.createdAt ? new Date(log.createdAt).toLocaleString() : 'Recent'}
                  </Text>
                </View>
              </View>
            ))
          ) : videos.length > 0 ? (
            videos.slice(0, 5).map((v) => (
              <View key={v.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.05)' }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: darkPalette.primaryLight }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 12.5 }} numberOfLines={1}>
                    Reel by @{v.username}: {v.title}
                  </Text>
                  <Text style={{ color: darkPalette.textMuted, fontSize: 11 }}>{v.uploadedAt}</Text>
                </View>
              </View>
            ))
          ) : (
            <Text style={{ color: darkPalette.textMuted, fontSize: 12.5, paddingVertical: 14 }}>
              No recent activity recorded yet.
            </Text>
          )}
        </View>
      </View>
    </View>
  );
};

// ============================================================================
// 02. USER MANAGEMENT
// ============================================================================
export const UsersView: React.FC<{
  users: AdminUserRecord[];
  onUpdateStatus: (userId: string, status: UserStatus) => void;
  initialInspectUserId?: string | null;
  onConsumedInspectUser?: () => void;
}> = ({ users, onUpdateStatus, initialInspectUserId, onConsumedInspectUser }) => {
  const { width: viewportWidth, height: viewportHeight } = useWindowDimensions();
  const isCompact = viewportWidth < 768;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'suspended' | 'blocked' | 'reported'>('all');
  const [inspectUser, setInspectUser] = useState<AdminUserRecord | null>(null);
  const [ledger, setLedger] = useState<any>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerTab, setLedgerTab] = useState<'timeline' | 'reels' | 'replies' | 'likes' | 'moderation'>('timeline');
  const [copiedId, setCopiedId] = useState(false);
  const [modBusyId, setModBusyId] = useState<string | null>(null);
  const [previewMedia, setPreviewMedia] = useState<{
    kind: 'reel' | 'video_reply' | 'liked_reel' | 'saved_reel';
    id?: string;
    title: string;
    subtitle: string;
    videoUrl: string;
    thumbnailUrl?: string | null;
    canDelete?: boolean;
    deleteKind?: 'video' | 'reply';
  } | null>(null);
  const [actionToast, setActionToast] = useState('');

  const flashToast = (msg: string) => {
    setActionToast(msg);
    setTimeout(() => setActionToast(''), 2800);
  };

  const confirmAction = (msg: string, onConfirm: () => void) => {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(msg)) {
        onConfirm();
      }
      return;
    }
    Alert.alert('Confirm Admin Action', msg, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Confirm', style: 'destructive', onPress: onConfirm },
    ]);
  };

  useEffect(() => {
    if (!initialInspectUserId || users.length === 0) return;
    const found = users.find((u) => u.id === initialInspectUserId);
    if (found) {
      void openUserDetails(found);
      onConsumedInspectUser?.();
    }
  }, [initialInspectUserId, users]);

  const refreshLedger = async (userId: string) => {
    try {
      const data = await adminApi.getUserActivity(userId);
      if (data?.success) setLedger(data);
    } catch {}
  };

  const openUserDetails = async (u: AdminUserRecord) => {
    setInspectUser(u);
    setPreviewMedia(null);
    setLedger(null);
    setLedgerTab('timeline');
    setLedgerLoading(true);
    try {
      const data = await adminApi.getUserActivity(u.id);
      if (data?.success) setLedger(data);
    } catch {
      flashToast('Could not load activity ledger for this user.');
    } finally {
      setLedgerLoading(false);
    }
  };

  const handleCopyUserId = async (id: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(id);
      }
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {}
  };

  const handleOpenProfile = (username: string) => {
    if (typeof window !== 'undefined') {
      window.open(`https://besides.co.in/@${encodeURIComponent(username)}`, '_blank', 'noopener,noreferrer');
    }
  };

  const handleWarnUser = (u: AdminUserRecord) => {
    confirmAction(`Send an official warning to @${u.username}?`, async () => {
      setModBusyId(`warn_${u.id}`);
      try {
        await adminApi.warnUser(u.id, 'Official community guidelines warning from Besides Admin.');
        flashToast(`Warning sent to @${u.username}.`);
        await refreshLedger(u.id);
      } catch {
        flashToast('Failed to send warning.');
      } finally {
        setModBusyId(null);
      }
    });
  };

  const handleToggleSuspend = (u: AdminUserRecord) => {
    const nextStatus: UserStatus = u.status === 'suspended' ? 'active' : 'suspended';
    const label = nextStatus === 'suspended' ? 'Suspend' : 'Reactivate';
    confirmAction(`${label} @${u.username}'s account?`, async () => {
      setModBusyId(`suspend_${u.id}`);
      try {
        onUpdateStatus(u.id, nextStatus);
        setInspectUser((prev) => (prev && prev.id === u.id ? { ...prev, status: nextStatus } : prev));
        flashToast(`Account ${nextStatus === 'suspended' ? 'suspended' : 'reactivated'}.`);
        setTimeout(() => void refreshLedger(u.id), 400);
      } finally {
        setModBusyId(null);
      }
    });
  };

  const handleToggleBlock = (u: AdminUserRecord) => {
    const nextStatus: UserStatus = u.status === 'blocked' ? 'active' : 'blocked';
    const label = nextStatus === 'blocked' ? 'Block' : 'Unblock';
    confirmAction(`${label} @${u.username}'s account?`, async () => {
      setModBusyId(`block_${u.id}`);
      try {
        onUpdateStatus(u.id, nextStatus);
        setInspectUser((prev) => (prev && prev.id === u.id ? { ...prev, status: nextStatus } : prev));
        flashToast(`Account ${nextStatus === 'blocked' ? 'blocked' : 'unblocked'}.`);
        setTimeout(() => void refreshLedger(u.id), 400);
      } finally {
        setModBusyId(null);
      }
    });
  };

  const handleDeleteReel = (reelId: string) => {
    if (!inspectUser) return;
    confirmAction('Delete this posted Reel permanently?', async () => {
      setModBusyId(`reel_${reelId}`);
      try {
        await adminApi.deleteVideo(reelId);
        if (previewMedia?.deleteKind === 'video' && previewMedia?.id === reelId) {
          setPreviewMedia(null);
        }
        flashToast('Reel deleted.');
        await refreshLedger(inspectUser.id);
      } catch {
        flashToast('Failed to delete Reel.');
      } finally {
        setModBusyId(null);
      }
    });
  };

  const handleDeleteReply = (replyId: string) => {
    if (!inspectUser) return;
    confirmAction('Delete this video reply permanently?', async () => {
      setModBusyId(`reply_${replyId}`);
      try {
        await adminApi.deleteAdminReply(replyId);
        if (previewMedia?.deleteKind === 'reply' && previewMedia?.id === replyId) {
          setPreviewMedia(null);
        }
        flashToast('Video reply deleted.');
        await refreshLedger(inspectUser.id);
      } catch {
        flashToast('Failed to delete video reply.');
      } finally {
        setModBusyId(null);
      }
    });
  };

  const handleDeleteComment = (commentId: string) => {
    if (!inspectUser) return;
    confirmAction('Delete this comment permanently?', async () => {
      setModBusyId(`comment_${commentId}`);
      try {
        await adminApi.deleteAdminComment(commentId);
        flashToast('Comment deleted.');
        await refreshLedger(inspectUser.id);
      } catch {
        flashToast('Failed to delete comment.');
      } finally {
        setModBusyId(null);
      }
    });
  };

  const renderThumb = (
    thumbnailUrl?: string | null,
    videoUrl?: string | null,
    size: { w: number; h: number } = { w: 52, h: 72 },
    onPress?: () => void
  ) => (
    <TouchableOpacity
      activeOpacity={onPress ? 0.8 : 1}
      disabled={!onPress}
      onPress={onPress}
      style={{
        width: size.w,
        height: size.h,
        borderRadius: 10,
        backgroundColor: '#1B1430',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.14)',
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        position: 'relative',
      }}
    >
      {thumbnailUrl ? (
        <Image source={{ uri: thumbnailUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      ) : videoUrl && Platform.OS === 'web' ? (
        // @ts-ignore web video frame preview
        <video
          src={`${videoUrl}#t=0.5`}
          muted
          playsInline
          preload="metadata"
          style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
        />
      ) : (
        <Video size={18} color="#94A3B8" />
      )}
      {videoUrl ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: 24,
            height: 24,
            borderRadius: 12,
            backgroundColor: 'rgba(11,8,20,0.72)',
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.35)',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Play size={11} color="#FFFFFF" fill="#FFFFFF" />
        </View>
      ) : null}
    </TouchableOpacity>
  );

  const filtered = users.filter((u) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      u.fullName.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (filter === 'reported') return u.isReported || u.isFakeSuspect;
    if (filter !== 'all') return u.status === filter;
    return true;
  });

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>User Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Manage registered users, Audience/Interests/Moments, fake accounts & account status
          </Text>
        </View>
      </View>

      <View style={adminStyles.filterBar}>
        <View style={adminStyles.searchBox}>
          <Search size={16} color={darkPalette.textSecondary} />
          <TextInput
            style={adminStyles.searchInput}
            placeholder="Search by name, @username, or email..."
            placeholderTextColor={darkPalette.textMuted}
            value={search}
            onChangeText={setSearch}
          />
        </View>
        {(['all', 'active', 'suspended', 'blocked', 'reported'] as const).map((f) => (
          <TouchableOpacity
            key={f}
            onPress={() => setFilter(f)}
            style={[adminStyles.chipBtn, filter === f && adminStyles.chipBtnActive]}
          >
            <Text style={[adminStyles.chipText, filter === f && adminStyles.chipTextActive]}>
              {f.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={adminStyles.panelCard}>
        {filtered.map((u) => {
          const st = statusColors[u.status] || statusColors.active;
          return (
            <View key={u.id} style={adminStyles.rowItem}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 230 }}>
                <Image source={{ uri: u.avatarUrl }} style={adminStyles.avatar} />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={adminStyles.itemTitle}>{u.fullName}</Text>
                    <Text style={{ color: darkPalette.textSecondary, fontSize: 12 }}>@{u.username}</Text>
                    {u.isFakeSuspect && (
                      <View style={[adminStyles.badge, { backgroundColor: 'rgba(239,68,68,0.2)' }]}>
                        <Text style={[adminStyles.badgeText, { color: '#F87171', fontSize: 9.5 }]}>FAKE SUSPECT</Text>
                      </View>
                    )}
                  </View>
                  <Text style={adminStyles.itemSub}>
                    {u.email} • Audience: {u.audience.toLocaleString()} • Moments: {u.moments} • Replies: {u.replies}
                  </Text>
                  <Text style={{ color: darkPalette.textMuted, fontSize: 11, marginTop: 2 }}>
                    Joined {u.joinedAt} • Last active {u.lastActive} • {u.location}
                  </Text>
                </View>
              </View>

              <View style={adminStyles.actionRow}>
                <View style={[adminStyles.badge, { backgroundColor: st.bg }]}>
                  <Text style={[adminStyles.badgeText, { color: st.text }]}>{u.status}</Text>
                </View>

                <TouchableOpacity style={adminStyles.smallBtn} onPress={() => openUserDetails(u)}>
                  <Eye size={13} color="#FFFFFF" />
                  <Text style={adminStyles.smallBtnText}>Details</Text>
                </TouchableOpacity>

                {u.status !== 'active' && (
                  <TouchableOpacity
                    style={[adminStyles.smallBtn, { borderColor: darkPalette.success }]}
                    onPress={() => onUpdateStatus(u.id, 'active')}
                  >
                    <CheckCircle2 size={13} color={darkPalette.success} />
                    <Text style={adminStyles.smallBtnText}>Activate</Text>
                  </TouchableOpacity>
                )}
                {u.status !== 'suspended' && (
                  <TouchableOpacity
                    style={adminStyles.smallBtn}
                    onPress={() => onUpdateStatus(u.id, 'suspended')}
                  >
                    <ShieldAlert size={13} color="#FBBF24" />
                    <Text style={adminStyles.smallBtnText}>Suspend</Text>
                  </TouchableOpacity>
                )}
                {u.status !== 'blocked' && (
                  <TouchableOpacity
                    style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.5)' }]}
                    onPress={() => onUpdateStatus(u.id, 'blocked')}
                  >
                    <Ban size={13} color="#F87171" />
                    <Text style={adminStyles.smallBtnText}>Block</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })}
        {filtered.length === 0 && (
          <Text style={{ color: darkPalette.textMuted, textAlign: 'center', paddingVertical: 20 }}>
            No users match your filter.
          </Text>
        )}
      </View>

      {/* Strictly Isolated User Profile & Activity Ledger Viewport Portal Modal */}
      <Modal
        visible={Boolean(inspectUser)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setPreviewMedia(null);
          setInspectUser(null);
        }}
      >
        {inspectUser ? (
          <View
            style={{
              flex: 1,
              backgroundColor: 'rgba(6, 4, 15, 0.82)',
              justifyContent: 'center',
              alignItems: 'center',
              padding: isCompact ? 10 : 24,
            }}
          >
            <View
              style={{
                width: '100%',
                maxWidth: 920,
                maxHeight: isCompact ? viewportHeight * 0.92 : viewportHeight * 0.88,
                backgroundColor: darkPalette.card,
                borderRadius: 18,
                borderWidth: 1,
                borderColor: darkPalette.cardBorder,
                padding: isCompact ? 14 : 22,
                overflow: 'hidden',
                flexShrink: 1,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={adminStyles.panelTitle}>User Profile & Activity Ledger</Text>
                  <Text style={{ color: darkPalette.accentCyan, fontSize: 11.5, marginTop: 2 }}>
                    Isolated records strictly scoped to @{inspectUser.username} ({inspectUser.id.slice(0, 8)}…)
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    setPreviewMedia(null);
                    setInspectUser(null);
                  }}
                  style={{ padding: 4 }}
                >
                  <X size={20} color="#FFFFFF" />
                </TouchableOpacity>
              </View>

              {actionToast ? (
                <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 8, padding: 8, marginBottom: 10 }}>
                  <Text style={{ color: '#6EE7B7', fontSize: 12, fontWeight: '700' }}>{actionToast}</Text>
                </View>
              ) : null}

              <ScrollView showsVerticalScrollIndicator={true} style={{ flexShrink: 1 }}>
                {/* Header + Safe Info Actions (Copy ID / Open Profile) */}
                <View
                  style={{
                    flexDirection: isCompact ? 'column' : 'row',
                    alignItems: isCompact ? 'flex-start' : 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    marginBottom: 12,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                    <Image
                      source={{ uri: ledger?.user?.profile?.avatarUrl || inspectUser.avatarUrl }}
                      style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: '#1E1836' }}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={adminStyles.itemTitle}>{ledger?.user?.fullName || inspectUser.fullName}</Text>
                      <Text style={adminStyles.itemSub} numberOfLines={1}>
                        @{inspectUser.username} • {inspectUser.email}
                      </Text>
                      <Text style={{ color: darkPalette.textMuted, fontSize: 10.5, marginTop: 2 }} numberOfLines={1}>
                        ID: {inspectUser.id}
                      </Text>
                    </View>
                  </View>

                  <View style={[adminStyles.actionRow, { flexWrap: 'wrap' }]}>
                    <TouchableOpacity style={adminStyles.smallBtn} onPress={() => handleCopyUserId(inspectUser.id)}>
                      <Text style={adminStyles.smallBtnText}>{copiedId ? 'Copied! ✓' : 'Copy ID'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={adminStyles.smallBtn} onPress={() => handleOpenProfile(inspectUser.username)}>
                      <Text style={adminStyles.smallBtnText}>Open Profile ↗</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Admin Authority Moderation Bar (Warn / Suspend / Block) */}
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    backgroundColor: 'rgba(255,255,255,0.03)',
                    borderWidth: 1,
                    borderColor: 'rgba(255,255,255,0.08)',
                    borderRadius: 12,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    marginBottom: 14,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ color: darkPalette.textMuted, fontSize: 11.5, fontWeight: '700' }}>Status:</Text>
                    <View
                      style={{
                        paddingHorizontal: 9,
                        paddingVertical: 3,
                        borderRadius: 999,
                        backgroundColor:
                          inspectUser.status === 'blocked'
                            ? 'rgba(239,68,68,0.22)'
                            : inspectUser.status === 'suspended'
                              ? 'rgba(245,158,11,0.22)'
                              : 'rgba(16,185,129,0.22)',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '800',
                          color:
                            inspectUser.status === 'blocked'
                              ? '#FCA5A5'
                              : inspectUser.status === 'suspended'
                                ? '#FCD34D'
                                : '#6EE7B7',
                        }}
                      >
                        {inspectUser.status.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <TouchableOpacity
                      disabled={Boolean(modBusyId)}
                      onPress={() => handleWarnUser(inspectUser)}
                      style={[
                        adminStyles.smallBtn,
                        { backgroundColor: 'rgba(245,158,11,0.16)', borderColor: 'rgba(245,158,11,0.45)', flexDirection: 'row', alignItems: 'center', gap: 5 },
                      ]}
                    >
                      <ShieldAlert size={13} color="#FBBF24" />
                      <Text style={[adminStyles.smallBtnText, { color: '#FDE68A' }]}>
                        {modBusyId === `warn_${inspectUser.id}` ? 'Warning…' : 'Warn'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      disabled={Boolean(modBusyId)}
                      onPress={() => handleToggleSuspend(inspectUser)}
                      style={[
                        adminStyles.smallBtn,
                        {
                          backgroundColor:
                            inspectUser.status === 'suspended'
                              ? 'rgba(16,185,129,0.16)'
                              : 'rgba(249,115,22,0.16)',
                          borderColor:
                            inspectUser.status === 'suspended'
                              ? 'rgba(16,185,129,0.45)'
                              : 'rgba(249,115,22,0.45)',
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                        },
                      ]}
                    >
                      <AlertTriangle size={13} color={inspectUser.status === 'suspended' ? '#34D399' : '#FB923C'} />
                      <Text
                        style={[
                          adminStyles.smallBtnText,
                          { color: inspectUser.status === 'suspended' ? '#6EE7B7' : '#FDBA74' },
                        ]}
                      >
                        {inspectUser.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      disabled={Boolean(modBusyId)}
                      onPress={() => handleToggleBlock(inspectUser)}
                      style={[
                        adminStyles.smallBtn,
                        {
                          backgroundColor:
                            inspectUser.status === 'blocked'
                              ? 'rgba(16,185,129,0.16)'
                              : 'rgba(239,68,68,0.18)',
                          borderColor:
                            inspectUser.status === 'blocked'
                              ? 'rgba(16,185,129,0.45)'
                              : 'rgba(239,68,68,0.5)',
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                        },
                      ]}
                    >
                      <Ban size={13} color={inspectUser.status === 'blocked' ? '#34D399' : '#F87171'} />
                      <Text
                        style={[
                          adminStyles.smallBtnText,
                          { color: inspectUser.status === 'blocked' ? '#6EE7B7' : '#FCA5A5' },
                        ]}
                      >
                        {inspectUser.status === 'blocked' ? 'Unblock' : 'Block'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Built-In In-Panel Video Preview Player */}
                {previewMedia ? (
                  <View
                    style={{
                      backgroundColor: '#0A0714',
                      borderWidth: 1,
                      borderColor: 'rgba(224,40,125,0.4)',
                      borderRadius: 14,
                      padding: 12,
                      marginBottom: 14,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 10 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={adminStyles.itemTitle} numberOfLines={1}>{previewMedia.title}</Text>
                        <Text style={adminStyles.itemSub} numberOfLines={1}>{previewMedia.subtitle}</Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        {previewMedia.canDelete && previewMedia.id && previewMedia.deleteKind ? (
                          <TouchableOpacity
                            style={[
                              adminStyles.smallBtn,
                              { backgroundColor: 'rgba(239,68,68,0.2)', borderColor: 'rgba(239,68,68,0.5)', flexDirection: 'row', alignItems: 'center', gap: 4 },
                            ]}
                            onPress={() =>
                              previewMedia.deleteKind === 'video'
                                ? handleDeleteReel(previewMedia.id!)
                                : handleDeleteReply(previewMedia.id!)
                            }
                          >
                            <Trash2 size={13} color="#FCA5A5" />
                            <Text style={[adminStyles.smallBtnText, { color: '#FCA5A5' }]}>Delete</Text>
                          </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity onPress={() => setPreviewMedia(null)} style={{ padding: 4 }}>
                          <X size={18} color="#FFFFFF" />
                        </TouchableOpacity>
                      </View>
                    </View>
                    {Platform.OS === 'web' ? (
                      // @ts-ignore web HTML5 video player inside Admin Panel
                      <video
                        key={previewMedia.videoUrl}
                        src={previewMedia.videoUrl}
                        poster={previewMedia.thumbnailUrl || undefined}
                        controls
                        autoPlay
                        playsInline
                        style={{
                          width: '100%',
                          maxHeight: isCompact ? 260 : 340,
                          borderRadius: 10,
                          backgroundColor: '#000000',
                        }}
                      />
                    ) : (
                      <ExpoVideo
                        source={{ uri: previewMedia.videoUrl }}
                        useNativeControls
                        shouldPlay
                        resizeMode={ResizeMode.CONTAIN}
                        style={{ width: '100%', height: 240, borderRadius: 10, backgroundColor: '#000000' }}
                      />
                    )}
                  </View>
                ) : null}

                {/* 5 Real Stat Cards (responsive grid) */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                  {[
                    {
                      label: 'Followers / Following',
                      val: `${ledger?.user?.followerCount ?? inspectUser.audience} / ${ledger?.user?.followingCount ?? inspectUser.interests}`,
                    },
                    { label: 'Reels Uploaded', val: `${ledger?.counts?.reels ?? inspectUser.moments}` },
                    { label: 'Video Replies', val: `${ledger?.counts?.videoReplies ?? 0}` },
                    { label: 'Likes & Saves', val: `${(ledger?.counts?.likes ?? 0) + (ledger?.counts?.saves ?? 0)}` },
                    { label: 'Warnings / Messages', val: `${ledger?.moderation?.warningCount ?? 0} / ${ledger?.counts?.messagesSent ?? 0}` },
                  ].map((s) => (
                    <View
                      key={s.label}
                      style={[
                        adminStyles.statCard,
                        {
                          minWidth: isCompact ? '47%' : 150,
                          flex: 1,
                          padding: 12,
                        },
                      ]}
                    >
                      <Text style={adminStyles.statLabel}>{s.label}</Text>
                      <Text style={[adminStyles.statValue, { fontSize: 19 }]}>{s.val}</Text>
                    </View>
                  ))}
                </View>

                {/* Scrollable Isolated Ledger Tabs */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginBottom: 12 }}
                  contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
                >
                  {([
                    { id: 'timeline', label: `Timeline (${ledger?.timeline?.length ?? 0})` },
                    { id: 'reels', label: `Reels (${ledger?.counts?.reels ?? 0})` },
                    { id: 'replies', label: `Replies & Comments (${(ledger?.counts?.videoReplies ?? 0) + (ledger?.counts?.textComments ?? 0)})` },
                    { id: 'likes', label: `Likes & Saves (${(ledger?.counts?.likes ?? 0) + (ledger?.counts?.saves ?? 0)})` },
                    { id: 'moderation', label: `Warnings & Reports (${(ledger?.moderation?.actions?.length ?? 0) + (ledger?.moderation?.reportsAgainst?.length ?? 0)})` },
                  ] as const).map((t) => (
                    <TouchableOpacity
                      key={t.id}
                      onPress={() => setLedgerTab(t.id)}
                      style={[adminStyles.chipBtn, ledgerTab === t.id && adminStyles.chipBtnActive]}
                    >
                      <Text style={[adminStyles.chipText, ledgerTab === t.id && adminStyles.chipTextActive]}>{t.label}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                {ledgerLoading ? (
                  <Text style={[adminStyles.itemSub, { paddingVertical: 24, textAlign: 'center' }]}>
                    Loading isolated activity ledger…
                  </Text>
                ) : !ledger ? (
                  <Text style={[adminStyles.itemSub, { paddingVertical: 24, textAlign: 'center' }]}>
                    No ledger data loaded yet.
                  </Text>
                ) : ledgerTab === 'timeline' ? (
                  ledger.timeline?.length ? (
                    ledger.timeline.map((item: any) => (
                      <View key={item.id} style={[adminStyles.rowItem, { gap: 12, alignItems: 'center' }]}>
                        {item.videoUrl || item.thumbnailUrl
                          ? renderThumb(
                              item.thumbnailUrl,
                              item.videoUrl,
                              { w: 44, h: 60 },
                              item.videoUrl
                                ? () =>
                                    setPreviewMedia({
                                      kind: item.mediaKind || 'reel',
                                      id: item.refId,
                                      title: item.label,
                                      subtitle: item.detail,
                                      videoUrl: item.videoUrl,
                                      thumbnailUrl: item.thumbnailUrl,
                                      canDelete: item.type === 'reel' || item.type === 'video_reply',
                                      deleteKind: item.type === 'video_reply' ? 'reply' : item.type === 'reel' ? 'video' : undefined,
                                    })
                                : undefined
                            )
                          : null}
                        <View style={{ flex: 1 }}>
                          <Text style={adminStyles.itemTitle}>{item.label}</Text>
                          <Text style={adminStyles.itemSub}>{item.detail}</Text>
                          <Text style={{ color: darkPalette.textMuted, fontSize: 10.5, marginTop: 3 }}>
                            {new Date(item.createdAt).toLocaleString()}
                          </Text>
                        </View>
                        {item.videoUrl ? (
                          <TouchableOpacity
                            style={[adminStyles.smallBtn, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                            onPress={() =>
                              setPreviewMedia({
                                kind: item.mediaKind || 'reel',
                                id: item.refId,
                                title: item.label,
                                subtitle: item.detail,
                                videoUrl: item.videoUrl,
                                thumbnailUrl: item.thumbnailUrl,
                                canDelete: item.type === 'reel' || item.type === 'video_reply',
                                deleteKind: item.type === 'video_reply' ? 'reply' : item.type === 'reel' ? 'video' : undefined,
                              })
                            }
                          >
                            <Play size={12} color="#FFFFFF" />
                            <Text style={adminStyles.smallBtnText}>Watch</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    ))
                  ) : (
                    <Text style={[adminStyles.itemSub, { paddingVertical: 18, textAlign: 'center' }]}>
                      No activities recorded for this user yet.
                    </Text>
                  )
                ) : ledgerTab === 'reels' ? (
                  ledger.reels?.length ? (
                    ledger.reels.map((r: any) => {
                      const title = r.caption?.trim() || r.title?.trim() || `${r.category || 'General'} Reel`;
                      return (
                        <View key={r.id} style={[adminStyles.rowItem, { gap: 12, alignItems: 'center', flexWrap: isCompact ? 'wrap' : 'nowrap' }]}>
                          {renderThumb(r.thumbnailUrl, r.videoUrl, { w: 54, h: 74 }, () =>
                            r.videoUrl
                              ? setPreviewMedia({
                                  kind: 'reel',
                                  id: r.id,
                                  title,
                                  subtitle: `${r.status} • ${r.viewCount} views • ${r.likeCount} likes • ${new Date(r.createdAt).toLocaleDateString()}`,
                                  videoUrl: r.videoUrl,
                                  thumbnailUrl: r.thumbnailUrl,
                                  canDelete: true,
                                  deleteKind: 'video',
                                })
                              : undefined
                          )}
                          <View style={{ flex: 1, minWidth: 160 }}>
                            <Text style={adminStyles.itemTitle}>{title}</Text>
                            <Text style={adminStyles.itemSub}>
                              {r.status} • {r.viewCount} views • {r.likeCount} likes • {r.commentCount} comments
                            </Text>
                            <Text style={{ color: darkPalette.textMuted, fontSize: 10.5, marginTop: 2 }}>
                              Uploaded {new Date(r.createdAt).toLocaleString()}
                            </Text>
                          </View>
                          <View style={{ flexDirection: 'row', gap: 6 }}>
                            {r.videoUrl ? (
                              <TouchableOpacity
                                style={[adminStyles.smallBtn, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                                onPress={() =>
                                  setPreviewMedia({
                                    kind: 'reel',
                                    id: r.id,
                                    title,
                                    subtitle: `${r.status} • ${r.viewCount} views • ${r.likeCount} likes`,
                                    videoUrl: r.videoUrl,
                                    thumbnailUrl: r.thumbnailUrl,
                                    canDelete: true,
                                    deleteKind: 'video',
                                  })
                                }
                              >
                                <Play size={12} color="#FFFFFF" />
                                <Text style={adminStyles.smallBtnText}>Watch</Text>
                              </TouchableOpacity>
                            ) : null}
                            <TouchableOpacity
                              disabled={modBusyId === `reel_${r.id}`}
                              style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.5)', backgroundColor: 'rgba(239,68,68,0.16)', flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                              onPress={() => handleDeleteReel(r.id)}
                            >
                              <Trash2 size={12} color="#FCA5A5" />
                              <Text style={[adminStyles.smallBtnText, { color: '#FCA5A5' }]}>Delete</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })
                  ) : (
                    <Text style={[adminStyles.itemSub, { paddingVertical: 18, textAlign: 'center' }]}>
                      No Reels uploaded by this user.
                    </Text>
                  )
                ) : ledgerTab === 'replies' ? (
                  <>
                    {ledger.videoReplies?.map((vr: any) => {
                      const replyTitle =
                        vr.caption && vr.caption.trim() && vr.caption.trim() !== 'Video Reply'
                          ? vr.caption.trim()
                          : `Video Reply (${Math.round(vr.duration || 10)}s)`;
                      return (
                        <View key={vr.id} style={[adminStyles.rowItem, { gap: 12, alignItems: 'center', flexWrap: isCompact ? 'wrap' : 'nowrap' }]}>
                          {renderThumb(vr.thumbnailUrl, vr.videoUrl, { w: 54, h: 74 }, () =>
                            vr.videoUrl
                              ? setPreviewMedia({
                                  kind: 'video_reply',
                                  id: vr.id,
                                  title: replyTitle,
                                  subtitle: `On @${vr.parentUsername}'s Reel • ${Math.round(vr.duration || 10)}s • ${vr.likeCount} likes`,
                                  videoUrl: vr.videoUrl,
                                  thumbnailUrl: vr.thumbnailUrl,
                                  canDelete: true,
                                  deleteKind: 'reply',
                                })
                              : undefined
                          )}
                          <View style={{ flex: 1, minWidth: 160 }}>
                            <Text style={adminStyles.itemTitle}>{replyTitle}</Text>
                            <Text style={adminStyles.itemSub}>
                              On @{vr.parentUsername}'s Reel • {Math.round(vr.duration || 10)}s • {vr.likeCount} likes
                            </Text>
                            <Text style={{ color: darkPalette.textMuted, fontSize: 10.5, marginTop: 2 }}>
                              {new Date(vr.createdAt).toLocaleString()}
                            </Text>
                          </View>
                          <View style={{ flexDirection: 'row', gap: 6 }}>
                            {vr.videoUrl ? (
                              <TouchableOpacity
                                style={[adminStyles.smallBtn, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                                onPress={() =>
                                  setPreviewMedia({
                                    kind: 'video_reply',
                                    id: vr.id,
                                    title: replyTitle,
                                    subtitle: `On @${vr.parentUsername}'s Reel • ${Math.round(vr.duration || 10)}s`,
                                    videoUrl: vr.videoUrl,
                                    thumbnailUrl: vr.thumbnailUrl,
                                    canDelete: true,
                                    deleteKind: 'reply',
                                  })
                                }
                              >
                                <Play size={12} color="#FFFFFF" />
                                <Text style={adminStyles.smallBtnText}>Watch</Text>
                              </TouchableOpacity>
                            ) : null}
                            <TouchableOpacity
                              disabled={modBusyId === `reply_${vr.id}`}
                              style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.5)', backgroundColor: 'rgba(239,68,68,0.16)', flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                              onPress={() => handleDeleteReply(vr.id)}
                            >
                              <Trash2 size={12} color="#FCA5A5" />
                              <Text style={[adminStyles.smallBtnText, { color: '#FCA5A5' }]}>Delete</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })}
                    {ledger.textComments?.map((c: any) => (
                      <View key={c.id} style={[adminStyles.rowItem, { gap: 12, alignItems: 'center', flexWrap: isCompact ? 'wrap' : 'nowrap' }]}>
                        {renderThumb(c.parentThumbnailUrl, c.parentVideoUrl, { w: 44, h: 60 }, () =>
                          c.parentVideoUrl
                            ? setPreviewMedia({
                                kind: 'reel',
                                title: `Parent Reel (@${c.parentUsername})`,
                                subtitle: `Comment: "${c.content}"`,
                                videoUrl: c.parentVideoUrl,
                                thumbnailUrl: c.parentThumbnailUrl,
                              })
                            : undefined
                        )}
                        <View style={{ flex: 1, minWidth: 160 }}>
                          <Text style={adminStyles.itemTitle}>{c.content}</Text>
                          <Text style={adminStyles.itemSub}>
                            Text comment on @{c.parentUsername}'s Reel • {c.likeCount} likes
                          </Text>
                          <Text style={{ color: darkPalette.textMuted, fontSize: 10.5, marginTop: 2 }}>
                            {new Date(c.createdAt).toLocaleString()}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {c.parentVideoUrl ? (
                            <TouchableOpacity
                              style={[adminStyles.smallBtn, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                              onPress={() =>
                                setPreviewMedia({
                                  kind: 'reel',
                                  title: `Parent Reel (@${c.parentUsername})`,
                                  subtitle: `Comment: "${c.content}"`,
                                  videoUrl: c.parentVideoUrl,
                                  thumbnailUrl: c.parentThumbnailUrl,
                                })
                              }
                            >
                              <Play size={12} color="#FFFFFF" />
                              <Text style={adminStyles.smallBtnText}>View Reel</Text>
                            </TouchableOpacity>
                          ) : null}
                          <TouchableOpacity
                            disabled={modBusyId === `comment_${c.id}`}
                            style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.5)', backgroundColor: 'rgba(239,68,68,0.16)', flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                            onPress={() => handleDeleteComment(c.id)}
                          >
                            <Trash2 size={12} color="#FCA5A5" />
                            <Text style={[adminStyles.smallBtnText, { color: '#FCA5A5' }]}>Delete</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))}
                    {!ledger.videoReplies?.length && !ledger.textComments?.length && (
                      <Text style={[adminStyles.itemSub, { paddingVertical: 18, textAlign: 'center' }]}>
                        No replies or comments by this user.
                      </Text>
                    )}
                  </>
                ) : ledgerTab === 'likes' ? (
                  <>
                    {ledger.likesAndSaves?.likes?.map((l: any) => {
                      const title = l.caption?.trim() || l.title?.trim() || `@${l.ownerUsername}'s Reel`;
                      return (
                        <View key={l.id} style={[adminStyles.rowItem, { gap: 12, alignItems: 'center' }]}>
                          {renderThumb(l.thumbnailUrl, l.videoUrl, { w: 48, h: 66 }, () =>
                            l.videoUrl
                              ? setPreviewMedia({
                                  kind: 'liked_reel',
                                  title,
                                  subtitle: `Liked • By @${l.ownerUsername}`,
                                  videoUrl: l.videoUrl,
                                  thumbnailUrl: l.thumbnailUrl,
                                })
                              : undefined
                          )}
                          <View style={{ flex: 1 }}>
                            <Text style={[adminStyles.itemTitle, { color: '#FDA4AF' }]} numberOfLines={1}>
                              ♥ Liked: {title}
                            </Text>
                            <Text style={adminStyles.itemSub}>
                              By @{l.ownerUsername} • {new Date(l.createdAt).toLocaleString()}
                            </Text>
                          </View>
                          {l.videoUrl ? (
                            <TouchableOpacity
                              style={[adminStyles.smallBtn, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                              onPress={() =>
                                setPreviewMedia({
                                  kind: 'liked_reel',
                                  title,
                                  subtitle: `Liked • By @${l.ownerUsername}`,
                                  videoUrl: l.videoUrl,
                                  thumbnailUrl: l.thumbnailUrl,
                                })
                              }
                            >
                              <Play size={12} color="#FFFFFF" />
                              <Text style={adminStyles.smallBtnText}>Watch</Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      );
                    })}
                    {ledger.likesAndSaves?.saves?.map((s: any) => {
                      const title = s.caption?.trim() || s.title?.trim() || `@${s.ownerUsername}'s Reel`;
                      return (
                        <View key={s.id} style={[adminStyles.rowItem, { gap: 12, alignItems: 'center' }]}>
                          {renderThumb(s.thumbnailUrl, s.videoUrl, { w: 48, h: 66 }, () =>
                            s.videoUrl
                              ? setPreviewMedia({
                                  kind: 'saved_reel',
                                  title,
                                  subtitle: `Saved • By @${s.ownerUsername}`,
                                  videoUrl: s.videoUrl,
                                  thumbnailUrl: s.thumbnailUrl,
                                })
                              : undefined
                          )}
                          <View style={{ flex: 1 }}>
                            <Text style={[adminStyles.itemTitle, { color: '#7DD3FC' }]} numberOfLines={1}>
                              ★ Saved: {title}
                            </Text>
                            <Text style={adminStyles.itemSub}>
                              By @{s.ownerUsername} • {new Date(s.createdAt).toLocaleString()}
                            </Text>
                          </View>
                          {s.videoUrl ? (
                            <TouchableOpacity
                              style={[adminStyles.smallBtn, { flexDirection: 'row', alignItems: 'center', gap: 4 }]}
                              onPress={() =>
                                setPreviewMedia({
                                  kind: 'saved_reel',
                                  title,
                                  subtitle: `Saved • By @${s.ownerUsername}`,
                                  videoUrl: s.videoUrl,
                                  thumbnailUrl: s.thumbnailUrl,
                                })
                              }
                            >
                              <Play size={12} color="#FFFFFF" />
                              <Text style={adminStyles.smallBtnText}>Watch</Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      );
                    })}
                    {!ledger.likesAndSaves?.likes?.length && !ledger.likesAndSaves?.saves?.length && (
                      <Text style={[adminStyles.itemSub, { paddingVertical: 18, textAlign: 'center' }]}>
                        No likes or saves yet.
                      </Text>
                    )}
                  </>
                ) : (
                  <>
                    {ledger.moderation?.actions?.map((a: any) => (
                      <View key={a.id} style={adminStyles.rowItem}>
                        <View style={{ flex: 1 }}>
                          <Text style={[adminStyles.itemTitle, { color: '#FBBF24' }]}>{a.actionType}</Text>
                          <Text style={adminStyles.itemSub}>
                            {a.notes || a.targetType} • {new Date(a.createdAt).toLocaleString()}
                          </Text>
                        </View>
                      </View>
                    ))}
                    {ledger.moderation?.reportsAgainst?.map((rep: any) => (
                      <View key={rep.id} style={adminStyles.rowItem}>
                        <View style={{ flex: 1 }}>
                          <Text style={[adminStyles.itemTitle, { color: '#F87171' }]}>
                            Report Against Account ({rep.targetType}): {rep.reason}
                          </Text>
                          <Text style={adminStyles.itemSub}>
                            Status: {rep.status} • {new Date(rep.createdAt).toLocaleString()}
                          </Text>
                        </View>
                      </View>
                    ))}
                    {!ledger.moderation?.actions?.length && !ledger.moderation?.reportsAgainst?.length && (
                      <Text style={[adminStyles.itemSub, { paddingVertical: 18, textAlign: 'center' }]}>
                        Clean moderation record — no warnings or reports.
                      </Text>
                    )}
                  </>
                )}
              </ScrollView>
            </View>
          </View>
        ) : null}
      </Modal>
    </View>
  );
};

// ============================================================================
// 03. VIDEO & CONTENT MANAGEMENT
// ============================================================================
export const VideosView: React.FC<{
  videos: AdminVideoRecord[];
  onUpdateVideoStatus: (id: string, status: AdminVideoRecord['status']) => void;
  onEditVideoMeta: (id: string, title: string, category: string, hashtags: string[]) => void;
  onCreateContent?: (payload: {
    kind: 'video' | 'image' | 'story';
    caption: string;
    category: string;
    hashtags: string;
    mediaUrl: string;
    thumbnailUrl: string;
    isFeatured: boolean;
    mediaFile?: File | null;
  }) => Promise<void>;
  onDeleteVideo?: (id: string) => void;
  onToggleFeatured?: (id: string, isFeatured: boolean) => void;
}> = ({ videos, onUpdateVideoStatus, onEditVideoMeta, onCreateContent, onDeleteVideo, onToggleFeatured }) => {
  const [filter, setFilter] = useState<'all' | 'published' | 'reported' | 'restricted' | 'removed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewVideo, setPreviewVideo] = useState<AdminVideoRecord | null>(null);
  const [editingVideo, setEditingVideo] = useState<AdminVideoRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editTags, setEditTags] = useState('');

  // Create / Publish to Live App modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newKind, setNewKind] = useState<'video' | 'image' | 'story'>('video');
  const [newCaption, setNewCaption] = useState('');
  const [newCategory, setNewCategory] = useState('Featured');
  const [newHashtags, setNewHashtags] = useState('#besides #trending');
  const [newMediaUrl, setNewMediaUrl] = useState('');
  const [newThumbUrl, setNewThumbUrl] = useState('');
  const [newFeatured, setNewFeatured] = useState(true);
  const [newFile, setNewFile] = useState<File | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  const handlePublish = async () => {
    if (!onCreateContent) return;
    if (!newMediaUrl.trim() && !newFile) {
      setPublishError('Please select a file or paste a media URL.');
      return;
    }
    setPublishError(null);
    setIsPublishing(true);
    try {
      await onCreateContent({
        kind: newKind,
        caption: newCaption.trim() || 'Published from Besides Admin',
        category: newCategory.trim() || 'Featured',
        hashtags: newHashtags,
        mediaUrl: newMediaUrl.trim(),
        thumbnailUrl: newThumbUrl.trim(),
        isFeatured: newFeatured,
        mediaFile: newFile,
      });
      setShowCreateModal(false);
      setNewCaption('');
      setNewMediaUrl('');
      setNewThumbUrl('');
      setNewFile(null);
    } catch (err: any) {
      setPublishError(err?.response?.data?.message || err?.message || 'Failed to publish');
    } finally {
      setIsPublishing(false);
    }
  };

  const qVideo = searchQuery.trim().toLowerCase();
  const filtered = videos.filter((v) => {
    const matchStatus = filter === 'all' ? true : v.status === filter;
    if (!matchStatus) return false;
    if (!qVideo) return true;
    return (
      v.username.toLowerCase().includes(qVideo) ||
      v.title.toLowerCase().includes(qVideo) ||
      v.category.toLowerCase().includes(qVideo) ||
      v.hashtags.some((h) => h.toLowerCase().includes(qVideo))
    );
  });
  const countByStatus = (st: 'all' | 'published' | 'reported' | 'restricted' | 'removed') =>
    st === 'all' ? videos.length : videos.filter((v) => v.status === st).length;

  const startEdit = (v: AdminVideoRecord) => {
    setEditingVideo(v);
    setEditTitle(v.title);
    setEditCategory(v.category);
    setEditTags(v.hashtags.join(' '));
  };

  const saveEdit = () => {
    if (!editingVideo) return;
    const tags = editTags
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith('#') ? t : `#${t}`));
    onEditVideoMeta(editingVideo.id, editTitle, editCategory, tags);
    setEditingVideo(null);
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <Text style={adminStyles.sectionTitle}>Videos & Moments Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Publish directly to AWS S3 & sync live to the main website, or moderate existing items
          </Text>
        </View>
        {onCreateContent && (
          <TouchableOpacity
            style={adminStyles.primarySmallBtn}
            onPress={() => setShowCreateModal(true)}
          >
            <Plus size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Publish to Live App</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={adminStyles.filterBar}>
        <View style={adminStyles.searchBox}>
          <Search size={15} color={darkPalette.textSecondary} />
          <TextInput
            style={adminStyles.searchInput}
            placeholder="Search by @creator, caption, or #hashtag..."
            placeholderTextColor={darkPalette.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>
        {(['all', 'published', 'reported', 'restricted', 'removed'] as const).map((f) => (
          <TouchableOpacity
            key={f}
            onPress={() => setFilter(f)}
            style={[adminStyles.chipBtn, filter === f && adminStyles.chipBtnActive]}
          >
            <Text style={[adminStyles.chipText, filter === f && adminStyles.chipTextActive]}>
              {f.toUpperCase()} ({countByStatus(f)})
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={adminStyles.panelCard}>
        {filtered.map((v) => {
          const st = statusColors[v.status] || statusColors.published;
          return (
            <View key={v.id} style={adminStyles.rowItem}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 200, maxWidth: '100%' }}>
                <TouchableOpacity onPress={() => v.videoUrl && setPreviewVideo(v)} activeOpacity={0.85}>
                  <Image source={{ uri: v.thumbnailUrl }} style={adminStyles.thumb} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={adminStyles.itemTitle} numberOfLines={1}>
                      {v.title || `@${v.username}'s Reel`}
                    </Text>
                    {v.isFeatured ? (
                      <View style={[adminStyles.badge, { backgroundColor: 'rgba(245, 158, 11, 0.2)' }]}>
                        <Text style={[adminStyles.badgeText, { color: '#FBBF24', fontSize: 9.5 }]}>FEATURED</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={adminStyles.itemSub}>
                    @{v.username} • {v.category} • {v.duration} • {v.uploadedAt}
                    {v.hashtags.length ? ` • ${v.hashtags.join(' ')}` : ''}
                  </Text>
                  <Text style={{ color: darkPalette.textMuted, fontSize: 11.5, marginTop: 3 }}>
                    Views: {v.views.toLocaleString()} • Likes: {v.likes.toLocaleString()} • Comments: {v.comments} • Video Replies: {v.replies}
                  </Text>
                  {v.reportReason && (
                    <Text style={{ color: '#F87171', fontSize: 11.5, marginTop: 2 }}>
                      Report: {v.reportReason}
                    </Text>
                  )}
                </View>
              </View>

              <View style={adminStyles.actionRow}>
                <View style={[adminStyles.badge, { backgroundColor: st.bg }]}>
                  <Text style={[adminStyles.badgeText, { color: st.text }]}>{v.status}</Text>
                </View>
                {v.videoUrl ? (
                  <TouchableOpacity style={[adminStyles.smallBtn, { borderColor: 'rgba(0,210,255,0.45)' }]} onPress={() => setPreviewVideo(v)}>
                    <Play size={13} color={darkPalette.accentCyan} />
                    <Text style={adminStyles.smallBtnText}>Play</Text>
                  </TouchableOpacity>
                ) : null}
                {onToggleFeatured ? (
                  <TouchableOpacity
                    style={[adminStyles.smallBtn, v.isFeatured && { borderColor: '#F59E0B' }]}
                    onPress={() => onToggleFeatured(v.id, !v.isFeatured)}
                  >
                    <Text style={adminStyles.smallBtnText}>{v.isFeatured ? 'Unfeature' : 'Feature'}</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity style={adminStyles.smallBtn} onPress={() => startEdit(v)}>
                  <Edit3 size={13} color="#FFFFFF" />
                  <Text style={adminStyles.smallBtnText}>Edit Meta</Text>
                </TouchableOpacity>
                {v.status !== 'published' && (
                  <TouchableOpacity style={adminStyles.smallBtn} onPress={() => onUpdateVideoStatus(v.id, 'published')}>
                    <CheckCircle2 size={13} color={darkPalette.success} />
                    <Text style={adminStyles.smallBtnText}>Approve</Text>
                  </TouchableOpacity>
                )}
                {v.status !== 'restricted' && (
                  <TouchableOpacity style={adminStyles.smallBtn} onPress={() => onUpdateVideoStatus(v.id, 'restricted')}>
                    <ShieldAlert size={13} color="#FBBF24" />
                    <Text style={adminStyles.smallBtnText}>Restrict</Text>
                  </TouchableOpacity>
                )}
                {v.status !== 'removed' && (
                  <TouchableOpacity
                    style={adminStyles.smallBtn}
                    onPress={() => (onDeleteVideo ? onDeleteVideo(v.id) : onUpdateVideoStatus(v.id, 'removed'))}
                  >
                    <Trash2 size={13} color="#F87171" />
                    <Text style={adminStyles.smallBtnText}>Remove</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })}
      </View>

      {showCreateModal && (
        <View style={adminStyles.modalOverlay}>
          <View style={adminStyles.modalBox}>
            <Text style={adminStyles.panelTitle}>Publish Live to Main Website</Text>
            <Text style={{ color: darkPalette.textMuted, fontSize: 12, marginBottom: 12 }}>
              Uploads media to AWS S3 and syncs immediately to the Main App feed, Reels, or Stories.
            </Text>

            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              {([
                { id: 'video', label: 'Reel / Video' },
                { id: 'image', label: 'Feed Post' },
                { id: 'story', label: '24h Story' },
              ] as const).map((k) => (
                <TouchableOpacity
                  key={k.id}
                  onPress={() => setNewKind(k.id)}
                  style={[adminStyles.chipBtn, newKind === k.id && adminStyles.chipBtnActive]}
                >
                  <Text style={[adminStyles.chipText, newKind === k.id && adminStyles.chipTextActive]}>
                    {k.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={adminStyles.inputLabel}>Upload File (S3) or Paste Media URL</Text>
            {typeof document !== 'undefined' && (
              <View style={{ marginBottom: 8 }}>
                <input
                  type="file"
                  accept={newKind === 'image' ? 'image/*' : 'video/*,image/*'}
                  onChange={(e: any) => setNewFile(e.target?.files?.[0] || null)}
                  style={{ color: '#FFFFFF', fontSize: 12 }}
                />
              </View>
            )}
            <TextInput
              style={adminStyles.textInputBox}
              placeholder="https://... (optional if uploading file above)"
              placeholderTextColor={darkPalette.textMuted}
              value={newMediaUrl}
              onChangeText={setNewMediaUrl}
            />

            {newKind !== 'story' && (
              <>
                <Text style={adminStyles.inputLabel}>Thumbnail URL (optional)</Text>
                <TextInput
                  style={adminStyles.textInputBox}
                  placeholder="https://..."
                  placeholderTextColor={darkPalette.textMuted}
                  value={newThumbUrl}
                  onChangeText={setNewThumbUrl}
                />
              </>
            )}

            <Text style={adminStyles.inputLabel}>Caption</Text>
            <TextInput
              style={adminStyles.textInputBox}
              placeholder="Write a caption..."
              placeholderTextColor={darkPalette.textMuted}
              value={newCaption}
              onChangeText={setNewCaption}
            />

            {newKind !== 'story' && (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={adminStyles.inputLabel}>Category</Text>
                  <TextInput style={adminStyles.textInputBox} value={newCategory} onChangeText={setNewCategory} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={adminStyles.inputLabel}>Hashtags</Text>
                  <TextInput style={adminStyles.textInputBox} value={newHashtags} onChangeText={setNewHashtags} />
                </View>
              </View>
            )}

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 13 }}>Pin as Featured on Main App</Text>
              <Switch value={newFeatured} onValueChange={setNewFeatured} />
            </View>

            {publishError && (
              <Text style={{ color: '#F87171', fontSize: 12, marginTop: 8 }}>{publishError}</Text>
            )}

            <View style={[adminStyles.actionRow, { marginTop: 18, justifyContent: 'flex-end' }]}>
              <TouchableOpacity style={adminStyles.smallBtn} onPress={() => setShowCreateModal(false)}>
                <Text style={adminStyles.smallBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[adminStyles.primarySmallBtn, isPublishing && { opacity: 0.6 }]}
                onPress={handlePublish}
                disabled={isPublishing}
              >
                <Upload size={13} color="#FFFFFF" />
                <Text style={adminStyles.smallBtnText}>{isPublishing ? 'Publishing...' : 'Publish Live'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {previewVideo && previewVideo.videoUrl && (
        <View style={adminStyles.modalOverlay}>
          <View style={adminStyles.modalBox}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={adminStyles.panelTitle} numberOfLines={1}>
                  {previewVideo.title || `@${previewVideo.username}'s Reel`}
                </Text>
                <Text style={adminStyles.itemSub}>
                  @{previewVideo.username} • {previewVideo.duration} • {previewVideo.views} views • {previewVideo.replies} replies
                </Text>
              </View>
              <TouchableOpacity onPress={() => setPreviewVideo(null)}>
                <X size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <View style={{ width: '100%', height: 380, borderRadius: 14, overflow: 'hidden', backgroundColor: '#000000' }}>
              {/* @ts-ignore web video playback inside admin modal */}
              <video
                src={previewVideo.videoUrl}
                poster={previewVideo.thumbnailUrl || undefined}
                controls
                autoPlay
                playsInline
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            </View>
          </View>
        </View>
      )}

      {editingVideo && (
        <View style={adminStyles.modalOverlay}>
          <View style={adminStyles.modalBox}>
            <Text style={adminStyles.panelTitle}>Edit Caption, Category & Hashtags</Text>
            <Text style={adminStyles.inputLabel}>Caption / Title</Text>
            <TextInput style={adminStyles.textInputBox} value={editTitle} onChangeText={setEditTitle} />
            <Text style={adminStyles.inputLabel}>Category</Text>
            <TextInput style={adminStyles.textInputBox} value={editCategory} onChangeText={setEditCategory} />
            <Text style={adminStyles.inputLabel}>Hashtags</Text>
            <TextInput style={adminStyles.textInputBox} value={editTags} onChangeText={setEditTags} />
            <View style={[adminStyles.actionRow, { marginTop: 18, justifyContent: 'flex-end' }]}>
              <TouchableOpacity style={adminStyles.smallBtn} onPress={() => setEditingVideo(null)}>
                <Text style={adminStyles.smallBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={saveEdit}>
                <Text style={adminStyles.smallBtnText}>Save Changes</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </View>
  );
};

// ============================================================================
// 04. VOICE BIOS & PROFILE PICTURES MODERATION
// ============================================================================
export const VoiceBiosView: React.FC<{
  voiceBios: AdminVoiceBioRecord[];
  onUpdateVoiceBioStatus: (id: string, status: AdminVoiceBioRecord['status']) => void;
}> = ({ voiceBios, onUpdateVoiceBioStatus }) => {
  const [tab, setTab] = useState<'avatars' | 'voice_bios'>('avatars');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [liveVoiceBios, setLiveVoiceBios] = useState<any[] | null>(null);
  const [avatars, setAvatars] = useState<any[]>([]);
  const [avatarSearch, setAvatarSearch] = useState('');
  const [notice, setNotice] = useState('');

  const loadAvatars = async (q = '') => {
    try {
      const rows = await adminApi.getAvatars(q);
      if (Array.isArray(rows)) setAvatars(rows);
    } catch {}
  };

  useEffect(() => {
    loadAvatars();
    adminApi
      .getVoiceBios()
      .then((rows) => {
        if (Array.isArray(rows)) {
          setLiveVoiceBios(
            rows.map((r: any) => ({
              id: r.id,
              userId: r.userId,
              username: r.user?.username || 'user',
              fullName: r.user?.fullName || 'User',
              avatarUrl:
                r.user?.profile?.avatarUrl ||
                'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300',
              audioUrl: r.audioUrl,
              durationSec: r.duration || r.durationSec || 10,
              plays: r.playCount || 0,
              status: 'active' as const,
              updatedAt: r.updatedAt ? new Date(r.updatedAt).toLocaleDateString() : 'Recent',
            }))
          );
        }
      })
      .catch(() => {});
  }, []);

  const displayList = liveVoiceBios !== null ? liveVoiceBios : voiceBios;

  const handleResetAvatar = async (userId: string, username: string) => {
    try {
      await adminApi.resetUserAvatar(userId);
      setAvatars((prev) => prev.filter((a) => a.id !== userId));
      setNotice(`Reset profile picture for @${username}.`);
      setTimeout(() => setNotice(''), 2500);
    } catch {}
  };

  const handleDeleteVoiceBio = async (id: string) => {
    try {
      await adminApi.deleteVoiceBio(id);
      if (liveVoiceBios !== null) {
        setLiveVoiceBios((prev) => (prev ? prev.filter((v) => v.id !== id) : prev));
      }
      onUpdateVoiceBioStatus(id, 'removed');
    } catch {
      onUpdateVoiceBioStatus(id, 'removed');
    }
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Voice Bios & Profile Pictures</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Moderate user profile photos and listen to recorded Voice Bios
          </Text>
        </View>
      </View>

      {notice ? (
        <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 10, padding: 10, marginBottom: 12 }}>
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{notice}</Text>
        </View>
      ) : null}

      <View style={adminStyles.filterBar}>
        <TouchableOpacity
          onPress={() => setTab('avatars')}
          style={[adminStyles.chipBtn, tab === 'avatars' && adminStyles.chipBtnActive]}
        >
          <Text style={[adminStyles.chipText, tab === 'avatars' && adminStyles.chipTextActive]}>
            Profile Pictures ({avatars.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTab('voice_bios')}
          style={[adminStyles.chipBtn, tab === 'voice_bios' && adminStyles.chipBtnActive]}
        >
          <Text style={[adminStyles.chipText, tab === 'voice_bios' && adminStyles.chipTextActive]}>
            Voice Bios ({displayList.length})
          </Text>
        </TouchableOpacity>
      </View>

      {tab === 'avatars' ? (
        <View style={adminStyles.panelCard}>
          <View style={[adminStyles.searchBox, { marginBottom: 14, maxWidth: 360 }]}>
            <Search size={15} color={darkPalette.textSecondary} />
            <TextInput
              style={adminStyles.searchInput}
              placeholder="Search user by name or @username..."
              placeholderTextColor={darkPalette.textMuted}
              value={avatarSearch}
              onChangeText={(val) => {
                setAvatarSearch(val);
                void loadAvatars(val);
              }}
            />
          </View>
          {avatars.length === 0 ? (
            <Text style={[adminStyles.itemSub, { paddingVertical: 20, textAlign: 'center' }]}>
              No custom profile pictures found.
            </Text>
          ) : (
            avatars.map((u) => (
              <View key={u.id} style={adminStyles.rowItem}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                  <Image source={{ uri: u.profile?.avatarUrl }} style={adminStyles.avatar} />
                  <View>
                    <Text style={adminStyles.itemTitle}>{u.fullName}</Text>
                    <Text style={adminStyles.itemSub}>@{u.username} • Joined {new Date(u.createdAt).toLocaleDateString()}</Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.5)' }]}
                  onPress={() => handleResetAvatar(u.id, u.username)}
                >
                  <Trash2 size={13} color="#F87171" />
                  <Text style={adminStyles.smallBtnText}>Reset Avatar</Text>
                </TouchableOpacity>
              </View>
            ))
          )}
        </View>
      ) : (
      <View style={adminStyles.panelCard}>
        {displayList.length === 0 ? (
          <View style={{ paddingVertical: 28, alignItems: 'center' }}>
            <Mic size={28} color={darkPalette.textMuted} />
            <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700', marginTop: 10 }}>
              No Voice Bios yet
            </Text>
            <Text style={{ color: darkPalette.textMuted, fontSize: 12.5, marginTop: 4 }}>
              When users record a Voice Bio in their Profile, it will appear here for playback and moderation.
            </Text>
          </View>
        ) : (
          displayList.map((vb: any) => {
          const st = statusColors[vb.status] || statusColors.active;
          const isPlaying = playingId === vb.id;
          return (
            <View key={vb.id} style={adminStyles.rowItem}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 230 }}>
                <Image source={{ uri: vb.avatarUrl }} style={adminStyles.avatar} />
                <View style={{ flex: 1 }}>
                  <Text style={adminStyles.itemTitle}>{vb.fullName} (@{vb.username})</Text>
                  <Text style={adminStyles.itemSub}>
                    Duration: {Math.round(vb.durationSec)}s • Updated {vb.updatedAt}
                  </Text>
                  {vb.reportReason && (
                    <Text style={{ color: '#F87171', fontSize: 11.5, marginTop: 2 }}>
                      Reported: {vb.reportReason}
                    </Text>
                  )}
                  {isPlaying && vb.audioUrl ? (
                    <View style={{ marginTop: 6 }}>
                      {/* @ts-ignore web audio playback */}
                      <audio src={vb.audioUrl} controls autoPlay style={{ height: 32, maxWidth: 260 }} />
                    </View>
                  ) : null}
                </View>
              </View>

              <View style={adminStyles.actionRow}>
                <TouchableOpacity
                  style={[adminStyles.smallBtn, isPlaying && { borderColor: darkPalette.primary }]}
                  onPress={() => setPlayingId(isPlaying ? null : vb.id)}
                >
                  {isPlaying ? <Pause size={13} color={darkPalette.primaryLight} /> : <Play size={13} color="#FFFFFF" />}
                  <Text style={adminStyles.smallBtnText}>{isPlaying ? 'Pause' : 'Play Bio'}</Text>
                </TouchableOpacity>
                <View style={[adminStyles.badge, { backgroundColor: st.bg }]}>
                  <Text style={[adminStyles.badgeText, { color: st.text }]}>{vb.status}</Text>
                </View>
                {vb.status !== 'active' && (
                  <TouchableOpacity style={adminStyles.smallBtn} onPress={() => onUpdateVoiceBioStatus(vb.id, 'active')}>
                    <CheckCircle2 size={13} color={darkPalette.success} />
                    <Text style={adminStyles.smallBtnText}>Approve</Text>
                  </TouchableOpacity>
                )}
                {vb.status !== 'removed' && (
                  <TouchableOpacity style={adminStyles.smallBtn} onPress={() => handleDeleteVoiceBio(vb.id)}>
                    <Trash2 size={13} color="#F87171" />
                    <Text style={adminStyles.smallBtnText}>Remove</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })
        )}
      </View>
      )}
    </View>
  );
};

// ============================================================================
// 05. FEED & ALGORITHM MANAGEMENT
// ============================================================================
export const FeedAlgoView: React.FC = () => {
  const [forYouEnabled, setForYouEnabled] = useState(true);
  const [preventDuplicates, setPreventDuplicates] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [strategyMode, setStrategyMode] = useState<'Balanced' | 'Trending' | 'Newest' | 'Replies'>('Balanced');
  const [history, setHistory] = useState<any[]>([]);
  const [weights, setWeights] = useState({
    watchTime: 20,
    completionRate: 30,
    videoReplies: 25,
    likesShares: 15,
    recency: 48,
    locationBoost: 12,
    diversityPenalty: 3,
    explorationBoost: 14,
    replyLikeWeight: 20,
    replyRelevanceWeight: 18,
    replyFreshnessHours: 72,
    searchKeywordWeight: 20,
    searchExactMatchBoost: 50,
    searchFreshnessWeight: 8,
  });
  const [livePerf, setLivePerf] = useState({
    impressions: 0,
    completionRate: 0,
    skipRate: 0,
    modelVersion: 'rule-v2-pg',
  });
  const [savedNotice, setSavedNotice] = useState('');

  const loadAlgo = async () => {
    try {
      const res = await adminApi.getAlgorithm();
      const a = res?.active;
      if (a) {
        setForYouEnabled(a.forYouEnabled !== false);
        setPreventDuplicates(a.preventDuplicates !== false);
        setWeights({
          watchTime: Math.round((a.viewWeight ?? 0.2) * 100),
          completionRate: Math.round((a.shareWeight ?? 3.0) * 10),
          videoReplies: Math.round((a.replyWeight ?? 2.5) * 10),
          likesShares: Math.round((a.likeWeight ?? 1.5) * 10),
          recency: Math.max(1, Math.round(96 - (a.recencyDecayHours ?? 48))),
          locationBoost: Math.round((a.locationBoostWeight ?? 1.2) * 10),
          diversityPenalty: Math.round((a.diversityPenalty ?? 0.3) * 10),
          explorationBoost: Math.round((a.explorationBoost ?? 1.4) * 10),
          replyLikeWeight: Math.round((a.replyLikeWeight ?? 2.0) * 10),
          replyRelevanceWeight: Math.round((a.replyRelevanceWeight ?? 1.8) * 10),
          replyFreshnessHours: Math.round(a.replyFreshnessHours ?? 72),
          searchKeywordWeight: Math.round((a.searchKeywordWeight ?? 2.0) * 10),
          searchExactMatchBoost: Math.round((a.searchExactMatchBoost ?? 5.0) * 10),
          searchFreshnessWeight: Math.round((a.searchFreshnessWeight ?? 0.8) * 10),
        });
        setLivePerf((prev) => ({ ...prev, modelVersion: a.modelVersion || 'rule-v2-pg' }));
      }
      if (Array.isArray(res?.history)) setHistory(res.history);
    } catch {}
  };

  useEffect(() => {
    loadAlgo();
    adminApi
      .getAnalytics('30d')
      .then((res) => {
        if (res?.metrics) {
          setLivePerf((prev) => ({
            ...prev,
            impressions: res.metrics.impressions ?? 0,
            completionRate: res.metrics.completionRate ?? 0,
            skipRate: res.metrics.skipRate ?? 0,
          }));
        }
      })
      .catch(() => {});
  }, []);

  const applyStrategy = (mode: 'Balanced' | 'Trending' | 'Newest' | 'Replies') => {
    setStrategyMode(mode);
    if (mode === 'Balanced') {
      setWeights((prev) => ({ ...prev, watchTime: 20, completionRate: 30, videoReplies: 25, likesShares: 15, recency: 48, explorationBoost: 14 }));
    } else if (mode === 'Trending') {
      setWeights((prev) => ({ ...prev, watchTime: 30, completionRate: 45, videoReplies: 25, likesShares: 25, recency: 36, explorationBoost: 10 }));
    } else if (mode === 'Newest') {
      setWeights((prev) => ({ ...prev, watchTime: 10, completionRate: 20, videoReplies: 20, likesShares: 10, recency: 80, explorationBoost: 24 }));
    } else {
      setWeights((prev) => ({ ...prev, watchTime: 15, completionRate: 25, videoReplies: 55, likesShares: 15, recency: 52, replyLikeWeight: 35 }));
    }
  };

  const adjustWeight = (key: keyof typeof weights, delta: number) => {
    setWeights((prev) => ({
      ...prev,
      [key]: Math.max(0, Math.min(200, prev[key] + delta)),
    }));
  };

  const handleSaveAlgo = async () => {
    try {
      await adminApi.updateAlgorithm({
        name: `${strategyMode} Mode Update`,
        forYouEnabled,
        viewWeight: Number((weights.watchTime / 100).toFixed(2)),
        shareWeight: Number((weights.completionRate / 10).toFixed(2)),
        replyWeight: Number((weights.videoReplies / 10).toFixed(2)),
        likeWeight: Number((weights.likesShares / 10).toFixed(2)),
        recencyDecayHours: Math.max(6, Math.round(96 - weights.recency)),
        locationBoostWeight: Number((weights.locationBoost / 10).toFixed(2)),
        diversityPenalty: Number((weights.diversityPenalty / 10).toFixed(2)),
        preventDuplicates,
        explorationBoost: Number((weights.explorationBoost / 10).toFixed(2)),
        replyLikeWeight: Number((weights.replyLikeWeight / 10).toFixed(2)),
        replyRelevanceWeight: Number((weights.replyRelevanceWeight / 10).toFixed(2)),
        replyFreshnessHours: Math.max(6, weights.replyFreshnessHours),
        searchKeywordWeight: Number((weights.searchKeywordWeight / 10).toFixed(2)),
        searchExactMatchBoost: Number((weights.searchExactMatchBoost / 10).toFixed(2)),
        searchFreshnessWeight: Number((weights.searchFreshnessWeight / 10).toFixed(2)),
      });
      await loadAlgo();
      setSavedNotice('Saved & live on the For You feed!');
      setTimeout(() => setSavedNotice(''), 2500);
    } catch {
      setSavedNotice('Failed to save changes.');
    }
  };

  const handleRestore = async (id: string) => {
    try {
      await adminApi.restoreAlgorithm(id);
      await loadAlgo();
      setSavedNotice('Restored previous feed configuration!');
      setTimeout(() => setSavedNotice(''), 2500);
    } catch {}
  };

  const renderWeightRow = (item: {
    key: keyof typeof weights;
    label: string;
    desc: string;
    accent: string;
    max?: number;
    unit?: string;
  }) => {
    const maxVal = item.max || 100;
    const pct = Math.min(100, Math.max(4, Math.round((weights[item.key] / maxVal) * 100)));
    return (
      <View
        key={item.key}
        style={{
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderBottomColor: 'rgba(255,255,255,0.06)',
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={adminStyles.itemTitle}>{item.label}</Text>
            <Text style={adminStyles.itemSub}>{item.desc}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: 12, padding: 4, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}>
            <TouchableOpacity
              style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.06)' }}
              onPress={() => adjustWeight(item.key, -5)}
            >
              <Text style={{ color: '#CBD5E1', fontSize: 12, fontWeight: '800' }}>-5</Text>
            </TouchableOpacity>
            <Text style={{ color: item.accent, fontWeight: '900', fontSize: 14, minWidth: 48, textAlign: 'center' }}>
              {weights[item.key]}{item.unit || ''}
            </Text>
            <TouchableOpacity
              style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.06)' }}
              onPress={() => adjustWeight(item.key, 5)}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>+5</Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.07)', marginTop: 8, overflow: 'hidden' }}>
          <View style={{ width: `${pct}%`, height: '100%', borderRadius: 3, backgroundColor: item.accent }} />
        </View>
      </View>
    );
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Feed &amp; Algorithms</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Choose how the For You feed orders Reels for your users — changes go live immediately
          </Text>
        </View>
        <View style={adminStyles.actionRow}>
          <TouchableOpacity style={adminStyles.smallBtn} onPress={() => applyStrategy('Balanced')}>
            <Text style={adminStyles.smallBtnText}>Reset Balanced</Text>
          </TouchableOpacity>
          <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={handleSaveAlgo}>
            <Sliders size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Save Feed Settings</Text>
          </TouchableOpacity>
        </View>
      </View>

      {savedNotice ? (
        <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 10, padding: 10, marginBottom: 14 }}>
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{savedNotice}</Text>
        </View>
      ) : null}

      {/* Simple Live Stats */}
      <View style={adminStyles.statsGrid}>
        <View style={[adminStyles.statCard, { borderColor: 'rgba(16, 185, 129, 0.35)' }]}>
          <Text style={adminStyles.statLabel}>Feed Engine</Text>
          <Text style={adminStyles.statValue}>{forYouEnabled ? 'Smart Rank' : 'Newest First'}</Text>
          <Text style={adminStyles.statDelta}>{livePerf.impressions.toLocaleString()} views (30d)</Text>
        </View>
        <View style={[adminStyles.statCard, { borderColor: 'rgba(0, 210, 255, 0.3)' }]}>
          <Text style={adminStyles.statLabel}>Finished Watching</Text>
          <Text style={adminStyles.statValue}>{livePerf.completionRate}%</Text>
          <Text style={adminStyles.statDelta}>Reels watched to completion</Text>
        </View>
        <View style={[adminStyles.statCard, { borderColor: 'rgba(224, 40, 125, 0.3)' }]}>
          <Text style={adminStyles.statLabel}>Quick Skips</Text>
          <Text style={adminStyles.statValue}>{livePerf.skipRate}%</Text>
          <Text style={adminStyles.statDelta}>Swiped away under 2.5s</Text>
        </View>
      </View>

      {/* 1-Click Strategy Modes */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>1. Pick a Feed Strategy (1-Click Preset)</Text>
        <Text style={adminStyles.panelSubtitle}>Start with a simple mode, then click Save Feed Settings</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
          {([
            { id: 'Balanced', desc: 'Mix of trending, fresh posts & replies' },
            { id: 'Trending', desc: 'Most watched & shared Reels first' },
            { id: 'Newest', desc: 'Prioritize freshly uploaded Reels' },
            { id: 'Replies', desc: 'Highlight Reels with video replies' },
          ] as const).map((m) => (
            <TouchableOpacity
              key={m.id}
              onPress={() => applyStrategy(m.id)}
              style={{
                flex: 1,
                minWidth: 160,
                padding: 12,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: strategyMode === m.id ? darkPalette.primary : 'rgba(255,255,255,0.1)',
                backgroundColor: strategyMode === m.id ? 'rgba(224, 40, 125, 0.14)' : 'rgba(255,255,255,0.03)',
              }}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13.5 }}>{m.id}</Text>
              <Text style={{ color: darkPalette.textSecondary, fontSize: 11.5, marginTop: 4 }}>{m.desc}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* 3 Essential Simple Controls */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>2. Essential Controls</Text>
        <View style={adminStyles.rowItem}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={adminStyles.itemTitle}>Smart "For You" Ranking</Text>
            <Text style={adminStyles.itemSub}>When OFF, the home feed shows Reels strictly in newest-first order</Text>
          </View>
          <Switch value={forYouEnabled} onValueChange={setForYouEnabled} trackColor={{ true: darkPalette.primary, false: '#334155' }} />
        </View>
        <View style={adminStyles.rowItem}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={adminStyles.itemTitle}>Avoid Repeating Seen Reels</Text>
            <Text style={adminStyles.itemSub}>Reduces duplicate videos when users swipe down to refresh</Text>
          </View>
          <Switch value={preventDuplicates} onValueChange={setPreventDuplicates} trackColor={{ true: darkPalette.primary, false: '#334155' }} />
        </View>
      </View>

      {/* Collapsed Advanced Tuning & Version History */}
      <View style={adminStyles.panelCard}>
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          onPress={() => setShowAdvanced((v) => !v)}
        >
          <View>
            <Text style={adminStyles.panelTitle}>Advanced Tuning &amp; Version History</Text>
            <Text style={adminStyles.panelSubtitle}>All 17 live ranking weights &amp; 1-click rollback (optional)</Text>
          </View>
          <Text style={{ color: darkPalette.accentCyan, fontWeight: '800', fontSize: 12.5 }}>
            {showAdvanced ? 'Hide ▲' : 'Show ▼'}
          </Text>
        </TouchableOpacity>

        {showAdvanced && (
          <View style={{ marginTop: 12 }}>
            {[
              { key: 'watchTime' as const, label: 'Watch Time Weight', desc: 'Rewards Reels holding viewer attention', accent: '#00D2FF', max: 100 },
              { key: 'completionRate' as const, label: 'Shares / Completion Weight', desc: 'Boosts shared & finished Reels', accent: '#E0287D', max: 100 },
              { key: 'videoReplies' as const, label: 'Video Replies Weight', desc: 'Boosts Reels sparking video replies', accent: '#A855F7', max: 100 },
              { key: 'likesShares' as const, label: 'Likes Weight', desc: 'Boosts Reels with high likes', accent: '#F43F5E', max: 100 },
              { key: 'recency' as const, label: 'Freshness Boost', desc: 'Higher favors newer posts', accent: '#10B981', max: 90 },
              { key: 'locationBoost' as const, label: 'Location / Follow Boost', desc: 'Boosts nearby & followed creators', accent: '#38BDF8', max: 50 },
              { key: 'diversityPenalty' as const, label: 'Creator Diversity Penalty', desc: 'Spreads out posts from the same creator', accent: '#F59E0B', max: 30 },
              { key: 'explorationBoost' as const, label: 'New Creator Boost', desc: 'Helps smaller creators get discovered', accent: '#38BDF8', max: 50 },
              { key: 'replyLikeWeight' as const, label: 'Reply Likes Weight', desc: 'Orders Video Reply card deck', accent: '#E0287D', max: 100 },
              { key: 'replyRelevanceWeight' as const, label: 'Reply Relevance Weight', desc: 'Matches reply topic to parent Reel', accent: '#A855F7', max: 100 },
              { key: 'replyFreshnessHours' as const, label: 'Reply Freshness Window', desc: 'Hours boost for recent replies', accent: '#10B981', max: 168, unit: 'h' },
              { key: 'searchKeywordWeight' as const, label: 'Search Keyword Weight', desc: 'PostgreSQL full-text search weight', accent: '#00D2FF', max: 100 },
              { key: 'searchExactMatchBoost' as const, label: 'Search Exact Match Boost', desc: 'Exact @username / #tag match boost', accent: '#F59E0B', max: 100 },
              { key: 'searchFreshnessWeight' as const, label: 'Search Freshness Weight', desc: 'Favors newer Reels in search', accent: '#38BDF8', max: 100 },
            ].map(renderWeightRow)}

            <Text style={[adminStyles.panelTitle, { marginTop: 18 }]}>Saved Version History</Text>
            {history.slice(0, 6).map((h) => (
              <View key={h.id} style={adminStyles.rowItem}>
                <View style={{ flex: 1 }}>
                  <Text style={adminStyles.itemTitle}>{h.name} {h.isActive ? '(ACTIVE)' : ''}</Text>
                  <Text style={adminStyles.itemSub}>{new Date(h.createdAt).toLocaleString()}</Text>
                </View>
                {!h.isActive && (
                  <TouchableOpacity style={adminStyles.smallBtn} onPress={() => handleRestore(h.id)}>
                    <Text style={adminStyles.smallBtnText}>Restore</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
};
