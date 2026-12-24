import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Image,
  ScrollView,
  Switch,
} from 'react-native';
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
}> = ({ users, onUpdateStatus }) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'suspended' | 'blocked' | 'reported'>('all');
  const [inspectUser, setInspectUser] = useState<AdminUserRecord | null>(null);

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

                <TouchableOpacity style={adminStyles.smallBtn} onPress={() => setInspectUser(u)}>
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

      {/* User Detail Modal */}
      {inspectUser && (
        <View style={adminStyles.modalOverlay}>
          <View style={adminStyles.modalBox}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <Text style={adminStyles.panelTitle}>User Profile & History</Text>
              <TouchableOpacity onPress={() => setInspectUser(null)}>
                <X size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <ScrollView>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <Image source={{ uri: inspectUser.avatarUrl }} style={{ width: 56, height: 56, borderRadius: 28 }} />
                <View>
                  <Text style={adminStyles.itemTitle}>{inspectUser.fullName}</Text>
                  <Text style={adminStyles.itemSub}>@{inspectUser.username} • {inspectUser.email}</Text>
                </View>
              </View>
              <View style={adminStyles.statsGrid}>
                <View style={adminStyles.statCard}>
                  <Text style={adminStyles.statLabel}>Audience</Text>
                  <Text style={adminStyles.statValue}>{inspectUser.audience.toLocaleString()}</Text>
                </View>
                <View style={adminStyles.statCard}>
                  <Text style={adminStyles.statLabel}>Interests</Text>
                  <Text style={adminStyles.statValue}>{inspectUser.interests}</Text>
                </View>
                <View style={adminStyles.statCard}>
                  <Text style={adminStyles.statLabel}>Moments</Text>
                  <Text style={adminStyles.statValue}>{inspectUser.moments}</Text>
                </View>
                <View style={adminStyles.statCard}>
                  <Text style={adminStyles.statLabel}>Video Replies</Text>
                  <Text style={adminStyles.statValue}>{inspectUser.replies}</Text>
                </View>
              </View>
              <Text style={adminStyles.itemSub}>
                Phone: {inspectUser.phone || 'Not provided'} | Joined: {inspectUser.joinedAt} | Location: {inspectUser.location}
              </Text>
              {inspectUser.reportReason && (
                <Text style={{ color: '#F87171', fontSize: 12.5, marginTop: 10 }}>
                  Flagged Reason: {inspectUser.reportReason}
                </Text>
              )}
            </ScrollView>
          </View>
        </View>
      )}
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
}> = ({ videos, onUpdateVideoStatus, onEditVideoMeta, onCreateContent, onDeleteVideo }) => {
  const [filter, setFilter] = useState<'all' | 'published' | 'reported' | 'restricted' | 'removed'>('all');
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

  const filtered = videos.filter((v) => (filter === 'all' ? true : v.status === filter));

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
        {(['all', 'published', 'reported', 'restricted', 'removed'] as const).map((f) => (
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
        {filtered.map((v) => {
          const st = statusColors[v.status] || statusColors.published;
          return (
            <View key={v.id} style={adminStyles.rowItem}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 200, maxWidth: '100%' }}>
                <Image source={{ uri: v.thumbnailUrl }} style={adminStyles.thumb} />
                <View style={{ flex: 1 }}>
                  <Text style={adminStyles.itemTitle}>{v.title}</Text>
                  <Text style={adminStyles.itemSub}>
                    @{v.username} • {v.category} • {v.duration} • {v.hashtags.join(' ')}
                  </Text>
                  <Text style={{ color: darkPalette.textMuted, fontSize: 11.5, marginTop: 3 }}>
                    Views: {v.views.toLocaleString()} • Likes: {v.likes.toLocaleString()} • Comments: {v.comments} • Replies: {v.replies} • Completion: {v.completionRate}%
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
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [liveVoiceBios, setLiveVoiceBios] = useState<any[] | null>(null);

  useEffect(() => {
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
              durationSec: r.durationSec || 10,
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
            Listen to user Voice Bios and moderate reported audio clips or profile avatars
          </Text>
        </View>
      </View>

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
                    Duration: {vb.durationSec}s • Plays: {vb.plays.toLocaleString()} • Updated {vb.updatedAt}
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
    </View>
  );
};

// ============================================================================
// 05. FEED & ALGORITHM MANAGEMENT
// ============================================================================
export const FeedAlgoView: React.FC = () => {
  const [forYouEnabled, setForYouEnabled] = useState(true);
  const [followingBoost, setFollowingBoost] = useState(true);
  const [weights, setWeights] = useState({
    watchTime: 20,
    completionRate: 30,
    videoReplies: 25,
    likesShares: 15,
    recency: 48,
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
  const [trendingTags, setTrendingTags] = useState(['#BesideMoments', '#Madrid', '#Filmmaking', '#NightLife', '#FoodTour']);
  const [newTag, setNewTag] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    adminApi
      .getAlgorithm()
      .then((res) => {
        const a = res?.active;
        if (a) {
          setWeights({
            watchTime: Math.round((a.viewWeight ?? 0.2) * 100),
            completionRate: Math.round((a.shareWeight ?? 3.0) * 10),
            videoReplies: Math.round((a.replyWeight ?? 2.5) * 10),
            likesShares: Math.round((a.likeWeight ?? 1.5) * 10),
            recency: Math.max(1, Math.round(96 - (a.recencyDecayHours ?? 48))),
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
      })
      .catch(() => {});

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

  const adjustWeight = (key: keyof typeof weights, delta: number) => {
    setWeights((prev) => ({
      ...prev,
      [key]: Math.max(0, Math.min(200, prev[key] + delta)),
    }));
  };

  const handleSaveAlgo = async () => {
    try {
      await adminApi.updateAlgorithm({
        name: 'Admin Panel Update',
        viewWeight: Number((weights.watchTime / 100).toFixed(2)),
        shareWeight: Number((weights.completionRate / 10).toFixed(2)),
        replyWeight: Number((weights.videoReplies / 10).toFixed(2)),
        likeWeight: Number((weights.likesShares / 10).toFixed(2)),
        recencyDecayHours: Math.max(6, Math.round(96 - weights.recency)),
        explorationBoost: Number((weights.explorationBoost / 10).toFixed(2)),
        replyLikeWeight: Number((weights.replyLikeWeight / 10).toFixed(2)),
        replyRelevanceWeight: Number((weights.replyRelevanceWeight / 10).toFixed(2)),
        replyFreshnessHours: Math.max(6, weights.replyFreshnessHours),
        searchKeywordWeight: Number((weights.searchKeywordWeight / 10).toFixed(2)),
        searchExactMatchBoost: Number((weights.searchExactMatchBoost / 10).toFixed(2)),
        searchFreshnessWeight: Number((weights.searchFreshnessWeight / 10).toFixed(2)),
        preventDuplicates: true,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } catch {
      setSavedNotice(false);
    }
  };

  const handleResetDefaults = () => {
    setWeights({
      watchTime: 20,
      completionRate: 30,
      videoReplies: 25,
      likesShares: 15,
      recency: 48,
      explorationBoost: 14,
      replyLikeWeight: 20,
      replyRelevanceWeight: 18,
      replyFreshnessHours: 72,
      searchKeywordWeight: 20,
      searchExactMatchBoost: 50,
      searchFreshnessWeight: 8,
    });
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
          paddingVertical: 14,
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
        <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.07)', marginTop: 10, overflow: 'hidden' }}>
          <View style={{ width: `${pct}%`, height: '100%', borderRadius: 3, backgroundColor: item.accent }} />
        </View>
      </View>
    );
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Feed &amp; Algorithm Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Live PostgreSQL ranking controls for For You Reels, Video Replies, and Search
          </Text>
        </View>
        <View style={adminStyles.actionRow}>
          <TouchableOpacity style={adminStyles.smallBtn} onPress={handleResetDefaults}>
            <Text style={adminStyles.smallBtnText}>Reset Defaults</Text>
          </TouchableOpacity>
          <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={handleSaveAlgo}>
            <Sliders size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>
              {savedNotice ? 'Saved Configuration! ✓' : 'Save Algorithm Weights'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={adminStyles.statsGrid}>
        <View style={[adminStyles.statCard, { borderColor: 'rgba(16, 185, 129, 0.35)' }]}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Active Engine</Text>
            <View style={{ backgroundColor: 'rgba(16, 185, 129, 0.16)', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 }}>
              <Text style={{ color: '#10B981', fontSize: 10, fontWeight: '900' }}>LIVE</Text>
            </View>
          </View>
          <Text style={adminStyles.statValue}>{livePerf.modelVersion}</Text>
          <Text style={adminStyles.statDelta}>{livePerf.impressions.toLocaleString()} impressions (30d)</Text>
        </View>

        <View style={[adminStyles.statCard, { borderColor: 'rgba(0, 210, 255, 0.3)' }]}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Completion Rate</Text>
            <TrendingUp size={16} color={darkPalette.accentCyan} />
          </View>
          <Text style={adminStyles.statValue}>{livePerf.completionRate}%</Text>
          <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', marginTop: 8, overflow: 'hidden' }}>
            <View style={{ width: `${Math.min(100, Math.max(4, livePerf.completionRate))}%`, height: '100%', backgroundColor: darkPalette.accentCyan }} />
          </View>
        </View>

        <View style={[adminStyles.statCard, { borderColor: 'rgba(224, 40, 125, 0.3)' }]}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Skip Rate (&lt;2.5s)</Text>
            <Activity size={16} color={darkPalette.primaryLight} />
          </View>
          <Text style={adminStyles.statValue}>{livePerf.skipRate}%</Text>
          <View style={{ height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', marginTop: 8, overflow: 'hidden' }}>
            <View style={{ width: `${Math.min(100, Math.max(4, livePerf.skipRate))}%`, height: '100%', backgroundColor: darkPalette.primary }} />
          </View>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <Text style={adminStyles.panelTitle}>For You &amp; Discovery Ranking</Text>
          <View style={{ backgroundColor: 'rgba(224, 40, 125, 0.16)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 }}>
            <Text style={{ color: '#F472B6', fontSize: 10.5, fontWeight: '800' }}>ALGORITHM 1</Text>
          </View>
        </View>
        <Text style={adminStyles.panelSubtitle}>Adjust how For You personalizes Reels &amp; promotes new creators</Text>

        <View style={adminStyles.rowItem}>
          <View>
            <Text style={adminStyles.itemTitle}>Enable AI "For You" Discovery Feed</Text>
            <Text style={adminStyles.itemSub}>Personalized ranking based on watch time &amp; video replies</Text>
          </View>
          <Switch value={forYouEnabled} onValueChange={setForYouEnabled} trackColor={{ true: darkPalette.primary, false: '#334155' }} />
        </View>

        <View style={adminStyles.rowItem}>
          <View>
            <Text style={adminStyles.itemTitle}>Chronological Boost for "Following" Feed</Text>
            <Text style={adminStyles.itemSub}>Prioritize newest posts from followed creators</Text>
          </View>
          <Switch value={followingBoost} onValueChange={setFollowingBoost} trackColor={{ true: darkPalette.primary, false: '#334155' }} />
        </View>

        {[
          { key: 'watchTime' as const, label: 'Watch Time Weight', desc: 'Rewards Reels that hold viewer attention longer', accent: '#00D2FF', max: 100 },
          { key: 'completionRate' as const, label: 'Completion & Share Weight', desc: 'Boosts Reels watched to 85%+ and shared with friends', accent: '#E0287D', max: 100 },
          { key: 'videoReplies' as const, label: 'Video Replies Weight', desc: 'Prioritizes Reels sparking 60s video comments', accent: '#A855F7', max: 100 },
          { key: 'likesShares' as const, label: 'Likes Weight', desc: 'Boosts Reels receiving strong like engagement', accent: '#F43F5E', max: 100 },
          { key: 'recency' as const, label: 'Recency / Freshness Weight', desc: 'Higher values favor newer uploads over older Reels', accent: '#10B981', max: 90 },
          { key: 'explorationBoost' as const, label: 'New Creator Exploration Boost', desc: 'Gives new creators fair initial discovery exposure', accent: '#38BDF8', max: 50 },
        ].map(renderWeightRow)}
      </View>

      <View style={adminStyles.panelCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <Text style={adminStyles.panelTitle}>Reply &amp; Search Ranking Weights</Text>
          <View style={{ backgroundColor: 'rgba(0, 210, 255, 0.14)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 }}>
            <Text style={{ color: '#38BDF8', fontSize: 10.5, fontWeight: '800' }}>ALGORITHMS 2 &amp; 3</Text>
          </View>
        </View>
        <Text style={adminStyles.panelSubtitle}>Tune Video Reply Card Deck sorting and PostgreSQL Full-Text Search</Text>
        {[
          { key: 'replyLikeWeight' as const, label: 'Reply Likes Weight', desc: 'Promotes the most liked 60s video replies', accent: '#E0287D', max: 100 },
          { key: 'replyRelevanceWeight' as const, label: 'Reply Topic Relevance Weight', desc: 'Matches reply captions/topics to the parent Reel', accent: '#A855F7', max: 100 },
          { key: 'replyFreshnessHours' as const, label: 'Reply Freshness Window', desc: 'Hours window for boosting recent video replies', accent: '#10B981', max: 168, unit: 'h' },
          { key: 'searchKeywordWeight' as const, label: 'Search Full-Text Keyword Weight', desc: 'PostgreSQL tsvector relevance score multiplier', accent: '#00D2FF', max: 100 },
          { key: 'searchExactMatchBoost' as const, label: 'Search Exact @User / #Tag Boost', desc: 'Keeps exact username and hashtag intent at #1', accent: '#F59E0B', max: 100 },
          { key: 'searchFreshnessWeight' as const, label: 'Search Freshness Weight', desc: 'Balances newer Reels in Search & Explore results', accent: '#38BDF8', max: 100 },
        ].map(renderWeightRow)}
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Trending Hashtags & Search Boost</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, marginBottom: 14 }}>
          {trendingTags.map((tag) => (
            <TouchableOpacity
              key={tag}
              style={[adminStyles.chipBtn, adminStyles.chipBtnActive, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}
              onPress={() => setTrendingTags((prev) => prev.filter((t) => t !== tag))}
            >
              <Hash size={12} color={darkPalette.primaryLight} />
              <Text style={adminStyles.chipTextActive}>{tag.replace('#', '')}</Text>
              <X size={12} color="#94A3B8" />
            </TouchableOpacity>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TextInput
            style={[adminStyles.textInputBox, { flex: 1 }]}
            placeholder="Add trending hashtag (e.g. #Travel)..."
            placeholderTextColor={darkPalette.textMuted}
            value={newTag}
            onChangeText={setNewTag}
          />
          <TouchableOpacity
            style={adminStyles.primarySmallBtn}
            onPress={() => {
              const clean = newTag.trim();
              if (!clean) return;
              const formatted = clean.startsWith('#') ? clean : `#${clean}`;
              setTrendingTags((prev) => (prev.includes(formatted) ? prev : [...prev, formatted]));
              setNewTag('');
            }}
          >
            <Text style={adminStyles.smallBtnText}>Add Tag</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};
