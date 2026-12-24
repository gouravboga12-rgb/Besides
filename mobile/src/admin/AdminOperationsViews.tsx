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
// 06. CHAT MANAGEMENT
// ============================================================================
export const ChatManagementView: React.FC<{
  chatReports: AdminChatReport[];
  onUpdateChatReport: (id: string, status: AdminChatReport['status']) => void;
}> = ({ chatReports, onUpdateChatReport }) => {
  const [chatServiceActive, setChatServiceActive] = useState(true);
  const [chatStats, setChatStats] = useState<{ totalMessages: number; totalConversations: number } | null>(null);
  const [liveReports, setLiveReports] = useState<any[] | null>(null);

  const loadChatReports = async () => {
    try {
      const res = await adminApi.getChatReports();
      if (res?.stats) setChatStats(res.stats);
      if (Array.isArray(res?.reports)) {
        setLiveReports(
          res.reports.map((r: any) => ({
            id: r.id,
            chatType: 'Direct Message',
            targetUserId: r.targetUserId || r.targetId,
            reportedUser: r.targetUsername ? `@${r.targetUsername}` : r.targetId,
            reportedBy: r.reporterId,
            snippet: r.snippet || r.reason,
            reason: r.category || 'Reported Message',
            status: r.status === 'resolved' ? 'resolved' : 'pending',
            timestamp: r.createdAt ? new Date(r.createdAt).toLocaleDateString() : 'Recent',
          }))
        );
      }
    } catch {}
  };

  useEffect(() => {
    loadChatReports();
  }, []);

  const displayReports = liveReports !== null ? liveReports : chatReports;

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Chat Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Monitor messaging service status and moderate reported DMs & group chats (Privacy Protected)
          </Text>
        </View>
      </View>

      <View style={adminStyles.statsGrid}>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Total Messages</Text>
          <Text style={adminStyles.statValue}>{(chatStats?.totalMessages ?? 0).toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>Live PostgreSQL / SQLite count</Text>
        </View>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Active Conversations</Text>
          <Text style={adminStyles.statValue}>{(chatStats?.totalConversations ?? 0).toLocaleString()}</Text>
          <Text style={adminStyles.statDelta}>Socket.IO real-time messaging</Text>
        </View>
        <View style={adminStyles.statCard}>
          <Text style={adminStyles.statLabel}>Privacy Compliance</Text>
          <Text style={[adminStyles.statValue, { fontSize: 18, color: darkPalette.accentCyan }]}>
            Reported-Only Access
          </Text>
          <Text style={adminStyles.statDelta}>Private E2E chats cannot be browsed</Text>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <View style={adminStyles.rowItem}>
          <View>
            <Text style={adminStyles.itemTitle}>Global Messaging Service Status</Text>
            <Text style={adminStyles.itemSub}>Enable or pause real-time DMs and group messaging</Text>
          </View>
          <Switch
            value={chatServiceActive}
            onValueChange={setChatServiceActive}
            trackColor={{ true: darkPalette.primary, false: '#334155' }}
          />
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Reported Messages & Group Chats</Text>
        <Text style={adminStyles.panelSubtitle}>Only flagged snippets are visible to moderators</Text>

        {displayReports.map((cr: any) => {
          const st = statusColors[cr.status] || statusColors.pending;
          return (
            <View key={cr.id} style={adminStyles.rowItem}>
              <View style={{ flex: 1, minWidth: 200, maxWidth: '100%' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <MessageCircle size={15} color={darkPalette.primaryLight} />
                  <Text style={adminStyles.itemTitle}>
                    {cr.reportedUser} ({cr.chatType})
                  </Text>
                  <Text style={{ color: darkPalette.textMuted, fontSize: 11 }}>
                    Reported by {cr.reportedBy} • {cr.timestamp}
                  </Text>
                </View>
                <Text style={{ color: '#E2E8F0', fontSize: 12.5, marginTop: 4 }}>{cr.snippet}</Text>
                <Text style={{ color: '#FBBF24', fontSize: 11.5, marginTop: 2 }}>Reason: {cr.reason}</Text>
              </View>

              <View style={adminStyles.actionRow}>
                <View style={[adminStyles.badge, { backgroundColor: st.bg }]}>
                  <Text style={[adminStyles.badgeText, { color: st.text }]}>{cr.status}</Text>
                </View>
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
                    <Text style={adminStyles.smallBtnText}>Restrict Chat</Text>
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
        })}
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
        setRadiusOptions(res.allOptions);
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
        sortOrder: radiusOptions.length + 1,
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
            {radiusOptions.map((opt) => (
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
// 08. MUSIC & VIDEO EDITING MANAGEMENT
// ============================================================================
export const MusicFiltersView: React.FC<{
  tracks: AdminMusicTrack[];
  filters: AdminFilterItem[];
  onAddTrack: (title: string, artist: string, genre: string) => void;
  onToggleTrack: (id: string) => void;
  onDeleteTrack: (id: string) => void;
  onToggleFilter: (id: string) => void;
}> = ({ tracks, filters, onAddTrack, onToggleTrack, onDeleteTrack, onToggleFilter }) => {
  const [newTitle, setNewTitle] = useState('');
  const [newArtist, setNewArtist] = useState('');
  const [newGenre, setNewGenre] = useState('Pop');
  const [maxDuration, setMaxDuration] = useState<'15s' | '60s' | '10m'>('60s');
  const [maxUploadMb, setMaxUploadMb] = useState('150');
  const [liveTracks, setLiveTracks] = useState<any[] | null>(null);

  const loadMusicTracks = async () => {
    try {
      const rows = await adminApi.getAdminMusicTracks();
      if (Array.isArray(rows)) {
        setLiveTracks(
          rows.map((t: any) => ({
            id: t.id,
            title: t.title,
            artist: t.artist,
            genre: t.id?.startsWith('audius_') ? 'Audius' : 'Custom',
            duration: t.duration ? `${Math.round(t.duration)}s` : '0:30',
            uses: 0,
            active: t.isActive !== false,
          }))
        );
      }
    } catch {}
  };

  useEffect(() => {
    loadMusicTracks();
  }, []);

  const displayTracks = liveTracks !== null ? liveTracks : tracks;

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Music, Filters & Video Restrictions</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Manage licensed background music, camera filters, duration limits & upload processing
          </Text>
        </View>
      </View>

      {/* Upload & Duration Restrictions */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Video Duration & Upload Processing Status</Text>
        <View style={adminStyles.rowItem}>
          <View>
            <Text style={adminStyles.itemTitle}>Max Video Duration</Text>
            <Text style={adminStyles.itemSub}>Applies to camera recorder & gallery uploads</Text>
          </View>
          <View style={adminStyles.actionRow}>
            {(['15s', '60s', '10m'] as const).map((d) => (
              <TouchableOpacity
                key={d}
                onPress={() => setMaxDuration(d)}
                style={[adminStyles.chipBtn, maxDuration === d && adminStyles.chipBtnActive]}
              >
                <Text style={[adminStyles.chipText, maxDuration === d && adminStyles.chipTextActive]}>{d}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={adminStyles.rowItem}>
          <View>
            <Text style={adminStyles.itemTitle}>Max Upload File Size (MB)</Text>
            <Text style={adminStyles.itemSub}>AWS S3 multipart upload threshold</Text>
          </View>
          <TextInput
            style={[adminStyles.textInputBox, { width: 90, textAlign: 'center' }]}
            value={maxUploadMb}
            onChangeText={setMaxUploadMb}
            keyboardType="number-pad"
          />
        </View>

        <Text style={{ color: darkPalette.success, fontSize: 12, fontWeight: '700', marginTop: 10 }}>
          Processing Queue: 4 videos transcoding • Avg encode time 6.2s • 0 failed jobs
        </Text>
      </View>

      {/* Licensed Music Tracks */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Licensed Background Music Library</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, marginBottom: 14 }}>
          <TextInput
            style={[adminStyles.textInputBox, { flex: 2, minWidth: 160 }]}
            placeholder="Track title..."
            placeholderTextColor={darkPalette.textMuted}
            value={newTitle}
            onChangeText={setNewTitle}
          />
          <TextInput
            style={[adminStyles.textInputBox, { flex: 1, minWidth: 120 }]}
            placeholder="Artist..."
            placeholderTextColor={darkPalette.textMuted}
            value={newArtist}
            onChangeText={setNewArtist}
          />
          <TextInput
            style={[adminStyles.textInputBox, { width: 100 }]}
            placeholder="Genre"
            placeholderTextColor={darkPalette.textMuted}
            value={newGenre}
            onChangeText={setNewGenre}
          />
          <TouchableOpacity
            style={adminStyles.primarySmallBtn}
            onPress={() => {
              if (!newTitle.trim()) return;
              onAddTrack(newTitle.trim(), newArtist.trim() || 'Beside Audio', newGenre.trim() || 'Pop');
              setNewTitle('');
              setNewArtist('');
            }}
          >
            <Plus size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Add Track</Text>
          </TouchableOpacity>
        </View>

        {displayTracks.map((tr: any) => (
          <View key={tr.id} style={adminStyles.rowItem}>
            <View style={{ flex: 1 }}>
              <Text style={adminStyles.itemTitle}>{tr.title}</Text>
              <Text style={adminStyles.itemSub}>
                {tr.artist} • {tr.genre} • {tr.duration}
              </Text>
            </View>
            <View style={adminStyles.actionRow}>
              <Switch
                value={tr.active}
                onValueChange={async () => {
                  try {
                    await adminApi.toggleAdminMusicTrack(tr.id, !tr.active);
                    await loadMusicTracks();
                  } catch {}
                  onToggleTrack(tr.id);
                }}
                trackColor={{ true: darkPalette.primary, false: '#334155' }}
              />
              <TouchableOpacity style={adminStyles.smallBtn} onPress={() => onDeleteTrack(tr.id)}>
                <Trash2 size={13} color="#F87171" />
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </View>

      {/* Video Filters */}
      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Video Filters & Effects</Text>
        {filters.map((fl) => (
          <View key={fl.id} style={adminStyles.rowItem}>
            <View>
              <Text style={adminStyles.itemTitle}>{fl.name}</Text>
              <Text style={adminStyles.itemSub}>{fl.category} • {fl.uses.toLocaleString()} uses</Text>
            </View>
            <Switch value={fl.active} onValueChange={() => onToggleFilter(fl.id)} trackColor={{ true: darkPalette.primary, false: '#334155' }} />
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
}> = ({ complaints, onUpdateComplaint, onOpenUserSection }) => {
  const [filter, setFilter] = useState<'all' | 'open' | 'warned' | 'suspended' | 'resolved'>('all');
  const [liveReports, setLiveReports] = useState<any[] | null>(null);
  const [previewReport, setPreviewReport] = useState<any | null>(null);
  const [ownerModalReport, setOwnerModalReport] = useState<any | null>(null);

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
  const filtered = sourceList.filter((c: any) => (filter === 'all' ? true : c.status === filter));

  const handleAction = async (id: string, action: 'WARN' | 'SUSPEND' | 'REMOVE_CONTENT' | 'RESOLVE', localStatus: AdminComplaint['status'], note: string) => {
    try {
      await adminApi.actionReport(id, action, note);
      await loadReports();
    } catch {}
    onUpdateComplaint(id, localStatus, note);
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

      <View style={adminStyles.filterBar}>
        {(['all', 'open', 'warned', 'suspended', 'resolved'] as const).map((f) => (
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
                  <TouchableOpacity
                    style={adminStyles.smallBtn}
                    onPress={() => setOwnerModalReport(c)}
                  >
                    <Eye size={13} color="#FFFFFF" />
                    <Text style={adminStyles.smallBtnText}>Owner Details</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={adminStyles.smallBtn}
                  onPress={() => handleAction(c.id, 'WARN', 'warned', 'Official warning sent to user')}
                >
                  <AlertTriangle size={13} color="#FBBF24" />
                  <Text style={adminStyles.smallBtnText}>Warn</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[adminStyles.smallBtn, { borderColor: 'rgba(239, 68, 68, 0.45)' }]}
                  onPress={() => handleAction(c.id, 'REMOVE_CONTENT', 'resolved', 'Reported content removed by moderation')}
                >
                  <Trash2 size={13} color="#F87171" />
                  <Text style={adminStyles.smallBtnText}>Remove Video</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={adminStyles.smallBtn}
                  onPress={() => handleAction(c.id, 'SUSPEND', 'suspended', 'Account suspended for violation')}
                >
                  <Ban size={13} color="#F87171" />
                  <Text style={adminStyles.smallBtnText}>Suspend</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={adminStyles.smallBtn}
                  onPress={() => handleAction(c.id, 'RESOLVE', 'resolved', 'Reviewed and closed')}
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
            {onOpenUserSection ? (
              <TouchableOpacity
                style={adminStyles.primarySmallBtn}
                onPress={() => {
                  setOwnerModalReport(null);
                  onOpenUserSection();
                }}
              >
                <Eye size={14} color="#FFFFFF" />
                <Text style={adminStyles.smallBtnText}>Open in Users Management</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      )}
    </View>
  );
};

// ============================================================================
// 10. NOTIFICATIONS MANAGEMENT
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

  const loadCampaigns = async () => {
    try {
      const rows = await adminApi.getAdminNotifications();
      if (Array.isArray(rows)) setLiveCampaigns(rows);
    } catch {}
  };

  useEffect(() => {
    loadCampaigns();
  }, []);

  const handleSend = async () => {
    if (!title.trim() || !message.trim()) return;
    const audienceMap: Record<string, string> = {
      'All Users': 'ALL',
      'Selected Users': 'ALL',
      Creators: 'CREATORS',
      'Warned Accounts': 'WARNED',
    };
    try {
      await adminApi.sendAdminNotification({
        title: title.trim(),
        message: message.trim(),
        audienceType: audienceMap[audience] || 'ALL',
        notificationType: type,
      });
      await loadCampaigns();
    } catch {}
    onSendNotification(title.trim(), message.trim(), audience, type);
    setTitle('');
    setMessage('');
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Notifications Management</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Send push notifications, platform announcements & account warning alerts
          </Text>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Compose Push Notification</Text>
        <Text style={adminStyles.inputLabel}>Target Audience</Text>
        <View style={adminStyles.actionRow}>
          {(['All Users', 'Selected Users', 'Creators', 'Warned Accounts'] as const).map((a) => (
            <TouchableOpacity
              key={a}
              onPress={() => setAudience(a)}
              style={[adminStyles.chipBtn, audience === a && adminStyles.chipBtnActive]}
            >
              <Text style={[adminStyles.chipText, audience === a && adminStyles.chipTextActive]}>{a}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={adminStyles.inputLabel}>Notification Type</Text>
        <View style={adminStyles.actionRow}>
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
            <Text style={adminStyles.smallBtnText}>Send Push Notification</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Notification History</Text>
        {(liveCampaigns !== null ? liveCampaigns : logs).map((n: any) => (
          <View key={n.id} style={adminStyles.rowItem}>
            <View style={{ flex: 1 }}>
              <Text style={adminStyles.itemTitle}>{n.title}</Text>
              <Text style={adminStyles.itemSub}>{n.message}</Text>
              <Text style={{ color: darkPalette.textMuted, fontSize: 11, marginTop: 3 }}>
                {n.notificationType || n.type} • {n.audienceType || n.audience} • Delivered to{' '}
                {(n.recipientCount ?? n.deliveredCount ?? 0).toLocaleString()} •{' '}
                {n.sentAt ? (liveCampaigns !== null ? new Date(n.sentAt).toLocaleString() : n.sentAt) : 'Recent'}
              </Text>
            </View>
          </View>
        ))}
        {liveCampaigns !== null && liveCampaigns.length === 0 && (
          <Text style={adminStyles.itemSub}>No notifications sent yet.</Text>
        )}
      </View>
    </View>
  );
};
