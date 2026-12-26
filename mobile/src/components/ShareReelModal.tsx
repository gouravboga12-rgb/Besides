import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { MobileModal } from './MobileModal';
import { X, Search, Send, Check } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { chatApi, ChatUserSummary } from '../services/chatApi';
import { recordVideoShare } from '../services/api';

interface ShareReelModalProps {
  visible: boolean;
  video: { id: string; caption?: string; user?: { username?: string } } | null;
  onClose: () => void;
  onShared?: (conversationId: string, shareCount?: number) => void;
}

export const ShareReelModal: React.FC<ShareReelModalProps> = ({
  visible,
  video,
  onClose,
  onShared,
}) => {
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [conversations, setConversations] = useState<any[]>([]);
  const [users, setUsers] = useState<ChatUserSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({});
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!visible) return;
    setSentIds({});
    setErrorMsg('');
    setLoading(true);
    Promise.all([chatApi.getConversations('all'), chatApi.searchUsers('')])
      .then(([convs, foundUsers]) => {
        setConversations(convs);
        setUsers(foundUsers);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => {
      chatApi.searchUsers(query).then(setUsers).catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [query, visible]);

  const handleSendToConversation = async (convId: string) => {
    if (!video?.id) return;
    setErrorMsg('');
    try {
      await chatApi.sendMessage(convId, {
        messageType: 'reel',
        videoReferenceId: video.id,
        clientMessageId: `reel_${video.id}_${Date.now()}`,
      });
      setSentIds((prev) => ({ ...prev, [convId]: true }));
      const nextCount = await recordVideoShare(video.id);
      onShared?.(convId, nextCount ?? undefined);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Could not share Reel (sign in required)');
    }
  };

  const handleSendToUser = async (targetUser: ChatUserSummary) => {
    if (!video?.id) return;
    setErrorMsg('');
    try {
      const conv = await chatApi.openDirect(targetUser.id);
      if (conv?.id) {
        await chatApi.sendMessage(conv.id, {
          messageType: 'reel',
          videoReferenceId: video.id,
          clientMessageId: `reel_${video.id}_${Date.now()}`,
        });
        setSentIds((prev) => ({ ...prev, [targetUser.id]: true }));
        const nextCount = await recordVideoShare(video.id);
        onShared?.(conv.id, nextCount ?? undefined);
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Could not share Reel (sign in required)');
    }
  };

  return (
    <MobileModal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>Share Reel to Chat</Text>
            <TouchableOpacity onPress={onClose}>
              <X size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {video ? (
            <Text style={[styles.reelSub, { color: colors.textSecondary }]} numberOfLines={1}>
              @{video.user?.username || 'creator'} • {video.caption || 'Besides Reel'}
            </Text>
          ) : null}

          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

          <View style={[styles.searchBox, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
            <Search size={16} color={colors.textSecondary} style={{ marginRight: 8 }} />
            <TextInput
              style={[styles.searchInput, { color: colors.text }]}
              placeholder="Search @username or name..."
              placeholderTextColor={colors.textMuted}
              value={query}
              onChangeText={setQuery}
              autoCapitalize="none"
            />
          </View>

          {loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
          ) : (
            <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
              {conversations.length > 0 && !query.trim() && (
                <>
                  <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Recent Chats</Text>
                  {conversations.map((c) => {
                    const isSent = Boolean(sentIds[c.id]);
                    return (
                      <View key={c.id} style={styles.row}>
                        <Image
                          source={{
                            uri:
                              c.avatarUrl ||
                              'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
                          }}
                          style={styles.avatar}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                            {c.name}
                          </Text>
                          {c.otherUser?.username ? (
                            <Text style={[styles.handle, { color: colors.textSecondary }]}>
                              @{c.otherUser.username}
                            </Text>
                          ) : null}
                        </View>
                        <TouchableOpacity
                          onPress={() => !isSent && handleSendToConversation(c.id)}
                          style={[
                            styles.sendBtn,
                            { backgroundColor: isSent ? '#10B981' : colors.primary },
                          ]}
                        >
                          {isSent ? <Check size={14} color="#FFF" /> : <Send size={14} color="#FFF" />}
                          <Text style={styles.sendBtnText}>{isSent ? 'Sent' : 'Send'}</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </>
              )}

              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>People</Text>
              {users.map((u) => {
                const isSent = Boolean(sentIds[u.id]);
                return (
                  <View key={u.id} style={styles.row}>
                    <Image
                      source={{
                        uri:
                          u.avatarUrl ||
                          'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
                      }}
                      style={styles.avatar}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                        {u.fullName}
                      </Text>
                      <Text style={[styles.handle, { color: colors.textSecondary }]}>@{u.username}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => !isSent && handleSendToUser(u)}
                      style={[
                        styles.sendBtn,
                        { backgroundColor: isSent ? '#10B981' : colors.primary },
                      ]}
                    >
                      {isSent ? <Check size={14} color="#FFF" /> : <Send size={14} color="#FFF" />}
                      <Text style={styles.sendBtnText}>{isSent ? 'Sent' : 'Send'}</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </View>
    </MobileModal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 4, 11, 0.78)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    padding: 18,
    maxHeight: '78%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  reelSub: {
    fontSize: 12,
    marginBottom: 10,
  },
  errorText: {
    color: '#EF4444',
    fontSize: 12,
    marginBottom: 8,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
  },
  list: {
    maxHeight: 330,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginTop: 8,
    marginBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 10,
  },
  name: {
    fontSize: 14,
    fontWeight: '700',
  },
  handle: {
    fontSize: 12,
  },
  sendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  sendBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
