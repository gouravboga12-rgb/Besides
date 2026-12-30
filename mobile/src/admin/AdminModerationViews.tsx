import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Platform,
  Image,
} from 'react-native';
import {
  Video,
  MessageSquare,
  Hash,
  Trash2,
  Plus,
  Play,
  Search,
  TrendingUp,
  RefreshCw,
  X,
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
  const [searchQuery, setSearchQuery] = useState('');
  const [previewReply, setPreviewReply] = useState<any | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ type: 'reply' | 'comment'; id: string; label: string } | null>(null);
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

  const q = searchQuery.trim().toLowerCase();
  const filteredReplies = videoReplies.filter(
    (r) =>
      !q ||
      String(r.user?.username || '').toLowerCase().includes(q) ||
      String(r.comment?.video?.caption || '').toLowerCase().includes(q)
  );
  const filteredComments = textComments.filter(
    (c) =>
      !q ||
      String(c.user?.username || '').toLowerCase().includes(q) ||
      String(c.content || '').toLowerCase().includes(q) ||
      String(c.video?.caption || '').toLowerCase().includes(q)
  );
  const uniqueCreators = new Set([
    ...videoReplies.map((r) => r.user?.username).filter(Boolean),
    ...textComments.map((c) => c.user?.username).filter(Boolean),
  ]).size;

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Video Replies &amp; Comments</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Play up to 60-second video replies, review parent Reels, and moderate text comments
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

      <View style={adminStyles.statsGrid}>
        <View style={[adminStyles.statCard, { borderColor: 'rgba(224, 40, 125, 0.3)' }]}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Video Replies</Text>
            <Video size={16} color={darkPalette.primaryLight} />
          </View>
          <Text style={adminStyles.statValue}>{videoReplies.length}</Text>
          <Text style={adminStyles.statDelta}>Up to 60s video comments</Text>
        </View>

        <View style={[adminStyles.statCard, { borderColor: 'rgba(0, 210, 255, 0.3)' }]}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Text Comments</Text>
            <MessageSquare size={16} color={darkPalette.accentCyan} />
          </View>
          <Text style={adminStyles.statValue}>{textComments.length}</Text>
          <Text style={adminStyles.statDelta}>Live moderation queue</Text>
        </View>

        <View style={[adminStyles.statCard, { borderColor: 'rgba(168, 85, 247, 0.3)' }]}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Active Reply Creators</Text>
            <TrendingUp size={16} color="#C084FC" />
          </View>
          <Text style={adminStyles.statValue}>{uniqueCreators}</Text>
          <Text style={adminStyles.statDelta}>Contributing users</Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <Search size={16} color={darkPalette.textMuted} />
        <TextInput
          style={[adminStyles.textInputBox, { flex: 1 }]}
          placeholder="Search by @username, comment text, or parent Reel..."
          placeholderTextColor={darkPalette.textMuted}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      <View style={adminStyles.filterBar}>
        <TouchableOpacity
          onPress={() => setTab('replies')}
          style={[adminStyles.chipBtn, tab === 'replies' && adminStyles.chipBtnActive]}
        >
          <Text style={[adminStyles.chipText, tab === 'replies' && adminStyles.chipTextActive]}>
            Video Replies ({filteredReplies.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTab('comments')}
          style={[adminStyles.chipBtn, tab === 'comments' && adminStyles.chipBtnActive]}
        >
          <Text style={[adminStyles.chipText, tab === 'comments' && adminStyles.chipTextActive]}>
            Text Comments ({filteredComments.length})
          </Text>
        </TouchableOpacity>
      </View>

      <View style={adminStyles.panelCard}>
        {tab === 'replies' ? (
          filteredReplies.length === 0 ? (
            <View style={{ paddingVertical: 28, alignItems: 'center' }}>
              <Video size={28} color={darkPalette.textMuted} />
              <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700', marginTop: 10 }}>
                No video replies found
              </Text>
              <Text style={{ color: darkPalette.textMuted, fontSize: 12.5, marginTop: 4 }}>
                Video replies posted on Reels will appear here for review.
              </Text>
            </View>
          ) : (
            filteredReplies.map((r) => (
              <View key={r.id} style={adminStyles.rowItem}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 220 }}>
                  <TouchableOpacity
                    onPress={() => r.videoUrl && setPreviewReply(r)}
                    activeOpacity={0.85}
                    style={{
                      width: 48,
                      height: 64,
                      borderRadius: 10,
                      overflow: 'hidden',
                      backgroundColor: '#1E1B2E',
                      borderWidth: 1,
                      borderColor: 'rgba(224, 40, 125, 0.35)',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {r.thumbnailUrl ? (
                      <Image source={{ uri: r.thumbnailUrl }} style={{ width: '100%', height: '100%' }} />
                    ) : (
                      <Video size={18} color={darkPalette.primaryLight} />
                    )}
                  </TouchableOpacity>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Text style={adminStyles.itemTitle}>@{r.user?.username || 'user'}</Text>
                      <View style={{ backgroundColor: 'rgba(0, 210, 255, 0.14)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                        <Text style={{ color: '#38BDF8', fontSize: 10.5, fontWeight: '800' }}>
                          {Math.round(r.duration || r.durationSec || 10)}s
                        </Text>
                      </View>
                    </View>
                    <Text style={adminStyles.itemSub} numberOfLines={1}>
                      On @{r.comment?.video?.user?.username || 'creator'}'s Reel
                      {r.comment?.video?.caption ? `: "${r.comment.video.caption}"` : ''}
                      {r.createdAt ? ` • ${new Date(r.createdAt).toLocaleDateString()}` : ''}
                      {r._count?.likes !== undefined ? ` • ${r._count.likes} likes` : ''}
                    </Text>
                  </View>
                </View>

                <View style={adminStyles.actionRow}>
                  <TouchableOpacity
                    style={[adminStyles.smallBtn, { borderColor: 'rgba(0, 210, 255, 0.45)' }]}
                    onPress={() => r.videoUrl && setPreviewReply(r)}
                  >
                    <Play size={13} color={darkPalette.accentCyan} />
                    <Text style={adminStyles.smallBtnText}>Play</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.5)' }]}
                    onPress={() => setConfirmDelete({ type: 'reply', id: r.id, label: `video reply by @${r.user?.username || 'user'}` })}
                  >
                    <Trash2 size={13} color="#F87171" />
                    <Text style={adminStyles.smallBtnText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )
        ) : filteredComments.length === 0 ? (
          <View style={{ paddingVertical: 28, alignItems: 'center' }}>
            <MessageSquare size={28} color={darkPalette.textMuted} />
            <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700', marginTop: 10 }}>
              No text comments found
            </Text>
            <Text style={{ color: darkPalette.textMuted, fontSize: 12.5, marginTop: 4 }}>
              Text comments posted on Reels will appear here for moderation.
            </Text>
          </View>
        ) : (
          filteredComments.map((c) => (
            <View key={c.id} style={adminStyles.rowItem}>
              <View style={{ flex: 1, minWidth: 220 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <MessageSquare size={14} color={darkPalette.accentCyan} />
                  <Text style={adminStyles.itemTitle}>@{c.user?.username || 'user'}</Text>
                </View>
                <Text style={{ color: '#E2E8F0', fontSize: 13, marginTop: 3 }}>{c.content}</Text>
                <Text style={adminStyles.itemSub}>
                  {c.video?.caption ? `Reel: ${c.video.caption}` : 'Comment on Reel'}
                  {c.createdAt ? ` • ${new Date(c.createdAt).toLocaleDateString()}` : ''}
                  {c.likeCount !== undefined ? ` • ${c.likeCount} likes` : ''}
                </Text>
              </View>
              <TouchableOpacity
                style={[adminStyles.smallBtn, { borderColor: 'rgba(239,68,68,0.5)' }]}
                onPress={() => setConfirmDelete({ type: 'comment', id: c.id, label: `comment by @${c.user?.username || 'user'}` })}
              >
                <Trash2 size={13} color="#F87171" />
                <Text style={adminStyles.smallBtnText}>Delete</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>

      {confirmDelete && (
        <View style={adminStyles.modalOverlay}>
          <View style={[adminStyles.modalBox, { maxWidth: 400 }]}>
            <Text style={adminStyles.panelTitle}>Confirm Deletion</Text>
            <Text style={[adminStyles.itemSub, { marginTop: 8, marginBottom: 18 }]}>
              Permanently delete this {confirmDelete.label}? This action cannot be undone.
            </Text>
            <View style={[adminStyles.actionRow, { justifyContent: 'flex-end' }]}>
              <TouchableOpacity style={adminStyles.smallBtn} onPress={() => setConfirmDelete(null)}>
                <Text style={adminStyles.smallBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[adminStyles.primarySmallBtn, { backgroundColor: darkPalette.danger }]}
                onPress={async () => {
                  const target = confirmDelete;
                  setConfirmDelete(null);
                  if (target.type === 'reply') await handleDeleteReply(target.id);
                  else await handleDeleteComment(target.id);
                }}
              >
                <Trash2 size={13} color="#FFFFFF" />
                <Text style={adminStyles.smallBtnText}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {previewReply && previewReply.videoUrl && (
        <View style={adminStyles.modalOverlay}>
          <View style={adminStyles.modalBox}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={adminStyles.panelTitle}>
                  Video Reply by @{previewReply.user?.username || 'user'}
                </Text>
                <Text style={adminStyles.itemSub} numberOfLines={1}>
                  On Reel: "{previewReply.comment?.video?.caption || 'Untitled'}"
                </Text>
              </View>
              <TouchableOpacity onPress={() => setPreviewReply(null)}>
                <X size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <View style={{ width: '100%', height: 340, borderRadius: 14, overflow: 'hidden', backgroundColor: '#000000' }}>
              {/* @ts-ignore */}
              <video
                src={previewReply.videoUrl}
                poster={previewReply.thumbnailUrl || undefined}
                controls
                autoPlay
                playsInline
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            </View>
          </View>
        </View>
      )}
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

  const totalTrendingViews = trendingVideos.reduce((acc, v) => acc + (v.viewCount || 0), 0);

  return (
    <View>
      <View style={adminStyles.sectionHeader}>
        <View>
          <Text style={adminStyles.sectionTitle}>Explore, Trending &amp; Hashtags</Text>
          <Text style={adminStyles.sectionSubtitle}>
            Monitor trending Reels, popular hashtags &amp; manage blocked keywords
          </Text>
        </View>
        <TouchableOpacity style={adminStyles.smallBtn} onPress={loadData}>
          <RefreshCw size={13} color="#FFFFFF" />
          <Text style={adminStyles.smallBtnText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      <View style={adminStyles.statsGrid}>
        <View style={[adminStyles.statCard, { borderColor: 'rgba(0, 210, 255, 0.3)' }]}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Active Hashtags</Text>
            <Hash size={16} color={darkPalette.accentCyan} />
          </View>
          <Text style={adminStyles.statValue}>{hashtags.length}</Text>
          <Text style={adminStyles.statDelta}>Indexed in PostgreSQL</Text>
        </View>

        <View style={[adminStyles.statCard, { borderColor: 'rgba(224, 40, 125, 0.3)' }]}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Trending Reels</Text>
            <TrendingUp size={16} color={darkPalette.primaryLight} />
          </View>
          <Text style={adminStyles.statValue}>{trendingVideos.length}</Text>
          <Text style={adminStyles.statDelta}>{totalTrendingViews.toLocaleString()} combined views</Text>
        </View>

        <View style={[adminStyles.statCard, { borderColor: 'rgba(239, 68, 68, 0.3)' }]}>
          <View style={adminStyles.statTopRow}>
            <Text style={adminStyles.statLabel}>Blocked Keywords</Text>
            <View style={{ backgroundColor: 'rgba(239, 68, 68, 0.16)', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 }}>
              <Text style={{ color: '#F87171', fontSize: 10, fontWeight: '900' }}>FILTER</Text>
            </View>
          </View>
          <Text style={adminStyles.statValue}>{bannedKeywords.length}</Text>
          <Text style={adminStyles.statDelta}>Auto-hidden from Explore</Text>
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={adminStyles.panelTitle}>Blocked Hashtags &amp; Moderation Keywords</Text>
          <View style={{ backgroundColor: 'rgba(239, 68, 68, 0.14)', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8 }}>
            <Text style={{ color: '#FCA5A5', fontSize: 10.5, fontWeight: '800' }}>SAFETY FILTER</Text>
          </View>
        </View>
        <Text style={adminStyles.panelSubtitle}>Blocked terms are excluded from Explore suggestions and Trending tags</Text>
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
              style={[
                adminStyles.chipBtn,
                {
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  borderColor: 'rgba(239,68,68,0.5)',
                  backgroundColor: 'rgba(239,68,68,0.1)',
                },
              ]}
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
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <Text style={adminStyles.panelTitle}>Top Hashtags ({hashtags.length})</Text>
          <View style={{ backgroundColor: 'rgba(0, 210, 255, 0.14)', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8 }}>
            <Text style={{ color: '#38BDF8', fontSize: 10.5, fontWeight: '800' }}>TRENDING TAGS</Text>
          </View>
        </View>
        <View style={[adminStyles.actionRow, { marginTop: 10, gap: 10 }]}>
          {hashtags.length === 0 ? (
            <Text style={adminStyles.itemSub}>No hashtags recorded yet.</Text>
          ) : (
            hashtags.map((h) => (
              <View
                key={h.id}
                style={[
                  adminStyles.chipBtn,
                  {
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderColor: 'rgba(0, 210, 255, 0.28)',
                    backgroundColor: 'rgba(0, 210, 255, 0.08)',
                  },
                ]}
              >
                <Hash size={13} color={darkPalette.accentCyan} />
                <Text style={[adminStyles.chipText, { color: '#FFFFFF', fontWeight: '700' }]}>
                  {h.name}
                </Text>
                <View style={{ backgroundColor: 'rgba(255,255,255,0.12)', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 }}>
                  <Text style={{ color: darkPalette.accentCyan, fontSize: 11, fontWeight: '800' }}>
                    {h._count?.videos ?? 0}
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>
      </View>

      <View style={adminStyles.panelCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <Text style={adminStyles.panelTitle}>Trending Reels Leaderboard</Text>
          <View style={{ backgroundColor: 'rgba(224, 40, 125, 0.16)', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8 }}>
            <Text style={{ color: '#F472B6', fontSize: 10.5, fontWeight: '800' }}>TOP REACH</Text>
          </View>
        </View>
        <Text style={adminStyles.panelSubtitle}>Ranked by live views, likes, and video reply engagement</Text>
        {trendingVideos.length === 0 ? (
          <Text style={[adminStyles.itemSub, { paddingVertical: 14 }]}>No trending Reels yet.</Text>
        ) : (
          trendingVideos.map((v, idx) => {
            const rankColor = idx === 0 ? '#FBBF24' : idx === 1 ? '#38BDF8' : idx === 2 ? '#F472B6' : '#94A3B8';
            return (
              <View key={v.id} style={adminStyles.rowItem}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 220 }}>
                  <View
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 10,
                      backgroundColor: 'rgba(255,255,255,0.06)',
                      borderWidth: 1,
                      borderColor: rankColor,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ color: rankColor, fontSize: 12, fontWeight: '900' }}>#{idx + 1}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={adminStyles.itemTitle} numberOfLines={1}>
                      {v.caption || 'Untitled Reel'}
                    </Text>
                    <Text style={adminStyles.itemSub}>@{v.user?.username || 'creator'}</Text>
                  </View>
                </View>
                <View style={adminStyles.actionRow}>
                  <View style={{ backgroundColor: 'rgba(0,210,255,0.12)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
                    <Text style={{ color: '#38BDF8', fontSize: 11.5, fontWeight: '700' }}>{v.viewCount} views</Text>
                  </View>
                  <View style={{ backgroundColor: 'rgba(224,40,125,0.14)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
                    <Text style={{ color: '#F472B6', fontSize: 11.5, fontWeight: '700' }}>{v.likeCount} likes</Text>
                  </View>
                  <View style={{ backgroundColor: 'rgba(168,85,247,0.14)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
                    <Text style={{ color: '#C084FC', fontSize: 11.5, fontWeight: '700' }}>{v.commentCount} replies</Text>
                  </View>
                </View>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
};
