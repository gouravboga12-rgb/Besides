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
// 11. REPORTS & ANALYTICS (With Excel/CSV & PDF Export)
// ============================================================================
export const AnalyticsView: React.FC = () => {
  const [range, setRange] = useState<'today' | '7d' | '30d' | '90d'>('30d');
  const [reportType, setReportType] = useState<'User Growth' | 'Video Engagement' | 'Recommendations' | 'Creator Performance' | 'Moderation'>('User Growth');
  const [metrics, setMetrics] = useState<any>(null);
  const [topCreators, setTopCreators] = useState<any[]>([]);
  const [modelRuns, setModelRuns] = useState<any[]>([]);
  const [exportNotice, setExportNotice] = useState('');

  useEffect(() => {
    adminApi
      .getAnalytics(range)
      .then((res) => {
        if (res?.metrics) setMetrics(res.metrics);
        if (Array.isArray(res?.topCreators)) setTopCreators(res.topCreators);
        if (Array.isArray(res?.modelRuns)) setModelRuns(res.modelRuns);
      })
      .catch(() => {});
  }, [range]);

  const rowsByType = {
    'User Growth': [
      { metric: 'Total Registered Users', value: String(metrics?.totalUsers ?? 0), change: 'All time' },
      { metric: `New Registrations (${range})`, value: String(metrics?.newUsers ?? 0), change: range.toUpperCase() },
      { metric: 'Daily Active Users (DAU)', value: String(metrics?.dau ?? 0), change: '24h active' },
      { metric: 'Monthly Active Users (MAU)', value: String(metrics?.mau ?? 0), change: '30d active' },
    ],
    'Video Engagement': [
      { metric: `Reels Uploaded (${range})`, value: String(metrics?.totalVideos ?? 0), change: 'Published' },
      { metric: `Video Replies (${range})`, value: String(metrics?.totalReplies ?? 0), change: '60s replies' },
      { metric: 'Total Views', value: String(metrics?.totalViews ?? 0), change: 'All Reels' },
      { metric: 'Total Likes / Shares', value: `${metrics?.totalLikes ?? 0} / ${metrics?.totalShares ?? 0}`, change: 'Engagement' },
    ],
    Recommendations: [
      { metric: `Feed Impressions (${range})`, value: String(metrics?.impressions ?? 0), change: 'Tracked' },
      { metric: `Watch Completions (${range})`, value: `${metrics?.completions ?? 0} (${metrics?.completionRate ?? 0}%)`, change: 'Completion %' },
      { metric: `Quick Skips <2.5s (${range})`, value: `${metrics?.skips ?? 0} (${metrics?.skipRate ?? 0}%)`, change: 'Skip %' },
      ...modelRuns.map((mr) => ({
        metric: `Model: ${mr.modelName}`,
        value: mr.modelVersion,
        change: String(mr.status || 'active').toUpperCase(),
      })),
    ],
    'Creator Performance': topCreators.length > 0
      ? topCreators.map((c) => ({
          metric: `@${c.username} (${c.fullName})`,
          value: `${c.followerCount} followers`,
          change: `${c._count?.videos ?? 0} Reels`,
        }))
      : [{ metric: 'No creators yet', value: '0', change: '-' }],
    Moderation: [
      { metric: 'Open Reports Queue', value: String(metrics?.openReports ?? 0), change: 'Pending' },
      { metric: 'Suspended Accounts', value: String(metrics?.suspendedUsers ?? 0), change: 'Temporary' },
      { metric: 'Blocked Accounts', value: String(metrics?.blockedUsers ?? 0), change: 'Permanent' },
      { metric: 'Chat Media Items', value: String(metrics?.chatMediaCount ?? 0), change: 'Stored' },
    ],
  }[reportType];

  const triggerDownload = async (type: 'users' | 'analytics', format: 'xlsx' | 'pdf') => {
    try {
      const blob = await adminApi.downloadExport(type, format);
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `besides_${type}_report.${format}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
      setExportNotice(`Downloaded ${type} ${format.toUpperCase()} report!`);
    } catch {
      setExportNotice('Export failed — check backend connection');
    }
    setTimeout(() => setExportNotice(''), 2500);
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Reports & Analytics</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Live SQL metrics, date-range filters & Excel / PDF exports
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

      <View style={adminStyles.filterBar}>
        {(['today', '7d', '30d', '90d'] as const).map((r) => (
          <TouchableOpacity
            key={r}
            onPress={() => setRange(r)}
            style={[adminStyles.chipBtn, range === r && adminStyles.chipBtnActive]}
          >
            <Text style={[adminStyles.chipText, range === r && adminStyles.chipTextActive]}>{r.toUpperCase()}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {exportNotice ? (
        <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 10, padding: 10, marginBottom: 14 }}>
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{exportNotice}</Text>
        </View>
      ) : null}

      <View style={adminStyles.filterBar}>
        {(['User Growth', 'Video Engagement', 'Recommendations', 'Creator Performance', 'Moderation'] as const).map((rt) => (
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
        <Text style={adminStyles.panelTitle}>{reportType} Report</Text>
        <Text style={adminStyles.panelSubtitle}>Generated for Besides Platform • MVP v1</Text>

        {rowsByType.map((row) => (
          <View key={row.metric} style={adminStyles.rowItem}>
            <Text style={adminStyles.itemTitle}>{row.metric}</Text>
            <View style={adminStyles.actionRow}>
              <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800' }}>{row.value}</Text>
              <View style={[adminStyles.badge, { backgroundColor: 'rgba(0, 242, 254, 0.14)' }]}>
                <Text style={[adminStyles.badgeText, { color: darkPalette.accentCyan }]}>{row.change}</Text>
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
// 14. PLATFORM SETTINGS & INFRASTRUCTURE MONITORING
// ============================================================================
export const PlatformSettingsView: React.FC = () => {
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maxVideoSizeMb, setMaxVideoSizeMb] = useState('100');
  const [maxVideoDurationSec, setMaxVideoDurationSec] = useState('180');
  const [maxReplyDurationSec, setMaxReplyDurationSec] = useState('10');
  const [guidelines, setGuidelines] = useState(
    'Be respectful, no spam or phishing, respect user location privacy, and post authentic Moments.'
  );
  const [privacyPolicy, setPrivacyPolicy] = useState(
    'Besides only collects approximate location during active nearby discovery and never sells personal data.'
  );
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    adminApi
      .getSettings()
      .then((res) => {
        const s = res?.settings;
        if (s) {
          setMaintenanceMode(Boolean(s.maintenanceMode));
          if (s.maxVideoSizeMb) setMaxVideoSizeMb(String(s.maxVideoSizeMb));
          if (s.maxVideoDurationSec) setMaxVideoDurationSec(String(s.maxVideoDurationSec));
          if (s.maxReplyDurationSec) setMaxReplyDurationSec(String(s.maxReplyDurationSec));
        }
      })
      .catch(() => {});
  }, []);

  const handleSaveSettings = async () => {
    try {
      await adminApi.updateSettings({
        maintenanceMode,
        maxVideoSizeMb: parseInt(maxVideoSizeMb, 10) || 100,
        maxVideoDurationSec: parseInt(maxVideoDurationSec, 10) || 180,
        maxReplyDurationSec: parseInt(maxReplyDurationSec, 10) || 10,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {}
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Platform Settings & Monitoring</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Backend API health, AWS S3 storage, video streaming bandwidth, limits & maintenance mode
          </Text>
        </View>
        <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={handleSaveSettings}>
          <CheckCircle2 size={14} color="#FFFFFF" />
          <Text style={adminStyles.smallBtnText}>{saved ? 'Settings Saved!' : 'Save Settings'}</Text>
        </TouchableOpacity>
      </View>

      {/* Infrastructure & AWS Monitoring */}
      <View style={adminStyles.statsGrid}>
        <View style={adminStyles.statCard}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>API & Backend Status</Text>
            <Server size={17} color={darkPalette.success} />
          </View>
          <Text style={[adminStyles.statValue, { color: darkPalette.success, fontSize: 20 }]}>Operational</Text>
          <Text style={adminStyles.statDelta}>99.98% uptime • 42ms avg</Text>
        </View>

        <View style={adminStyles.statCard}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>AWS S3 Storage Usage</Text>
            <HardDrive size={17} color={darkPalette.accentCyan} />
          </View>
          <Text style={adminStyles.statValue}>1.42 TB / 5 TB</Text>
          <Text style={adminStyles.statDelta}>28.4% utilized (Videos & Voice Bios)</Text>
        </View>

        <View style={adminStyles.statCard}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Video Streaming Bandwidth</Text>
            <Wifi size={17} color={darkPalette.primaryLight} />
          </View>
          <Text style={adminStyles.statValue}>418 GB / day</Text>
          <Text style={adminStyles.statDelta}>CloudFront CDN hit rate: 96.4%</Text>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <View style={adminStyles.rowItem}>
          <View>
            <Text style={[adminStyles.itemTitle, maintenanceMode && { color: '#F87171' }]}>
              Application Maintenance Mode
            </Text>
            <Text style={adminStyles.itemSub}>
              Temporarily shows maintenance notice on iOS, Android & Web while keeping /admin accessible
            </Text>
          </View>
          <Switch
            value={maintenanceMode}
            onValueChange={setMaintenanceMode}
            trackColor={{ true: darkPalette.danger, false: '#334155' }}
          />
        </View>

        <Text style={adminStyles.inputLabel}>Community Guidelines</Text>
        <TextInput
          style={[adminStyles.textInputBox, { minHeight: 70 }]}
          value={guidelines}
          onChangeText={setGuidelines}
          multiline
        />

        <Text style={adminStyles.inputLabel}>Privacy Policy Summary</Text>
        <TextInput
          style={[adminStyles.textInputBox, { minHeight: 70 }]}
          value={privacyPolicy}
          onChangeText={setPrivacyPolicy}
          multiline
        />
      </View>
    </View>
  );
};
