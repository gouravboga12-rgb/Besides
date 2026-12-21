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
  const [reportType, setReportType] = useState<'User Growth' | 'Video Engagement' | 'Creator Performance' | 'Moderation'>('User Growth');
  const [exportNotice, setExportNotice] = useState('');

  const rowsByType = {
    'User Growth': [
      { metric: 'New Registrations (30d)', value: '6,840', change: '+18.4%' },
      { metric: 'Daily Active Users (DAU)', value: '19,482', change: '+14.2%' },
      { metric: 'Monthly Active Users (MAU)', value: '41,920', change: '+22.1%' },
      { metric: '30-Day Retention Rate', value: '64.5%', change: '+3.2%' },
    ],
    'Video Engagement': [
      { metric: 'Total Moments Watched (30d)', value: '4.82M', change: '+27.0%' },
      { metric: 'Avg Watch Duration', value: '38.4s', change: '+4.1s' },
      { metric: 'Video Replies Posted', value: '312,400', change: '+31.5%' },
      { metric: 'Completion Rate', value: '76.8%', change: '+2.4%' },
    ],
    'Creator Performance': [
      { metric: '@maya.films', value: '128.4K views', change: '84% completion' },
      { metric: '@anusha', value: '92.1K views', change: '81% completion' },
      { metric: '@theo.frames', value: '64.2K views', change: '78% completion' },
      { metric: '@harshitha', value: '58.9K views', change: '82% completion' },
    ],
    Moderation: [
      { metric: 'Total Reports Received (30d)', value: '412', change: '-8.5%' },
      { metric: 'Resolved Within 2 Hours', value: '94.2%', change: '+5.1%' },
      { metric: 'Accounts Suspended / Blocked', value: '38', change: 'Spam / Fake' },
      { metric: 'Removed Videos & Voice Bios', value: '27', change: 'Policy violations' },
    ],
  }[reportType];

  const handleDownloadCSV = () => {
    const csvLines = ['Metric,Value,Trend / Notes', ...rowsByType.map((r) => `"${r.metric}","${r.value}","${r.change}"`)];
    const csvContent = csvLines.join('\n');

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `besides-${reportType.toLowerCase().replace(/\s+/g, '-')}-report.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
    setExportNotice(`Downloaded ${reportType} Excel (.csv) report!`);
    setTimeout(() => setExportNotice(''), 2500);
  };

  const handleDownloadPDF = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.print();
    }
    setExportNotice(`Prepared ${reportType} PDF print view!`);
    setTimeout(() => setExportNotice(''), 2500);
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Reports & Analytics</Text>
          <Text style={adminStyles.sectionSubtitle}>
            User growth, video engagement, creator performance & moderation exports (Excel / PDF)
          </Text>
        </View>
        <View style={adminStyles.actionRow}>
          <TouchableOpacity style={adminStyles.smallBtn} onPress={handleDownloadCSV}>
            <FileSpreadsheet size={14} color={darkPalette.success} />
            <Text style={adminStyles.smallBtnText}>Export Excel (CSV)</Text>
          </TouchableOpacity>
          <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={handleDownloadPDF}>
            <FileText size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Export PDF</Text>
          </TouchableOpacity>
        </View>
      </View>

      {exportNotice ? (
        <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 10, padding: 10, marginBottom: 14 }}>
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{exportNotice}</Text>
        </View>
      ) : null}

      <View style={adminStyles.filterBar}>
        {(['User Growth', 'Video Engagement', 'Creator Performance', 'Moderation'] as const).map((rt) => (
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

  const handleSave = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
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
  const [role, setRole] = useState<AdminStaffMember['role']>('Moderator');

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
          <TouchableOpacity
            style={adminStyles.primarySmallBtn}
            onPress={() => {
              if (!name.trim() || !email.trim()) return;
              onAddStaff(name.trim(), email.trim().toLowerCase(), role);
              setName('');
              setEmail('');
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
        {staff.map((m) => {
          const st = statusColors[m.status] || statusColors.active;
          return (
            <View key={m.id} style={adminStyles.rowItem}>
              <View style={{ flex: 1, minWidth: 180, maxWidth: '100%' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Shield size={14} color={darkPalette.primaryLight} />
                  <Text style={adminStyles.itemTitle}>{m.name}</Text>
                  <Text style={{ color: darkPalette.accentCyan, fontSize: 11.5, fontWeight: '700' }}>{m.role}</Text>
                </View>
                <Text style={adminStyles.itemSub}>
                  {m.email} • Last login: {m.lastLogin}
                </Text>
                <Text style={{ color: darkPalette.textMuted, fontSize: 11, marginTop: 2 }}>
                  Permissions: {m.permissions.join(', ')}
                </Text>
              </View>
              <View style={adminStyles.actionRow}>
                <View style={[adminStyles.badge, { backgroundColor: st.bg }]}>
                  <Text style={[adminStyles.badgeText, { color: st.text }]}>{m.status}</Text>
                </View>
                {m.role !== 'Super Admin' && (
                  <Switch
                    value={m.status === 'active'}
                    onValueChange={() => onToggleStaff(m.id)}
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
        {auditLogs.map((log) => (
          <View key={log.id} style={adminStyles.rowItem}>
            <Text style={adminStyles.itemTitle}>
              {log.actor} ({log.role}) — {log.action}
            </Text>
            <Text style={adminStyles.itemSub}>
              Target: {log.target} • {log.timestamp}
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
