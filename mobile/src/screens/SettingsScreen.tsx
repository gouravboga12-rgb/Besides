import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Switch,
  ScrollView,
  Image,
} from 'react-native';
import { MobileModal } from '../components/MobileModal';
import {
  ArrowLeft,
  User,
  Shield,
  Bell,
  MapPin,
  Moon,
  Globe,
  HelpCircle,
  Info,
  LogOut,
  ChevronRight,
  Ban,
  Eye,
  CheckCheck,
  MessageSquare,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import api, { updateAccountPrivacy } from '../services/api';
import { chatApi } from '../services/chatApi';

interface SettingsScreenProps {
  onBack: () => void;
  onLogout: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({ onBack, onLogout }) => {
  const { colors, mode, setMode } = useTheme();
  const { user, updateUser } = useAuth();

  const [isPrivateAccount, setIsPrivateAccount] = useState(
    user?.accountType === 'private'
  );
  const [locationVisibility, setLocationVisibility] = useState(
    user?.profile?.locationVisibility ?? true
  );

  // Chat Privacy Settings
  const [showOnlineStatus, setShowOnlineStatus] = useState(true);
  const [showLastSeen, setShowLastSeen] = useState(true);
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(true);
  const [allowMessageRequests, setAllowMessageRequests] = useState(true);
  const [showMessagePreviewInPush, setShowMessagePreviewInPush] = useState(true);
  const [followNotificationsEnabled, setFollowNotificationsEnabled] = useState(true);

  // Blocked Users Modal
  const [showBlockedModal, setShowBlockedModal] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<any[]>([]);

  useEffect(() => {
    chatApi
      .getSettings()
      .then((s) => {
        if (!s) return;
        setShowOnlineStatus(s.showOnlineStatus ?? true);
        setShowLastSeen(s.showLastSeen ?? true);
        setReadReceiptsEnabled(s.readReceiptsEnabled ?? true);
        setAllowMessageRequests(s.allowMessageRequests ?? true);
        setShowMessagePreviewInPush(s.showMessagePreviewInPush ?? true);
        setFollowNotificationsEnabled(s.followNotificationsEnabled ?? true);
      })
      .catch(() => {});
  }, []);

  const updateChatPref = (patch: any) => {
    chatApi.updateSettings(patch).catch(() => {});
  };

  const openBlockedUsers = () => {
    setShowBlockedModal(true);
    chatApi.getBlockedUsers().then(setBlockedUsers).catch(() => {});
  };

  const handleUnblock = async (targetId: string) => {
    try {
      await chatApi.unblockUser(targetId);
      setBlockedUsers((prev) => prev.filter((u) => u.id !== targetId));
    } catch {}
  };

  const handleToggleAccountPrivacy = async (val: boolean) => {
    const nextType: 'public' | 'private' = val ? 'private' : 'public';
    setIsPrivateAccount(val);
    try {
      const res = await updateAccountPrivacy(nextType);
      if (res?.success) {
        updateUser({ accountType: nextType });
      }
    } catch {}
  };

  const handleToggleLocation = async (val: boolean) => {
    setLocationVisibility(val);
    try {
      await api.post('/maps/visibility', { enabled: val });
    } catch (err) {
      console.log('Location visibility toggle error:', err);
    }
  };

  const handleThemeCycle = () => {
    if (mode === 'dark') setMode('light');
    else if (mode === 'light') setMode('system');
    else setMode('dark');
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.tabBarBorder }]}>
        <TouchableOpacity onPress={onBack} style={styles.backButton}>
          <ArrowLeft size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Settings</Text>
      </View>

      <ScrollView style={styles.scrollList} showsVerticalScrollIndicator={false}>
        <TouchableOpacity style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <User size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>
              Account (@{user?.username || 'user'})
            </Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        <View style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <Shield size={18} color="#F59E0B" style={styles.rowIcon} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowLabel, { color: colors.text }]}>Private Account</Text>
              <Text style={[styles.subLabel, { color: colors.textSecondary }]}>
                Only approved followers see your Moments (existing followers remain)
              </Text>
            </View>
          </View>
          <Switch
            value={isPrivateAccount}
            onValueChange={handleToggleAccountPrivacy}
            trackColor={{ false: colors.surfaceLight, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <MapPin size={18} color={colors.primary} style={styles.rowIcon} />
            <View>
              <Text style={[styles.rowLabel, { color: colors.text }]}>Location Visibility</Text>
              <Text style={[styles.subLabel, { color: colors.textSecondary }]}>
                Allow discovery on Nearby Radar
              </Text>
            </View>
          </View>
          <Switch
            value={locationVisibility}
            onValueChange={handleToggleLocation}
            trackColor={{ false: colors.surfaceLight, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        {/* Chat Privacy Section */}
        <Text style={[styles.sectionHeader, { color: colors.textMuted }]}>Chat Privacy &amp; Safety</Text>

        <View style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <Eye size={18} color="#10B981" style={styles.rowIcon} />
            <View>
              <Text style={[styles.rowLabel, { color: colors.text }]}>Show Online Status</Text>
              <Text style={[styles.subLabel, { color: colors.textSecondary }]}>
                Let others see when you are active
              </Text>
            </View>
          </View>
          <Switch
            value={showOnlineStatus}
            onValueChange={(val) => {
              setShowOnlineStatus(val);
              updateChatPref({ showOnlineStatus: val });
            }}
            trackColor={{ false: colors.surfaceLight, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <Shield size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Show Last Seen</Text>
          </View>
          <Switch
            value={showLastSeen}
            onValueChange={(val) => {
              setShowLastSeen(val);
              updateChatPref({ showLastSeen: val });
            }}
            trackColor={{ false: colors.surfaceLight, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <CheckCheck size={18} color="#00F2FE" style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Read Receipts</Text>
          </View>
          <Switch
            value={readReceiptsEnabled}
            onValueChange={(val) => {
              setReadReceiptsEnabled(val);
              updateChatPref({ readReceiptsEnabled: val });
            }}
            trackColor={{ false: colors.surfaceLight, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <MessageSquare size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Allow Message Requests</Text>
          </View>
          <Switch
            value={allowMessageRequests}
            onValueChange={(val) => {
              setAllowMessageRequests(val);
              updateChatPref({ allowMessageRequests: val });
            }}
            trackColor={{ false: colors.surfaceLight, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <Bell size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Show Message Preview in Alerts</Text>
          </View>
          <Switch
            value={showMessagePreviewInPush}
            onValueChange={(val) => {
              setShowMessagePreviewInPush(val);
              updateChatPref({ showMessagePreviewInPush: val });
            }}
            trackColor={{ false: colors.surfaceLight, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <View style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <Bell size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Follow & Request Alerts</Text>
          </View>
          <Switch
            value={followNotificationsEnabled}
            onValueChange={(val) => {
              setFollowNotificationsEnabled(val);
              updateChatPref({ followNotificationsEnabled: val });
            }}
            trackColor={{ false: colors.surfaceLight, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <TouchableOpacity
          style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}
          onPress={openBlockedUsers}
        >
          <View style={styles.iconLabelRow}>
            <Ban size={18} color="#EF4444" style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Blocked Accounts</Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}
          onPress={handleThemeCycle}
        >
          <View style={styles.iconLabelRow}>
            <Moon size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Theme</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[styles.themeValueText, { color: colors.primary }]}>
              {mode.charAt(0).toUpperCase() + mode.slice(1)}
            </Text>
            <ChevronRight size={18} color={colors.textSecondary} />
          </View>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <Globe size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Language</Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        <TouchableOpacity style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <HelpCircle size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Help &amp; Support</Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        <TouchableOpacity style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}>
          <View style={styles.iconLabelRow}>
            <Info size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>About Besides</Text>
          </View>
          <Text style={[styles.versionText, { color: colors.textMuted }]}>v1.0.0 (MVP)</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.settingRow, { borderBottomColor: 'transparent', marginTop: 16, marginBottom: 32 }]}
          onPress={onLogout}
        >
          <View style={styles.iconLabelRow}>
            <LogOut size={18} color={colors.danger} style={styles.rowIcon} />
            <Text style={[styles.logoutLabel, { color: colors.danger }]}>Logout</Text>
          </View>
        </TouchableOpacity>
      </ScrollView>

      {/* Blocked Users Modal */}
      <MobileModal
        visible={showBlockedModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowBlockedModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Blocked Accounts</Text>
              <TouchableOpacity onPress={() => setShowBlockedModal(false)}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            {blockedUsers.length === 0 ? (
              <Text style={{ color: colors.textMuted, fontSize: 13, paddingVertical: 18, textAlign: 'center' }}>
                You haven't blocked anyone.
              </Text>
            ) : (
              <ScrollView style={{ maxHeight: 300 }}>
                {blockedUsers.map((b) => (
                  <View key={b.id} style={styles.blockedRow}>
                    <Image
                      source={{
                        uri:
                          b.avatarUrl ||
                          'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
                      }}
                      style={styles.blockedAvatar}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13.5 }}>{b.fullName}</Text>
                      <Text style={{ color: colors.textSecondary, fontSize: 12 }}>@{b.username}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => handleUnblock(b.id)}
                      style={[styles.unblockBtn, { borderColor: colors.cardBorder }]}
                    >
                      <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>Unblock</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </MobileModal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  backButton: { marginRight: 12 },
  title: { fontSize: 18, fontWeight: '800' },
  scrollList: { paddingHorizontal: 16, paddingTop: 10 },
  sectionHeader: {
    fontSize: 11.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginTop: 16,
    marginBottom: 4,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 0.5,
  },
  iconLabelRow: { flexDirection: 'row', alignItems: 'center', flex: 1, paddingRight: 8 },
  rowIcon: { marginRight: 12 },
  rowLabel: { fontSize: 14, fontWeight: '600' },
  subLabel: { fontSize: 11, marginTop: 2 },
  themeValueText: { fontSize: 13, fontWeight: '700', marginRight: 4 },
  versionText: { fontSize: 12 },
  logoutLabel: { fontSize: 14, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(6,4,11,0.78)', justifyContent: 'flex-end' },
  modalSheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, padding: 18 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  blockedRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  blockedAvatar: { width: 38, height: 38, borderRadius: 19, marginRight: 10 },
  unblockBtn: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 },
});
