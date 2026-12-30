import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Switch,
  Platform,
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
} from 'lucide-react-native';
import { darkPalette } from '../theme/colors';
import { adminStyles, statusColors } from './adminStyles';
import { adminApi } from '../services/api';
import { AdminStaffMember, AdminAuditLog } from './adminData';

// ============================================================================
// 11. REPORTS & ANALYTICS (Plain-English, Date-Wise Filters, Bar Chart & Exports)
// ============================================================================
export const AnalyticsView: React.FC = () => {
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

        <View style={[adminStyles.panelCard, { flex: 1, minWidth: 240 }]}>
          <Text style={adminStyles.panelTitle}>Most Watched Videos</Text>
          <Text style={adminStyles.panelSubtitle}>Top Reels in {activeRangeLabel}</Text>
          {topReels.length === 0 ? (
            <Text style={adminStyles.itemSub}>No videos uploaded during this period.</Text>
          ) : (
            topReels.map((r, i) => (
              <View key={r.id} style={adminStyles.rowItem}>
                <View style={{ flex: 1, minWidth: 140 }}>
                  <Text style={adminStyles.itemTitle} numberOfLines={1}>
                    {i + 1}. {r.caption?.trim() || `@${r.user?.username || 'creator'}'s Reel`}
                  </Text>
                  <Text style={adminStyles.itemSub}>
                    @{r.user?.username || 'creator'} • {r.likeCount ?? 0} likes • {r.commentCount ?? 0} comments
                  </Text>
                </View>
                <Text style={{ color: darkPalette.accentCyan, fontWeight: '800', fontSize: 13 }}>
                  {r.viewCount ?? 0} views
                </Text>
              </View>
            ))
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
        {rowsByType.map((row) => (
          <View key={row.metric} style={adminStyles.rowItem}>
            <Text style={[adminStyles.itemTitle, { flex: 1 }]}>{row.metric}</Text>
            <View style={adminStyles.actionRow}>
              <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800' }}>{row.value}</Text>
              <View style={[adminStyles.badge, { backgroundColor: 'rgba(0, 242, 254, 0.14)' }]}>
                <Text style={[adminStyles.badgeText, { color: darkPalette.accentCyan }]}>{row.badge}</Text>
              </View>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
};

// ============================================================================
// 12. WEBSITE MANAGEMENT
// ============================================================================
export const WebsiteManagementView: React.FC = () => {
  const [heroTitle, setHeroTitle] = useState('Share Real Moments. Discover People Beside You.');
  const [aboutUs, setAboutUs] = useState(
    'Besides is a next-generation social video and 300m nearby discovery platform built for authentic moments, Voice Bios, and real-time connections.'
  );
  const [contactEmail, setContactEmail] = useState('support@besides.app');
  const [playStoreUrl, setPlayStoreUrl] = useState('https://play.google.com/store/apps/details?id=com.besides.app');
  const [appStoreUrl, setAppStoreUrl] = useState('https://apps.apple.com/app/besides/id000000000');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    adminApi
      .getWebsiteCms()
      .then((res) => {
        const secs = Array.isArray(res?.sections) ? res.sections : [];
        const hero = secs.find((s: any) => s.sectionKey === 'hero');
        const about = secs.find((s: any) => s.sectionKey === 'about');
        const stores = secs.find((s: any) => s.sectionKey === 'stores');
        if (hero?.title) setHeroTitle(hero.title);
        if (about?.bodyText) setAboutUs(about.bodyText);
        if (stores?.ctaLabel) setPlayStoreUrl(stores.ctaLabel);
        if (stores?.ctaUrl) setAppStoreUrl(stores.ctaUrl);
      })
      .catch(() => {});
  }, []);

  const handleSave = async () => {
    try {
      await Promise.all([
        adminApi.saveWebsiteSection({ sectionKey: 'hero', title: heroTitle, bodyText: heroTitle }),
        adminApi.saveWebsiteSection({ sectionKey: 'about', title: 'About Us', bodyText: aboutUs, subtitle: contactEmail }),
        adminApi.saveWebsiteSection({ sectionKey: 'stores', title: 'Download Besides', bodyText: 'App Store & Play Store', ctaLabel: playStoreUrl, ctaUrl: appStoreUrl }),
      ]);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {}
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Website Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Manage homepage content, features, About Us, contact info & App Store / Play Store links
          </Text>
        </View>
        <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={handleSave}>
          <Globe size={14} color="#FFFFFF" />
          <Text style={adminStyles.smallBtnText}>{saved ? 'Website Updated!' : 'Publish Changes'}</Text>
        </TouchableOpacity>
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.inputLabel}>Homepage Hero Headline</Text>
        <TextInput style={adminStyles.textInputBox} value={heroTitle} onChangeText={setHeroTitle} />

        <Text style={adminStyles.inputLabel}>About Us Section</Text>
        <TextInput
          style={[adminStyles.textInputBox, { minHeight: 80 }]}
          value={aboutUs}
          onChangeText={setAboutUs}
          multiline
        />

        <Text style={adminStyles.inputLabel}>Official Contact Email</Text>
        <TextInput style={adminStyles.textInputBox} value={contactEmail} onChangeText={setContactEmail} />

        <Text style={adminStyles.inputLabel}>Google Play Download Link</Text>
        <TextInput style={adminStyles.textInputBox} value={playStoreUrl} onChangeText={setPlayStoreUrl} />

        <Text style={adminStyles.inputLabel}>Apple App Store Download Link</Text>
        <TextInput style={adminStyles.textInputBox} value={appStoreUrl} onChangeText={setAppStoreUrl} />
      </View>
    </View>
  );
};

// ============================================================================
// 13. ADMIN & SUPPORT STAFF MANAGEMENT
// ============================================================================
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

  const loadStaffAndLogs = async () => {
    try {
      const [sRows, lRows] = await Promise.all([
        adminApi.getStaff(),
        adminApi.getAuditLogs(40),
      ]);
      if (Array.isArray(sRows)) setLiveStaff(sRows);
      if (Array.isArray(lRows)) setLiveAuditLogs(lRows);
    } catch {}
  };

  useEffect(() => {
    loadStaffAndLogs();
  }, []);

  const roleMap: Record<string, string> = {
    'Sub-Admin': 'TECHNICAL_ADMIN',
    Moderator: 'CONTENT_MODERATOR',
    'Support Staff': 'SUPPORT_EXECUTIVE',
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Admin & Support Staff Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Manage Super Admin, Sub-Admins, Moderators, Support Staff & Audit Logs
          </Text>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Create Sub-Admin / Moderation Staff Account</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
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
            style={adminStyles.primarySmallBtn}
            onPress={async () => {
              if (!name.trim() || !email.trim()) return;
              try {
                await adminApi.createStaff({
                  fullName: name.trim(),
                  email: email.trim().toLowerCase(),
                  password: password.trim() || 'Beside@2026',
                  role: roleMap[role] || 'CONTENT_MODERATOR',
                });
                await loadStaffAndLogs();
              } catch {}
              onAddStaff(name.trim(), email.trim().toLowerCase(), role);
              setName('');
              setEmail('');
              setPassword('');
            }}
          >
            <UserPlus size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Add Staff</Text>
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

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Active Admin & Moderation Team</Text>
        {(liveStaff !== null ? liveStaff : staff).map((m: any) => {
          const displayRole = m.role || 'Moderator';
          const isActive = m.isActive !== undefined ? Boolean(m.isActive) : m.status === 'active';
          const statusKey = isActive ? 'active' : 'suspended';
          const st = statusColors[statusKey] || statusColors.active;
          return (
            <View key={m.id} style={adminStyles.rowItem}>
              <View style={{ flex: 1, minWidth: 180, maxWidth: '100%' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Shield size={14} color={darkPalette.primaryLight} />
                  <Text style={adminStyles.itemTitle}>{m.fullName || m.name}</Text>
                  <Text style={{ color: darkPalette.accentCyan, fontSize: 11.5, fontWeight: '700' }}>{displayRole}</Text>
                </View>
                <Text style={adminStyles.itemSub}>
                  {m.email} • Last login: {m.lastLoginAt ? new Date(m.lastLoginAt).toLocaleDateString() : (m.lastLogin || 'Never')}
                </Text>
                {Array.isArray(m.permissions) && (
                  <Text style={{ color: darkPalette.textMuted, fontSize: 11, marginTop: 2 }}>
                    Permissions: {m.permissions.join(', ')}
                  </Text>
                )}
              </View>
              <View style={adminStyles.actionRow}>
                <View style={[adminStyles.badge, { backgroundColor: st.bg }]}>
                  <Text style={[adminStyles.badgeText, { color: st.text }]}>{statusKey}</Text>
                </View>
                {displayRole !== 'SUPER_ADMIN' && displayRole !== 'Super Admin' && (
                  <Switch
                    value={isActive}
                    onValueChange={async () => {
                      try {
                        await adminApi.updateStaff(m.id, { isActive: !isActive });
                        await loadStaffAndLogs();
                      } catch {}
                      onToggleStaff(m.id);
                    }}
                    trackColor={{ true: darkPalette.primary, false: '#334155' }}
                  />
                )}
              </View>
            </View>
          );
        })}
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Admin Activity & Audit Logs</Text>
        {(liveAuditLogs !== null ? liveAuditLogs : auditLogs).map((log: any) => (
          <View key={log.id} style={adminStyles.rowItem}>
            <Text style={adminStyles.itemTitle}>
              {log.actorEmail || log.actor} ({log.actorRole || log.role}) — {log.action}
            </Text>
            <Text style={adminStyles.itemSub}>
              Target: {log.targetType ? `${log.targetType}${log.targetId ? ` (${log.targetId})` : ''}` : log.target} •{' '}
              {log.createdAt ? new Date(log.createdAt).toLocaleString() : log.timestamp}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
};

// ============================================================================
// 13B. LEGAL & POLICIES (Dedicated Terms, Privacy Policy & Community Guidelines)
// ============================================================================
export const LegalPoliciesView: React.FC = () => {
  const [tab, setTab] = useState<'terms' | 'privacy' | 'guidelines'>('terms');
  const [termsText, setTermsText] = useState('');
  const [privacyText, setPrivacyText] = useState('');
  const [guidelinesText, setGuidelinesText] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    adminApi
      .getSettings()
      .then((res) => {
        const s = res?.settings;
        if (s) {
          setTermsText(s.termsOfServiceContent || '');
          setPrivacyText(s.privacyPolicyContent || '');
          setGuidelinesText(s.communityGuidelines || '');
          setUpdatedAt(s.updatedAt || null);
        }
      })
      .catch(() => {});
  }, []);

  const handleSave = async () => {
    try {
      await adminApi.updateSettings({
        termsOfServiceContent: termsText,
        privacyPolicyContent: privacyText,
        communityGuidelines: guidelinesText,
      });
      setUpdatedAt(new Date().toISOString());
      setSavedMsg('Saved! Public /terms & /privacy pages updated live.');
    } catch {
      setSavedMsg('Failed to save policies.');
    }
    setTimeout(() => setSavedMsg(''), 3000);
  };

  const openPublicPage = (path: string) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(`https://besides.co.in${path}`, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <Text style={adminStyles.sectionTitle}>Legal & Policies</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Edit Terms & Conditions, Privacy Policy, and Community Guidelines. Served live on besides.co.in & in-app.
          </Text>
        </View>
        <View style={adminStyles.actionRow}>
          <TouchableOpacity style={adminStyles.smallBtn} onPress={() => openPublicPage('/terms')}>
            <Globe size={13} color={darkPalette.accentCyan} />
            <Text style={adminStyles.smallBtnText}>View /terms</Text>
          </TouchableOpacity>
          <TouchableOpacity style={adminStyles.smallBtn} onPress={() => openPublicPage('/privacy')}>
            <Globe size={13} color={darkPalette.accentCyan} />
            <Text style={adminStyles.smallBtnText}>View /privacy</Text>
          </TouchableOpacity>
          <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={handleSave}>
            <CheckCircle2 size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Save & Publish</Text>
          </TouchableOpacity>
        </View>
      </View>

      {savedMsg ? (
        <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 10, padding: 10, marginBottom: 14 }}>
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{savedMsg}</Text>
        </View>
      ) : null}

      <View style={adminStyles.filterBar}>
        {([
          { id: 'terms', label: 'Terms & Conditions' },
          { id: 'privacy', label: 'Privacy Policy' },
          { id: 'guidelines', label: 'Community Guidelines' },
        ] as const).map((t) => (
          <TouchableOpacity
            key={t.id}
            onPress={() => setTab(t.id)}
            style={[adminStyles.chipBtn, tab === t.id && adminStyles.chipBtnActive]}
          >
            <Text style={[adminStyles.chipText, tab === t.id && adminStyles.chipTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>
          {tab === 'terms'
            ? 'Terms & Conditions (https://besides.co.in/terms)'
            : tab === 'privacy'
              ? 'Privacy Policy (https://besides.co.in/privacy)'
              : 'Community Guidelines (In-App)'}
        </Text>
        <Text style={adminStyles.panelSubtitle}>
          {updatedAt
            ? `Last saved: ${new Date(updatedAt).toLocaleString()}`
            : 'Changes immediately update both the website legal pages and mobile app.'}
        </Text>

        <TextInput
          style={[adminStyles.textInputBox, { minHeight: 280, textAlignVertical: 'top', lineHeight: 22 }]}
          multiline
          placeholder={
            tab === 'terms'
              ? 'Write your full Terms & Conditions here...'
              : tab === 'privacy'
                ? 'Write your full Privacy Policy here...'
                : 'Write your Community Guidelines here...'
          }
          placeholderTextColor={darkPalette.textMuted}
          value={tab === 'terms' ? termsText : tab === 'privacy' ? privacyText : guidelinesText}
          onChangeText={
            tab === 'terms' ? setTermsText : tab === 'privacy' ? setPrivacyText : setGuidelinesText
          }
        />
      </View>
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
