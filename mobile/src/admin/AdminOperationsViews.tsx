import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Switch,
  Image,
} from 'react-native';
import {
  MessageCircle,
  MapPin,
  Music,
  SlidersHorizontal,
  Flag,
  Bell,
  ShieldCheck,
  Ban,
  CheckCircle2,
  Eye,
  Play,
  Plus,
  Trash2,
  Send,
  AlertTriangle,
  X,
} from 'lucide-react-native';
import { darkPalette } from '../theme/colors';
import { adminStyles, statusColors } from './adminStyles';
import { adminApi } from '../services/api';
import {
  AdminChatReport,
  AdminMusicTrack,
  AdminFilterItem,
  AdminComplaint,
  AdminNotificationLog,
} from './adminData';

// ============================================================================
// 06. CHAT MANAGEMENT (4 Wired Global Controls + Mute/Unmute + Reports)
// ============================================================================
export const ChatManagementView: React.FC<{
  chatReports: AdminChatReport[];
  onUpdateChatReport: (id: string, status: AdminChatReport['status']) => void;
}> = ({ chatReports, onUpdateChatReport }) => {
  const [controls, setControls] = useState({
    chatServiceEnabled: true,
    chatMediaEnabled: true,
    chatGroupsEnabled: true,
    chatKeywordFilterEnabled: true,
  });
  const [chatStats, setChatStats] = useState<any>(null);
  const [restrictedUsers, setRestrictedUsers] = useState<any[]>([]);
  const [liveReports, setLiveReports] = useState<any[] | null>(null);
  const [muteUsername, setMuteUsername] = useState('');
  const [muteHours, setMuteHours] = useState<'24' | '72' | '168'>('24');
  const [muteReason, setMuteReason] = useState('');
  const [notice, setNotice] = useState('');

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 2800);
  };

  const loadChatReports = async () => {
    try {
      const res = await adminApi.getChatReports();
      if (res?.stats) setChatStats(res.stats);
      if (res?.chatControls) setControls(res.chatControls);
      if (Array.isArray(res?.restrictedUsers)) setRestrictedUsers(res.restrictedUsers);
      if (Array.isArray(res?.reports)) {
        setLiveReports(
          res.reports.map((r: any) => ({
            id: r.id,
            messageId: r.messageId || null,
            chatType: 'Direct Message',
            targetUserId: r.targetUserId || r.targetId,
            reportedUser: r.targetUsername ? `@${r.targetUsername}` : r.targetId,
            reportedBy: r.reporterId,
            snippet: r.snippet || r.reason,
            isDeleted: Boolean(r.isDeleted),
            reason: r.category || 'Reported Message',
            status: r.status === 'resolved' || r.status === 'dismissed' ? 'resolved' : 'pending',
            timestamp: r.createdAt ? new Date(r.createdAt).toLocaleDateString() : 'Recent',
          }))
        );
      }
    } catch {}
  };

  useEffect(() => {
    loadChatReports();
  }, []);

  const toggleControl = async (key: keyof typeof controls, val: boolean) => {
    setControls((prev) => ({ ...prev, [key]: val }));
    try {
      await adminApi.updateSettings({ [key]: val });
      flash('Chat control saved & applied live!');
    } catch {
      flash('Failed to save chat control.');
    }
  };

  const handleMuteByUsername = async () => {
    if (!muteUsername.trim()) return;
    try {
      await adminApi.restrictUserChatByUsername(muteUsername.trim(), Number(muteHours), muteReason.trim());
      setMuteUsername('');
      setMuteReason('');
      await loadChatReports();
      flash('User messaging restricted.');
    } catch (err: any) {
      flash(err?.response?.data?.message || 'Could not restrict user.');
    }
  };

  const handleUnrestrict = async (userId: string, username: string) => {
    try {
      await adminApi.unrestrictUserChat(userId);
      await loadChatReports();
      flash(`Removed chat restriction for @${username}.`);
    } catch {}
  };

  const displayReports = liveReports !== null ? liveReports : chatReports;

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Chat Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Live messaging switches, account chat restrictions & reported message moderation (Privacy Protected)
          </Text>
        </View>
      </View>

      {notice ? (
        <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 10, padding: 10, marginBottom: 12 }}>
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{notice}</Text>
        </View>
      ) : null}

      <View style={adminStyles.statsGrid}>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Total Messages</Text>
          <Text style={adminStyles.statValue}>{(chatStats?.totalMessages ?? 0).toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>{chatStats?.messagesLast24h ?? 0} in last 24h</Text>
        </View>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Active Conversations</Text>
          <Text style={adminStyles.statValue}>{(chatStats?.totalConversations ?? 0).toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>{chatStats?.onlineUsersCount ?? 0} online right now</Text>
        </View>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Restricted Users</Text>
          <Text style={[adminStyles.statValue, { color: '#FBBF24' }]}>{restrictedUsers.length}</Text>
          <Text style={adminStyles.statDelta}>{chatStats?.pendingReportsCount ?? 0} open chat reports</Text>
        </View>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Privacy Compliance</Text>
          <Text style={[adminStyles.statValue, { fontSize: 16, color: darkPalette.accentCyan }]}>Reported-Only</Text>
          <Text style={adminStyles.statDelta}>{chatStats?.activeBannedKeywords ?? 0} blocked words active</Text>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Global Messaging Controls</Text>
        {([
          { key: 'chatServiceEnabled', title: 'Global Direct & Group Messaging', sub: 'Pause or resume all chat sending across iOS, Android & Web' },
          { key: 'chatMediaEnabled', title: 'Allow Media Attachments in Chat', sub: 'Allow or pause image, video, and voice file uploads inside DMs' },
          { key: 'chatGroupsEnabled', title: 'Allow Creating New Group Chats', sub: 'Enable or pause new group chat creation' },
          { key: 'chatKeywordFilterEnabled', title: 'Block Banned Keywords Automatically', sub: 'Reject messages containing words from Explore & Hashtags blocked list' },
        ] as const).map((row) => (
          <View key={row.key} style={adminStyles.rowItem}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={adminStyles.itemTitle}>{row.title}</Text>
              <Text style={adminStyles.itemSub}>{row.sub}</Text>
            </View>
            <Switch
              value={controls[row.key]}
              onValueChange={(val) => toggleControl(row.key, val)}
              trackColor={{ true: darkPalette.primary, false: '#334155' }}
            />
          </View>
        ))}
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Restrict / Mute a User from Messaging</Text>
        <Text style={adminStyles.panelSubtitle}>User can still watch Reels, but cannot send DMs until the timer expires</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10, alignItems: 'center' }}>
          <TextInput
            style={[adminStyles.textInputBox, { flex: 1, minWidth: 160 }]}
            placeholder="@username"
            placeholderTextColor={darkPalette.textMuted}
            value={muteUsername}
            onChangeText={setMuteUsername}
            autoCapitalize="none"
          />
          <TextInput
            style={[adminStyles.textInputBox, { flex: 1.5, minWidth: 180 }]}
            placeholder="Reason (optional)"
            placeholderTextColor={darkPalette.textMuted}
            value={muteReason}
            onChangeText={setMuteReason}
          />
          {(['24', '72', '168'] as const).map((h) => (
            <TouchableOpacity
              key={h}
              onPress={() => setMuteHours(h)}
              style={[adminStyles.chipBtn, muteHours === h && adminStyles.chipBtnActive]}
            >
              <Text style={[adminStyles.chipText, muteHours === h && adminStyles.chipTextActive]}>
                {h === '24' ? '24h' : h === '72' ? '3d' : '7d'}
              </Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={handleMuteByUsername}>
            <Ban size={13} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Restrict Chat</Text>
          </TouchableOpacity>
        </View>

        {restrictedUsers.length > 0 && (
          <View style={{ marginTop: 14 }}>
            <Text style={adminStyles.inputLabel}>Currently Restricted Accounts</Text>
            {restrictedUsers.map((ru) => (
              <View key={ru.id} style={adminStyles.rowItem}>
                <View>
                  <Text style={adminStyles.itemTitle}>{ru.fullName} (@{ru.username})</Text>
                  <Text style={adminStyles.itemSub}>
                    Muted until {new Date(ru.chatRestrictedUntil).toLocaleString()}
                  </Text>
                </View>
                <TouchableOpacity style={adminStyles.smallBtn} onPress={() => handleUnrestrict(ru.id, ru.username)}>
                  <CheckCircle2 size={13} color={darkPalette.success} />
                  <Text style={adminStyles.smallBtnText}>Unmute</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Reported Messages Queue</Text>
        <Text style={adminStyles.panelSubtitle}>Only flagged snippets are visible to moderators</Text>

        {displayReports.length === 0 ? (
          <Text style={[adminStyles.itemSub, { paddingVertical: 18, textAlign: 'center' }]}>
            No reported messages right now.
          </Text>
        ) : (
          displayReports.map((cr: any) => {
            const st = statusColors[cr.status] || statusColors.pending;
            return (
              <View key={cr.id} style={adminStyles.rowItem}>
                <View style={{ flex: 1, minWidth: 200, maxWidth: '100%' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <MessageCircle size={15} color={darkPalette.primaryLight} />
                    <Text style={adminStyles.itemTitle}>
                      {cr.reportedUser} ({cr.chatType})
                    </Text>
                    <Text style={{ color: darkPalette.textMuted, fontSize: 11 }}>{cr.timestamp}</Text>
                  </View>
                  <Text style={{ color: '#E2E8F0', fontSize: 12.5, marginTop: 4 }}>{cr.snippet}</Text>
                  <Text style={{ color: '#FBBF24', fontSize: 11.5, marginTop: 2 }}>Reason: {cr.reason}</Text>
                </View>

                <View style={adminStyles.actionRow}>
                  <View style={[adminStyles.badge, { backgroundColor: st.bg }]}>
                    <Text style={[adminStyles.badgeText, { color: st.text }]}>{cr.status}</Text>
                  </View>
                  {cr.messageId && !cr.isDeleted ? (
                    <TouchableOpacity
                      style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.5)' }]}
                      onPress={async () => {
                        try {
                          await adminApi.deleteAdminChatMessage(cr.messageId);
                          await loadChatReports();
                          flash('Message removed.');
                        } catch {}
                      }}
                    >
                      <Trash2 size={13} color="#F87171" />
                      <Text style={adminStyles.smallBtnText}>Delete Msg</Text>
                    </TouchableOpacity>
                  ) : null}
                  {cr.status !== 'restricted' && (
                    <TouchableOpacity
                      style={adminStyles.smallBtn}
                      onPress={async () => {
                        try {
                          if (cr.targetUserId) await adminApi.restrictUserChat(cr.targetUserId, 24);
                          await adminApi.actionReport(cr.id, 'RESOLVE', 'Chat restricted for 24h');
                          await loadChatReports();
                        } catch {}
                        onUpdateChatReport(cr.id, 'restricted');
                      }}
                    >
                      <Ban size={13} color="#F87171" />
                      <Text style={adminStyles.smallBtnText}>Mute 24h</Text>
                    </TouchableOpacity>
                  )}
                  {cr.status !== 'resolved' && (
                    <TouchableOpacity
                      style={adminStyles.smallBtn}
                      onPress={async () => {
                        try {
                          await adminApi.actionReport(cr.id, 'RESOLVE', 'Resolved by moderator');
                          await loadChatReports();
                        } catch {}
                        onUpdateChatReport(cr.id, 'resolved');
                      }}
                    >
                      <CheckCircle2 size={13} color={darkPalette.success} />
                      <Text style={adminStyles.smallBtnText}>Resolve</Text>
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
// 07. MAPS & LOCATION MANAGEMENT
// ============================================================================
export const MapsManagementView: React.FC = () => {
  const [mapsEnabled, setMapsEnabled] = useState(true);
  const [respectPrivacy, setRespectPrivacy] = useState(true);
  const [defaultRadiusMeters, setDefaultRadiusMeters] = useState<number>(100);
  const [radiusOptions, setRadiusOptions] = useState<
    Array<{ id: string; label: string; radiusMeters: number; mapboxZoom: number; isActive: boolean }>
  >([]);
  const [newLabel, setNewLabel] = useState('');
  const [newMeters, setNewMeters] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadMaps = async () => {
    try {
      const res = await adminApi.getMapsConfig();
      if (res?.maps) {
        setMapsEnabled(Boolean(res.maps.isEnabled));
        setDefaultRadiusMeters(Number(res.maps.defaultRadiusMeters) || 100);
      }
      if (Array.isArray(res?.allOptions)) {
        setRadiusOptions(
          [...res.allOptions].sort((a, b) => Number(a.radiusMeters) - Number(b.radiusMeters))
        );
      }
    } catch {
      // Keep local defaults if backend unreachable
    }
  };

  useEffect(() => {
    loadMaps();
  }, []);

  const flashMsg = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 2200);
  };

  const handleToggleGlobal = async (val: boolean) => {
    setMapsEnabled(val);
    try {
      await adminApi.updateMapsConfig({ isEnabled: val });
      flashMsg(val ? 'Maps enabled globally' : 'Maps disabled globally');
    } catch {
      flashMsg('Failed to update Maps status');
    }
  };

  const handleSetDefaultRadius = async (meters: number) => {
    setDefaultRadiusMeters(meters);
    try {
      await adminApi.updateMapsConfig({ defaultRadiusMeters: meters });
      flashMsg(`Default radius set to ${meters >= 1000 ? `${meters / 1000} km` : `${meters} m`}`);
    } catch {
      flashMsg('Failed to update default radius');
    }
  };

  const handleAddRadius = async () => {
    const meters = parseInt(newMeters.trim(), 10);
    if (!newLabel.trim() || !meters || meters < 50 || meters > 25000) {
      flashMsg('Enter label and radius between 50m and 25000m');
      return;
    }
    const zoom = meters <= 150 ? 16.2 : meters <= 350 ? 15.6 : meters <= 1200 ? 14.3 : meters <= 3000 ? 13.5 : meters <= 6000 ? 12.2 : 11.0;
    try {
      await adminApi.addMapsRadius({
        label: newLabel.trim(),
        radiusMeters: meters,
        mapboxZoom: zoom,
        sortOrder: meters,
        isActive: true,
      });
      setNewLabel('');
      setNewMeters('');
      await loadMaps();
      flashMsg('Added radius option');
    } catch {
      flashMsg('Could not add radius (check duplicate meters)');
    }
  };

  const handleToggleOption = async (opt: { id: string; isActive: boolean }) => {
    try {
      await adminApi.updateMapsRadius(opt.id, { isActive: !opt.isActive });
      await loadMaps();
    } catch {}
  };

  const handleDeleteOption = async (id: string) => {
    try {
      await adminApi.deleteMapsRadius(id);
      await loadMaps();
      flashMsg('Removed radius option');
    } catch {}
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Maps & Location Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Live Explore radius tiers (100m up to 12km), global Maps toggle & privacy controls
          </Text>
        </View>
        {statusMsg && (
          <View style={adminStyles.primarySmallBtn}>
            <Text style={adminStyles.smallBtnText}>{statusMsg}</Text>
          </View>
        )}
      </View>

      <View style={adminStyles.statsGrid}>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Active Radius Tiers</Text>
          <Text style={adminStyles.statValue}>{radiusOptions.filter((o) => o.isActive).length}</Text>
          <Text style={adminStyles.statDelta}>Synced live to Explore page</Text>
        </View>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Default Discovery Radius</Text>
          <Text style={[adminStyles.statValue, { color: darkPalette.primaryLight }]}>
            {defaultRadiusMeters >= 1000 ? `${defaultRadiusMeters / 1000} km` : `${defaultRadiusMeters} m`}
          </Text>
          <Text style={adminStyles.statDelta}>Approximate coordinates for others</Text>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Global Maps & Radius Controls</Text>

        <View style={adminStyles.rowItem}>
          <View>
            <Text style={adminStyles.itemTitle}>Enable Maps Module Globally</Text>
            <Text style={adminStyles.itemSub}>Turns Explore Map tab on/off across iOS, Android & Web</Text>
          </View>
          <Switch value={mapsEnabled} onValueChange={handleToggleGlobal} trackColor={{ true: darkPalette.primary, false: '#334155' }} />
        </View>

        <View style={adminStyles.rowItem}>
          <View>
            <Text style={adminStyles.itemTitle}>Enforce Location Permissions & Visibility Preferences</Text>
            <Text style={adminStyles.itemSub}>Never track users in background; respect "Discoverable" toggle</Text>
          </View>
          <Switch value={respectPrivacy} onValueChange={setRespectPrivacy} trackColor={{ true: darkPalette.primary, false: '#334155' }} />
        </View>

        <View style={{ marginTop: 14 }}>
          <Text style={adminStyles.inputLabel}>Default Discovery Distance</Text>
          <View style={[adminStyles.actionRow, { flexWrap: 'wrap' }]}>
            {radiusOptions.filter((o) => o.isActive).map((opt) => (
              <TouchableOpacity
                key={opt.id}
                onPress={() => handleSetDefaultRadius(opt.radiusMeters)}
                style={[
                  adminStyles.chipBtn,
                  defaultRadiusMeters === opt.radiusMeters && adminStyles.chipBtnActive,
                ]}
              >
                <Text
                  style={[
                    adminStyles.chipText,
                    defaultRadiusMeters === opt.radiusMeters && adminStyles.chipTextActive,
                  ]}
                >
                  {opt.label.replace(/^Within\s+/i, '')}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Editable Explore Radius Tiers (100 m – 12 km)</Text>
        <Text style={adminStyles.panelSubtitle}>Changes reflect immediately in Explore Discovery Distance</Text>

        {radiusOptions.map((opt) => (
          <View key={opt.id} style={adminStyles.rowItem}>
            <View>
              <Text style={adminStyles.itemTitle}>{opt.label}</Text>
              <Text style={adminStyles.itemSub}>{opt.radiusMeters} m • Mapbox Zoom {opt.mapboxZoom}</Text>
            </View>
            <View style={adminStyles.actionRow}>
              <Switch
                value={opt.isActive}
                onValueChange={() => handleToggleOption(opt)}
                trackColor={{ true: darkPalette.primary, false: '#334155' }}
              />
              <TouchableOpacity
                style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.45)' }]}
                onPress={() => handleDeleteOption(opt.id)}
              >
                <Trash2 size={13} color="#F87171" />
              </TouchableOpacity>
            </View>
          </View>
        ))}

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
          <TextInput
            style={[adminStyles.textInputBox, { flex: 1, minWidth: 160 }]}
            placeholder="Label (e.g. Within 8 km)"
            placeholderTextColor={darkPalette.textMuted}
            value={newLabel}
            onChangeText={setNewLabel}
          />
          <TextInput
            style={[adminStyles.textInputBox, { width: 140 }]}
            placeholder="Meters (e.g. 8000)"
            placeholderTextColor={darkPalette.textMuted}
            keyboardType="numeric"
            value={newMeters}
            onChangeText={setNewMeters}
          />
          <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={handleAddRadius}>
            <Plus size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Add Radius</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

// ============================================================================
// 08. MUSIC LIBRARY (Audius-Only Control Center — Zero Extra AWS S3 Cost)
// ============================================================================
export const MusicFiltersView: React.FC<{
  tracks: AdminMusicTrack[];
  filters: AdminFilterItem[];
  onAddTrack: (title: string, artist: string, genre: string) => void;
  onToggleTrack: (id: string) => void;
  onDeleteTrack: (id: string) => void;
  onToggleFilter: (id: string) => void;
}> = () => {
  const [audiusEnabled, setAudiusEnabled] = useState(true);
  const [stats, setStats] = useState({ totalTracked: 0, featuredCount: 0, blockedCount: 0, totalReelsUsingMusic: 0 });
  const [libraryTracks, setLibraryTracks] = useState<any[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [audiusResults, setAudiusResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 2500);
  };

  const loadLibrary = async () => {
    try {
      const res = await adminApi.getAdminMusicTracks();
      if (res?.audiusEnabled !== undefined) setAudiusEnabled(Boolean(res.audiusEnabled));
      if (res?.stats) setStats(res.stats);
      if (Array.isArray(res?.tracks)) setLibraryTracks(res.tracks);
    } catch {}
  };

  const runAudiusSearch = async (q = searchQ) => {
    setSearching(true);
    try {
      const rows = await adminApi.searchAdminAudius(q.trim());
      if (Array.isArray(rows)) setAudiusResults(rows);
    } catch {
      flash('Audius search failed.');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    loadLibrary();
    runAudiusSearch('');
  }, []);

  const handleToggleAudiusGlobal = async (val: boolean) => {
    setAudiusEnabled(val);
    try {
      await adminApi.updateSettings({ audiusEnabled: val });
      flash(val ? 'Audius catalog enabled.' : 'Audius catalog paused.');
    } catch {}
  };

  const handleAudiusAction = async (t: any, updates: { isActive?: boolean; isFeatured?: boolean }) => {
    try {
      await adminApi.audiusMusicAction({
        id: t.id,
        title: t.title,
        artist: t.artist,
        duration: t.duration,
        coverUrl: t.coverUrl,
        audioUrl: t.audioUrl,
        isActive: updates.isActive !== undefined ? updates.isActive : t.isActive !== false,
        isFeatured: updates.isFeatured !== undefined ? updates.isFeatured : Boolean(t.isFeatured),
      });
      await Promise.all([loadLibrary(), runAudiusSearch(searchQ)]);
      flash(updates.isFeatured ? 'Track pinned to top!' : updates.isActive === false ? 'Track blocked from picker.' : 'Track updated.');
    } catch {}
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Music Library (Audius)</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Search, preview, pin Featured songs & block tracks — streams directly via Audius with zero AWS S3 cost
          </Text>
        </View>
      </View>

      {notice ? (
        <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 10, padding: 10, marginBottom: 12 }}>
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{notice}</Text>
        </View>
      ) : null}

      <View style={adminStyles.statsGrid}>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Audius Streaming</Text>
          <Text style={[adminStyles.statValue, { fontSize: 20, color: audiusEnabled ? darkPalette.success : '#F87171' }]}>
            {audiusEnabled ? 'Active' : 'Paused'}
          </Text>
          <Text style={adminStyles.statDelta}>Zero AWS S3 storage impact</Text>
        </View>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Featured Songs</Text>
          <Text style={adminStyles.statValue}>{stats.featuredCount}</Text>
          <Text style={adminStyles.statDelta}>Pinned first in app picker</Text>
        </View>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Blocked Songs</Text>
          <Text style={[adminStyles.statValue, { color: '#F87171' }]}>{stats.blockedCount}</Text>
          <Text style={adminStyles.statDelta}>Hidden from all users</Text>
        </View>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Reels Using Music</Text>
          <Text style={adminStyles.statValue}>{stats.totalReelsUsingMusic}</Text>
          <Text style={adminStyles.statDelta}>{stats.totalTracked} tracked in DB</Text>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <View style={adminStyles.rowItem}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={adminStyles.itemTitle}>Enable Audius Music Catalog in App</Text>
            <Text style={adminStyles.itemSub}>Turn live Audius search & trending tracks on or off globally</Text>
          </View>
          <Switch value={audiusEnabled} onValueChange={handleToggleAudiusGlobal} trackColor={{ true: darkPalette.primary, false: '#334155' }} />
        </View>
      </View>

      {/* Live Audius Search, Preview, Feature & Block */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Search Live Audius Catalog</Text>
        <Text style={adminStyles.panelSubtitle}>Preview any track, pin it to Featured, or block it from the app picker</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 10, marginBottom: 14 }}>
          <TextInput
            style={[adminStyles.textInputBox, { flex: 1 }]}
            placeholder="Search songs or artists (leave blank for Trending)..."
            placeholderTextColor={darkPalette.textMuted}
            value={searchQ}
            onChangeText={setSearchQ}
          />
          <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={() => runAudiusSearch(searchQ)}>
            <Text style={adminStyles.smallBtnText}>{searching ? 'Searching…' : 'Search'}</Text>
          </TouchableOpacity>
        </View>

        {audiusResults.slice(0, 12).map((t) => (
          <View key={t.id} style={adminStyles.rowItem}>
            <View style={{ flex: 1, minWidth: 190 }}>
              <Text style={adminStyles.itemTitle}>{t.title}</Text>
              <Text style={adminStyles.itemSub}>
                {t.artist} • {t.genre} • {Math.round(t.duration || 30)}s • {t.playCount?.toLocaleString?.() || 0} plays
              </Text>
              {previewId === t.id && (
                <View style={{ marginTop: 6 }}>
                  {/* @ts-ignore web audio playback */}
                  <audio src={t.audioUrl} controls autoPlay style={{ height: 32, maxWidth: 260 }} />
                </View>
              )}
            </View>
            <View style={adminStyles.actionRow}>
              <TouchableOpacity style={adminStyles.smallBtn} onPress={() => setPreviewId(previewId === t.id ? null : t.id)}>
                <Play size={13} color={darkPalette.accentCyan} />
                <Text style={adminStyles.smallBtnText}>{previewId === t.id ? 'Stop' : 'Preview'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[adminStyles.smallBtn, t.isFeatured && { borderColor: '#F59E0B' }]}
                onPress={() => handleAudiusAction(t, { isFeatured: !t.isFeatured, isActive: true })}
              >
                <Text style={adminStyles.smallBtnText}>{t.isFeatured ? 'Unpin' : 'Feature'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[adminStyles.smallBtn, !t.isActive && { borderColor: '#10B981' }]}
                onPress={() => handleAudiusAction(t, { isActive: !t.isActive })}
              >
                <Text style={adminStyles.smallBtnText}>{t.isActive ? 'Block' : 'Unblock'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </View>

      {/* Tracked / Featured / Blocked Library */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Managed Tracks ({libraryTracks.length})</Text>
        <Text style={adminStyles.panelSubtitle}>Featured, blocked, and tracks currently used on Reels</Text>
        {libraryTracks.map((tr: any) => (
          <View key={tr.id} style={adminStyles.rowItem}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Text style={adminStyles.itemTitle}>{tr.title}</Text>
                {tr.isFeatured && (
                  <View style={[adminStyles.badge, { backgroundColor: 'rgba(245,158,11,0.2)' }]}>
                    <Text style={[adminStyles.badgeText, { color: '#FBBF24', fontSize: 9.5 }]}>FEATURED</Text>
                  </View>
                )}
                {!tr.isActive && (
                  <View style={[adminStyles.badge, { backgroundColor: 'rgba(239,68,68,0.2)' }]}>
                    <Text style={[adminStyles.badgeText, { color: '#F87171', fontSize: 9.5 }]}>BLOCKED</Text>
                  </View>
                )}
              </View>
              <Text style={adminStyles.itemSub}>
                {tr.artist} • {Math.round(tr.duration || 30)}s • Used in {tr.reelsUsingCount || 0} Reels
              </Text>
            </View>
            <View style={adminStyles.actionRow}>
              <TouchableOpacity
                style={adminStyles.smallBtn}
                onPress={async () => {
                  try {
                    await adminApi.toggleAdminMusicTrack(tr.id, { isFeatured: !tr.isFeatured });
                    await loadLibrary();
                  } catch {}
                }}
              >
                <Text style={adminStyles.smallBtnText}>{tr.isFeatured ? 'Unpin' : 'Feature'}</Text>
              </TouchableOpacity>
              <Switch
                value={tr.isActive !== false}
                onValueChange={async () => {
                  try {
                    await adminApi.toggleAdminMusicTrack(tr.id, { isActive: tr.isActive === false });
                    await loadLibrary();
                  } catch {}
                }}
                trackColor={{ true: darkPalette.primary, false: '#334155' }}
              />
              <TouchableOpacity
                style={adminStyles.smallBtn}
                onPress={async () => {
                  try {
                    await adminApi.deleteAdminMusicTrack(tr.id);
                    await loadLibrary();
                  } catch {}
                }}
              >
                <Trash2 size={13} color="#F87171" />
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
};

// ============================================================================
// 09. REPORTS & COMPLAINTS MANAGEMENT
// ============================================================================
export const ReportsComplaintsView: React.FC<{
  complaints: AdminComplaint[];
  onUpdateComplaint: (id: string, status: AdminComplaint['status'], note: string) => void;
  onOpenUserSection?: () => void;
  onInspectOwner?: (userId: string) => void;
}> = ({ complaints, onUpdateComplaint, onOpenUserSection, onInspectOwner }) => {
  const [filter, setFilter] = useState<'all' | 'open' | 'warned' | 'suspended' | 'resolved'>('all');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'VIDEO' | 'USER' | 'REPLY' | 'COMMENT' | 'MESSAGE'>('ALL');
  const [searchQ, setSearchQ] = useState('');
  const [liveReports, setLiveReports] = useState<any[] | null>(null);
  const [previewReport, setPreviewReport] = useState<any | null>(null);
  const [ownerModalReport, setOwnerModalReport] = useState<any | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    id: string;
    action: 'WARN' | 'SUSPEND' | 'REMOVE_CONTENT' | 'RESOLVE';
    localStatus: AdminComplaint['status'];
    label: string;
    defaultNote: string;
  } | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [toast, setToast] = useState('');
  const [copiedOwnerId, setCopiedOwnerId] = useState(false);

  const handleCopyOwnerId = async (id: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(id);
      }
      setCopiedOwnerId(true);
      setTimeout(() => setCopiedOwnerId(false), 1800);
    } catch {}
  };

  const handleOpenOwnerProfile = (username: string) => {
    if (typeof window !== 'undefined') {
      window.open(
        `https://besides.co.in/@${encodeURIComponent(username)}`,
        '_blank',
        'noopener,noreferrer'
      );
    }
  };

  const loadReports = async () => {
    try {
      const res = await adminApi.getReports();
      if (Array.isArray(res?.reports)) {
        setLiveReports(
          res.reports.map((r: any) => ({
            id: r.id,
            targetType: (r.targetType || 'Content').toUpperCase(),
            targetName: r.targetSummary || r.targetId,
            targetOwnerUsername: r.targetOwnerUsername || null,
            targetOwner: r.targetOwner || null,
            mediaUrl: r.mediaUrl || null,
            thumbnailUrl: r.thumbnailUrl || null,
            reportedBy: `@${r.reporterUsername || 'user'}`,
            reason: r.reason,
            severity: 'High',
            status: r.status === 'dismissed' ? 'resolved' : r.status || 'open',
            createdAt: r.createdAt ? new Date(r.createdAt).toLocaleDateString() : 'Recent',
            resolutionNote: r.resolutionNote || undefined,
          }))
        );
      }
    } catch {}
  };

  useEffect(() => {
    loadReports();
  }, []);

  const sourceList = liveReports !== null ? liveReports : complaints;
  const qLower = searchQ.trim().toLowerCase();
  const filtered = sourceList.filter((c: any) => {
    if (filter !== 'all' && c.status !== filter) return false;
    if (typeFilter !== 'ALL' && c.targetType !== typeFilter) return false;
    if (
      qLower &&
      !String(c.targetName || '').toLowerCase().includes(qLower) &&
      !String(c.targetOwnerUsername || '').toLowerCase().includes(qLower) &&
      !String(c.reason || '').toLowerCase().includes(qLower)
    ) {
      return false;
    }
    return true;
  });

  const countStatus = (s: string) =>
    s === 'all' ? sourceList.length : sourceList.filter((c: any) => c.status === s).length;

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    const { id, action, localStatus, defaultNote } = confirmAction;
    const finalNote = actionNote.trim() || defaultNote;
    setConfirmAction(null);
    setActionNote('');
    try {
      await adminApi.actionReport(id, action, finalNote);
      await loadReports();
      setToast(`Action "${action}" saved successfully.`);
      setTimeout(() => setToast(''), 2500);
    } catch {
      setToast('Failed to complete action.');
      setTimeout(() => setToast(''), 2500);
    }
    onUpdateComplaint(id, localStatus, finalNote);
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Reports & Complaints</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Review reported users, videos, comments & Voice Bios; issue warnings or suspend accounts
          </Text>
        </View>
      </View>

      {toast ? (
        <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 10, padding: 10, marginBottom: 12 }}>
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{toast}</Text>
        </View>
      ) : null}

      <View style={adminStyles.statsGrid}>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Total Reports</Text>
          <Text style={adminStyles.statValue}>{sourceList.length}</Text>
        </View>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Open Waiting</Text>
          <Text style={[adminStyles.statValue, { color: '#F87171' }]}>{countStatus('open')}</Text>
        </View>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Resolved</Text>
          <Text style={[adminStyles.statValue, { color: darkPalette.success }]}>{countStatus('resolved')}</Text>
        </View>
      </View>

      <View style={adminStyles.filterBar}>
        <TextInput
          style={[adminStyles.textInputBox, { minWidth: 200, flex: 1, paddingVertical: 8 }]}
          placeholder="Search @user, content, or reason..."
          placeholderTextColor={darkPalette.textMuted}
          value={searchQ}
          onChangeText={setSearchQ}
        />
        {(['all', 'open', 'warned', 'suspended', 'resolved'] as const).map((f) => (
          <TouchableOpacity
            key={f}
            onPress={() => setFilter(f)}
            style={[adminStyles.chipBtn, filter === f && adminStyles.chipBtnActive]}
          >
            <Text style={[adminStyles.chipText, filter === f && adminStyles.chipTextActive]}>
              {f.toUpperCase()} ({countStatus(f)})
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={[adminStyles.filterBar, { marginTop: -4 }]}>
        {(['ALL', 'VIDEO', 'USER', 'REPLY', 'COMMENT', 'MESSAGE'] as const).map((t) => (
          <TouchableOpacity
            key={t}
            onPress={() => setTypeFilter(t)}
            style={[adminStyles.chipBtn, typeFilter === t && adminStyles.chipBtnActive]}
          >
            <Text style={[adminStyles.chipText, typeFilter === t && adminStyles.chipTextActive]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={adminStyles.panelCard}>
        {filtered.length === 0 ? (
          <View style={{ paddingVertical: 28, alignItems: 'center' }}>
            <Flag size={28} color={darkPalette.textMuted} />
            <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700', marginTop: 10 }}>
              No reports in this queue
            </Text>
            <Text style={{ color: darkPalette.textMuted, fontSize: 12.5, marginTop: 4 }}>
              When users report a Reel, comment, Voice Bio, or account, it will appear here for review.
            </Text>
          </View>
        ) : (
          filtered.map((c) => {
            const st = statusColors[c.status] || statusColors.open;
            const removeLabel = c.targetType === 'VIDEO' ? 'Remove Video' : 'Remove Content';
            return (
              <View key={c.id} style={adminStyles.rowItem}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 220, maxWidth: '100%' }}>
                  {c.thumbnailUrl ? (
                    <TouchableOpacity onPress={() => c.mediaUrl && setPreviewReport(c)} activeOpacity={0.85}>
                      <Image
                        source={{ uri: c.thumbnailUrl }}
                        style={{ width: 54, height: 72, borderRadius: 10, backgroundColor: '#1E1B2E' }}
                      />
                    </TouchableOpacity>
                  ) : null}
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Flag size={14} color={darkPalette.primaryLight} />
                      <Text style={adminStyles.itemTitle} numberOfLines={1}>
                        [{c.targetType}] {c.targetName}
                      </Text>
                      {c.targetOwnerUsername ? (
                        <Text style={{ color: darkPalette.accentCyan, fontSize: 11.5, fontWeight: '700' }}>
                          @{c.targetOwnerUsername}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={adminStyles.itemSub}>
                      Reason: {c.reason} • Reported by {c.reportedBy} • {c.createdAt}
                    </Text>
                    {c.resolutionNote && (
                      <Text style={{ color: darkPalette.success, fontSize: 11.5, marginTop: 2 }}>
                        Resolution: {c.resolutionNote}
                      </Text>
                    )}
                  </View>
                </View>

                <View style={adminStyles.actionRow}>
                  <View style={[adminStyles.badge, { backgroundColor: st.bg }]}>
                    <Text style={[adminStyles.badgeText, { color: st.text }]}>{c.status}</Text>
                  </View>
                  {c.mediaUrl ? (
                    <TouchableOpacity
                      style={[adminStyles.smallBtn, { borderColor: 'rgba(0, 210, 255, 0.45)' }]}
                      onPress={() => setPreviewReport(c)}
                    >
                      <Play size={13} color={darkPalette.accentCyan} />
                      <Text style={adminStyles.smallBtnText}>Play Video</Text>
                    </TouchableOpacity>
                  ) : null}
                  {c.targetOwner ? (
                    <TouchableOpacity style={adminStyles.smallBtn} onPress={() => setOwnerModalReport(c)}>
                      <Eye size={13} color="#FFFFFF" />
                      <Text style={adminStyles.smallBtnText}>Owner Details</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    style={adminStyles.smallBtn}
                    onPress={() =>
                      setConfirmAction({
                        id: c.id,
                        action: 'WARN',
                        localStatus: 'warned',
                        label: 'Issue Official Warning',
                        defaultNote: 'Official warning sent to user',
                      })
                    }
                  >
                    <AlertTriangle size={13} color="#FBBF24" />
                    <Text style={adminStyles.smallBtnText}>Warn</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[adminStyles.smallBtn, { borderColor: 'rgba(239, 68, 68, 0.45)' }]}
                    onPress={() =>
                      setConfirmAction({
                        id: c.id,
                        action: 'REMOVE_CONTENT',
                        localStatus: 'resolved',
                        label: removeLabel,
                        defaultNote: 'Reported content removed by moderation',
                      })
                    }
                  >
                    <Trash2 size={13} color="#F87171" />
                    <Text style={adminStyles.smallBtnText}>{removeLabel}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={adminStyles.smallBtn}
                    onPress={() =>
                      setConfirmAction({
                        id: c.id,
                        action: 'SUSPEND',
                        localStatus: 'suspended',
                        label: 'Suspend User Account',
                        defaultNote: 'Account suspended for violation',
                      })
                    }
                  >
                    <Ban size={13} color="#F87171" />
                    <Text style={adminStyles.smallBtnText}>Suspend</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={adminStyles.smallBtn}
                    onPress={() =>
                      setConfirmAction({
                        id: c.id,
                        action: 'RESOLVE',
                        localStatus: 'resolved',
                        label: 'Mark Report Resolved',
                        defaultNote: 'Reviewed and closed',
                      })
                    }
                  >
                    <CheckCircle2 size={13} color={darkPalette.success} />
                    <Text style={adminStyles.smallBtnText}>Resolve</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </View>

      {confirmAction && (
        <View style={adminStyles.modalOverlay}>
          <View style={[adminStyles.modalBox, { maxWidth: 440 }]}>
            <Text style={adminStyles.panelTitle}>{confirmAction.label}</Text>
            <Text style={adminStyles.inputLabel}>Moderator Note (optional)</Text>
            <TextInput
              style={[adminStyles.textInputBox, { minHeight: 70 }]}
              placeholder={confirmAction.defaultNote}
              placeholderTextColor={darkPalette.textMuted}
              value={actionNote}
              onChangeText={setActionNote}
              multiline
            />
            <View style={[adminStyles.actionRow, { marginTop: 16, justifyContent: 'flex-end' }]}>
              <TouchableOpacity
                style={adminStyles.smallBtn}
                onPress={() => {
                  setConfirmAction(null);
                  setActionNote('');
                }}
              >
                <Text style={adminStyles.smallBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={executeConfirmedAction}>
                <Text style={adminStyles.smallBtnText}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {previewReport && previewReport.mediaUrl && (
        <View style={adminStyles.modalOverlay}>
          <View style={adminStyles.modalBox}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={adminStyles.panelTitle} numberOfLines={1}>
                  {previewReport.targetName}
                </Text>
                <Text style={adminStyles.itemSub}>
                  {previewReport.targetOwnerUsername ? `@${previewReport.targetOwnerUsername} • ` : ''}
                  Reason: {previewReport.reason}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setPreviewReport(null)}>
                <X size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <View style={{ width: '100%', height: 340, borderRadius: 14, overflow: 'hidden', backgroundColor: '#000000' }}>
              {/* @ts-ignore web video playback inside admin modal */}
              <video
                src={previewReport.mediaUrl}
                poster={previewReport.thumbnailUrl || undefined}
                controls
                autoPlay
                playsInline
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            </View>
          </View>
        </View>
      )}

      {ownerModalReport && ownerModalReport.targetOwner && (
        <View style={adminStyles.modalOverlay}>
          <View style={adminStyles.modalBox}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <Text style={adminStyles.panelTitle}>Reported Content Owner</Text>
              <TouchableOpacity onPress={() => setOwnerModalReport(null)}>
                <X size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <View style={{ gap: 8, marginBottom: 16 }}>
              <Text style={adminStyles.itemTitle}>
                {ownerModalReport.targetOwner.fullName} (@{ownerModalReport.targetOwner.username})
              </Text>
              <Text style={adminStyles.itemSub}>
                Email: {ownerModalReport.targetOwner.email || 'Not provided'}
              </Text>
              <Text style={adminStyles.itemSub}>
                Phone: {ownerModalReport.targetOwner.phone || 'Not provided'}
              </Text>
              <Text style={adminStyles.itemSub}>
                Status: {String(ownerModalReport.targetOwner.status || 'active').toUpperCase()} • Warnings: {ownerModalReport.targetOwner.warningCount ?? 0}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <TouchableOpacity
                style={adminStyles.primarySmallBtn}
                onPress={() => {
                  const username = ownerModalReport.targetOwner.username;
                  if (username) handleOpenOwnerProfile(username);
                }}
              >
                <Eye size={14} color="#FFFFFF" />
                <Text style={adminStyles.smallBtnText}>
                  Open @{ownerModalReport.targetOwner.username}'s Profile ↗
                </Text>
              </TouchableOpacity>
              {(onInspectOwner || onOpenUserSection) ? (
                <TouchableOpacity
                  style={adminStyles.smallBtn}
                  onPress={() => {
                    const ownerId = ownerModalReport.targetOwner.id;
                    setOwnerModalReport(null);
                    if (onInspectOwner && ownerId) {
                      onInspectOwner(ownerId);
                    } else if (onOpenUserSection) {
                      onOpenUserSection();
                    }
                  }}
                >
                  <Text style={adminStyles.smallBtnText}>View Activity Ledger</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={adminStyles.smallBtn}
                onPress={() => handleCopyOwnerId(ownerModalReport.targetOwner.id)}
              >
                <Text style={adminStyles.smallBtnText}>
                  {copiedOwnerId ? 'Copied! ✓' : 'Copy ID'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </View>
  );
};

// ============================================================================
// 10. NOTIFICATIONS MANAGEMENT (Multi-Select Picker, Date Filters, Delete & Clear All)
// ============================================================================
export const NotificationsView: React.FC<{
  logs: AdminNotificationLog[];
  onSendNotification: (
    title: string,
    message: string,
    audience: AdminNotificationLog['audience'],
    type: AdminNotificationLog['type']
  ) => void;
}> = ({ logs, onSendNotification }) => {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [audience, setAudience] = useState<AdminNotificationLog['audience']>('All Users');
  const [type, setType] = useState<AdminNotificationLog['type']>('Announcement');
  const [liveCampaigns, setLiveCampaigns] = useState<any[] | null>(null);
  const [audStats, setAudStats] = useState({ totalAllUsers: 0, totalCreators: 0, totalWarned: 0, totalPushDevices: 0 });
  const [audienceUsers, setAudienceUsers] = useState<any[]>([]);
  const [audienceSearch, setAudienceSearch] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [histRange, setHistRange] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [histFrom, setHistFrom] = useState('');
  const [histTo, setHistTo] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [notice, setNotice] = useState('');

  const audienceCodeMap: Record<string, string> = {
    'All Users': 'ALL',
    'Selected Users': 'SELECTED',
    Creators: 'CREATORS',
    'Warned Accounts': 'WARNED',
  };

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3000);
  };

  const loadCampaigns = async (r = histRange, from = histFrom, to = histTo) => {
    try {
      const res = await adminApi.getAdminNotifications(r, from.trim() || undefined, to.trim() || undefined);
      if (Array.isArray(res?.campaigns)) setLiveCampaigns(res.campaigns);
      if (res?.stats) setAudStats(res.stats);
    } catch {}
  };

  const loadAudienceList = async (aud: string, q = audienceSearch) => {
    if (aud === 'All Users') {
      setAudienceUsers([]);
      return;
    }
    try {
      const users = await adminApi.getNotificationAudience(audienceCodeMap[aud] || 'ALL', q);
      if (Array.isArray(users)) setAudienceUsers(users);
    } catch {}
  };

  useEffect(() => {
    loadCampaigns();
  }, [histRange]);

  useEffect(() => {
    loadAudienceList(audience, audienceSearch);
  }, [audience]);

  const toggleSelectUser = (id: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSend = async () => {
    if (!title.trim() || !message.trim()) {
      flash('Enter both a title and a message.');
      return;
    }
    if (audience === 'Selected Users' && selectedUserIds.length === 0) {
      flash('Please pick at least one user from the list.');
      return;
    }
    try {
      const res = await adminApi.sendAdminNotification({
        title: title.trim(),
        message: message.trim(),
        audienceType: audienceCodeMap[audience] || 'ALL',
        notificationType: type,
        targetUserIds: audience === 'Selected Users' ? selectedUserIds : undefined,
      });
      await loadCampaigns();
      onSendNotification(title.trim(), message.trim(), audience, type);
      setTitle('');
      setMessage('');
      setSelectedUserIds([]);
      flash(`Sent to ${res?.recipientCount ?? 0} user(s) with sound alert!`);
    } catch (err: any) {
      flash(err?.response?.data?.message || 'Failed to send notification.');
    }
  };

  const handleDeleteRow = async (id: string) => {
    try {
      await adminApi.deleteAdminNotification(id);
      setLiveCampaigns((prev) => (prev ? prev.filter((c) => c.id !== id) : prev));
      flash('Notification entry deleted.');
    } catch {}
  };

  const handleClearAll = async () => {
    setConfirmClearAll(false);
    try {
      const res = await adminApi.clearAllAdminNotifications();
      setLiveCampaigns([]);
      flash(`Cleared ${res?.deletedCount ?? 0} history record(s).`);
    } catch {}
  };

  const displayHistory = liveCampaigns !== null ? liveCampaigns : logs;

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Notifications Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Send real-time in-app & push alerts with device sound • {audStats.totalPushDevices} mobile push device(s) registered
          </Text>
        </View>
      </View>

      {notice ? (
        <View style={{ backgroundColor: 'rgba(16,185,129,0.16)', borderRadius: 10, padding: 10, marginBottom: 12 }}>
          <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700' }}>{notice}</Text>
        </View>
      ) : null}

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Compose Notification</Text>
        <Text style={adminStyles.inputLabel}>Target Audience</Text>
        <View style={[adminStyles.actionRow, { flexWrap: 'wrap' }]}>
          {(['All Users', 'Selected Users', 'Creators', 'Warned Accounts'] as const).map((a) => {
            const countLabel =
              a === 'All Users'
                ? audStats.totalAllUsers
                : a === 'Creators'
                  ? audStats.totalCreators
                  : a === 'Warned Accounts'
                    ? audStats.totalWarned
                    : selectedUserIds.length;
            return (
              <TouchableOpacity
                key={a}
                onPress={() => setAudience(a)}
                style={[adminStyles.chipBtn, audience === a && adminStyles.chipBtnActive]}
              >
                <Text style={[adminStyles.chipText, audience === a && adminStyles.chipTextActive]}>
                  {a} ({countLabel})
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Live Audience Picker / Preview */}
        {audience !== 'All Users' && (
          <View style={{ backgroundColor: 'rgba(255,255,255,0.03)', borderRadius: 12, padding: 12, marginTop: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }}>
                {audience === 'Selected Users'
                  ? `Select Recipients (${selectedUserIds.length} selected)`
                  : `${audience} Preview (${audienceUsers.length})`}
              </Text>
              {audience === 'Selected Users' && selectedUserIds.length > 0 && (
                <TouchableOpacity onPress={() => setSelectedUserIds([])}>
                  <Text style={{ color: '#F87171', fontSize: 11.5, fontWeight: '700' }}>Clear Selection</Text>
                </TouchableOpacity>
              )}
            </View>
            <TextInput
              style={[adminStyles.textInputBox, { paddingVertical: 7, marginBottom: 8 }]}
              placeholder="Search @username, name, or email..."
              placeholderTextColor={darkPalette.textMuted}
              value={audienceSearch}
              onChangeText={(val) => {
                setAudienceSearch(val);
                void loadAudienceList(audience, val);
              }}
            />
            {audienceUsers.length === 0 ? (
              <Text style={[adminStyles.itemSub, { paddingVertical: 10 }]}>
                {audience === 'Warned Accounts'
                  ? 'No warned accounts right now — everyone has 0 warnings.'
                  : 'No matching users found.'}
              </Text>
            ) : (
              audienceUsers.slice(0, 12).map((u) => {
                const isSelected = selectedUserIds.includes(u.id);
                return (
                  <TouchableOpacity
                    key={u.id}
                    onPress={() => audience === 'Selected Users' && toggleSelectUser(u.id)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: 7,
                      paddingHorizontal: 8,
                      borderRadius: 8,
                      backgroundColor: isSelected ? 'rgba(224,40,125,0.18)' : 'transparent',
                      borderBottomWidth: 1,
                      borderBottomColor: 'rgba(255,255,255,0.05)',
                    }}
                  >
                    <View>
                      <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }}>
                        {u.fullName} (@{u.username})
                      </Text>
                      <Text style={{ color: darkPalette.textMuted, fontSize: 11 }}>
                        {u.email} • {u.videoCount} Reels • {u.warningCount} warnings
                        {u.hasPushToken ? ' • Push Ready' : ''}
                      </Text>
                    </View>
                    {audience === 'Selected Users' && (
                      <Text style={{ color: isSelected ? darkPalette.primaryLight : darkPalette.textMuted, fontWeight: '800', fontSize: 12 }}>
                        {isSelected ? '✓ Selected' : '+ Select'}
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        )}

        <Text style={adminStyles.inputLabel}>Notification Type</Text>
        <View style={[adminStyles.actionRow, { flexWrap: 'wrap' }]}>
          {(['Announcement', 'Feature Update', 'Warning'] as const).map((t) => (
            <TouchableOpacity
              key={t}
              onPress={() => setType(t)}
              style={[adminStyles.chipBtn, type === t && adminStyles.chipBtnActive]}
            >
              <Text style={[adminStyles.chipText, type === t && adminStyles.chipTextActive]}>{t}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={adminStyles.inputLabel}>Title</Text>
        <TextInput
          style={adminStyles.textInputBox}
          placeholder="Notification headline..."
          placeholderTextColor={darkPalette.textMuted}
          value={title}
          onChangeText={setTitle}
        />

        <Text style={adminStyles.inputLabel}>Message</Text>
        <TextInput
          style={[adminStyles.textInputBox, { minHeight: 75 }]}
          placeholder="Write push notification message..."
          placeholderTextColor={darkPalette.textMuted}
          value={message}
          onChangeText={setMessage}
          multiline
        />

        <View style={{ marginTop: 14, alignItems: 'flex-start' }}>
          <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={handleSend}>
            <Send size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Send Notification</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
          <Text style={adminStyles.panelTitle}>Notification History ({displayHistory.length})</Text>
          {displayHistory.length > 0 && (
            <TouchableOpacity
              style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.5)' }]}
              onPress={() => setConfirmClearAll(true)}
            >
              <Trash2 size={13} color="#F87171" />
              <Text style={[adminStyles.smallBtnText, { color: '#FCA5A5' }]}>Clear All</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Date-wise history filters */}
        <View style={[adminStyles.filterBar, { marginBottom: 10 }]}>
          {([
            { id: 'all', label: 'All Time' },
            { id: 'today', label: 'Today' },
            { id: '7d', label: 'Last 7d' },
            { id: '30d', label: 'Last 30d' },
          ] as const).map((r) => (
            <TouchableOpacity
              key={r.id}
              onPress={() => {
                setHistFrom('');
                setHistTo('');
                setHistRange(r.id);
              }}
              style={[adminStyles.chipBtn, histRange === r.id && !histFrom && !histTo && adminStyles.chipBtnActive]}
            >
              <Text style={[adminStyles.chipText, histRange === r.id && !histFrom && !histTo && adminStyles.chipTextActive]}>
                {r.label}
              </Text>
            </TouchableOpacity>
          ))}
          <TextInput
            style={[adminStyles.textInputBox, { width: 135, paddingVertical: 6 }]}
            placeholder="From YYYY-MM-DD"
            placeholderTextColor={darkPalette.textMuted}
            value={histFrom}
            onChangeText={setHistFrom}
          />
          <TextInput
            style={[adminStyles.textInputBox, { width: 135, paddingVertical: 6 }]}
            placeholder="To YYYY-MM-DD"
            placeholderTextColor={darkPalette.textMuted}
            value={histTo}
            onChangeText={setHistTo}
          />
          <TouchableOpacity
            style={adminStyles.smallBtn}
            onPress={() => loadCampaigns(histRange, histFrom, histTo)}
          >
            <Text style={adminStyles.smallBtnText}>Filter</Text>
          </TouchableOpacity>
        </View>

        {displayHistory.map((n: any) => (
          <View key={n.id} style={adminStyles.rowItem}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={adminStyles.itemTitle}>{n.title}</Text>
              <Text style={adminStyles.itemSub}>{n.message}</Text>
              <Text style={{ color: darkPalette.textMuted, fontSize: 11, marginTop: 3 }}>
                {n.notificationType || n.type} • {n.audienceType || n.audience} • Delivered to{' '}
                {(n.recipientCount ?? n.deliveredCount ?? 0).toLocaleString()} •{' '}
                {n.sentAt ? (liveCampaigns !== null ? new Date(n.sentAt).toLocaleString() : n.sentAt) : 'Recent'}
              </Text>
            </View>
            {liveCampaigns !== null && (
              <TouchableOpacity
                style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.4)' }]}
                onPress={() => handleDeleteRow(n.id)}
              >
                <Trash2 size={13} color="#F87171" />
              </TouchableOpacity>
            )}
          </View>
        ))}
        {liveCampaigns !== null && liveCampaigns.length === 0 && (
          <Text style={[adminStyles.itemSub, { paddingVertical: 14, textAlign: 'center' }]}>
            No notification history for this filter.
          </Text>
        )}
      </View>

      {confirmClearAll && (
        <View style={adminStyles.modalOverlay}>
          <View style={[adminStyles.modalBox, { maxWidth: 400 }]}>
            <Text style={adminStyles.panelTitle}>Clear All Notification History?</Text>
            <Text style={[adminStyles.itemSub, { marginTop: 8, marginBottom: 18 }]}>
              This permanently removes every notification campaign record from the Admin history log.
            </Text>
            <View style={[adminStyles.actionRow, { justifyContent: 'flex-end' }]}>
              <TouchableOpacity style={adminStyles.smallBtn} onPress={() => setConfirmClearAll(false)}>
                <Text style={adminStyles.smallBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[adminStyles.primarySmallBtn, { backgroundColor: darkPalette.danger }]}
                onPress={handleClearAll}
              >
                <Trash2 size={13} color="#FFFFFF" />
                <Text style={adminStyles.smallBtnText}>Clear All</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </View>
  );
};
