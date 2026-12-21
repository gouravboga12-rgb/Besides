import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Platform,
} from 'react-native';
import {
  Video,
  MessageSquare,
  Hash,
  Trash2,
  Plus,
  Play,
  TrendingUp,
  RefreshCw,
} from 'lucide-react-native';
import { darkPalette } from '../theme/colors';
import { adminStyles } from './adminStyles';
import { adminApi } from '../services/api';

// ============================================================================
// 3.4 VIDEO REPLIES & COMMENTS MANAGEMENT
// ============================================================================
export const RepliesCommentsView: React.FC = () => {
  const [tab, setTab] = useState<'replies' | 'comments'>('replies');
  const [videoReplies, setVideoReplies] = useState<any[]>([]);
  const [textComments, setTextComments] = useState<any[]>([]);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const res = await adminApi.getReplies();
      if (Array.isArray(res?.videoReplies)) setVideoReplies(res.videoReplies);
      if (Array.isArray(res?.textComments)) setTextComments(res.textComments);
    } catch {}
  };

  useEffect(() => {
    loadData();
  }, []);

  const flash = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 2000);
  };

  const handleDeleteReply = async (id: string) => {
    try {
      await adminApi.deleteAdminReply(id);
      setVideoReplies((prev) => prev.filter((r) => r.id !== id));
      flash('Video reply deleted');
    } catch {}
  };

  const handleDeleteComment = async (id: string) => {
    try {
      await adminApi.deleteAdminComment(id);
      setTextComments((prev) => prev.filter((c) => c.id !== id));
      flash('Comment deleted');
    } catch {}
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Video Replies & Comments</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Play 10-second video replies, review parent Reels, and moderate text comments
          </Text>
        </View>
        <View style={adminStyles.actionRow}>
          {statusMsg && (
            <View style={adminStyles.primarySmallBtn}>
              <Text style={adminStyles.smallBtnText}>{statusMsg}</Text>
            </View>
          )}
          <TouchableOpacity style={adminStyles.smallBtn} onPress={loadData}>
            <RefreshCw size={13} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Refresh</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={adminStyles.filterBar}>
        <TouchableOpacity
          onPress={() => setTab('replies')}
          style={[adminStyles.chipBtn, tab === 'replies' && adminStyles.chipBtnActive]}
        >
          <Text style={[adminStyles.chipText, tab === 'replies' && adminStyles.chipTextActive]}>
            Video Replies ({videoReplies.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTab('comments')}
          style={[adminStyles.chipBtn, tab === 'comments' && adminStyles.chipBtnActive]}
        >
          <Text style={[adminStyles.chipText, tab === 'comments' && adminStyles.chipTextActive]}>
            Text Comments ({textComments.length})
          </Text>
        </TouchableOpacity>
      </View>

      <View style={adminStyles.panelCard}>
        {tab === 'replies' ? (
          videoReplies.length === 0 ? (
            <Text style={{ color: darkPalette.textMuted, paddingVertical: 16 }}>No video replies found.</Text>
          ) : (
            videoReplies.map((r) => (
              <View key={r.id} style={adminStyles.rowItem}>
                <View style={{ flex: 1, minWidth: 220 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Video size={14} color={darkPalette.primaryLight} />
                    <Text style={adminStyles.itemTitle}>
                      @{r.user?.username || 'user'} • {r.durationSec || 10}s
                    </Text>
                  </View>
                  <Text style={adminStyles.itemSub}>
                    On Reel: "{r.comment?.video?.caption || 'Untitled'}" (@{r.comment?.video?.user?.username || 'creator'})
                  </Text>
                  {Platform.OS === 'web' && playingId === r.id && r.videoUrl ? (
                    <View style={{ marginTop: 8, maxWidth: 260, borderRadius: 10, overflow: 'hidden' }}>
                      {/* @ts-ignore */}
                      <video src={r.videoUrl} controls autoPlay style={{ width: '100%', maxHeight: 220 }} />
                    </View>
                  ) : null}
                </View>

                <View style={adminStyles.actionRow}>
                  <TouchableOpacity
                    style={adminStyles.smallBtn}
                    onPress={() => setPlayingId(playingId === r.id ? null : r.id)}
                  >
                    <Play size={13} color="#FFFFFF" />
                    <Text style={adminStyles.smallBtnText}>{playingId === r.id ? 'Hide' : 'Play'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.5)' }]}
                    onPress={() => handleDeleteReply(r.id)}
                  >
                    <Trash2 size={13} color="#F87171" />
                    <Text style={adminStyles.smallBtnText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )
        ) : textComments.length === 0 ? (
          <Text style={{ color: darkPalette.textMuted, paddingVertical: 16 }}>No text comments found.</Text>
        ) : (
          textComments.map((c) => (
            <View key={c.id} style={adminStyles.rowItem}>
              <View style={{ flex: 1, minWidth: 220 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <MessageSquare size={14} color={darkPalette.accentCyan} />
                  <Text style={adminStyles.itemTitle}>@{c.user?.username || 'user'}</Text>
                </View>
                <Text style={{ color: '#E2E8F0', fontSize: 13, marginTop: 3 }}>{c.content}</Text>
                <Text style={adminStyles.itemSub}>Reel: {c.video?.caption || c.videoId}</Text>
              </View>
              <TouchableOpacity
                style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.5)' }]}
                onPress={() => handleDeleteComment(c.id)}
              >
                <Trash2 size={13} color="#F87171" />
                <Text style={adminStyles.smallBtnText}>Delete</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>
    </View>
  );
};

// ============================================================================
// 3.10 EXPLORE, TRENDING & HASHTAGS MANAGEMENT
// ============================================================================
export const ExploreHashtagsView: React.FC = () => {
  const [hashtags, setHashtags] = useState<any[]>([]);
  const [trendingVideos, setTrendingVideos] = useState<any[]>([]);
  const [bannedKeywords, setBannedKeywords] = useState<any[]>([]);
  const [newKeyword, setNewKeyword] = useState('');

  const loadData = async () => {
    try {
      const res = await adminApi.getExploreHashtags();
      if (Array.isArray(res?.hashtags)) setHashtags(res.hashtags);
      if (Array.isArray(res?.trendingVideos)) setTrendingVideos(res.trendingVideos);
      if (Array.isArray(res?.bannedKeywords)) setBannedKeywords(res.bannedKeywords);
    } catch {}
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleAddKeyword = async () => {
    if (!newKeyword.trim()) return;
    try {
      await adminApi.addBannedKeyword(newKeyword.trim(), 'high');
      setNewKeyword('');
      await loadData();
    } catch {}
  };

  const handleDeleteKeyword = async (id: string) => {
    try {
      await adminApi.deleteBannedKeyword(id);
      setBannedKeywords((prev) => prev.filter((k) => k.id !== id));
    } catch {}
  };

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Explore, Trending & Hashtags</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Monitor trending Reels, popular hashtags & manage blocked keywords
          </Text>
        </View>
        <TouchableOpacity style={adminStyles.smallBtn} onPress={loadData}>
          <RefreshCw size={13} color="#FFFFFF" />
          <Text style={adminStyles.smallBtnText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Blocked Hashtags & Moderation Keywords</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, marginBottom: 12 }}>
          <TextInput
            style={[adminStyles.textInputBox, { flex: 1 }]}
            placeholder="Block keyword or #hashtag..."
            placeholderTextColor={darkPalette.textMuted}
            value={newKeyword}
            onChangeText={setNewKeyword}
          />
          <TouchableOpacity style={adminStyles.primarySmallBtn} onPress={handleAddKeyword}>
            <Plus size={14} color="#FFFFFF" />
            <Text style={adminStyles.smallBtnText}>Block</Text>
          </TouchableOpacity>
        </View>
        <View style={adminStyles.actionRow}>
          {bannedKeywords.map((kw) => (
            <TouchableOpacity
              key={kw.id}
              onPress={() => handleDeleteKeyword(kw.id)}
              style={[adminStyles.chipBtn, { borderColor: 'rgba(239,68,68,0.5)' }]}
            >
              <Text style={[adminStyles.chipText, { color: '#FCA5A5' }]}>#{kw.keyword} ✕</Text>
            </TouchableOpacity>
          ))}
          {bannedKeywords.length === 0 && (
            <Text style={adminStyles.itemSub}>No blocked keywords yet.</Text>
          )}
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Top Hashtags ({hashtags.length})</Text>
        <View style={[adminStyles.actionRow, { marginTop: 10 }]}>
          {hashtags.map((h) => (
            <View key={h.id} style={adminStyles.chipBtn}>
              <Hash size={12} color={darkPalette.accentCyan} />
              <Text style={adminStyles.chipText}>
                {h.name} ({h._count?.videos ?? 0})
              </Text>
            </View>
          ))}
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <Text style={adminStyles.panelTitle}>Trending Reels</Text>
        {trendingVideos.map((v) => (
          <View key={v.id} style={adminStyles.rowItem}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <TrendingUp size={15} color={darkPalette.primaryLight} />
              <View style={{ flex: 1 }}>
                <Text style={adminStyles.itemTitle}>{v.caption || 'Untitled Reel'}</Text>
                <Text style={adminStyles.itemSub}>
                  @{v.user?.username || 'creator'} • {v.viewCount} views • {v.likeCount} likes • {v.commentCount} replies
                </Text>
              </View>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
};
