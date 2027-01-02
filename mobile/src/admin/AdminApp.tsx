import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
  useWindowDimensions,
  Image,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  LayoutDashboard,
  Users,
  Video,
  Mic,
  Sliders,
  MessageCircle,
  MapPin,
  Music,
  Flag,
  Bell,
  BarChart3,
  Globe,
  ShieldCheck,
  Settings,
  LogOut,
  Menu,
  X,
  ExternalLink,
  MessageSquare,
  Hash,
  FileText,
} from 'lucide-react-native';
import { darkPalette } from '../theme/colors';
import { AdminAuthScreen } from './AdminAuthScreen';
import { adminApi, setAdminPasskey, verifyAdminPasskey } from '../services/api';
import {
  AdminNavId,
  INITIAL_USERS,
  INITIAL_VIDEOS,
  INITIAL_VOICE_BIOS,
  INITIAL_CHAT_REPORTS,
  INITIAL_MUSIC,
  INITIAL_FILTERS,
  INITIAL_COMPLAINTS,
  INITIAL_NOTIFICATIONS,
  INITIAL_STAFF,
  INITIAL_AUDIT_LOGS,
  UserStatus,
  AdminUserRecord,
  AdminVideoRecord,
  AdminVoiceBioRecord,
  AdminChatReport,
  AdminComplaint,
  AdminNotificationLog,
  AdminStaffMember,
} from './adminData';
import {
  DashboardView,
  UsersView,
  VideosView,
  VoiceBiosView,
  FeedAlgoView,
} from './AdminDashboardViews';
import {
  ChatManagementView,
  MapsManagementView,
  MusicFiltersView,
  ReportsComplaintsView,
  NotificationsView,
} from './AdminOperationsViews';
import {
  AnalyticsView,
  WebsiteManagementView,
  AdminStaffView,
  LegalPoliciesView,
  PlatformSettingsView,
} from './AdminSystemViews';
import {
  RepliesCommentsView,
  ExploreHashtagsView,
} from './AdminModerationViews';

const NAV_ITEMS: { id: AdminNavId; label: string; icon: React.ComponentType<any> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'videos', label: 'Videos & Moments', icon: Video },
  { id: 'replies_comments', label: 'Replies & Comments', icon: MessageSquare },
  { id: 'voice_bios', label: 'Voice Bios', icon: Mic },
  { id: 'feed_algo', label: 'Feed & Algorithms', icon: Sliders },
  { id: 'explore_tags', label: 'Explore & Hashtags', icon: Hash },
  { id: 'chat', label: 'Chat Management', icon: MessageCircle },
  { id: 'maps', label: 'Maps Management', icon: MapPin },
  { id: 'music_filters', label: 'Music Library', icon: Music },
  { id: 'reports', label: 'Reports & Complaints', icon: Flag },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'website', label: 'Website Management', icon: Globe },
  { id: 'admin_staff', label: 'Admin & Staff', icon: ShieldCheck },
  { id: 'legal_policies', label: 'Legal & Policies', icon: FileText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const AdminApp: React.FC<{ onExitToApp?: () => void }> = ({ onExitToApp }) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 920;

  // Auth State
  const [loggedInAdminEmail, setLoggedInAdminEmail] = useState<string | null>(null);
  const [activeNav, setActiveNav] = useState<AdminNavId>('dashboard');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [pendingInspectUserId, setPendingInspectUserId] = useState<string | null>(null);

  // Centralized Platform State (live backend only — zero dummy records)
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [videos, setVideos] = useState<AdminVideoRecord[]>([]);
  const [voiceBios, setVoiceBios] = useState<AdminVoiceBioRecord[]>([]);
  const [chatReports, setChatReports] = useState<AdminChatReport[]>([]);
  const [tracks, setTracks] = useState<typeof INITIAL_MUSIC>([]);
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [complaints, setComplaints] = useState<AdminComplaint[]>([]);
  const [notifications, setNotifications] = useState<AdminNotificationLog[]>([]);
  const [staff, setStaff] = useState<AdminStaffMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<typeof INITIAL_AUDIT_LOGS>([]);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const savedEmail = window.localStorage.getItem('besides_admin_email');
        const savedPass = window.localStorage.getItem('besides_admin_temp_pass');
        if (savedPass) {
          setAdminPasskey(savedPass);
        }
        if (savedEmail) setLoggedInAdminEmail(savedEmail);
      } catch {
        // Ignore storage errors
      }
    }
  }, []);

  const syncFromBackend = async () => {
    try {
      const [remoteVideos, remoteUsers] = await Promise.all([
        adminApi.getVideos(),
        adminApi.getUsers(),
      ]);

      if (Array.isArray(remoteVideos) && remoteVideos.length > 0) {
        const formatDur = (sec?: number | null) => {
          const s = Math.max(0, Math.round(Number(sec || 0)));
          const mins = Math.floor(s / 60);
          const rem = s % 60;
          return `${mins}:${String(rem).padStart(2, '0')}`;
        };
        const mappedVideos: AdminVideoRecord[] = remoteVideos.map((v: any) => ({
          id: v.id,
          title: (v.caption || v.title || '').trim(),
          creator: v.user?.fullName || 'Besides Creator',
          username: v.user?.username || 'besides',
          videoUrl: v.videoUrl || undefined,
          thumbnailUrl:
            v.thumbnailUrl ||
            (v.mediaType === 'image' ? v.videoUrl : 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=400'),
          category: v.category || 'General',
          hashtags: Array.isArray(v.hashtags)
            ? v.hashtags.map((h: any) => `#${h.hashtag?.name || h}`)
            : [],
          duration: v.duration ? formatDur(v.duration) : '0:15',
          durationSec: v.duration ? Math.round(Number(v.duration)) : undefined,
          views: v.viewCount || 0,
          likes: v.likeCount || 0,
          comments: v.commentCount || 0,
          replies: v.replyCount ?? 0,
          shares: v.shareCount || 0,
          completionRate: 0,
          isFeatured: Boolean(v.isFeatured),
          status: (v.status as AdminVideoRecord['status']) || 'published',
          uploadedAt: v.createdAt
            ? new Date(v.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
            : 'Just now',
        }));
        setVideos(mappedVideos);
      }

      if (Array.isArray(remoteUsers) && remoteUsers.length > 0) {
        const mappedUsers: AdminUserRecord[] = remoteUsers.map((u: any) => ({
          id: u.id,
          fullName: u.fullName,
          username: u.username,
          email: u.email,
          phone: u.phone || undefined,
          avatarUrl: u.profile?.avatarUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300',
          status: (u.status as UserStatus) || 'active',
          isVerified: Boolean(u.isVerified),
          isReported: false,
          isFakeSuspect: false,
          audience: u._count?.followers || 0,
          interests: u._count?.following || 0,
          moments: u._count?.videos || 0,
          replies: u._count?.comments || 0,
          joinedAt: u.createdAt ? new Date(u.createdAt).toLocaleDateString() : 'Today',
          lastActive: 'Active',
          location: 'Global',
        }));
        setUsers(mappedUsers);
      }
    } catch {
      // Backend offline or unreachable; keep local state
    }
  };

  useEffect(() => {
    if (loggedInAdminEmail) {
      syncFromBackend();
    }
  }, [loggedInAdminEmail]);

  const addAudit = (action: string, target: string) => {
    setAuditLogs((prev) => [
      {
        id: `al-${Date.now()}`,
        actor: loggedInAdminEmail || 'Super Admin',
        role: 'Super Admin',
        action,
        target,
        timestamp: 'Just now',
      },
      ...prev,
    ]);
  };

  const handleLoginSuccess = (email: string, passkey: string) => {
    setAdminPasskey(passkey);
    setLoggedInAdminEmail(email);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('besides_admin_email', email);
        window.localStorage.setItem('besides_admin_temp_pass', passkey);
      } catch {}
    }
  };

  const handleLogout = () => {
    setAdminPasskey('');
    setLoggedInAdminEmail(null);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem('besides_admin_email');
        window.localStorage.removeItem('besides_admin_temp_pass');
      } catch {}
    }
  };

  // If not authenticated, show Admin Login Screen
  if (!loggedInAdminEmail) {
    return (
      <AdminAuthScreen
        onVerifyPasskey={verifyAdminPasskey}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  const openComplaintsCount = complaints.filter((c) => c.status === 'open').length;

  const renderSidebarContent = () => (
    <View style={styles.sidebarInner}>
      <View style={styles.sidebarBrand}>
        <View style={styles.sidebarLogo}>
          <Image
            source={require('../../assets/logo.png')}
            style={{ width: 34, height: 34 }}
            resizeMode="contain"
          />
        </View>
        <View>
          <Text style={styles.sidebarBrandTitle}>BESIDES</Text>
          <Text style={styles.sidebarBrandSub}>Admin Panel v1</Text>
        </View>
      </View>

      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeNav === item.id;
          return (
            <TouchableOpacity
              key={item.id}
              onPress={() => {
                setActiveNav(item.id);
                setMobileDrawerOpen(false);
              }}
              style={[styles.navItem, isActive && styles.navItemActive]}
              activeOpacity={0.75}
            >
              <Icon
                size={17}
                color={isActive ? darkPalette.primaryLight : darkPalette.textSecondary}
              />
              <Text style={[styles.navLabel, isActive && styles.navLabelActive]}>
                {item.label}
              </Text>
              {item.id === 'reports' && openComplaintsCount > 0 && (
                <View style={styles.navBadge}>
                  <Text style={styles.navBadgeText}>{openComplaintsCount}</Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <View style={styles.sidebarFooter}>
        <TouchableOpacity
          style={styles.logoutBtn}
          onPress={handleLogout}
          activeOpacity={0.8}
        >
          <LogOut size={16} color="#F87171" />
          <Text style={styles.logoutText}>Sign Out</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <View style={styles.shell}>
      {/* Desktop Permanent Sidebar */}
      {isDesktop && <View style={styles.sidebar}>{renderSidebarContent()}</View>}

      {/* Mobile/Tablet Slide-Over Drawer */}
      {!isDesktop && mobileDrawerOpen && (
        <View style={styles.drawerOverlay}>
          <View style={styles.drawerPanel}>
            <TouchableOpacity
              style={styles.drawerCloseBtn}
              onPress={() => setMobileDrawerOpen(false)}
            >
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
            {renderSidebarContent()}
          </View>
          <TouchableOpacity
            style={{ flex: 1 }}
            onPress={() => setMobileDrawerOpen(false)}
          />
        </View>
      )}

      {/* Main Content Column */}
      <View style={styles.mainColumn}>
        {/* Top Navigation Header */}
        <View style={styles.topHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
            {!isDesktop && (
              <TouchableOpacity
                style={styles.menuBtn}
                onPress={() => setMobileDrawerOpen(true)}
              >
                <Menu size={20} color="#FFFFFF" />
              </TouchableOpacity>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.topHeaderTitle} numberOfLines={1}>
                {NAV_ITEMS.find((n) => n.id === activeNav)?.label}
              </Text>
              <Text style={styles.topHeaderSub} numberOfLines={1}>
                Signed in as {loggedInAdminEmail}
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <TouchableOpacity
              style={styles.exitAppBtn}
              onPress={() => {
                if (onExitToApp) {
                  onExitToApp();
                } else if (Platform.OS === 'web' && typeof window !== 'undefined') {
                  window.location.href = '/';
                }
              }}
            >
              <ExternalLink size={14} color={darkPalette.accentCyan} />
              <Text style={styles.exitAppText}>Open App</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Scrollable Active Module View */}
        <ScrollView
          style={styles.contentScroll}
          contentContainerStyle={[styles.contentPadding, !isDesktop && { padding: 14 }]}
          showsVerticalScrollIndicator={false}
        >
          {activeNav === 'dashboard' && (
            <DashboardView
              users={users}
              videos={videos}
              voiceBios={voiceBios}
              openComplaintsCount={openComplaintsCount}
              onNavigate={(tab) => setActiveNav(tab)}
            />
          )}

          {activeNav === 'users' && (
            <UsersView
              users={users}
              initialInspectUserId={pendingInspectUserId}
              onConsumedInspectUser={() => setPendingInspectUserId(null)}
              onUpdateStatus={async (userId: string, status: UserStatus) => {
                setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, status } : u)));
                addAudit(`Changed user status to ${status}`, userId);
                try {
                  await adminApi.updateUser(userId, { status });
                } catch {}
              }}
            />
          )}

          {activeNav === 'videos' && (
            <VideosView
              videos={videos}
              onUpdateVideoStatus={async (id: string, status: AdminVideoRecord['status']) => {
                setVideos((prev) => prev.map((v) => (v.id === id ? { ...v, status } : v)));
                addAudit(`Updated video status to ${status}`, id);
                try {
                  await adminApi.updateVideo(id, { status });
                } catch {}
              }}
              onEditVideoMeta={async (id: string, title: string, category: string, hashtags: string[]) => {
                setVideos((prev) =>
                  prev.map((v) => (v.id === id ? { ...v, title, category, hashtags } : v))
                );
                addAudit('Updated video metadata', id);
                try {
                  await adminApi.updateVideo(id, { caption: title, category });
                } catch {}
              }}
              onCreateContent={async (payload) => {
                if (payload.kind === 'story') {
                  await adminApi.createStory({
                    caption: payload.caption,
                    mediaType: payload.mediaFile?.type?.startsWith('video') ? 'video' : 'image',
                    mediaUrl: payload.mediaUrl || undefined,
                    mediaFile: payload.mediaFile || null,
                  });
                  addAudit('Published live 24h story', payload.caption);
                } else {
                  const created = await adminApi.createVideo({
                    caption: payload.caption,
                    category: payload.category,
                    hashtags: payload.hashtags,
                    mediaType: payload.kind,
                    isFeatured: payload.isFeatured,
                    videoUrl: payload.mediaUrl || undefined,
                    thumbnailUrl: payload.thumbnailUrl || undefined,
                    videoFile: payload.mediaFile || null,
                  });
                  if (created) {
                    setVideos((prev) => [
                      {
                        id: created.id,
                        title: created.caption || payload.caption,
                        creator: created.user?.fullName || 'Besides Official',
                        username: created.user?.username || 'besides',
                        thumbnailUrl:
                          created.thumbnailUrl ||
                          (payload.kind === 'image' ? created.videoUrl : 'https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=400'),
                        category: created.category || payload.category,
                        hashtags: payload.hashtags.split(/\s+/).filter(Boolean),
                        duration: '0:15',
                        views: 0,
                        likes: 0,
                        comments: 0,
                        replies: 0,
                        shares: 0,
                        completionRate: 100,
                        status: 'published',
                        uploadedAt: 'Just now',
                      },
                      ...prev,
                    ]);
                  }
                  addAudit(`Published live ${payload.kind}`, payload.caption);
                }
                await syncFromBackend();
              }}
              onToggleFeatured={async (id: string, isFeatured: boolean) => {
                setVideos((prev) => prev.map((v) => (v.id === id ? { ...v, isFeatured } : v)));
                addAudit(isFeatured ? 'Featured video on feed' : 'Unfeatured video', id);
                try {
                  await adminApi.updateVideo(id, { isFeatured });
                } catch {}
              }}
              onDeleteVideo={async (id: string) => {
                setVideos((prev) => prev.filter((v) => v.id !== id));
                addAudit('Deleted video from live app', id);
                try {
                  await adminApi.deleteVideo(id);
                } catch {}
              }}
            />
          )}

          {activeNav === 'voice_bios' && (
            <VoiceBiosView
              voiceBios={voiceBios}
              onUpdateVoiceBioStatus={(id: string, status: AdminVoiceBioRecord['status']) => {
                setVoiceBios((prev) => prev.map((vb) => (vb.id === id ? { ...vb, status } : vb)));
                addAudit(`Updated Voice Bio status to ${status}`, id);
              }}
            />
          )}

          {activeNav === 'feed_algo' && <FeedAlgoView />}

          {activeNav === 'chat' && (
            <ChatManagementView
              chatReports={chatReports}
              onUpdateChatReport={(id: string, status: AdminChatReport['status']) => {
                setChatReports((prev) => prev.map((cr) => (cr.id === id ? { ...cr, status } : cr)));
                addAudit(`Updated chat report to ${status}`, id);
              }}
            />
          )}

          {activeNav === 'maps' && <MapsManagementView />}

          {activeNav === 'replies_comments' && <RepliesCommentsView />}

          {activeNav === 'explore_tags' && <ExploreHashtagsView />}

          {activeNav === 'music_filters' && (
            <MusicFiltersView
              tracks={tracks}
              filters={filters}
              onAddTrack={(title, artist, genre) => {
                setTracks((prev) => [
                  {
                    id: `m-${Date.now()}`,
                    title,
                    artist,
                    genre,
                    duration: '0:30',
                    uses: 0,
                    licensed: true,
                    active: true,
                  },
                  ...prev,
                ]);
                addAudit('Added licensed music track', title);
              }}
              onToggleTrack={(id) =>
                setTracks((prev) => prev.map((t) => (t.id === id ? { ...t, active: !t.active } : t)))
              }
              onDeleteTrack={(id) => setTracks((prev) => prev.filter((t) => t.id !== id))}
              onToggleFilter={(id) =>
                setFilters((prev) => prev.map((f) => (f.id === id ? { ...f, active: !f.active } : f)))
              }
            />
          )}

          {activeNav === 'reports' && (
            <ReportsComplaintsView
              complaints={complaints}
              onOpenUserSection={() => setActiveNav('users')}
              onInspectOwner={(userId: string) => {
                setPendingInspectUserId(userId);
                setActiveNav('users');
              }}
              onUpdateComplaint={(id: string, status: AdminComplaint['status'], note: string) => {
                setComplaints((prev) =>
                  prev.map((c) => (c.id === id ? { ...c, status, resolutionNote: note } : c))
                );
                addAudit(`Marked complaint ${status}`, id);
              }}
            />
          )}

          {activeNav === 'notifications' && (
            <NotificationsView
              logs={notifications}
              onSendNotification={(
                title: string,
                message: string,
                audience: AdminNotificationLog['audience'],
                type: AdminNotificationLog['type']
              ) => {
                setNotifications((prev) => [
                  {
                    id: `n-${Date.now()}`,
                    title,
                    message,
                    audience,
                    type,
                    sentAt: 'Just now',
                    deliveredCount: audience === 'All Users' ? 48210 : 1200,
                  },
                  ...prev,
                ]);
                addAudit(`Sent ${type} notification`, audience);
              }}
            />
          )}

          {activeNav === 'analytics' && (
            <AnalyticsView
              onInspectUser={(userId: string) => {
                setPendingInspectUserId(userId);
                setActiveNav('users');
              }}
            />
          )}

          {activeNav === 'website' && <WebsiteManagementView />}

          {activeNav === 'admin_staff' && (
            <AdminStaffView
              staff={staff}
              auditLogs={auditLogs}
              onAddStaff={(name: string, email: string, role: AdminStaffMember['role']) => {
                setStaff((prev) => [
                  {
                    id: `st-${Date.now()}`,
                    name,
                    email,
                    role,
                    status: 'active',
                    lastLogin: 'Never',
                    permissions:
                      role === 'Sub-Admin'
                        ? ['Users', 'Videos', 'Reports', 'Analytics']
                        : ['Videos', 'Reports', 'Notifications'],
                  },
                  ...prev,
                ]);
                addAudit(`Created ${role} account`, email);
              }}
              onToggleStaff={(id: string) =>
                setStaff((prev) =>
                  prev.map((s) =>
                    s.id === id
                      ? { ...s, status: s.status === 'active' ? 'disabled' : 'active' }
                      : s
                  )
                )
              }
            />
          )}

          {activeNav === 'legal_policies' && <LegalPoliciesView />}

          {activeNav === 'settings' && <PlatformSettingsView />}
        </ScrollView>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  shell: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: darkPalette.background,
    width: '100%',
    height: '100%',
  },
  sidebar: {
    width: 250,
    backgroundColor: darkPalette.tabBar,
    borderRightWidth: 1,
    borderRightColor: darkPalette.tabBarBorder,
  },
  sidebarInner: {
    flex: 1,
    paddingVertical: 18,
    paddingHorizontal: 14,
  },
  sidebarBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 6,
    paddingBottom: 18,
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: darkPalette.cardBorder,
  },
  sidebarLogo: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebarBrandTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 0.7,
  },
  sidebarBrandSub: {
    color: darkPalette.textSecondary,
    fontSize: 11,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    marginBottom: 3,
  },
  navItemActive: {
    backgroundColor: 'rgba(224, 40, 125, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.35)',
  },
  navLabel: {
    color: darkPalette.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  navLabelActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  navBadge: {
    backgroundColor: darkPalette.danger,
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  navBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  sidebarFooter: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: darkPalette.cardBorder,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
  },
  logoutText: {
    color: '#FCA5A5',
    fontSize: 13,
    fontWeight: '700',
  },
  mainColumn: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    backgroundColor: darkPalette.background,
  },
  topHeader: {
    height: 64,
    paddingHorizontal: 14,
    gap: 10,
    backgroundColor: darkPalette.tabBar,
    borderBottomWidth: 1,
    borderBottomColor: darkPalette.tabBarBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  menuBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: darkPalette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topHeaderTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  topHeaderSub: {
    color: darkPalette.textSecondary,
    fontSize: 11.5,
  },
  exitAppBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: darkPalette.surface,
    borderWidth: 1,
    borderColor: darkPalette.cardBorder,
  },
  exitAppText: {
    color: darkPalette.accentCyan,
    fontSize: 12,
    fontWeight: '700',
  },
  contentScroll: {
    flex: 1,
  },
  contentPadding: {
    padding: 22,
    paddingBottom: 50,
  },
  drawerOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    flexDirection: 'row',
    zIndex: 300,
  },
  drawerPanel: {
    width: 265,
    height: '100%',
    backgroundColor: darkPalette.tabBar,
    position: 'relative',
  },
  drawerCloseBtn: {
    position: 'absolute',
    top: 16,
    right: 12,
    zIndex: 20,
    padding: 4,
  },
});
