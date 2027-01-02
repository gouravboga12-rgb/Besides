import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Switch,
  ScrollView,
  Image,
  Linking,
} from 'react-native';
import { MobileModal } from '../components/MobileModal';
import {
  ArrowLeft,
  User,
  Shield,
  Bell,
  MapPin,
  HelpCircle,
  Info,
  LogOut,
  ChevronRight,
  Ban,
  Eye,
  CheckCheck,
  MessageSquare,
  Sparkles,
  Sun,
  Moon,
  Trash2,
  X,
  FileText,
  BookOpen,
  ExternalLink,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import api, {
  fetchMyInterests,
  fetchPublicLegal,
  PublicLegalPayload,
  updateAccountPrivacy,
  updateMyInterests,
} from '../services/api';
import { chatApi } from '../services/chatApi';

interface SettingsScreenProps {
  onBack: () => void;
  onLogout: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({ onBack, onLogout }) => {
  const { colors, isDark, toggleTheme } = useTheme();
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
  const [loadingBlocked, setLoadingBlocked] = useState(false);
  const [confirmUnblockUser, setConfirmUnblockUser] = useState<any | null>(null);
  const [unblocking, setUnblocking] = useState(false);

  // Account & Delete Account Modal
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [accountError, setAccountError] = useState('');

  // Help & Support Modal
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [sendingSupport, setSendingSupport] = useState(false);
  const [supportFeedback, setSupportFeedback] = useState('');

  // About Besides Modal
  const [showAboutModal, setShowAboutModal] = useState(false);

  // In-app Legal Reader Modal (Terms & Conditions, Privacy Policy, Community Guidelines)
  const [legalDocKey, setLegalDocKey] = useState<'terms' | 'privacy' | 'guidelines' | null>(null);
  const [legalPayload, setLegalPayload] = useState<PublicLegalPayload | null>(null);
  const [loadingLegal, setLoadingLegal] = useState(false);

  const openLegalDoc = async (key: 'terms' | 'privacy' | 'guidelines') => {
    setLegalDocKey(key);
    setLoadingLegal(true);
    const data = await fetchPublicLegal();
    if (data) setLegalPayload(data);
    setLoadingLegal(false);
  };

  // Interests & Categories Modal
  const INTEREST_OPTIONS = [
    'Travel', 'Food', 'Fashion', 'Fitness', 'Music', 'Comedy',
    'Tech', 'Gaming', 'Art', 'Lifestyle', 'Sports', 'News',
  ];
  const [showInterestsModal, setShowInterestsModal] = useState(false);
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [savingInterests, setSavingInterests] = useState(false);
  const [interestsFeedback, setInterestsFeedback] = useState('');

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
    chatApi.getBlockedUsers().then(setBlockedUsers).catch(() => {});
  }, []);

  const updateChatPref = (patch: any) => {
    chatApi.updateSettings(patch).catch(() => {});
  };

  const openBlockedUsers = () => {
    setConfirmUnblockUser(null);
    setShowBlockedModal(true);
    setLoadingBlocked(true);
    chatApi
      .getBlockedUsers()
      .then(setBlockedUsers)
      .catch(() => {})
      .finally(() => setLoadingBlocked(false));
  };

  const openInterestsModal = () => {
    setInterestsFeedback('');
    setShowInterestsModal(true);
    fetchMyInterests().then(setSelectedInterests).catch(() => {});
  };

  const toggleInterestChip = (cat: string) => {
    setSelectedInterests((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleSaveInterests = async () => {
    setSavingInterests(true);
    setInterestsFeedback('');
    try {
      const saved = await updateMyInterests(selectedInterests);
      setSelectedInterests(saved);
      setInterestsFeedback('Saved! Your For You feed will use these categories.');
    } catch {
      setInterestsFeedback('Failed to save interests.');
    } finally {
      setSavingInterests(false);
    }
  };

  const handleUnblock = async (targetId: string) => {
    setUnblocking(true);
    try {
      await chatApi.unblockUser(targetId);
      setBlockedUsers((prev) => prev.filter((u) => u.id !== targetId));
      setConfirmUnblockUser(null);
    } catch {} finally {
      setUnblocking(false);
    }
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

  const handleDeleteAccount = async () => {
    setDeletingAccount(true);
    setAccountError('');
    try {
      await api.delete('/users/me');
      setShowAccountModal(false);
      onLogout();
    } catch (err: any) {
      setAccountError(err?.response?.data?.message || 'Failed to delete account. Please try again.');
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleSubmitSupport = async () => {
    if (!supportSubject.trim() || !supportMessage.trim()) {
      setSupportFeedback('Please enter both a subject and message.');
      return;
    }
    setSendingSupport(true);
    setSupportFeedback('');
    try {
      await api.post('/users/support', {
        subject: supportSubject.trim(),
        message: supportMessage.trim(),
      });
      setSupportSubject('');
      setSupportMessage('');
      setSupportFeedback('Support request sent! Our team will review it shortly.');
    } catch (err: any) {
      setSupportFeedback(err?.response?.data?.message || 'Failed to send request.');
    } finally {
      setSendingSupport(false);
    }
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
        <TouchableOpacity
          style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}
          onPress={() => {
            setConfirmDeleteAccount(false);
            setAccountError('');
            setShowAccountModal(true);
          }}
        >
          <View style={styles.iconLabelRow}>
            <User size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>
              Account (@{user?.username || 'user'})
            </Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}
          onPress={openInterestsModal}
        >
          <View style={styles.iconLabelRow}>
            <Sparkles size={18} color="#EC4899" style={styles.rowIcon} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowLabel, { color: colors.text }]}>Interests &amp; Categories</Text>
              <Text style={[styles.subLabel, { color: colors.textSecondary }]}>
                Customize topics shown on your For You Reels feed
              </Text>
            </View>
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
            {isDark ? (
              <Moon size={18} color={colors.text} style={styles.rowIcon} />
            ) : (
              <Sun size={18} color="#F59E0B" style={styles.rowIcon} />
            )}
            <Text style={[styles.rowLabel, { color: colors.text }]}>
              {isDark ? 'Dark Theme (Switch to Light)' : 'Light Theme (Switch to Dark)'}
            </Text>
          </View>
          <Switch
            value={!isDark}
            onValueChange={() => toggleTheme()}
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
            <Text style={[styles.rowLabel, { color: colors.text }]}>
              {blockedUsers.length > 0 ? `Blocked Accounts (${blockedUsers.length})` : 'Blocked Accounts'}
            </Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}
          onPress={() => {
            setSupportFeedback('');
            setShowSupportModal(true);
          }}
        >
          <View style={styles.iconLabelRow}>
            <HelpCircle size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Help &amp; Support</Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        {/* Legal & Policies Section */}
        <Text style={[styles.sectionHeader, { color: colors.textMuted }]}>Legal &amp; Policies</Text>

        <TouchableOpacity
          style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}
          onPress={() => void openLegalDoc('terms')}
        >
          <View style={styles.iconLabelRow}>
            <FileText size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Terms &amp; Conditions</Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}
          onPress={() => void openLegalDoc('privacy')}
        >
          <View style={styles.iconLabelRow}>
            <Shield size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Privacy Policy</Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}
          onPress={() => void openLegalDoc('guidelines')}
        >
          <View style={styles.iconLabelRow}>
            <BookOpen size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>Community Guidelines</Text>
          </View>
          <ChevronRight size={18} color={colors.textSecondary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.settingRow, { borderBottomColor: colors.cardBorder }]}
          onPress={() => setShowAboutModal(true)}
        >
          <View style={styles.iconLabelRow}>
            <Info size={18} color={colors.text} style={styles.rowIcon} />
            <Text style={[styles.rowLabel, { color: colors.text }]}>About Besides</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[styles.versionText, { color: colors.textMuted, marginRight: 4 }]}>v1.1.0</Text>
            <ChevronRight size={18} color={colors.textSecondary} />
          </View>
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

      {/* Interests & Categories Modal */}
      <MobileModal
        visible={showInterestsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowInterestsModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Interests &amp; Categories</Text>
              <TouchableOpacity onPress={() => setShowInterestsModal(false)}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: 12.5, marginBottom: 12 }}>
              Select topics you want to see more of on your For You feed:
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {INTEREST_OPTIONS.map((cat) => {
                const active = selectedInterests.includes(cat);
                return (
                  <TouchableOpacity
                    key={cat}
                    onPress={() => toggleInterestChip(cat)}
                    style={{
                      paddingHorizontal: 13,
                      paddingVertical: 8,
                      borderRadius: 18,
                      borderWidth: 1,
                      borderColor: active ? colors.primary : colors.cardBorder,
                      backgroundColor: active ? 'rgba(224, 40, 125, 0.22)' : colors.background,
                    }}
                  >
                    <Text style={{ color: active ? '#FFFFFF' : colors.textSecondary, fontSize: 13, fontWeight: '700' }}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {interestsFeedback ? (
              <Text
                style={{
                  color: interestsFeedback.startsWith('Saved') ? '#10B981' : '#FCA5A5',
                  fontSize: 12.5,
                  marginBottom: 10,
                }}
              >
                {interestsFeedback}
              </Text>
            ) : null}
            <TouchableOpacity
              onPress={handleSaveInterests}
              disabled={savingInterests}
              style={{
                backgroundColor: colors.primary,
                paddingVertical: 12,
                borderRadius: 12,
                alignItems: 'center',
              }}
            >
              {savingInterests ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 14 }}>Save Interests</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </MobileModal>

      {/* Account & Delete Account Modal */}
      <MobileModal
        visible={showAccountModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAccountModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Account Details</Text>
              <TouchableOpacity onPress={() => setShowAccountModal(false)}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <View style={{ marginBottom: 16 }}>
              <Text style={{ color: colors.textSecondary, fontSize: 12 }}>Username</Text>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: 10 }}>
                @{user?.username || 'user'}
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 12 }}>Email</Text>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600', marginBottom: 10 }}>
                {user?.email || 'Not set'}
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 12 }}>Privacy</Text>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>
                {isPrivateAccount ? 'Private Account' : 'Public Account'}
              </Text>
            </View>

            {accountError ? (
              <Text style={{ color: '#EF4444', fontSize: 12.5, marginBottom: 10 }}>{accountError}</Text>
            ) : null}

            {!confirmDeleteAccount ? (
              <TouchableOpacity
                onPress={() => setConfirmDeleteAccount(true)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingVertical: 12,
                  borderRadius: 12,
                  backgroundColor: 'rgba(239, 68, 68, 0.14)',
                  borderWidth: 1,
                  borderColor: 'rgba(239, 68, 68, 0.4)',
                }}
              >
                <Trash2 size={16} color="#EF4444" style={{ marginRight: 8 }} />
                <Text style={{ color: '#EF4444', fontSize: 14, fontWeight: '700' }}>Delete Account</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)', borderRadius: 12, padding: 12 }}>
                <Text style={{ color: '#FCA5A5', fontSize: 12.5, marginBottom: 10, lineHeight: 18 }}>
                  Are you sure? Your account will be deactivated immediately, active sessions will be logged out, and your profile will be scheduled for deletion.
                </Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity
                    onPress={() => setConfirmDeleteAccount(false)}
                    disabled={deletingAccount}
                    style={{
                      flex: 1,
                      paddingVertical: 10,
                      borderRadius: 10,
                      alignItems: 'center',
                      backgroundColor: 'rgba(255,255,255,0.08)',
                    }}
                  >
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleDeleteAccount}
                    disabled={deletingAccount}
                    style={{
                      flex: 1,
                      paddingVertical: 10,
                      borderRadius: 10,
                      alignItems: 'center',
                      backgroundColor: '#EF4444',
                    }}
                  >
                    {deletingAccount ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>Confirm Delete</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </View>
      </MobileModal>

      {/* Help & Support Modal */}
      <MobileModal
        visible={showSupportModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSupportModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Help &amp; Support</Text>
              <TouchableOpacity onPress={() => setShowSupportModal(false)}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={supportSubject}
              onChangeText={setSupportSubject}
              placeholder="Subject (e.g., Video upload issue, Account help)"
              placeholderTextColor={colors.textMuted}
              style={{
                backgroundColor: colors.background,
                color: colors.text,
                borderWidth: 1,
                borderColor: colors.cardBorder,
                borderRadius: 10,
                paddingHorizontal: 12,
                paddingVertical: 10,
                fontSize: 13.5,
                marginBottom: 10,
              }}
            />
            <TextInput
              value={supportMessage}
              onChangeText={setSupportMessage}
              placeholder="Describe how we can help..."
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={4}
              style={{
                backgroundColor: colors.background,
                color: colors.text,
                borderWidth: 1,
                borderColor: colors.cardBorder,
                borderRadius: 10,
                paddingHorizontal: 12,
                paddingVertical: 10,
                fontSize: 13.5,
                minHeight: 96,
                textAlignVertical: 'top',
                marginBottom: 10,
              }}
            />
            {supportFeedback ? (
              <Text
                style={{
                  color: supportFeedback.startsWith('Support request sent') ? '#10B981' : '#FCA5A5',
                  fontSize: 12.5,
                  marginBottom: 10,
                }}
              >
                {supportFeedback}
              </Text>
            ) : null}
            <TouchableOpacity
              onPress={handleSubmitSupport}
              disabled={sendingSupport}
              style={{
                backgroundColor: colors.primary,
                paddingVertical: 12,
                borderRadius: 12,
                alignItems: 'center',
              }}
            >
              {sendingSupport ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 14 }}>Send Support Request</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </MobileModal>

      {/* About Besides Modal */}
      <MobileModal
        visible={showAboutModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAboutModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>About Besides</Text>
              <TouchableOpacity onPress={() => setShowAboutModal(false)}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 4 }}>
              Besides — Social Video &amp; Nearby Discovery
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12.5, marginBottom: 12 }}>
              Version 1.1.0
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 10 }}>
              Share Moments, react with Video Replies, connect via real-time Chat, and discover creators nearby with privacy-first randomized locations.
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 12.5, lineHeight: 18, marginBottom: 14 }}>
              • Privacy: Your exact GPS is only shown to you; others see a randomized nearby offset when Location Visibility is enabled.{'\n'}
              • Community Guidelines: Respect creators, zero harassment, spam, or harmful content.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => {
                  setShowAboutModal(false);
                  void openLegalDoc('terms');
                }}
                style={{ flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: colors.cardBorder, alignItems: 'center' }}
              >
                <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '700' }}>Terms &amp; Conditions</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setShowAboutModal(false);
                  void openLegalDoc('privacy');
                }}
                style={{ flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: colors.cardBorder, alignItems: 'center' }}
              >
                <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '700' }}>Privacy Policy</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </MobileModal>

      {/* In-App Dynamic Legal Reader Modal */}
      <MobileModal
        visible={Boolean(legalDocKey)}
        transparent
        statusBarTranslucent
        animationType="slide"
        onRequestClose={() => setLegalDocKey(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.card,
                borderColor: colors.cardBorder,
                maxHeight: '86%',
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text, flex: 1, marginRight: 8 }]}>
                {legalDocKey === 'terms'
                  ? 'Terms & Conditions'
                  : legalDocKey === 'privacy'
                    ? 'Privacy Policy'
                    : 'Community Guidelines'}
              </Text>
              <TouchableOpacity onPress={() => setLegalDocKey(null)}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {legalPayload?.updatedAt ? (
              <Text style={{ color: colors.textMuted, fontSize: 11.5, marginBottom: 10 }}>
                Last updated:{' '}
                {new Date(legalPayload.updatedAt).toLocaleDateString('en-US', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </Text>
            ) : null}

            {loadingLegal && !legalPayload ? (
              <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={{ color: colors.textSecondary, fontSize: 12.5, marginTop: 10 }}>
                  Loading latest policy...
                </Text>
              </View>
            ) : (
              <ScrollView
                style={{ maxHeight: 420 }}
                contentContainerStyle={{ paddingBottom: 14 }}
                showsVerticalScrollIndicator
              >
                {(() => {
                  const raw =
                    legalDocKey === 'terms'
                      ? legalPayload?.terms || ''
                      : legalDocKey === 'privacy'
                        ? legalPayload?.privacy || ''
                        : legalPayload?.guidelines || '';
                  if (!raw.trim()) {
                    return (
                      <Text style={{ color: colors.textSecondary, fontSize: 13.5, lineHeight: 20 }}>
                        Unable to load policy right now. Please check your connection or visit besides.co.in.
                      </Text>
                    );
                  }
                  const parts = raw.replace(/\r\n/g, '\n').trim().split(/\n(?=##\s+)/);
                  return parts.map((part, idx) => {
                    const trimmed = part.trim();
                    const hasHeading = trimmed.startsWith('## ');
                    const nl = trimmed.indexOf('\n');
                    const heading = hasHeading
                      ? nl === -1
                        ? trimmed.slice(3).trim()
                        : trimmed.slice(3, nl).trim()
                      : 'Overview';
                    const body = hasHeading
                      ? nl === -1
                        ? ''
                        : trimmed.slice(nl + 1).trim()
                      : trimmed;
                    return (
                      <View
                        key={idx}
                        style={{
                          paddingVertical: 10,
                          borderBottomWidth: idx === parts.length - 1 ? 0 : 0.5,
                          borderBottomColor: colors.cardBorder,
                        }}
                      >
                        <Text
                          style={{
                            color: colors.text,
                            fontSize: 14.5,
                            fontWeight: '800',
                            marginBottom: 6,
                          }}
                        >
                          {idx + 1}. {heading}
                        </Text>
                        {body
                          .split('\n')
                          .map((l) => l.trim())
                          .filter(Boolean)
                          .map((line, li) => {
                            const isBullet = /^[-•]\s+/.test(line);
                            return (
                              <Text
                                key={li}
                                style={{
                                  color: colors.textSecondary,
                                  fontSize: 13,
                                  lineHeight: 19.5,
                                  marginBottom: 4,
                                  paddingLeft: isBullet ? 10 : 0,
                                }}
                              >
                                {isBullet ? `•  ${line.replace(/^[-•]\s+/, '')}` : line}
                              </Text>
                            );
                          })}
                      </View>
                    );
                  });
                })()}
              </ScrollView>
            )}

            {legalDocKey === 'terms' || legalDocKey === 'privacy' ? (
              <TouchableOpacity
                onPress={() => {
                  const url =
                    legalDocKey === 'terms'
                      ? 'https://besides.co.in/terms'
                      : 'https://besides.co.in/privacy';
                  if (typeof window !== 'undefined' && window.open) {
                    window.open(url, '_blank', 'noopener,noreferrer');
                  } else {
                    void Linking.openURL(url);
                  }
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  marginTop: 10,
                  paddingVertical: 11,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.cardBorder,
                }}
              >
                <ExternalLink size={14} color={colors.primary} />
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>
                  Open on Web
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </MobileModal>

      {/* Blocked Users Modal */}
      <MobileModal
        visible={showBlockedModal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setConfirmUnblockUser(null);
          setShowBlockedModal(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Blocked Accounts</Text>
              <TouchableOpacity
                onPress={() => {
                  setConfirmUnblockUser(null);
                  setShowBlockedModal(false);
                }}
              >
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 17, marginBottom: 10 }}>
              Blocked users cannot see your profile, Reels, replies, or message you until you unblock them.
            </Text>
            {confirmUnblockUser ? (
              <View
                style={{
                  backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F8FAFC',
                  borderColor: colors.cardBorder,
                  borderWidth: 1,
                  borderRadius: 12,
                  padding: 12,
                  marginBottom: 12,
                }}
              >
                <Text style={{ color: colors.text, fontSize: 13.5, fontWeight: '700', marginBottom: 4 }}>
                  Unblock @{confirmUnblockUser.username}?
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 12, lineHeight: 17, marginBottom: 10 }}>
                  They will be able to find your profile and see your public content again.
                </Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity
                    onPress={() => setConfirmUnblockUser(null)}
                    disabled={unblocking}
                    style={{
                      flex: 1,
                      paddingVertical: 9,
                      borderRadius: 10,
                      alignItems: 'center',
                      backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                    }}
                  >
                    <Text style={{ color: colors.text, fontSize: 12.5, fontWeight: '700' }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => void handleUnblock(confirmUnblockUser.id)}
                    disabled={unblocking}
                    style={{
                      flex: 1,
                      paddingVertical: 9,
                      borderRadius: 10,
                      alignItems: 'center',
                      backgroundColor: colors.primary,
                    }}
                  >
                    {unblocking ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' }}>Unblock</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}
            {loadingBlocked ? (
              <ActivityIndicator color={colors.primary} style={{ paddingVertical: 20 }} />
            ) : blockedUsers.length === 0 ? (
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
                    <View style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
                      <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13.5 }} numberOfLines={1}>
                        {b.fullName}
                      </Text>
                      <Text style={{ color: colors.textSecondary, fontSize: 12 }} numberOfLines={1}>
                        @{b.username}
                        {b.blockedAt ? ` • ${new Date(b.blockedAt).toLocaleDateString()}` : ''}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => setConfirmUnblockUser(b)}
                      style={[
                        styles.unblockBtn,
                        {
                          borderColor: colors.cardBorder,
                          backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F8FAFC',
                        },
                      ]}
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
