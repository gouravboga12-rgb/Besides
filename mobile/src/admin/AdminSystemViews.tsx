import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Switch,
  Platform,
  Linking,
  ActivityIndicator,
  Image,
  ScrollView,
} from 'react-native';
import {
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  UserPlus,
  Shield,
  Server,
  HardDrive,
  Wifi,
  CheckCircle2,
  Plus,
  ExternalLink,
  RefreshCw,
  Trash2,
  Mail,
  Smartphone,
  MessageSquare,
  Upload,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  Eye,
  Edit3,
  Play,
  X,
  User,
  Search,
  Clock,
} from 'lucide-react-native';
import { darkPalette } from '../theme/colors';
import { adminStyles, statusColors } from './adminStyles';
import { adminApi } from '../services/api';
import { AdminStaffMember, AdminAuditLog } from './adminData';

// ============================================================================
// 11. REPORTS & ANALYTICS (Plain-English, Date-Wise Filters, Bar Chart & Exports)
// ============================================================================
export const AnalyticsView: React.FC<{ onInspectUser?: (userId: string) => void }> = ({
  onInspectUser,
}) => {
  const [range, setRange] = useState<'today' | '7d' | '30d' | '90d' | 'all'>('30d');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [reportType, setReportType] = useState<'Overview' | 'Users' | 'Videos & Replies' | 'Top Creators' | 'Safety & Reports'>('Overview');
  const [metrics, setMetrics] = useState<any>(null);
  const [dailySeries, setDailySeries] = useState<any[]>([]);
  const [topReels, setTopReels] = useState<any[]>([]);
  const [topCreators, setTopCreators] = useState<any[]>([]);
  const [exportNotice, setExportNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedReel, setSelectedReel] = useState<any | null>(null);
  const [confirmDeleteReel, setConfirmDeleteReel] = useState(false);
  const [deletingReel, setDeletingReel] = useState(false);

  const fetchAnalytics = async (
    nextRange: 'today' | '7d' | '30d' | '90d' | 'all' = range,
    nextFrom = fromDate,
    nextTo = toDate
  ) => {
    setLoading(true);
    try {
      const res = await adminApi.getAnalytics(
        nextRange,
        nextFrom.trim() || undefined,
        nextTo.trim() || undefined
      );
      if (res?.metrics) setMetrics(res.metrics);
      if (Array.isArray(res?.dailySeries)) setDailySeries(res.dailySeries);
      if (Array.isArray(res?.topReels)) setTopReels(res.topReels);
      if (Array.isArray(res?.topCreators)) setTopCreators(res.topCreators);
    } catch {
      // Keep previous view
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics(range, fromDate, toDate);
  }, [range]);

  const activeRangeLabel =
    fromDate || toDate
      ? `${fromDate || 'Start'} → ${toDate || 'Today'}`
      : { today: 'Today', '7d': 'Last 7 Days', '30d': 'Last 30 Days', '90d': 'Last 90 Days', all: 'All Time' }[range];

  const maxBar = Math.max(
    1,
    ...dailySeries.map((d) => (d.users || 0) + (d.reels || 0) + (d.replies || 0))
  );

  const rowsByType = {
    Overview: [
      { metric: 'Total Registered Users (All Time)', value: String(metrics?.totalUsers ?? 0), badge: 'All Users' },
      { metric: `New Users Joined (${activeRangeLabel})`, value: String(metrics?.newUsers ?? 0), badge: 'Growth' },
      { metric: `Videos Uploaded (${activeRangeLabel})`, value: String(metrics?.totalVideos ?? 0), badge: 'Reels' },
      { metric: `Video Replies Posted (${activeRangeLabel})`, value: String(metrics?.totalReplies ?? 0), badge: 'Replies' },
      { metric: `Messages Sent (${activeRangeLabel})`, value: String(metrics?.chatMessages ?? 0), badge: 'Chat' },
    ],
    Users: [
      { metric: 'Total Registered Users', value: String(metrics?.totalUsers ?? 0), badge: 'All time' },
      { metric: `New Signups (${activeRangeLabel})`, value: String(metrics?.newUsers ?? 0), badge: activeRangeLabel },
      { metric: 'Active Today (Last 24h)', value: String(metrics?.dau ?? 0), badge: 'Daily Active' },
      { metric: 'Active This Week (Last 7d)', value: String(metrics?.wau ?? 0), badge: 'Weekly Active' },
      { metric: 'Active This Month (Last 30d)', value: String(metrics?.mau ?? 0), badge: 'Monthly Active' },
    ],
    'Videos & Replies': [
      { metric: `Videos Uploaded (${activeRangeLabel})`, value: String(metrics?.totalVideos ?? 0), badge: 'Published' },
      { metric: `Video Replies Posted (${activeRangeLabel})`, value: String(metrics?.totalReplies ?? 0), badge: 'Replies' },
      { metric: `Total Video Views (${activeRangeLabel})`, value: String(metrics?.totalViews ?? 0), badge: 'Views' },
      { metric: `Total Likes (${activeRangeLabel})`, value: String(metrics?.totalLikes ?? 0), badge: 'Likes' },
      { metric: `Total Shares (${activeRangeLabel})`, value: String(metrics?.totalShares ?? 0), badge: 'Shares' },
      { metric: `Watched to End (${activeRangeLabel})`, value: `${metrics?.completionRate ?? 0}%`, badge: `${metrics?.completions ?? 0} finishes` },
    ],
    'Top Creators':
      topCreators.length > 0
        ? topCreators.map((c) => ({
            metric: `@${c.username} (${c.fullName})`,
            value: `${c.viewsInPeriod ?? 0} views`,
            badge: `${c.reelsInPeriod ?? 0} Reels • ${c.followerCount ?? 0} followers`,
          }))
        : [{ metric: 'No creators found in this date range', value: '0', badge: '-' }],
    'Safety & Reports': [
      { metric: `Open Reports Waiting (${activeRangeLabel})`, value: String(metrics?.openReports ?? 0), badge: 'Needs Review' },
      { metric: 'Currently Suspended Accounts', value: String(metrics?.suspendedUsers ?? 0), badge: 'Temporary' },
      { metric: 'Currently Blocked Accounts', value: String(metrics?.blockedUsers ?? 0), badge: 'Permanent' },
      { metric: `Media Shared in Chat (${activeRangeLabel})`, value: String(metrics?.chatMediaCount ?? 0), badge: 'Files' },
    ],
  }[reportType];

  const triggerDownload = async (type: 'users' | 'analytics', format: 'xlsx' | 'pdf') => {
    try {
      const blob = await adminApi.downloadExport(
        type,
        format,
        range,
        fromDate.trim() || undefined,
        toDate.trim() || undefined
      );
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `besides_${type}_${range}.` + format;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
      setExportNotice(`Downloaded ${type} ${format.toUpperCase()} for ${activeRangeLabel}.`);
    } catch {
      setExportNotice('Export failed — please check server connection.');
    }
    setTimeout(() => setExportNotice(''), 3000);
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Analytics & Reports</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Understand how people are using Besides • Showing: {activeRangeLabel}
          </Text>
        </View>
        <View style={adminStyles.actionRow}>
          <TouchableOpacity style={adminStyles.smallBtn} onPress={() => triggerDownload('users', 'xlsx')}>
            <FileSpreadsheet size={14} color={darkPalette.success} />
            <Text style={adminStyles.smallBtnText}>Users Excel</Text>
          </TouchableOpacity>
          <TouchableOpacity style={adminStyles.smallBtn} onPress={() => triggerDownload('analytics', 'xlsx')}>
            <FileSpreadsheet size={14} color={darkPalette.accentCyan} />
            <Text style={adminStyles.smallBtnText}>Analytics Excel</Text>
          </TouchableOpacity>
          <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={() => triggerDownload('analytics', 'pdf')}>
            <FileText size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Export PDF</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Date Range Presets + Custom From / To Picker */}
      <View style={[adminStyles.panelCard, { paddingVertical: 14 }]}>
        <View style={[adminStyles.filterBar, { marginBottom: 10 }]}>
          {([
            { id: 'today', label: 'Today' },
            { id: '7d', label: 'Last 7 Days' },
            { id: '30d', label: 'Last 30 Days' },
            { id: '90d', label: 'Last 90 Days' },
            { id: 'all', label: 'All Time' },
          ] as const).map((r) => (
            <TouchableOpacity
              key={r.id}
              onPress={() => {
                setFromDate('');
                setToDate('');
                setRange(r.id);
              }}
              style={[
                adminStyles.chipBtn,
                range === r.id && !fromDate && !toDate && adminStyles.chipBtnActive,
              ]}
            >
              <Text
                style={[
                  adminStyles.chipText,
                  range === r.id && !fromDate && !toDate && adminStyles.chipTextActive,
                ]}
              >
                {r.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <Text style={{ color: darkPalette.textSecondary, fontSize: 12, fontWeight: '700' }}>Custom dates:</Text>
          <TextInput
            style={[adminStyles.textInputBox, { width: 145, paddingVertical: 7 }]}
            placeholder="From YYYY-MM-DD"
            placeholderTextColor={darkPalette.textMuted}
            value={fromDate}
            onChangeText={setFromDate}
          />
          <TextInput
            style={[adminStyles.textInputBox, { width: 145, paddingVertical: 7 }]}
            placeholder="To YYYY-MM-DD"
            placeholderTextColor={darkPalette.textMuted}
            value={toDate}
            onChangeText={setToDate}
          />
          <TouchableOpacity
            style={adminStyles.primarySmallBtn}
            onPress={() => fetchAnalytics(range, fromDate, toDate)}
          >
            <Text style={adminStyles.smallBtnText}>{loading ? 'Loading...' : 'Apply Filter'}</Text>
          </TouchableOpacity>
          {(fromDate || toDate) ? (
            <TouchableOpacity
              style={adminStyles.smallBtn}
              onPress={() => {
                setFromDate('');
                setToDate('');
                fetchAnalytics(range, '', '');
              }}
            >
              <Text style={adminStyles.smallBtnText}>Clear</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {exportNotice ? (
        <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 10, padding: 10, marginBottom: 14 }}>
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{exportNotice}</Text>
        </View>
      ) : null}

      {/* 4 Plain-English KPI Cards */}
      <View style={adminStyles.statsGrid}>
        <View style={[adminStyles.statCard, { borderColor: 'rgba(0, 210, 255, 0.3)' }]}>
          <Text style={adminStyles.statLabel}>New Signups</Text>
          <Text style={adminStyles.statValue}>{(metrics?.newUsers ?? 0).toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>Total users: {(metrics?.totalUsers ?? 0).toLocaleString()}</Text>
        </View>
        <View style={[adminStyles.statCard, { borderColor: 'rgba(224, 40, 125, 0.3)' }]}>
          <Text style={adminStyles.statLabel}>Videos Uploaded</Text>
          <Text style={adminStyles.statValue}>{(metrics?.totalVideos ?? 0).toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>{(metrics?.totalViews ?? 0).toLocaleString()} views in range</Text>
        </View>
        <View style={[adminStyles.statCard, { borderColor: 'rgba(168, 85, 247, 0.3)' }]}>
          <Text style={adminStyles.statLabel}>Video Replies</Text>
          <Text style={adminStyles.statValue}>{(metrics?.totalReplies ?? 0).toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>{(metrics?.totalLikes ?? 0).toLocaleString()} likes in range</Text>
        </View>
        <View style={[adminStyles.statCard, { borderColor: 'rgba(16, 185, 129, 0.3)' }]}>
          <Text style={adminStyles.statLabel}>Chat Messages</Text>
          <Text style={adminStyles.statValue}>{(metrics?.chatMessages ?? 0).toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>{metrics?.openReports ?? 0} open reports</Text>
        </View>
      </View>

      {/* Daily Activity Bar Chart + Most Watched Videos */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        <View style={[adminStyles.panelCard, { flex: 1.4, minWidth: 260 }]}>
          <Text style={adminStyles.panelTitle}>Daily Activity Chart</Text>
          <Text style={adminStyles.panelSubtitle}>
            Combined signups, Reels & video replies per day (real database counts)
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 150, marginTop: 14, gap: 4 }}>
            {dailySeries.length === 0 ? (
              <Text style={adminStyles.itemSub}>No activity recorded for this range.</Text>
            ) : (
              dailySeries.map((d) => {
                const total = (d.users || 0) + (d.reels || 0) + (d.replies || 0);
                const h = total === 0 ? 4 : Math.max(12, Math.round((total / maxBar) * 110));
                return (
                  <View key={d.date} style={{ flex: 1, alignItems: 'center' }}>
                    <Text style={{ color: darkPalette.textMuted, fontSize: 9.5, marginBottom: 4 }}>
                      {total > 0 ? total : ''}
                    </Text>
                    <View
                      style={{
                        width: '72%',
                        maxWidth: 22,
                        height: h,
                        borderRadius: 5,
                        backgroundColor: total > 0 ? darkPalette.primary : 'rgba(255,255,255,0.08)',
                      }}
                    />
                    <Text style={{ color: darkPalette.textMuted, fontSize: 9, marginTop: 5 }}>
                      {d.date.slice(5)}
                    </Text>
                  </View>
                );
              })
            )}
          </View>
        </View>

        <View style={[adminStyles.panelCard, { flex: 1.25, minWidth: 290 }]}>
          <Text style={adminStyles.panelTitle}>Most Watched Videos</Text>
          <Text style={adminStyles.panelSubtitle}>
            Top Reels in {activeRangeLabel} — tap any Reel to watch &amp; inspect full details inside Admin
          </Text>
          {topReels.length === 0 ? (
            <Text style={adminStyles.itemSub}>No videos uploaded during this period.</Text>
          ) : (
            topReels.map((r, i) => {
              const displayTitle =
                r.title?.trim() || r.caption?.trim() || 'Untitled Moment';
              const creatorName = r.user?.fullName || r.user?.username || 'Creator';
              const creatorHandle = r.user?.username || 'creator';
              const replyTotal = r.replyCount ?? r.commentCount ?? 0;
              const statusStyle = statusColors[r.status] || statusColors.active;
              const dateLabel = r.createdAt
                ? new Date(r.createdAt).toLocaleDateString()
                : '';
              return (
                <View key={r.id} style={adminStyles.rowItem}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => {
                      setConfirmDeleteReel(false);
                      setSelectedReel(r);
                    }}
                    style={{
                      width: 54,
                      height: 74,
                      borderRadius: 10,
                      overflow: 'hidden',
                      backgroundColor: '#0E0A1D',
                      borderWidth: 1,
                      borderColor: darkPalette.cardBorder,
                      position: 'relative',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {r.thumbnailUrl ? (
                      <Image
                        source={{ uri: r.thumbnailUrl }}
                        style={{ width: '100%', height: '100%' }}
                        resizeMode="cover"
                      />
                    ) : (
                      <Play size={18} color={darkPalette.textSecondary} />
                    )}
                    <View
                      style={{
                        position: 'absolute',
                        width: 24,
                        height: 24,
                        borderRadius: 12,
                        backgroundColor: 'rgba(11, 7, 24, 0.7)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Play size={11} color="#FFFFFF" fill="#FFFFFF" />
                    </View>
                  </TouchableOpacity>

                  <View style={{ flex: 1, minWidth: 160 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <Text style={[adminStyles.itemTitle, { flexShrink: 1 }]} numberOfLines={2}>
                        {i + 1}. {displayTitle}
                      </Text>
                      {r.status ? (
                        <View style={[adminStyles.badge, { backgroundColor: statusStyle.bg }]}>
                          <Text style={[adminStyles.badgeText, { color: statusStyle.text, fontSize: 9.5 }]}>
                            {r.status}
                          </Text>
                        </View>
                      ) : null}
                      {r.category ? (
                        <View style={[adminStyles.badge, { backgroundColor: 'rgba(124, 58, 237, 0.16)' }]}>
                          <Text style={[adminStyles.badgeText, { color: '#C4B5FD', fontSize: 9.5 }]}>
                            {r.category}
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <Text style={adminStyles.itemSub}>
                      By {creatorName} (@{creatorHandle})
                      {dateLabel ? ` • ${dateLabel}` : ''}
                      {r.duration ? ` • ${Math.round(Number(r.duration))}s` : ''}
                    </Text>

                    <Text
                      style={{
                        color: '#CBD5E1',
                        fontSize: 12,
                        fontWeight: '600',
                        marginTop: 4,
                      }}
                    >
                      {r.viewCount ?? 0} views • {r.likeCount ?? 0} likes • {replyTotal} replies • {r.shareCount ?? 0} shares
                    </Text>

                    <View style={[adminStyles.actionRow, { marginTop: 8 }]}>
                      <TouchableOpacity
                        style={adminStyles.primarySmallBtn}
                        onPress={() => {
                          setConfirmDeleteReel(false);
                          setSelectedReel(r);
                        }}
                      >
                        <Play size={12} color="#FFFFFF" />
                        <Text style={adminStyles.smallBtnText}>Open &amp; Check</Text>
                      </TouchableOpacity>
                      {onInspectUser && r.user?.id ? (
                        <TouchableOpacity
                          style={adminStyles.smallBtn}
                          onPress={() => onInspectUser(r.user.id)}
                        >
                          <User size={12} color={darkPalette.accentCyan} />
                          <Text style={adminStyles.smallBtnText}>Creator</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </View>
      </View>

      {/* Detailed Tabs */}
      <View style={adminStyles.filterBar}>
        {(['Overview', 'Users', 'Videos & Replies', 'Top Creators', 'Safety & Reports'] as const).map((rt) => (
          <TouchableOpacity
            key={rt}
            onPress={() => setReportType(rt)}
            style={[adminStyles.chipBtn, reportType === rt && adminStyles.chipBtnActive]}
          >
            <Text style={[adminStyles.chipText, reportType === rt && adminStyles.chipTextActive]}>{rt}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>{reportType} Breakdown</Text>
        <Text style={adminStyles.panelSubtitle}>Filtered by: {activeRangeLabel}</Text>
        {reportType === 'Top Creators' ? (
          topCreators.length === 0 ? (
            <Text style={adminStyles.itemSub}>No creators found in this date range.</Text>
          ) : (
            topCreators.map((c, idx) => {
              const stColor = statusColors[c.status] || statusColors.active;
              return (
                <View key={c.id || idx} style={adminStyles.rowItem}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 210 }}>
                    {c.avatarUrl ? (
                      <Image source={{ uri: c.avatarUrl }} style={adminStyles.avatar} />
                    ) : (
                      <View
                        style={[
                          adminStyles.avatar,
                          { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(224,40,125,0.18)' },
                        ]}
                      >
                        <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 15 }}>
                          {(c.fullName || c.username || '?').charAt(0).toUpperCase()}
                        </Text>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <Text style={adminStyles.itemTitle}>
                          {idx + 1}. {c.fullName || c.username} (@{c.username})
                        </Text>
                        {c.status ? (
                          <View style={[adminStyles.badge, { backgroundColor: stColor.bg }]}>
                            <Text style={[adminStyles.badgeText, { color: stColor.text, fontSize: 9.5 }]}>
                              {c.status}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      {c.email ? (
                        <Text style={adminStyles.itemSub}>{c.email}</Text>
                      ) : null}
                      <Text style={{ color: '#CBD5E1', fontSize: 12, fontWeight: '600', marginTop: 4 }}>
                        {c.viewsInPeriod ?? 0} views • {c.likesInPeriod ?? 0} likes • {c.reelsInPeriod ?? 0} Reels • {c.followerCount ?? 0} followers
                      </Text>
                    </View>
                  </View>
                  {onInspectUser && c.id ? (
                    <TouchableOpacity
                      style={adminStyles.primarySmallBtn}
                      onPress={() => onInspectUser(c.id)}
                    >
                      <User size={13} color="#FFFFFF" />
                      <Text style={adminStyles.smallBtnText}>Open User Details</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })
          )
        ) : (
          rowsByType.map((row) => (
            <View key={row.metric} style={adminStyles.rowItem}>
              <Text style={[adminStyles.itemTitle, { flex: 1 }]}>{row.metric}</Text>
              <View style={adminStyles.actionRow}>
                <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800' }}>{row.value}</Text>
                <View style={[adminStyles.badge, { backgroundColor: 'rgba(0, 242, 254, 0.14)' }]}>
                  <Text style={[adminStyles.badgeText, { color: darkPalette.accentCyan }]}>{row.badge}</Text>
                </View>
              </View>
            </View>
          ))
        )}
      </View>

      {/* In-Panel Reel Inspector & Video Preview Modal */}
      {selectedReel ? (
        <View style={adminStyles.modalOverlay}>
          <View style={[adminStyles.modalBox, { maxWidth: 640 }]}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
                gap: 10,
              }}
            >
              <Text style={[adminStyles.panelTitle, { marginBottom: 0, flex: 1 }]}>
                Reel Details &amp; Preview
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setConfirmDeleteReel(false);
                  setSelectedReel(null);
                }}
                style={adminStyles.smallBtn}
              >
                <X size={15} color="#FFFFFF" />
                <Text style={adminStyles.smallBtnText}>Close</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 520 }} showsVerticalScrollIndicator>
              {/* Playable Video or Image Preview */}
              <View
                style={{
                  borderRadius: 14,
                  overflow: 'hidden',
                  backgroundColor: '#050508',
                  borderWidth: 1,
                  borderColor: darkPalette.cardBorder,
                  marginBottom: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {selectedReel.mediaType === 'image' ? (
                  <Image
                    source={{ uri: selectedReel.videoUrl || selectedReel.thumbnailUrl }}
                    style={{ width: '100%', height: 320 }}
                    resizeMode="contain"
                  />
                ) : Platform.OS === 'web' ? (
                  // @ts-ignore web HTML5 video player inside Admin Panel
                  <video
                    src={selectedReel.videoUrl}
                    poster={selectedReel.thumbnailUrl || undefined}
                    controls
                    playsInline
                    style={{
                      width: '100%',
                      maxHeight: 340,
                      backgroundColor: '#050508',
                      display: 'block',
                    }}
                  />
                ) : (
                  <View style={{ width: '100%', alignItems: 'center', paddingVertical: 14 }}>
                    {selectedReel.thumbnailUrl ? (
                      <Image
                        source={{ uri: selectedReel.thumbnailUrl }}
                        style={{ width: '100%', height: 220, marginBottom: 10 }}
                        resizeMode="contain"
                      />
                    ) : null}
                    <TouchableOpacity
                      style={adminStyles.primarySmallBtn}
                      onPress={() => selectedReel.videoUrl && void Linking.openURL(selectedReel.videoUrl)}
                    >
                      <Play size={13} color="#FFFFFF" />
                      <Text style={adminStyles.smallBtnText}>Play Video</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {/* Title & Full Caption */}
              <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '800', marginBottom: 4 }}>
                {selectedReel.title?.trim() || selectedReel.caption?.trim() || 'Untitled Moment'}
              </Text>
              {selectedReel.caption?.trim() ? (
                <Text style={{ color: '#CBD5E1', fontSize: 13.5, lineHeight: 20, marginBottom: 10 }}>
                  {selectedReel.caption}
                </Text>
              ) : (
                <Text style={{ color: darkPalette.textMuted, fontSize: 12.5, marginBottom: 10 }}>
                  No caption provided.
                </Text>
              )}

              {/* Metrics Chips */}
              <View style={[adminStyles.statsGrid, { marginBottom: 12 }]}>
                <View style={adminStyles.statCard}>
                  <Text style={adminStyles.statLabel}>Views</Text>
                  <Text style={adminStyles.statValue}>{selectedReel.viewCount ?? 0}</Text>
                </View>
                <View style={adminStyles.statCard}>
                  <Text style={adminStyles.statLabel}>Likes</Text>
                  <Text style={adminStyles.statValue}>{selectedReel.likeCount ?? 0}</Text>
                </View>
                <View style={adminStyles.statCard}>
                  <Text style={adminStyles.statLabel}>Video Replies</Text>
                  <Text style={adminStyles.statValue}>{selectedReel.replyCount ?? 0}</Text>
                </View>
                <View style={adminStyles.statCard}>
                  <Text style={adminStyles.statLabel}>Shares</Text>
                  <Text style={adminStyles.statValue}>{selectedReel.shareCount ?? 0}</Text>
                </View>
              </View>

              {/* Metadata */}
              <View
                style={{
                  backgroundColor: 'rgba(255,255,255,0.04)',
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: darkPalette.cardBorder,
                  padding: 12,
                  marginBottom: 14,
                  gap: 6,
                }}
              >
                <Text style={adminStyles.itemSub}>
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Reel ID: </Text>
                  {selectedReel.id}
                </Text>
                <Text style={adminStyles.itemSub}>
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Posted: </Text>
                  {selectedReel.createdAt ? new Date(selectedReel.createdAt).toLocaleString() : '—'}
                </Text>
                <Text style={adminStyles.itemSub}>
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Status: </Text>
                  {selectedReel.status || 'published'} •{' '}
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Audience: </Text>
                  {selectedReel.audience || 'public'}
                </Text>
                <Text style={adminStyles.itemSub}>
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Category: </Text>
                  {selectedReel.category || 'General'} •{' '}
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Duration: </Text>
                  {selectedReel.duration ? `${Math.round(Number(selectedReel.duration))}s` : '—'}
                  {selectedReel.locationName ? ` • ${selectedReel.locationName}` : ''}
                </Text>
                <Text style={adminStyles.itemSub}>
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Comments: </Text>
                  {selectedReel._count?.comments ?? selectedReel.commentCount ?? 0} •{' '}
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Saves: </Text>
                  {selectedReel._count?.saves ?? 0}
                </Text>
              </View>

              {/* Creator Identity Card */}
              <View
                style={{
                  backgroundColor: 'rgba(255,255,255,0.04)',
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: darkPalette.cardBorder,
                  padding: 12,
                  marginBottom: 14,
                  flexDirection: 'row',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 180 }}>
                  {selectedReel.user?.profile?.avatarUrl ? (
                    <Image
                      source={{ uri: selectedReel.user.profile.avatarUrl }}
                      style={adminStyles.avatar}
                    />
                  ) : (
                    <View
                      style={[
                        adminStyles.avatar,
                        { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(224,40,125,0.18)' },
                      ]}
                    >
                      <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>
                        {(selectedReel.user?.fullName || selectedReel.user?.username || '?')
                          .charAt(0)
                          .toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={adminStyles.itemTitle}>
                      {selectedReel.user?.fullName || selectedReel.user?.username || 'Creator'}
                    </Text>
                    <Text style={adminStyles.itemSub}>
                      @{selectedReel.user?.username || 'creator'}
                      {selectedReel.user?.email ? ` • ${selectedReel.user.email}` : ''}
                    </Text>
                    <Text style={adminStyles.itemSub}>
                      Account status: {selectedReel.user?.status || 'active'}
                    </Text>
                  </View>
                </View>

                {onInspectUser && selectedReel.user?.id ? (
                  <TouchableOpacity
                    style={adminStyles.primarySmallBtn}
                    onPress={() => {
                      const uid = selectedReel.user.id;
                      setSelectedReel(null);
                      setConfirmDeleteReel(false);
                      onInspectUser(uid);
                    }}
                  >
                    <User size={13} color="#FFFFFF" />
                    <Text style={adminStyles.smallBtnText}>Open User Ledger</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Delete Reel Controls */}
              {confirmDeleteReel ? (
                <View
                  style={{
                    backgroundColor: 'rgba(239,68,68,0.14)',
                    borderColor: 'rgba(239,68,68,0.4)',
                    borderWidth: 1,
                    borderRadius: 12,
                    padding: 12,
                  }}
                >
                  <Text style={{ color: '#FCA5A5', fontSize: 13, fontWeight: '700', marginBottom: 10 }}>
                    Permanently delete this Reel and its video file from storage?
                  </Text>
                  <View style={adminStyles.actionRow}>
                    <TouchableOpacity
                      disabled={deletingReel}
                      style={adminStyles.smallBtn}
                      onPress={() => setConfirmDeleteReel(false)}
                    >
                      <Text style={adminStyles.smallBtnText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={deletingReel}
                      style={[adminStyles.primarySmallBtn, { backgroundColor: '#EF4444' }]}
                      onPress={async () => {
                        setDeletingReel(true);
                        try {
                          await adminApi.deleteVideo(selectedReel.id);
                          setTopReels((prev) => prev.filter((item) => item.id !== selectedReel.id));
                          setSelectedReel(null);
                          setConfirmDeleteReel(false);
                          setExportNotice('Reel deleted permanently from database and storage.');
                          setTimeout(() => setExportNotice(''), 3500);
                        } catch {
                          setExportNotice('Failed to delete Reel.');
                        } finally {
                          setDeletingReel(false);
                        }
                      }}
                    >
                      {deletingReel ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Trash2 size={13} color="#FFFFFF" />
                      )}
                      <Text style={adminStyles.smallBtnText}>
                        {deletingReel ? 'Deleting...' : 'Confirm Delete'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                  <TouchableOpacity
                    style={[
                      adminStyles.smallBtn,
                      {
                        backgroundColor: 'rgba(239,68,68,0.14)',
                        borderColor: 'rgba(239,68,68,0.38)',
                      },
                    ]}
                    onPress={() => setConfirmDeleteReel(true)}
                  >
                    <Trash2 size={13} color="#F87171" />
                    <Text style={[adminStyles.smallBtnText, { color: '#F87171' }]}>Delete Reel</Text>
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      ) : null}
    </View>
  );
};

// ============================================================================
// 12. WEBSITE MANAGEMENT
// ============================================================================
function safeCmsJson(raw?: string | null): Record<string, any> | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export const WebsiteManagementView: React.FC = () => {
  const [heroBadge, setHeroBadge] = useState('Besides 2.0');
  const [heroTitle, setHeroTitle] = useState('Share Real Moments, Right Around You.');
  const [heroSubtitle, setHeroSubtitle] = useState(
    'Discover nearby video moments, reply with video comments, share voice bios, and chat instantly.'
  );
  const [heroVideoUrl, setHeroVideoUrl] = useState('/site/assets/hero-video.mp4');
  const [uploadingHeroVideo, setUploadingHeroVideo] = useState(false);
  const [heroVideoNotice, setHeroVideoNotice] = useState('');

  const [playStoreUrl, setPlayStoreUrl] = useState('');
  const [playStoreComingSoon, setPlayStoreComingSoon] = useState(true);
  const [appStoreUrl, setAppStoreUrl] = useState('');
  const [appStoreComingSoon, setAppStoreComingSoon] = useState(true);
  const [directApkUrl, setDirectApkUrl] = useState(
    'https://expo.dev/artifacts/eas/k0kmrnju-OVxyiBp1jOxgFe0W3DPmy4WVYO33mb9SyI.apk'
  );
  const [webAppUrl, setWebAppUrl] = useState('https://besides.co.in');

  const [aboutTitle, setAboutTitle] = useState('Built for Real-World Connections');
  const [aboutUs, setAboutUs] = useState(
    'Besides is a next-generation social video and nearby discovery platform built for authentic moments, video replies, voice bios, and real-time connections.'
  );
  const [aboutHighlights, setAboutHighlights] = useState(
    'Nearby Discovery, Video Replies, Voice Bios, Real-Time Chat'
  );

  const [contactEmail, setContactEmail] = useState('besidesapp@gmail.com');
  const [contactPhone, setContactPhone] = useState('');
  const [contactLocation, setContactLocation] = useState('Dubai, UAE & Hyderabad, India');
  const [supportHours, setSupportHours] = useState('Mon–Sat, 9:00 AM – 7:00 PM IST');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [twitterUrl, setTwitterUrl] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');

  const [enquiries, setEnquiries] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [busyEnquiryId, setBusyEnquiryId] = useState<string | null>(null);

  const loadWebsiteCms = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await adminApi.getWebsiteCms();
      const secs = Array.isArray(res?.sections) ? res.sections : [];
      const hero = secs.find((s: any) => s.sectionKey === 'hero');
      const about = secs.find((s: any) => s.sectionKey === 'about');
      const stores = secs.find((s: any) => s.sectionKey === 'stores');
      const contact = secs.find((s: any) => s.sectionKey === 'contact');

      if (hero) {
        if (hero.ctaLabel) setHeroBadge(hero.ctaLabel);
        if (hero.title) setHeroTitle(hero.title);
        if (hero.subtitle) setHeroSubtitle(hero.subtitle);
        else if (hero.bodyText && hero.bodyText !== hero.title) setHeroSubtitle(hero.bodyText);
        if (hero.imageUrl && String(hero.imageUrl).trim()) setHeroVideoUrl(String(hero.imageUrl).trim());
      }

      if (stores) {
        const parsed = safeCmsJson(stores.bodyText);
        if (parsed) {
          setPlayStoreUrl(typeof parsed.playStoreUrl === 'string' ? parsed.playStoreUrl : '');
          setPlayStoreComingSoon(Boolean(parsed.playStoreComingSoon));
          setAppStoreUrl(typeof parsed.appStoreUrl === 'string' ? parsed.appStoreUrl : '');
          setAppStoreComingSoon(Boolean(parsed.appStoreComingSoon));
          if (typeof parsed.directApkUrl === 'string') setDirectApkUrl(parsed.directApkUrl);
          if (typeof parsed.webAppUrl === 'string' && parsed.webAppUrl.trim()) {
            setWebAppUrl(parsed.webAppUrl);
          }
        } else {
          if (stores.ctaLabel) setPlayStoreUrl(stores.ctaLabel);
          if (stores.ctaUrl) setAppStoreUrl(stores.ctaUrl);
          setPlayStoreComingSoon(!stores.ctaLabel || /id000000000/.test(String(stores.ctaLabel)));
          setAppStoreComingSoon(!stores.ctaUrl || /id000000000/.test(String(stores.ctaUrl)));
        }
      }

      if (about) {
        if (about.title && about.title !== 'About Us') setAboutTitle(about.title);
        if (about.bodyText) setAboutUs(about.bodyText);
        if (about.ctaLabel) setAboutHighlights(about.ctaLabel);
      }

      if (contact) {
        const parsed = safeCmsJson(contact.bodyText);
        if (parsed) {
          if (typeof parsed.email === 'string' && parsed.email.trim()) setContactEmail(parsed.email);
          setContactPhone(typeof parsed.phone === 'string' ? parsed.phone : '');
          if (typeof parsed.location === 'string' && parsed.location.trim()) setContactLocation(parsed.location);
          if (typeof parsed.supportHours === 'string' && parsed.supportHours.trim()) setSupportHours(parsed.supportHours);
          setInstagramUrl(typeof parsed.instagramUrl === 'string' ? parsed.instagramUrl : '');
          setTwitterUrl(typeof parsed.twitterUrl === 'string' ? parsed.twitterUrl : '');
          setYoutubeUrl(typeof parsed.youtubeUrl === 'string' ? parsed.youtubeUrl : '');
          setLinkedinUrl(typeof parsed.linkedinUrl === 'string' ? parsed.linkedinUrl : '');
        }
      } else if (about?.subtitle) {
        setContactEmail(about.subtitle);
      }

      if (Array.isArray(res?.enquiries)) setEnquiries(res.enquiries);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Failed to load website settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWebsiteCms();
  }, []);

  const handleOpenLiveSite = () => {
    const url = 'https://besides.co.in/site';
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      void Linking.openURL(url);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg('');
    try {
      await Promise.all([
        adminApi.saveWebsiteSection({
          sectionKey: 'hero',
          title: heroTitle.trim() || 'Share Real Moments, Right Around You.',
          subtitle: heroSubtitle.trim(),
          bodyText: heroSubtitle.trim() || heroTitle.trim(),
          ctaLabel: heroBadge.trim() || 'Besides 2.0',
          imageUrl: heroVideoUrl.trim() || '/site/assets/hero-video.mp4',
        }),
        adminApi.saveWebsiteSection({
          sectionKey: 'stores',
          title: 'Download Besides',
          subtitle: 'Google Play, App Store & Direct APK',
          bodyText: JSON.stringify({
            playStoreUrl: playStoreUrl.trim(),
            playStoreComingSoon,
            appStoreUrl: appStoreUrl.trim(),
            appStoreComingSoon,
            directApkUrl: directApkUrl.trim(),
            webAppUrl: webAppUrl.trim() || 'https://besides.co.in',
          }),
          ctaLabel: playStoreUrl.trim(),
          ctaUrl: appStoreUrl.trim(),
        }),
        adminApi.saveWebsiteSection({
          sectionKey: 'about',
          title: aboutTitle.trim() || 'Built for Real-World Connections',
          subtitle: contactEmail.trim() || 'besidesapp@gmail.com',
          bodyText: aboutUs.trim(),
          ctaLabel: aboutHighlights.trim(),
        }),
        adminApi.saveWebsiteSection({
          sectionKey: 'contact',
          title: 'Contact & Social Links',
          subtitle: contactEmail.trim() || 'besidesapp@gmail.com',
          bodyText: JSON.stringify({
            email: contactEmail.trim() || 'besidesapp@gmail.com',
            phone: contactPhone.trim(),
            location: contactLocation.trim(),
            supportHours: supportHours.trim(),
            instagramUrl: instagramUrl.trim(),
            twitterUrl: twitterUrl.trim(),
            youtubeUrl: youtubeUrl.trim(),
            linkedinUrl: linkedinUrl.trim(),
          }),
        }),
      ]);
      setSaved(true);
      setTimeout(() => setSaved(false), 2600);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Could not publish website changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleEnquiryStatus = async (id: string, status: 'open' | 'in_progress' | 'resolved') => {
    setBusyEnquiryId(id);
    try {
      const res = await adminApi.updateWebsiteEnquiry(id, { status });
      if (res?.enquiry) {
        setEnquiries((prev) => prev.map((e) => (e.id === id ? res.enquiry : e)));
      }
    } catch {
      setErrorMsg('Failed to update enquiry status.');
    } finally {
      setBusyEnquiryId(null);
    }
  };

  const handleDeleteEnquiry = async (id: string) => {
    setBusyEnquiryId(id);
    try {
      await adminApi.deleteWebsiteEnquiry(id);
      setEnquiries((prev) => prev.filter((e) => e.id !== id));
    } catch {
      setErrorMsg('Failed to delete enquiry.');
    } finally {
      setBusyEnquiryId(null);
    }
  };

  const openEnquiryCount = enquiries.filter((e) => e.status === 'open').length;

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Text style={adminStyles.sectionTitle}>Website Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Edit your multi-page Portfolio Website (besides.co.in/site) — changes publish live immediately.
          </Text>
        </View>
        <View style={adminStyles.actionRow}>
          <TouchableOpacity style={adminStyles.smallBtn} onPress={handleOpenLiveSite}>
            <ExternalLink size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Open Live Website</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              adminStyles.primarySmallBtn,
              saved && { backgroundColor: '#10B981' },
              saving && { opacity: 0.75 },
            ]}
            onPress={handleSave}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : saved ? (
              <CheckCircle2 size={14} color="#FFFFFF" />
            ) : (
              <Globe size={14} color="#FFFFFF" />
            )}
            <Text style={adminStyles.smallBtnText}>
              {saving ? 'Publishing...' : saved ? 'Website Updated!' : 'Publish Changes'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {errorMsg ? (
        <View
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.14)',
            borderColor: 'rgba(239, 68, 68, 0.4)',
            borderWidth: 1,
            borderRadius: 12,
            padding: 12,
            marginBottom: 14,
          }}
        >
          <Text style={{ color: '#FCA5A5', fontSize: 12.5, fontWeight: '600' }}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* 1. Home Hero Section */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>1. Home Hero Section</Text>
        <Text style={adminStyles.panelSubtitle}>
          Shown at the top of the Home page (/site/). Keep the headline short and punchy.
        </Text>

        <Text style={adminStyles.inputLabel}>Hero Badge Label</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={heroBadge}
          onChangeText={setHeroBadge}
          placeholder="Besides 2.0"
          placeholderTextColor="#64748B"
        />

        <Text style={adminStyles.inputLabel}>Homepage Hero Headline</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={heroTitle}
          onChangeText={setHeroTitle}
          placeholder="Share Real Moments, Right Around You."
          placeholderTextColor="#64748B"
        />

        <Text style={adminStyles.inputLabel}>Homepage Hero Subtitle</Text>
        <TextInput
          style={[adminStyles.textInputBox, { minHeight: 68, textAlignVertical: 'top' }]}
          value={heroSubtitle}
          onChangeText={setHeroSubtitle}
          multiline
          placeholder="Discover nearby video moments..."
          placeholderTextColor="#64748B"
        />

        <Text style={adminStyles.inputLabel}>Hero Showcase Video URL (.mp4 / .webm)</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={heroVideoUrl}
          onChangeText={setHeroVideoUrl}
          placeholder="/site/assets/hero-video.mp4"
          placeholderTextColor="#64748B"
          autoCapitalize="none"
        />
        <Text style={{ color: '#94A3B8', fontSize: 11.5, marginTop: 6, marginBottom: 10 }}>
          Auto-plays muted on loop in the Home page hero (/site/). Upload a new MP4 (max 50 MB) or paste any direct video URL.
        </Text>
        <View style={adminStyles.actionRow}>
          <TouchableOpacity
            disabled={uploadingHeroVideo}
            style={[adminStyles.primarySmallBtn, uploadingHeroVideo && { opacity: 0.7 }]}
            onPress={() => {
              if (Platform.OS !== 'web' || typeof document === 'undefined') {
                setHeroVideoNotice('Upload a new video from the Desktop Web Admin Panel (/admin), or paste a direct video URL above.');
                return;
              }
              const input = document.createElement('input');
              input.type = 'file';
              input.accept = 'video/mp4,video/webm,video/quicktime';
              input.onchange = async () => {
                const file = input.files?.[0];
                if (!file) return;
                if (file.size > 50 * 1024 * 1024) {
                  setErrorMsg('Hero video must be 50 MB or smaller.');
                  return;
                }
                setUploadingHeroVideo(true);
                setErrorMsg('');
                setHeroVideoNotice('');
                try {
                  const res = await adminApi.uploadWebsiteHeroVideo(file);
                  if (res?.videoUrl) {
                    setHeroVideoUrl(res.videoUrl);
                    setHeroVideoNotice('Hero video uploaded and published live!');
                    setTimeout(() => setHeroVideoNotice(''), 3500);
                  }
                } catch (err: any) {
                  setErrorMsg(err?.response?.data?.message || 'Failed to upload hero video.');
                } finally {
                  setUploadingHeroVideo(false);
                }
              };
              input.click();
            }}
          >
            {uploadingHeroVideo ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Upload size={14} color="#FFFFFF" />
            )}
            <Text style={adminStyles.smallBtnText}>
              {uploadingHeroVideo ? 'Uploading Video...' : 'Upload New Video (.mp4)'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={adminStyles.smallBtn}
            onPress={() => {
              setHeroVideoUrl('/site/assets/hero-video.mp4');
              setHeroVideoNotice('Reset to default video — click "Publish Changes" to apply.');
            }}
          >
            <RotateCcw size={13} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Reset to Default</Text>
          </TouchableOpacity>
        </View>
        {heroVideoNotice ? (
          <Text style={{ color: '#34D399', fontSize: 12, fontWeight: '600', marginTop: 8 }}>
            {heroVideoNotice}
          </Text>
        ) : null}
      </View>

      {/* 2. App Download Links */}
      <View style={adminStyles.panelCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <Smartphone size={16} color={darkPalette.primary} />
          <Text style={[adminStyles.panelTitle, { marginBottom: 0 }]}>2. App Download Links</Text>
        </View>
        <Text style={adminStyles.panelSubtitle}>
          Update Play Store, App Store, Direct APK & Web App buttons across all 5 portfolio pages.
        </Text>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 6,
            marginBottom: 4,
          }}
        >
          <Text style={[adminStyles.inputLabel, { marginTop: 0, marginBottom: 0 }]}>
            Google Play Store — Mark as &ldquo;Coming Soon&rdquo;
          </Text>
          <Switch
            value={playStoreComingSoon}
            onValueChange={setPlayStoreComingSoon}
            trackColor={{ false: '#334155', true: darkPalette.primary }}
            thumbColor="#FFFFFF"
          />
        </View>
        <TextInput
          style={adminStyles.textInputBox}
          value={playStoreUrl}
          onChangeText={setPlayStoreUrl}
          placeholder="https://play.google.com/store/apps/details?id=com.besides.app"
          placeholderTextColor="#64748B"
          autoCapitalize="none"
        />

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 14,
            marginBottom: 4,
          }}
        >
          <Text style={[adminStyles.inputLabel, { marginTop: 0, marginBottom: 0 }]}>
            Apple App Store — Mark as &ldquo;Coming Soon&rdquo;
          </Text>
          <Switch
            value={appStoreComingSoon}
            onValueChange={setAppStoreComingSoon}
            trackColor={{ false: '#334155', true: darkPalette.primary }}
            thumbColor="#FFFFFF"
          />
        </View>
        <TextInput
          style={adminStyles.textInputBox}
          value={appStoreUrl}
          onChangeText={setAppStoreUrl}
          placeholder="https://apps.apple.com/app/besides/id..."
          placeholderTextColor="#64748B"
          autoCapitalize="none"
        />

        <Text style={adminStyles.inputLabel}>Direct Android .APK Download URL (optional)</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={directApkUrl}
          onChangeText={setDirectApkUrl}
          placeholder="https://expo.dev/artifacts/eas/..."
          placeholderTextColor="#64748B"
          autoCapitalize="none"
        />

        <Text style={adminStyles.inputLabel}>Open Web App URL</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={webAppUrl}
          onChangeText={setWebAppUrl}
          placeholder="https://besides.co.in"
          placeholderTextColor="#64748B"
          autoCapitalize="none"
        />
      </View>

      {/* 3. About Section */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>3. About Section (/site/about)</Text>
        <Text style={adminStyles.panelSubtitle}>
          Tell visitors what Besides is about and highlight what makes the platform stand out.
        </Text>

        <Text style={adminStyles.inputLabel}>About Section Title</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={aboutTitle}
          onChangeText={setAboutTitle}
          placeholder="Built for Real-World Connections"
          placeholderTextColor="#64748B"
        />

        <Text style={adminStyles.inputLabel}>About Us Story / Mission</Text>
        <TextInput
          style={[adminStyles.textInputBox, { minHeight: 96, textAlignVertical: 'top' }]}
          value={aboutUs}
          onChangeText={setAboutUs}
          multiline
          placeholder="Tell your story..."
          placeholderTextColor="#64748B"
        />

        <Text style={adminStyles.inputLabel}>Highlight Chips (comma-separated)</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={aboutHighlights}
          onChangeText={setAboutHighlights}
          placeholder="Nearby Discovery, Video Replies, Voice Bios, Real-Time Chat"
          placeholderTextColor="#64748B"
        />
      </View>

      {/* 4. Contact & Social Details */}
      <View style={adminStyles.panelCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <Mail size={16} color={darkPalette.primary} />
          <Text style={[adminStyles.panelTitle, { marginBottom: 0 }]}>
            4. Contact & Social Details (/site/contact)
          </Text>
        </View>
        <Text style={adminStyles.panelSubtitle}>
          Displayed on the Contact page & footer. New form messages are also emailed to this address.
        </Text>

        <Text style={adminStyles.inputLabel}>Official Contact Email</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={contactEmail}
          onChangeText={setContactEmail}
          placeholder="besidesapp@gmail.com"
          placeholderTextColor="#64748B"
          autoCapitalize="none"
          keyboardType="email-address"
        />

        <Text style={adminStyles.inputLabel}>Support Phone Number (optional)</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={contactPhone}
          onChangeText={setContactPhone}
          placeholder="+91 98765 43210"
          placeholderTextColor="#64748B"
        />

        <Text style={adminStyles.inputLabel}>Location / City</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={contactLocation}
          onChangeText={setContactLocation}
          placeholder="Dubai, UAE & Hyderabad, India"
          placeholderTextColor="#64748B"
        />

        <Text style={adminStyles.inputLabel}>Support Hours</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={supportHours}
          onChangeText={setSupportHours}
          placeholder="Mon–Sat, 9:00 AM – 7:00 PM IST"
          placeholderTextColor="#64748B"
        />

        <Text style={adminStyles.inputLabel}>Instagram URL (optional)</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={instagramUrl}
          onChangeText={setInstagramUrl}
          placeholder="https://instagram.com/besidesapp"
          placeholderTextColor="#64748B"
          autoCapitalize="none"
        />

        <Text style={adminStyles.inputLabel}>X / Twitter URL (optional)</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={twitterUrl}
          onChangeText={setTwitterUrl}
          placeholder="https://x.com/besidesapp"
          placeholderTextColor="#64748B"
          autoCapitalize="none"
        />

        <Text style={adminStyles.inputLabel}>YouTube URL (optional)</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={youtubeUrl}
          onChangeText={setYoutubeUrl}
          placeholder="https://youtube.com/@besidesapp"
          placeholderTextColor="#64748B"
          autoCapitalize="none"
        />

        <Text style={adminStyles.inputLabel}>LinkedIn URL (optional)</Text>
        <TextInput
          style={adminStyles.textInputBox}
          value={linkedinUrl}
          onChangeText={setLinkedinUrl}
          placeholder="https://linkedin.com/company/besides"
          placeholderTextColor="#64748B"
          autoCapitalize="none"
        />
      </View>

      {/* 5. Contact Enquiries Inbox */}
      <View style={adminStyles.panelCard}>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginBottom: 8,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <MessageSquare size={16} color={darkPalette.primary} />
            <Text style={[adminStyles.panelTitle, { marginBottom: 0 }]}>
              5. Contact Enquiries Inbox ({enquiries.length})
            </Text>
            {openEnquiryCount > 0 && (
              <View style={[adminStyles.badge, { backgroundColor: statusColors.open.bg }]}>
                <Text style={[adminStyles.badgeText, { color: statusColors.open.text }]}>
                  {openEnquiryCount} Open
                </Text>
              </View>
            )}
          </View>
          <TouchableOpacity style={adminStyles.smallBtn} onPress={() => void loadWebsiteCms()}>
            <RefreshCw size={13} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>{loading ? 'Refreshing...' : 'Refresh'}</Text>
          </TouchableOpacity>
        </View>
        <Text style={adminStyles.panelSubtitle}>
          Messages submitted by visitors through the Portfolio Website Contact form.
        </Text>

        {enquiries.length === 0 ? (
          <View
            style={{
              paddingVertical: 28,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 12,
              backgroundColor: 'rgba(255,255,255,0.03)',
            }}
          >
            <Text style={{ color: darkPalette.textSecondary, fontSize: 13 }}>
              No enquiries yet. Messages from /site/contact will appear here.
            </Text>
          </View>
        ) : (
          enquiries.map((item) => {
            const st = item.status || 'open';
            const colorCfg =
              st === 'resolved'
                ? statusColors.resolved
                : st === 'in_progress'
                  ? statusColors.pending
                  : statusColors.open;
            const dateStr = item.createdAt
              ? new Date(item.createdAt).toLocaleString()
              : '';
            const busy = busyEnquiryId === item.id;
            return (
              <View key={item.id} style={adminStyles.rowItem}>
                <View style={{ flex: 1, minWidth: 220 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <Text style={adminStyles.itemTitle}>{item.subject || 'Website Enquiry'}</Text>
                    <View style={[adminStyles.badge, { backgroundColor: colorCfg.bg }]}>
                      <Text style={[adminStyles.badgeText, { color: colorCfg.text }]}>
                        {st === 'in_progress' ? 'In Progress' : st}
                      </Text>
                    </View>
                  </View>
                  <Text style={adminStyles.itemSub}>
                    From {item.name} ({item.email}){dateStr ? ` • ${dateStr}` : ''}
                  </Text>
                  <Text
                    style={{
                      color: '#E2E8F0',
                      fontSize: 13,
                      lineHeight: 19,
                      marginTop: 8,
                    }}
                  >
                    {item.message}
                  </Text>
                </View>

                <View style={adminStyles.actionRow}>
                  {(['open', 'in_progress', 'resolved'] as const).map((nextSt) => (
                    <TouchableOpacity
                      key={nextSt}
                      disabled={busy || st === nextSt}
                      style={[
                        adminStyles.chipBtn,
                        st === nextSt && adminStyles.chipBtnActive,
                        (busy || st === nextSt) && { opacity: st === nextSt ? 1 : 0.5 },
                      ]}
                      onPress={() => void handleEnquiryStatus(item.id, nextSt)}
                    >
                      <Text
                        style={[
                          adminStyles.chipText,
                          st === nextSt && adminStyles.chipTextActive,
                        ]}
                      >
                        {nextSt === 'open'
                          ? 'Open'
                          : nextSt === 'in_progress'
                            ? 'In Progress'
                            : 'Resolved'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity
                    disabled={busy}
                    style={[
                      adminStyles.smallBtn,
                      {
                        backgroundColor: 'rgba(239, 68, 68, 0.14)',
                        borderColor: 'rgba(239, 68, 68, 0.35)',
                      },
                    ]}
                    onPress={() => void handleDeleteEnquiry(item.id)}
                  >
                    <Trash2 size={13} color="#F87171" />
                    <Text style={[adminStyles.smallBtnText, { color: '#F87171' }]}>Delete</Text>
                  </TouchableOpacity>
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
// 13. ADMIN & SUPPORT STAFF MANAGEMENT
// ============================================================================
type AuditCategory =
  | 'Moderation'
  | 'Users'
  | 'Content'
  | 'Maps & Settings'
  | 'Website & Legal'
  | 'Staff';

const ROLE_DESCRIPTIONS: Record<'Sub-Admin' | 'Moderator' | 'Support Staff', string> = {
  'Sub-Admin': 'Technical Admin — manages platform config, maps, music, and system operations.',
  Moderator: 'Content Moderator — reviews reports, videos, replies, voice bios, and avatars.',
  'Support Staff': 'Support Executive — helps users, handles enquiries, and views profiles.',
};

function formatStaffRole(role?: string | null): string {
  switch (String(role || '').toUpperCase()) {
    case 'SUPER_ADMIN':
      return 'Super Admin';
    case 'TECHNICAL_ADMIN':
    case 'SUB-ADMIN':
      return 'Sub-Admin';
    case 'CONTENT_MODERATOR':
    case 'MODERATOR':
      return 'Moderator';
    case 'SUPPORT_EXECUTIVE':
    case 'SUPPORT STAFF':
      return 'Support Staff';
    default:
      return role || 'Staff';
  }
}

function titleCaseAction(raw: string): string {
  return String(raw || 'Action')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

const TARGET_TYPE_LABELS: Record<string, string> = {
  AdminNotificationCampaign: 'Notification Campaign',
  MapsRadiusOption: 'Map Radius',
  MapsConfig: 'Maps Settings',
  UserProfile: 'User Profile',
  User: 'User Account',
  Video: 'Video Reel',
  VideoReply: 'Video Reply',
  Comment: 'Comment',
  Report: 'Safety Report',
  WebsiteSection: 'Website CMS',
  ContactEnquiry: 'Contact Enquiry',
  AdminUser: 'Staff Account',
  PlatformSetting: 'Platform Settings',
  BannedKeyword: 'Banned Keyword',
};

function classifyAuditLog(
  actionRaw: string,
  targetTypeRaw?: string
): {
  label: string;
  category: AuditCategory;
  tone: 'danger' | 'warning' | 'info' | 'success';
  targetLabel: string;
} {
  const action = String(actionRaw || '').toUpperCase();
  const targetLabel =
    (targetTypeRaw && TARGET_TYPE_LABELS[targetTypeRaw]) ||
    targetTypeRaw ||
    'System';

  const exactMap: Record<
    string,
    { label: string; category: AuditCategory; tone: 'danger' | 'warning' | 'info' | 'success' }
  > = {
    NOTIFICATIONS_CLEARED: { label: 'Cleared Notifications', category: 'Content', tone: 'danger' },
    NOTIFICATION_SENT: { label: 'Sent Notification', category: 'Content', tone: 'success' },
    NOTIFICATION_DELETED: { label: 'Deleted Notification', category: 'Content', tone: 'danger' },
    MAPS_RADIUS_DELETED: { label: 'Deleted Map Radius', category: 'Maps & Settings', tone: 'danger' },
    MAPS_RADIUS_ADDED: { label: 'Added Map Radius', category: 'Maps & Settings', tone: 'success' },
    MAPS_CONFIG_UPDATED: { label: 'Updated Maps Config', category: 'Maps & Settings', tone: 'info' },
    AVATAR_RESET: { label: 'Reset User Avatar', category: 'Moderation', tone: 'warning' },
    WEBSITE_SECTION_UPDATED: { label: 'Updated Website Section', category: 'Website & Legal', tone: 'info' },
    WEBSITE_HERO_VIDEO_UPDATED: { label: 'Updated Hero Video', category: 'Website & Legal', tone: 'info' },
    WEBSITE_ENQUIRY_UPDATED: { label: 'Updated Contact Enquiry', category: 'Website & Legal', tone: 'info' },
    WEBSITE_ENQUIRY_DELETED: { label: 'Deleted Contact Enquiry', category: 'Website & Legal', tone: 'danger' },
    STAFF_CREATED: { label: 'Added Staff Member', category: 'Staff', tone: 'success' },
    STAFF_UPDATED: { label: 'Updated Staff Member', category: 'Staff', tone: 'info' },
    STAFF_DELETED: { label: 'Removed Staff Member', category: 'Staff', tone: 'danger' },
    SETTINGS_UPDATED: { label: 'Updated Platform Settings', category: 'Maps & Settings', tone: 'info' },
    USER_SUSPENDED: { label: 'Suspended User', category: 'Users', tone: 'warning' },
    USER_BANNED: { label: 'Banned User', category: 'Users', tone: 'danger' },
    USER_RESTORED: { label: 'Restored User', category: 'Users', tone: 'success' },
    VIDEO_DELETED: { label: 'Deleted Video Reel', category: 'Moderation', tone: 'danger' },
    REPLY_DELETED: { label: 'Deleted Video Reply', category: 'Moderation', tone: 'danger' },
    REPORT_RESOLVED: { label: 'Resolved Report', category: 'Moderation', tone: 'success' },
  };

  if (exactMap[action]) {
    return { ...exactMap[action], targetLabel };
  }

  let category: AuditCategory = 'Maps & Settings';
  if (action.includes('STAFF') || action.includes('ADMIN')) category = 'Staff';
  else if (action.includes('WEBSITE') || action.includes('LEGAL') || action.includes('POLICY')) category = 'Website & Legal';
  else if (action.includes('AVATAR') || action.includes('REPORT') || action.includes('KEYWORD') || action.includes('MOD')) category = 'Moderation';
  else if (action.includes('USER')) category = 'Users';
  else if (action.includes('VIDEO') || action.includes('REPLY') || action.includes('COMMENT') || action.includes('NOTIFICATION') || action.includes('MUSIC')) category = 'Content';

  let tone: 'danger' | 'warning' | 'info' | 'success' = 'info';
  if (action.includes('DELETE') || action.includes('CLEAR') || action.includes('BAN') || action.includes('REMOVE')) tone = 'danger';
  else if (action.includes('RESET') || action.includes('SUSPEND') || action.includes('WARN') || action.includes('RESTRICT')) tone = 'warning';
  else if (action.includes('ADD') || action.includes('CREATE') || action.includes('SEND') || action.includes('RESTORE') || action.includes('APPROVE')) tone = 'success';

  return { label: titleCaseAction(action), category, tone, targetLabel };
}

function getToneColors(tone: 'danger' | 'warning' | 'info' | 'success') {
  switch (tone) {
    case 'danger':
      return { bg: 'rgba(239, 68, 68, 0.16)', text: '#F87171', border: 'rgba(239, 68, 68, 0.32)' };
    case 'warning':
      return { bg: 'rgba(245, 158, 11, 0.16)', text: '#FBBF24', border: 'rgba(245, 158, 11, 0.32)' };
    case 'success':
      return { bg: 'rgba(16, 185, 129, 0.16)', text: '#34D399', border: 'rgba(16, 185, 129, 0.32)' };
    default:
      return { bg: 'rgba(56, 189, 248, 0.15)', text: '#38BDF8', border: 'rgba(56, 189, 248, 0.32)' };
  }
}

export const AdminStaffView: React.FC<{
  staff: AdminStaffMember[];
  auditLogs: AdminAuditLog[];
  onAddStaff: (name: string, email: string, role: AdminStaffMember['role']) => void;
  onToggleStaff: (id: string) => void;
}> = ({ staff, auditLogs, onAddStaff, onToggleStaff }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AdminStaffMember['role']>('Moderator');
  const [liveStaff, setLiveStaff] = useState<any[] | null>(null);
  const [liveAuditLogs, setLiveAuditLogs] = useState<any[] | null>(null);
  const [creatingStaff, setCreatingStaff] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [busyStaffId, setBusyStaffId] = useState<string | null>(null);
  const [busyLogId, setBusyLogId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Structured Audit Log filters
  const [logSearch, setLogSearch] = useState('');
  const [logCategory, setLogCategory] = useState<'All' | AuditCategory>('All');
  const [logDateRange, setLogDateRange] = useState<'all' | 'today' | '7d' | '30d'>('all');

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3500);
  };

  const loadStaffAndLogs = async () => {
    setLoadingLogs(true);
    try {
      const [sRows, lRows] = await Promise.all([
        adminApi.getStaff(),
        adminApi.getAuditLogs(100),
      ]);
      if (Array.isArray(sRows)) setLiveStaff(sRows);
      if (Array.isArray(lRows)) setLiveAuditLogs(lRows);
    } catch {
      setErrorMsg('Failed to refresh staff and audit logs.');
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    void loadStaffAndLogs();
  }, []);

  const roleMap: Record<string, string> = {
    'Sub-Admin': 'TECHNICAL_ADMIN',
    Moderator: 'CONTENT_MODERATOR',
    'Support Staff': 'SUPPORT_EXECUTIVE',
  };

  const allLogs = liveAuditLogs !== null ? liveAuditLogs : auditLogs;
  const filteredLogs = allLogs.filter((log: any) => {
    const meta = classifyAuditLog(log.action, log.targetType);
    if (logCategory !== 'All' && meta.category !== logCategory) return false;
    if (logDateRange !== 'all' && log.createdAt) {
      const ts = new Date(log.createdAt).getTime();
      const now = Date.now();
      const msLimit =
        logDateRange === 'today'
          ? 24 * 60 * 60 * 1000
          : logDateRange === '7d'
            ? 7 * 24 * 60 * 60 * 1000
            : 30 * 24 * 60 * 60 * 1000;
      if (now - ts > msLimit) return false;
    }
    const q = logSearch.trim().toLowerCase();
    if (q) {
      const hay = [
        meta.label,
        meta.category,
        meta.targetLabel,
        log.action,
        log.actorEmail || log.actor,
        log.actorRole || log.role,
        log.targetType,
        log.targetId || log.target,
        log.details,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Text style={adminStyles.sectionTitle}>Admin &amp; Support Staff Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Manage Sub-Admins, Moderators, Support Staff &amp; review structured Admin Activity &amp; Audit Logs
          </Text>
        </View>
        <TouchableOpacity style={adminStyles.smallBtn} onPress={() => void loadStaffAndLogs()}>
          <RefreshCw size={13} color="#FFFFFF" />
          <Text style={adminStyles.smallBtnText}>{loadingLogs ? 'Refreshing...' : 'Refresh'}</Text>
        </TouchableOpacity>
      </View>

      {notice ? (
        <View
          style={{
            backgroundColor: 'rgba(16,185,129,0.16)',
            borderColor: 'rgba(16,185,129,0.35)',
            borderWidth: 1,
            borderRadius: 10,
            padding: 11,
            marginBottom: 14,
          }}
        >
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{notice}</Text>
        </View>
      ) : null}

      {errorMsg ? (
        <View
          style={{
            backgroundColor: 'rgba(239,68,68,0.14)',
            borderColor: 'rgba(239,68,68,0.38)',
            borderWidth: 1,
            borderRadius: 10,
            padding: 11,
            marginBottom: 14,
          }}
        >
          <Text style={{ color: '#FCA5A5', fontSize: 12.5, fontWeight: '700' }}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* 1. Create Staff Account */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Create Sub-Admin / Moderation Staff Account</Text>
        <Text style={adminStyles.panelSubtitle}>{ROLE_DESCRIPTIONS[role]}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
          <TextInput
            style={[adminStyles.textInputBox, { flex: 1, minWidth: 160 }]}
            placeholder="Full name"
            placeholderTextColor={darkPalette.textMuted}
            value={name}
            onChangeText={setName}
          />
          <TextInput
            style={[adminStyles.textInputBox, { flex: 1, minWidth: 180 }]}
            placeholder="staff@besides.app"
            placeholderTextColor={darkPalette.textMuted}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
          />
          <TextInput
            style={[adminStyles.textInputBox, { flex: 1, minWidth: 140 }]}
            placeholder="Temp password"
            placeholderTextColor={darkPalette.textMuted}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />
          <TouchableOpacity
            disabled={creatingStaff}
            style={[adminStyles.primarySmallBtn, creatingStaff && { opacity: 0.7 }]}
            onPress={async () => {
              setErrorMsg('');
              if (!name.trim() || !email.trim()) {
                setErrorMsg('Please enter both full name and email address.');
                return;
              }
              setCreatingStaff(true);
              try {
                await adminApi.createStaff({
                  fullName: name.trim(),
                  email: email.trim().toLowerCase(),
                  password: password.trim() || 'Beside@2026',
                  role: roleMap[role] || 'CONTENT_MODERATOR',
                });
                onAddStaff(name.trim(), email.trim().toLowerCase(), role);
                setName('');
                setEmail('');
                setPassword('');
                showNotice('Staff member added successfully.');
                await loadStaffAndLogs();
              } catch (err: any) {
                setErrorMsg(err?.response?.data?.message || 'Failed to add staff member.');
              } finally {
                setCreatingStaff(false);
              }
            }}
          >
            {creatingStaff ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <UserPlus size={14} color="#FFFFFF" />
            )}
            <Text style={adminStyles.smallBtnText}>{creatingStaff ? 'Adding...' : 'Add Staff'}</Text>
          </TouchableOpacity>
        </View>

        <View style={[adminStyles.actionRow, { marginTop: 10 }]}>
          {(['Sub-Admin', 'Moderator', 'Support Staff'] as const).map((r) => (
            <TouchableOpacity
              key={r}
              onPress={() => setRole(r)}
              style={[adminStyles.chipBtn, role === r && adminStyles.chipBtnActive]}
            >
              <Text style={[adminStyles.chipText, role === r && adminStyles.chipTextActive]}>{r}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* 2. Active Admin & Moderation Team */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>
          Active Admin &amp; Moderation Team ({(liveStaff !== null ? liveStaff : staff).length})
        </Text>
        {(liveStaff !== null ? liveStaff : staff).map((m: any) => {
          const displayRole = formatStaffRole(m.role);
          const isSuperAdmin =
            String(m.role || '').toUpperCase() === 'SUPER_ADMIN' || displayRole === 'Super Admin';
          const isActive = m.isActive !== undefined ? Boolean(m.isActive) : m.status === 'active';
          const statusKey = isActive ? 'active' : 'suspended';
          const st = statusColors[statusKey] || statusColors.active;
          const busy = busyStaffId === m.id;
          return (
            <View key={m.id} style={adminStyles.rowItem}>
              <View style={{ flex: 1, minWidth: 200, maxWidth: '100%' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <Shield size={14} color={darkPalette.primaryLight} />
                  <Text style={adminStyles.itemTitle}>{m.fullName || m.name}</Text>
                  <View style={[adminStyles.badge, { backgroundColor: 'rgba(56, 189, 248, 0.14)' }]}>
                    <Text style={[adminStyles.badgeText, { color: darkPalette.accentCyan, fontSize: 10 }]}>
                      {displayRole}
                    </Text>
                  </View>
                </View>
                <Text style={adminStyles.itemSub}>
                  {m.email} • Last login:{' '}
                  {m.lastLoginAt
                    ? new Date(m.lastLoginAt).toLocaleString()
                    : m.lastLogin || 'Never'}
                </Text>
              </View>
              <View style={adminStyles.actionRow}>
                <View style={[adminStyles.badge, { backgroundColor: st.bg }]}>
                  <Text style={[adminStyles.badgeText, { color: st.text }]}>{statusKey}</Text>
                </View>
                {!isSuperAdmin && (
                  <>
                    <Switch
                      disabled={busy}
                      value={isActive}
                      onValueChange={async () => {
                        setBusyStaffId(m.id);
                        try {
                          await adminApi.updateStaff(m.id, { isActive: !isActive });
                          onToggleStaff(m.id);
                          await loadStaffAndLogs();
                        } catch (err: any) {
                          setErrorMsg(err?.response?.data?.message || 'Failed to update staff status.');
                        } finally {
                          setBusyStaffId(null);
                        }
                      }}
                      trackColor={{ true: darkPalette.primary, false: '#334155' }}
                    />
                    <TouchableOpacity
                      disabled={busy}
                      style={[
                        adminStyles.smallBtn,
                        {
                          backgroundColor: 'rgba(239,68,68,0.14)',
                          borderColor: 'rgba(239,68,68,0.35)',
                        },
                      ]}
                      onPress={async () => {
                        setBusyStaffId(m.id);
                        try {
                          await adminApi.deleteStaff(m.id);
                          showNotice(`Removed ${m.email}.`);
                          await loadStaffAndLogs();
                        } catch (err: any) {
                          setErrorMsg(err?.response?.data?.message || 'Failed to remove staff member.');
                        } finally {
                          setBusyStaffId(null);
                        }
                      }}
                    >
                      <Trash2 size={12} color="#F87171" />
                      <Text style={[adminStyles.smallBtnText, { color: '#F87171' }]}>Remove</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>
          );
        })}
      </View>

      {/* 3. Structured Admin Activity & Audit Logs */}
      <View style={adminStyles.panelCard}>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginBottom: 6,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <Text style={[adminStyles.panelTitle, { marginBottom: 0 }]}>
              Admin Activity &amp; Audit Logs
            </Text>
            <View style={[adminStyles.badge, { backgroundColor: 'rgba(224,40,125,0.16)' }]}>
              <Text style={[adminStyles.badgeText, { color: '#F472B6' }]}>
                {filteredLogs.length} / {allLogs.length}
              </Text>
            </View>
          </View>
          <View style={adminStyles.actionRow}>
            <TouchableOpacity style={adminStyles.smallBtn} onPress={() => void loadStaffAndLogs()}>
              <RefreshCw size={12} color="#FFFFFF" />
              <Text style={adminStyles.smallBtnText}>Refresh</Text>
            </TouchableOpacity>
            {allLogs.length > 0 && (
              <TouchableOpacity
                style={[
                  adminStyles.smallBtn,
                  {
                    backgroundColor: 'rgba(239,68,68,0.16)',
                    borderColor: 'rgba(239,68,68,0.42)',
                  },
                ]}
                onPress={() => setConfirmClearAll(true)}
              >
                <Trash2 size={12} color="#F87171" />
                <Text style={[adminStyles.smallBtnText, { color: '#F87171' }]}>Clear All</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
        <Text style={adminStyles.panelSubtitle}>
          Structured history of every admin action — filter by category, date, or keyword, delete single rows, or clear all logs.
        </Text>

        {/* Clear All Inline Confirmation */}
        {confirmClearAll ? (
          <View
            style={{
              backgroundColor: 'rgba(239,68,68,0.14)',
              borderColor: 'rgba(239,68,68,0.4)',
              borderWidth: 1,
              borderRadius: 12,
              padding: 12,
              marginBottom: 14,
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <Text style={{ color: '#FCA5A5', fontSize: 13, fontWeight: '700', flex: 1, minWidth: 200 }}>
              Permanently clear all {allLogs.length} audit log{allLogs.length === 1 ? '' : 's'}? This cannot be undone.
            </Text>
            <View style={adminStyles.actionRow}>
              <TouchableOpacity
                disabled={clearingAll}
                style={adminStyles.smallBtn}
                onPress={() => setConfirmClearAll(false)}
              >
                <Text style={adminStyles.smallBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={clearingAll}
                style={[adminStyles.primarySmallBtn, { backgroundColor: '#EF4444' }]}
                onPress={async () => {
                  setClearingAll(true);
                  setErrorMsg('');
                  try {
                    const res = await adminApi.clearAllAuditLogs();
                    setLiveAuditLogs([]);
                    setConfirmClearAll(false);
                    showNotice(
                      `Cleared ${res?.deletedCount ?? allLogs.length} audit log entries.`
                    );
                  } catch (err: any) {
                    setErrorMsg(err?.response?.data?.message || 'Failed to clear audit logs.');
                    setConfirmClearAll(false);
                  } finally {
                    setClearingAll(false);
                  }
                }}
              >
                {clearingAll ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Trash2 size={12} color="#FFFFFF" />
                )}
                <Text style={adminStyles.smallBtnText}>
                  {clearingAll ? 'Clearing...' : 'Confirm Clear All'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {/* Search + Date Filters */}
        <View style={adminStyles.filterBar}>
          <View style={adminStyles.searchBox}>
            <Search size={14} color={darkPalette.textMuted} />
            <TextInput
              style={adminStyles.searchInput}
              placeholder="Search action, admin email, target, or ID..."
              placeholderTextColor={darkPalette.textMuted}
              value={logSearch}
              onChangeText={setLogSearch}
            />
            {logSearch ? (
              <TouchableOpacity onPress={() => setLogSearch('')}>
                <X size={14} color={darkPalette.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
          <View style={adminStyles.actionRow}>
            {([
              { id: 'all', label: 'All Time' },
              { id: 'today', label: 'Today' },
              { id: '7d', label: '7 Days' },
              { id: '30d', label: '30 Days' },
            ] as const).map((d) => (
              <TouchableOpacity
                key={d.id}
                onPress={() => setLogDateRange(d.id)}
                style={[adminStyles.chipBtn, logDateRange === d.id && adminStyles.chipBtnActive]}
              >
                <Text
                  style={[
                    adminStyles.chipText,
                    logDateRange === d.id && adminStyles.chipTextActive,
                  ]}
                >
                  {d.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Category Filter Chips */}
        <View style={[adminStyles.actionRow, { marginBottom: 14 }]}>
          {([
            'All',
            'Moderation',
            'Users',
            'Content',
            'Maps & Settings',
            'Website & Legal',
            'Staff',
          ] as const).map((cat) => (
            <TouchableOpacity
              key={cat}
              onPress={() => setLogCategory(cat)}
              style={[adminStyles.chipBtn, logCategory === cat && adminStyles.chipBtnActive]}
            >
              <Text
                style={[
                  adminStyles.chipText,
                  logCategory === cat && adminStyles.chipTextActive,
                ]}
              >
                {cat}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Structured Table Header */}
        {filteredLogs.length > 0 && (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              paddingVertical: 8,
              paddingHorizontal: 10,
              borderRadius: 10,
              backgroundColor: 'rgba(255,255,255,0.05)',
              marginBottom: 6,
              gap: 10,
            }}
          >
            <Text style={{ flex: 1.35, minWidth: 150, color: darkPalette.textMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' }}>
              Action &amp; Category
            </Text>
            <Text style={{ flex: 1.15, minWidth: 140, color: darkPalette.textMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' }}>
              Performed By
            </Text>
            <Text style={{ flex: 1.3, minWidth: 150, color: darkPalette.textMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' }}>
              Target &amp; Details
            </Text>
            <Text style={{ width: 135, color: darkPalette.textMuted, fontSize: 11, fontWeight: '800', textTransform: 'uppercase' }}>
              Date &amp; Time
            </Text>
            <Text style={{ width: 38, color: darkPalette.textMuted, fontSize: 11, fontWeight: '800', textAlign: 'center', textTransform: 'uppercase' }}>
              Del
            </Text>
          </View>
        )}

        {/* Structured Rows */}
        {filteredLogs.length === 0 ? (
          <View
            style={{
              paddingVertical: 32,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 12,
              backgroundColor: 'rgba(255,255,255,0.03)',
            }}
          >
            <Clock size={22} color={darkPalette.textMuted} style={{ marginBottom: 8 }} />
            <Text style={{ color: '#CBD5E1', fontSize: 13.5, fontWeight: '700' }}>
              {allLogs.length === 0 ? 'Audit log history is clear' : 'No logs match your filters'}
            </Text>
            <Text style={{ color: darkPalette.textMuted, fontSize: 12, marginTop: 4 }}>
              {allLogs.length === 0
                ? 'New admin actions will appear here automatically.'
                : 'Try changing the search text, category, or date filter.'}
            </Text>
          </View>
        ) : (
          filteredLogs.map((log: any) => {
            const meta = classifyAuditLog(log.action, log.targetType);
            const tone = getToneColors(meta.tone);
            const dt = log.createdAt ? new Date(log.createdAt) : null;
            const dateStr = dt ? dt.toLocaleDateString() : (log.timestamp || '—');
            const timeStr = dt ? dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
            const shortTargetId =
              log.targetId && String(log.targetId).length > 18
                ? `${String(log.targetId).slice(0, 12)}…${String(log.targetId).slice(-4)}`
                : log.targetId;
            const busy = busyLogId === log.id;

            return (
              <View
                key={log.id}
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 10,
                  paddingVertical: 11,
                  paddingHorizontal: 10,
                  borderBottomWidth: 1,
                  borderBottomColor: 'rgba(255,255,255,0.06)',
                }}
              >
                {/* Action & Category */}
                <View style={{ flex: 1.35, minWidth: 150, gap: 4 }}>
                  <View
                    style={{
                      alignSelf: 'flex-start',
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: 8,
                      backgroundColor: tone.bg,
                      borderWidth: 1,
                      borderColor: tone.border,
                    }}
                  >
                    <Text style={{ color: tone.text, fontSize: 11.5, fontWeight: '800' }}>
                      {meta.label}
                    </Text>
                  </View>
                  <Text style={{ color: darkPalette.textMuted, fontSize: 11, fontWeight: '600' }}>
                    {meta.category} • {log.action}
                  </Text>
                </View>

                {/* Performed By */}
                <View style={{ flex: 1.15, minWidth: 140, gap: 3 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }} numberOfLines={1}>
                    {log.actorEmail || log.actor || 'admin@besides.app'}
                  </Text>
                  <Text style={{ color: darkPalette.accentCyan, fontSize: 11, fontWeight: '700' }}>
                    {formatStaffRole(log.actorRole || log.role)}
                  </Text>
                </View>

                {/* Target & Details */}
                <View style={{ flex: 1.3, minWidth: 150, gap: 2 }}>
                  <Text style={{ color: '#E2E8F0', fontSize: 12.5, fontWeight: '700' }} numberOfLines={1}>
                    {meta.targetLabel}
                  </Text>
                  <Text style={{ color: darkPalette.textSecondary, fontSize: 11.5 }} numberOfLines={2}>
                    {log.details
                      ? log.details
                      : shortTargetId
                        ? `ID: ${shortTargetId}`
                        : log.target || '—'}
                  </Text>
                </View>

                {/* Date & Time */}
                <View style={{ width: 135 }}>
                  <Text style={{ color: '#E2E8F0', fontSize: 12, fontWeight: '700' }}>{dateStr}</Text>
                  {timeStr ? (
                    <Text style={{ color: darkPalette.textMuted, fontSize: 11, marginTop: 1 }}>
                      {timeStr}
                    </Text>
                  ) : null}
                </View>

                {/* Single Row Delete */}
                <TouchableOpacity
                  disabled={busy}
                  onPress={async () => {
                    setBusyLogId(log.id);
                    try {
                      await adminApi.deleteAuditLog(log.id);
                      setLiveAuditLogs((prev) =>
                        (prev !== null ? prev : allLogs).filter((item: any) => item.id !== log.id)
                      );
                    } catch {
                      setErrorMsg('Failed to delete audit log entry.');
                    } finally {
                      setBusyLogId(null);
                    }
                  }}
                  style={{
                    width: 34,
                    height: 32,
                    borderRadius: 8,
                    backgroundColor: 'rgba(239,68,68,0.12)',
                    borderWidth: 1,
                    borderColor: 'rgba(239,68,68,0.28)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#F87171" />
                  ) : (
                    <Trash2 size={13} color="#F87171" />
                  )}
                </TouchableOpacity>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
};

// ============================================================================
// 13B. LEGAL & POLICIES (Dedicated Terms, Privacy Policy & Community Guidelines)
// ============================================================================
interface LegalSectionCard {
  id: string;
  heading: string;
  body: string;
}

function parseLegalSectionsClient(raw: string): LegalSectionCard[] {
  const text = String(raw || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [];
  const parts = text.split(/\n(?=##\s+)/);
  const out: LegalSectionCard[] = [];
  parts.forEach((part, idx) => {
    const trimmed = part.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('## ')) {
      const nl = trimmed.indexOf('\n');
      if (nl === -1) {
        out.push({ id: `sec_${idx}_${Date.now()}`, heading: trimmed.slice(3).trim(), body: '' });
      } else {
        out.push({
          id: `sec_${idx}_${Date.now()}`,
          heading: trimmed.slice(3, nl).trim(),
          body: trimmed.slice(nl + 1).trim(),
        });
      }
    } else {
      out.push({ id: `sec_${idx}_${Date.now()}`, heading: 'Overview', body: trimmed });
    }
  });
  return out;
}

function serializeLegalSections(sections: LegalSectionCard[]): string {
  return sections
    .map((s) => {
      const h = s.heading.trim() || 'Untitled Section';
      const b = s.body.trim();
      return b ? `## ${h}\n${b}` : `## ${h}`;
    })
    .join('\n\n');
}

export const LegalPoliciesView: React.FC = () => {
  const [tab, setTab] = useState<'terms' | 'privacy' | 'guidelines'>('terms');
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [termsSections, setTermsSections] = useState<LegalSectionCard[]>([]);
  const [privacySections, setPrivacySections] = useState<LegalSectionCard[]>([]);
  const [guidelinesSections, setGuidelinesSections] = useState<LegalSectionCard[]>([]);
  const [defaultsMap, setDefaultsMap] = useState<{
    terms: string;
    privacy: string;
    guidelines: string;
  }>({ terms: '', privacy: '', guidelines: '' });
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadPolicies = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await adminApi.getSettings();
      const s = res?.settings || {};
      const d = res?.defaults || {};
      setDefaultsMap({
        terms: d.termsOfServiceContent || '',
        privacy: d.privacyPolicyContent || '',
        guidelines: d.communityGuidelines || '',
      });
      const termsRaw = (s.termsOfServiceContent || '').trim() || d.termsOfServiceContent || '';
      const privacyRaw = (s.privacyPolicyContent || '').trim() || d.privacyPolicyContent || '';
      const guidelinesRaw = (s.communityGuidelines || '').trim() || d.communityGuidelines || '';
      setTermsSections(parseLegalSectionsClient(termsRaw));
      setPrivacySections(parseLegalSectionsClient(privacyRaw));
      setGuidelinesSections(parseLegalSectionsClient(guidelinesRaw));
      setUpdatedAt(s.updatedAt || null);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Failed to load legal documents.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPolicies();
  }, []);

  const activeSections =
    tab === 'terms' ? termsSections : tab === 'privacy' ? privacySections : guidelinesSections;
  const setActiveSections = (updater: (prev: LegalSectionCard[]) => LegalSectionCard[]) => {
    if (tab === 'terms') setTermsSections(updater);
    else if (tab === 'privacy') setPrivacySections(updater);
    else setGuidelinesSections(updater);
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg('');
    setSavedMsg('');
    try {
      await adminApi.updateSettings({
        termsOfServiceContent: serializeLegalSections(termsSections),
        privacyPolicyContent: serializeLegalSections(privacySections),
        communityGuidelines: serializeLegalSections(guidelinesSections),
      });
      setUpdatedAt(new Date().toISOString());
      setSavedMsg('Published live! Website (/terms, /privacy) & mobile app Settings updated immediately.');
      setTimeout(() => setSavedMsg(''), 4000);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Failed to save policies.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = () => {
    const raw = defaultsMap[tab];
    if (!raw) return;
    setActiveSections(() => parseLegalSectionsClient(raw));
    setSavedMsg('Default template loaded into editor — click "Save & Publish" to apply live.');
    setTimeout(() => setSavedMsg(''), 3500);
  };

  const handleAddSection = () => {
    setActiveSections((prev) => [
      ...prev,
      { id: `sec_new_${Date.now()}`, heading: 'New Section Title', body: '' },
    ]);
  };

  const handleMoveSection = (index: number, delta: -1 | 1) => {
    setActiveSections((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[target];
      copy[target] = temp;
      return copy;
    });
  };

  const handleRemoveSection = (index: number) => {
    setActiveSections((prev) => prev.filter((_, i) => i !== index));
  };

  const openPublicPage = (path: string) => {
    const url = `https://besides.co.in${path}`;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      void Linking.openURL(url);
    }
  };

  const tabMeta =
    tab === 'terms'
      ? {
          title: 'Terms & Conditions',
          where: 'Shown on Website Footer (/terms) and Mobile App → Settings → Terms & Conditions.',
        }
      : tab === 'privacy'
        ? {
            title: 'Privacy Policy',
            where: 'Shown on Website Footer (/privacy) and Mobile App → Settings → Privacy Policy.',
          }
        : {
            title: 'Community Guidelines',
            where: 'Shown inside Mobile App → Settings → Community Guidelines.',
          };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Text style={adminStyles.sectionTitle}>Legal &amp; Policies</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Easily edit each policy section-by-section. Updates go live on the website and mobile app immediately.
          </Text>
        </View>
        <View style={adminStyles.actionRow}>
          <TouchableOpacity style={adminStyles.smallBtn} onPress={() => openPublicPage('/terms')}>
            <ExternalLink size={13} color={darkPalette.accentCyan} />
            <Text style={adminStyles.smallBtnText}>Open /terms</Text>
          </TouchableOpacity>
          <TouchableOpacity style={adminStyles.smallBtn} onPress={() => openPublicPage('/privacy')}>
            <ExternalLink size={13} color={darkPalette.accentCyan} />
            <Text style={adminStyles.smallBtnText}>Open /privacy</Text>
          </TouchableOpacity>
          <TouchableOpacity
            disabled={saving}
            style={[adminStyles.primarySmallBtn, saving && { opacity: 0.7 }]}
            onPress={() => void handleSave()}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <CheckCircle2 size={14} color="#FFFFFF" />
            )}
            <Text style={adminStyles.smallBtnText}>{saving ? 'Publishing...' : 'Save & Publish'}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {savedMsg ? (
        <View
          style={{
            backgroundColor: 'rgba(16,185,129,0.16)',
            borderColor: 'rgba(16,185,129,0.35)',
            borderWidth: 1,
            borderRadius: 10,
            padding: 11,
            marginBottom: 14,
          }}
        >
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{savedMsg}</Text>
        </View>
      ) : null}

      {errorMsg ? (
        <View
          style={{
            backgroundColor: 'rgba(239,68,68,0.14)',
            borderColor: 'rgba(239,68,68,0.38)',
            borderWidth: 1,
            borderRadius: 10,
            padding: 11,
            marginBottom: 14,
          }}
        >
          <Text style={{ color: '#FCA5A5', fontSize: 12.5, fontWeight: '700' }}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* Document Tabs */}
      <View style={adminStyles.filterBar}>
        {([
          { id: 'terms', label: `Terms & Conditions (${termsSections.length})` },
          { id: 'privacy', label: `Privacy Policy (${privacySections.length})` },
          { id: 'guidelines', label: `Community Guidelines (${guidelinesSections.length})` },
        ] as const).map((t) => (
          <TouchableOpacity
            key={t.id}
            onPress={() => setTab(t.id)}
            style={[adminStyles.chipBtn, tab === t.id && adminStyles.chipBtnActive]}
          >
            <Text style={[adminStyles.chipText, tab === t.id && adminStyles.chipTextActive]}>
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Info Banner + Mode Toggle */}
      <View style={adminStyles.panelCard}>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <View style={{ flex: 1, minWidth: 220 }}>
            <Text style={adminStyles.panelTitle}>{tabMeta.title}</Text>
            <Text style={[adminStyles.panelSubtitle, { marginBottom: 0 }]}>
              {tabMeta.where}
              {updatedAt ? `  •  Last saved: ${new Date(updatedAt).toLocaleString()}` : ''}
            </Text>
          </View>
          <View style={adminStyles.actionRow}>
            <TouchableOpacity
              style={[adminStyles.chipBtn, mode === 'edit' && adminStyles.chipBtnActive]}
              onPress={() => setMode('edit')}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Edit3 size={12} color={mode === 'edit' ? '#FFFFFF' : darkPalette.textSecondary} />
                <Text style={[adminStyles.chipText, mode === 'edit' && adminStyles.chipTextActive]}>
                  Edit Sections
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              style={[adminStyles.chipBtn, mode === 'preview' && adminStyles.chipBtnActive]}
              onPress={() => setMode('preview')}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Eye size={12} color={mode === 'preview' ? '#FFFFFF' : darkPalette.textSecondary} />
                <Text style={[adminStyles.chipText, mode === 'preview' && adminStyles.chipTextActive]}>
                  Live Preview
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity style={adminStyles.smallBtn} onPress={handleResetDefault}>
              <RotateCcw size={12} color="#FFFFFF" />
              <Text style={adminStyles.smallBtnText}>Load Default</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {loading ? (
        <View style={[adminStyles.panelCard, { alignItems: 'center', paddingVertical: 36 }]}>
          <ActivityIndicator size="small" color={darkPalette.primary} />
          <Text style={{ color: darkPalette.textSecondary, fontSize: 13, marginTop: 10 }}>
            Loading legal documents...
          </Text>
        </View>
      ) : mode === 'edit' ? (
        <View>
          {activeSections.map((sec, idx) => (
            <View key={sec.id} style={adminStyles.panelCard}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <View style={[adminStyles.badge, { backgroundColor: 'rgba(224, 40, 125, 0.16)' }]}>
                  <Text style={[adminStyles.badgeText, { color: '#F472B6' }]}>
                    Section {idx + 1}
                  </Text>
                </View>
                <View style={adminStyles.actionRow}>
                  <TouchableOpacity
                    disabled={idx === 0}
                    style={[adminStyles.smallBtn, idx === 0 && { opacity: 0.4 }]}
                    onPress={() => handleMoveSection(idx, -1)}
                  >
                    <ArrowUp size={12} color="#FFFFFF" />
                    <Text style={adminStyles.smallBtnText}>Up</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={idx === activeSections.length - 1}
                    style={[
                      adminStyles.smallBtn,
                      idx === activeSections.length - 1 && { opacity: 0.4 },
                    ]}
                    onPress={() => handleMoveSection(idx, 1)}
                  >
                    <ArrowDown size={12} color="#FFFFFF" />
                    <Text style={adminStyles.smallBtnText}>Down</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      adminStyles.smallBtn,
                      {
                        backgroundColor: 'rgba(239, 68, 68, 0.14)',
                        borderColor: 'rgba(239, 68, 68, 0.35)',
                      },
                    ]}
                    onPress={() => handleRemoveSection(idx)}
                  >
                    <Trash2 size={12} color="#F87171" />
                    <Text style={[adminStyles.smallBtnText, { color: '#F87171' }]}>Remove</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <Text style={[adminStyles.inputLabel, { marginTop: 4 }]}>Section Heading</Text>
              <TextInput
                style={adminStyles.textInputBox}
                value={sec.heading}
                onChangeText={(txt) =>
                  setActiveSections((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, heading: txt } : item))
                  )
                }
                placeholder="e.g. Acceptance of Terms"
                placeholderTextColor={darkPalette.textMuted}
              />

              <Text style={adminStyles.inputLabel}>
                Section Content (start a line with &ldquo;- &rdquo; for bullet points)
              </Text>
              <TextInput
                style={[
                  adminStyles.textInputBox,
                  { minHeight: 112, textAlignVertical: 'top', lineHeight: 21 },
                ]}
                multiline
                value={sec.body}
                onChangeText={(txt) =>
                  setActiveSections((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, body: txt } : item))
                  )
                }
                placeholder="Write clear, easy-to-read paragraphs or bullet points..."
                placeholderTextColor={darkPalette.textMuted}
              />
            </View>
          ))}

          <TouchableOpacity
            style={[
              adminStyles.panelCard,
              {
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'row',
                gap: 8,
                borderStyle: 'dashed',
                borderColor: darkPalette.primary,
                backgroundColor: 'rgba(224, 40, 125, 0.08)',
              },
            ]}
            onPress={handleAddSection}
          >
            <Plus size={16} color={darkPalette.primary} />
            <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' }}>
              Add New Section
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={adminStyles.panelCard}>
          {activeSections.map((sec, idx) => (
            <View
              key={sec.id}
              style={{
                paddingVertical: 14,
                borderBottomWidth: idx === activeSections.length - 1 ? 0 : 1,
                borderBottomColor: 'rgba(255,255,255,0.08)',
              }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '800', marginBottom: 8 }}>
                {idx + 1}. {sec.heading}
              </Text>
              {sec.body
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean)
                .map((line, li) => {
                  const isBullet = /^[-•]\s+/.test(line);
                  return (
                    <Text
                      key={li}
                      style={{
                        color: '#CBD5E1',
                        fontSize: 13.5,
                        lineHeight: 21,
                        marginBottom: 5,
                        paddingLeft: isBullet ? 12 : 0,
                      }}
                    >
                      {isBullet ? `•  ${line.replace(/^[-•]\s+/, '')}` : line}
                    </Text>
                  );
                })}
            </View>
          ))}
        </View>
      )}
    </View>
  );
};

// ============================================================================
// 14. PLATFORM SETTINGS & LIVE SYSTEM HEALTH (No Fake Stats, Upload Limits Preserved)
// ============================================================================
export const PlatformSettingsView: React.FC = () => {
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    'Besides is undergoing scheduled maintenance. Please check back shortly.'
  );
  const [minAppVersionIos, setMinAppVersionIos] = useState('1.0.0');
  const [minAppVersionAndroid, setMinAppVersionAndroid] = useState('1.0.0');
  const [allowNewSignups, setAllowNewSignups] = useState(true);
  const [googleSignInEnabled, setGoogleSignInEnabled] = useState(true);
  const [requireEmailVerification, setRequireEmailVerification] = useState(false);
  const [uploadLimits, setUploadLimits] = useState({ maxVideoSizeMb: 100, maxVideoDurationSec: 180, maxReplyDurationSec: 10 });
  const [systemInfo, setSystemInfo] = useState<any>(null);
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    adminApi
      .getSettings()
      .then((res) => {
        const s = res?.settings;
        if (s) {
          setMaintenanceMode(Boolean(s.maintenanceMode));
          if (s.maintenanceMessage) setMaintenanceMessage(s.maintenanceMessage);
          if (s.minAppVersionIos) setMinAppVersionIos(String(s.minAppVersionIos));
          if (s.minAppVersionAndroid) setMinAppVersionAndroid(String(s.minAppVersionAndroid));
          setAllowNewSignups(s.allowNewSignups !== false);
          setGoogleSignInEnabled(s.googleSignInEnabled !== false);
          setRequireEmailVerification(Boolean(s.requireEmailVerification));
          setUploadLimits({
            maxVideoSizeMb: s.maxVideoSizeMb ?? 100,
            maxVideoDurationSec: s.maxVideoDurationSec ?? 180,
            maxReplyDurationSec: s.maxReplyDurationSec ?? 10,
          });
        }
        if (res?.system) setSystemInfo(res.system);
      })
      .catch(() => {});
  }, []);

  const handleSaveSettings = async () => {
    try {
      // Intentionally do NOT send upload/media limits so existing values remain untouched
      await adminApi.updateSettings({
        maintenanceMode,
        maintenanceMessage: maintenanceMessage.trim(),
        minAppVersionIos: minAppVersionIos.trim() || '1.0.0',
        minAppVersionAndroid: minAppVersionAndroid.trim() || '1.0.0',
        allowNewSignups,
        googleSignInEnabled,
        requireEmailVerification,
      });
      setSavedNotice('Settings saved & applied live across backend, web, and mobile.');
    } catch {
      setSavedNotice('Failed to save settings.');
    }
    setTimeout(() => setSavedNotice(''), 3000);
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Platform Settings</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Live system health, maintenance mode, sign-up controls & minimum app versions
          </Text>
        </View>
        <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={handleSaveSettings}>
          <CheckCircle2 size={14} color="#FFFFFF" />
          <Text style={adminStyles.smallBtnText}>Save Settings</Text>
        </TouchableOpacity>
      </View>

      {savedNotice ? (
        <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 10, padding: 10, marginBottom: 14 }}>
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{savedNotice}</Text>
        </View>
      ) : null}

      {/* Real Live Infrastructure Status */}
      <View style={adminStyles.statsGrid}>
        <View style={adminStyles.statCard}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>API & Database</Text>
            <Server size={17} color={darkPalette.success} />
          </View>
          <Text style={[adminStyles.statValue, { color: darkPalette.success, fontSize: 20 }]}>
            {systemInfo?.dbStatus || 'Checking...'}
          </Text>
          <Text style={adminStyles.statDelta}>
            {systemInfo ? `${systemInfo.dbLatencyMs}ms SQL ping • ${systemInfo.nodeVersion}` : 'Connecting...'}
          </Text>
        </View>

        <View style={adminStyles.statCard}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>AWS S3 & CloudFront CDN</Text>
            <HardDrive size={17} color={darkPalette.accentCyan} />
          </View>
          <Text style={[adminStyles.statValue, { fontSize: 18 }]}>
            {systemInfo?.s3Configured ? 'Connected' : 'Local Storage'}
          </Text>
          <Text style={adminStyles.statDelta} numberOfLines={1}>
            {systemInfo?.cdnUrl || systemInfo?.s3Bucket || 'Direct server storage'}
          </Text>
        </View>

        <View style={adminStyles.statCard}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Live Media Catalog</Text>
            <Wifi size={17} color={darkPalette.primaryLight} />
          </View>
          <Text style={[adminStyles.statValue, { fontSize: 20 }]}>
            {systemInfo ? `${systemInfo.totalReels} Reels` : '—'}
          </Text>
          <Text style={adminStyles.statDelta}>
            {systemInfo ? `${systemInfo.totalUsers} Users • ${systemInfo.totalReplies} Video Replies` : 'Loading live totals'}
          </Text>
        </View>
      </View>

      {/* Maintenance & Version Control */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Maintenance & App Versions</Text>
        <View style={adminStyles.rowItem}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={[adminStyles.itemTitle, maintenanceMode && { color: '#F87171' }]}>
              Application Maintenance Mode
            </Text>
            <Text style={adminStyles.itemSub}>
              Returns HTTP 503 on user APIs and displays maintenance screen on Web, Android & iOS. Admin panel stays open.
            </Text>
          </View>
          <Switch
            value={maintenanceMode}
            onValueChange={setMaintenanceMode}
            trackColor={{ true: darkPalette.danger, false: '#334155' }}
          />
        </View>

        <Text style={adminStyles.inputLabel}>Maintenance Message</Text>
        <TextInput
          style={[adminStyles.textInputBox, { minHeight: 60 }]}
          value={maintenanceMessage}
          onChangeText={setMaintenanceMessage}
          multiline
        />

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text style={adminStyles.inputLabel}>Min Android Version</Text>
            <TextInput style={adminStyles.textInputBox} value={minAppVersionAndroid} onChangeText={setMinAppVersionAndroid} />
          </View>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text style={adminStyles.inputLabel}>Min iOS Version</Text>
            <TextInput style={adminStyles.textInputBox} value={minAppVersionIos} onChangeText={setMinAppVersionIos} />
          </View>
        </View>
      </View>

      {/* Auth & Registration Controls */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Authentication & Sign-Up Controls</Text>
        <View style={adminStyles.rowItem}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={adminStyles.itemTitle}>Allow New Sign-Ups</Text>
            <Text style={adminStyles.itemSub}>Pause new account registrations without affecting existing users</Text>
          </View>
          <Switch value={allowNewSignups} onValueChange={setAllowNewSignups} trackColor={{ true: darkPalette.primary, false: '#334155' }} />
        </View>
        <View style={adminStyles.rowItem}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={adminStyles.itemTitle}>Google Sign-In Enabled</Text>
            <Text style={adminStyles.itemSub}>Show or pause Google login & sign-up across web and mobile</Text>
          </View>
          <Switch value={googleSignInEnabled} onValueChange={setGoogleSignInEnabled} trackColor={{ true: darkPalette.primary, false: '#334155' }} />
        </View>
        <View style={adminStyles.rowItem}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={adminStyles.itemTitle}>Require Email Verification (OTP)</Text>
            <Text style={adminStyles.itemSub}>Require email OTP code during standard registration</Text>
          </View>
          <Switch value={requireEmailVerification} onValueChange={setRequireEmailVerification} trackColor={{ true: darkPalette.primary, false: '#334155' }} />
        </View>
      </View>

      {/* Read-only Upload Limits Summary */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Active Upload & Media Limits (Read-Only)</Text>
        <Text style={adminStyles.panelSubtitle}>
          Current production limits are protected and unchanged. Terms & Privacy have moved to Legal & Policies.
        </Text>
        <Text style={{ color: '#E2E8F0', fontSize: 13, marginTop: 6 }}>
          Max Video Size: {uploadLimits.maxVideoSizeMb} MB • Max Video Duration: {uploadLimits.maxVideoDurationSec}s • Max Reply Duration: {uploadLimits.maxReplyDurationSec}s
        </Text>
      </View>
    </View>
  );
};
