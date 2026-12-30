import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  Dimensions,
  FlatList,
  Platform,
  PanResponder,
  RefreshControl,
  Animated,
  TextInput,
  Switch,
} from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import { LinearGradient } from 'expo-linear-gradient';
import { DoubleTapHeartBurst, DoubleTapHeartBurstItem } from '../components/DoubleTapHeartBurst';
import { GradientPlayIcon } from '../components/GradientPlayIcon';
import { VideoSkeletonLoader } from '../components/VideoSkeletonLoader';
import { VideoRepliesStackIcon } from '../components/VideoRepliesStackIcon';
import {
  Heart,
  LayoutGrid,
  Send,
  Video as VideoIcon,
  Volume2,
  VolumeX,
  Music,
  Check,
  Search,
  Bell,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Play,
  Pause,
  Undo2,
  MapPin,
  Bookmark,
  Trash2,
  MoreVertical,
  Edit3,
  Flag,
  Ban,
  EyeOff,
  Eye,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { CommentsModal } from './CommentsModal';
import { VideoCommentsModal } from './VideoCommentsModal';
import { NewReplyModal } from './NewReplyModal';
import { ShareReelModal } from '../components/ShareReelModal';
import { ScrollView } from 'react-native';
import api, {
  blockUser,
  cancelFollowRequestApi,
  deleteMyVideo,
  deleteVideoReply,
  fetchLiveFeed,
  fetchVideoById,
  fetchVideoReplies,
  followUser,
  getSyncSocket,
  reportVideo,
  resolveMusicStreamUrl,
  toggleLikeVideo,
  toggleLikeVideoReply,
  toggleSaveVideo,
  trackInteractionEvent,
  trackVideoView,
  unfollowUser,
  updateReelMetadata,
  updateVideoReply,
} from '../services/api';

const TOPIC_CATEGORIES = ['All', 'Travel', 'Tech', 'Food', 'Music', 'Fitness', 'Fashion', 'Comedy'];

const { height: WINDOW_HEIGHT, width: WINDOW_WIDTH } = Dimensions.get('window');
const CARD_WIDTH = 248;
const CARD_SPACING = 14;
const ITEM_WIDTH = CARD_WIDTH + CARD_SPACING;
const CARD_HEIGHT = 442;

const MiniThreeDotsLoader: React.FC = () => {
  const dot1 = useRef(new Animated.Value(0.35)).current;
  const dot2 = useRef(new Animated.Value(0.35)).current;
  const dot3 = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const pulse = (val: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, { toValue: 1, duration: 260, useNativeDriver: false }),
          Animated.timing(val, { toValue: 0.3, duration: 260, useNativeDriver: false }),
          Animated.delay(Math.max(0, 380 - delay)),
        ])
      );
    const a1 = pulse(dot1, 0);
    const a2 = pulse(dot2, 130);
    const a3 = pulse(dot3, 260);
    a1.start();
    a2.start();
    a3.start();
    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [dot1, dot2, dot3]);

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
      <Animated.View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF', opacity: dot1 }} />
      <Animated.View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF', opacity: dot2 }} />
      <Animated.View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF', opacity: dot3 }} />
    </View>
  );
};

interface HomeScreenProps {
  focusedVideoId?: string | null;
  focusedReplyId?: string | null;
  onClearFocus?: () => void;
  isVisible?: boolean;
  refreshKey?: number;
  onOpenSearch?: () => void;
  onOpenNotifications?: () => void;
  onOpenChat?: () => void;
  onOpenProfile?: (userId: string) => void;
  onOpenLocationPicker?: () => void;
  onFollowChanged?: () => void;
  onUseSound?: (track: any | null) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  focusedVideoId,
  focusedReplyId,
  onClearFocus,
  isVisible = true,
  refreshKey = 0,
  onOpenSearch,
  onOpenNotifications,
  onOpenChat,
  onOpenProfile,
  onOpenLocationPicker,
  onFollowChanged,
  onUseSound,
}) => {
  const { colors, isDark } = useTheme();
  const { user: authUser, token: authToken } = useAuth();

  // Top header tab: 'following' | 'for_you'
  const [activeTab, setActiveTab] = useState<'following' | 'for_you'>('for_you');
  const [selectedTopic, setSelectedTopic] = useState<string>('All');
  const [followToast, setFollowToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const toastTimerRef = useRef<any>(null);
  const prevFilterRef = useRef({ activeTab, selectedTopic });

  const showToastNotice = (text: string, isError = false) => {
    setFollowToast({ text, isError });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setFollowToast(null), 2600);
  };

  // Dedicated real Reels feed (zero dummy images/reels)
  const [videos, setVideos] = useState<any[]>([]);
  const [loadingFeed, setLoadingFeed] = useState<boolean>(true);
  const [refreshingFeed, setRefreshingFeed] = useState<boolean>(false);
  const [hasUnreadNotif, setHasUnreadNotif] = useState<boolean>(false);
  const [hasNewFeedBanner, setHasNewFeedBanner] = useState<boolean>(false);
  const [popupNotif, setPopupNotif] = useState<{ title: string; body: string } | null>(null);
  const popupNotifTimerRef = useRef<any>(null);

  const mapLiveVideos = (live: any[]) =>
    live
      .filter((v: any) => Boolean(v.videoUrl))
      .map((v: any, idx: number) => ({
        id: v.id,
        user: {
          id: v.user?.id || 'official',
          username: v.user?.username || 'besides',
          fullName: v.user?.fullName || 'Besides Official',
          avatarUrl: v.user?.profile?.avatarUrl || null,
        },
        videoUrl: v.videoUrl,
        thumbnailUrl: v.thumbnailUrl || null,
        mediaType: v.mediaType || 'video',
        title: v.title || null,
        caption: v.caption || '',
        category: v.category || 'General',
        audience: v.audience || 'public',
        music: v.music || { title: 'Original Audio', artist: v.user?.username || 'besides' },
        viewCount: v.viewCount || 0,
        likeCount: v.likeCount || 0,
        commentCount: v.commentCount || 0,
        shareCount: v.shareCount || 0,
        countLabel: `${idx + 1}/${Math.max(1, live.length)}`,
        locationName: v.locationName || null,
        hashtags: Array.isArray(v.hashtags) ? v.hashtags : [],
        taggedUsers: Array.isArray(v.taggedUsers) ? v.taggedUsers : [],
        commentsEnabled: v.commentsEnabled !== false,
        sharingEnabled: v.sharingEnabled !== false,
        isLiked: Boolean(v.isLiked),
        isSaved: Boolean(v.isSaved),
        isFollowing: Boolean(v.isFollowing),
        relationshipStatus: v.relationshipStatus || (v.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING'),
        requestId: v.requestId ?? null,
        isDemo: false,
      }));

  const sessionShownIdsRef = useRef<Set<string>>(new Set());

  const handleRefreshFeed = async () => {
    if (refreshingFeed) return;
    setRefreshingFeed(true);
    try {
      const currentId = videos[currentIndex]?.id;
      if (currentId && !String(currentId).startsWith('deck-')) {
        sessionShownIdsRef.current.add(currentId);
      }
      // If the user has already cycled through the whole catalog, reset history except currentId
      if (videos.length > 1 && sessionShownIdsRef.current.size >= videos.length) {
        sessionShownIdsRef.current.clear();
        if (currentId) sessionShownIdsRef.current.add(currentId);
      }
      const demoteList = Array.from(sessionShownIdsRef.current);
      const live = await fetchLiveFeed(activeTab, selectedTopic, true, demoteList);
      if (Array.isArray(live)) {
        let mapped = mapLiveVideos(live);
        if (mapped.length > 1 && currentId && mapped[0]?.id === currentId) {
          mapped = [...mapped.slice(1), mapped[0]];
        }
        setVideos(mapped);
        setCurrentIndex(0);
        setTimeout(() => {
          flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
        }, 20);
      }
    } catch {
      // ignore transient refresh failure
    } finally {
      setRefreshingFeed(false);
    }
  };

  const prevFocusRef = useRef<{ videoId?: string | null; replyId?: string | null }>({
    videoId: null,
    replyId: null,
  });

  useEffect(() => {
    if (focusedVideoId) {
      if (!focusedReplyId) {
        setIsDeckMode(false);
      }
      setIsPaused(false);
      if (activeTab !== 'for_you') setActiveTab('for_you');
      if (selectedTopic !== 'All') setSelectedTopic('All');
    }
  }, [focusedVideoId, focusedReplyId]);

  useEffect(() => {
    // Skip redundant feed reload when onClearFocus resets focusedVideoId back to null
    const justClearedFocus =
      !focusedVideoId &&
      prevFocusRef.current.videoId !== null &&
      prevFilterRef.current.activeTab === activeTab &&
      prevFilterRef.current.selectedTopic === selectedTopic;
    prevFocusRef.current = { videoId: focusedVideoId, replyId: focusedReplyId };
    if (justClearedFocus) {
      return;
    }

    const syncHomeFeed = async () => {
      try {
        const live = await fetchLiveFeed(activeTab, selectedTopic, selectedTopic !== 'All');
        if (Array.isArray(live)) {
          let mapped = mapLiveVideos(live);
          let matchIdx = focusedVideoId ? mapped.findIndex((m) => m.id === focusedVideoId) : -1;

          if (focusedVideoId && matchIdx < 0) {
            try {
              const singleVideo = await fetchVideoById(focusedVideoId);
              if (singleVideo?.videoUrl) {
                const [mappedSingle] = mapLiveVideos([singleVideo]);
                if (mappedSingle) {
                  mapped = [mappedSingle, ...mapped.filter((m) => m.id !== mappedSingle.id)];
                  matchIdx = 0;
                }
              }
            } catch {
              // ignore unavailable single video
            }
          }

          setVideos(mapped);
          if (focusedVideoId) {
            if (matchIdx >= 0) {
              setCurrentIndex(matchIdx);
              setTimeout(() => {
                flatListRef.current?.scrollToIndex({ index: matchIdx, animated: false });
                if (focusedReplyId) {
                  fetchVideoReplies(focusedVideoId)
                    .then((replyList) => {
                      const arr = Array.isArray(replyList) ? replyList : [];
                      setRepliesByVideoId((prev) => ({ ...prev, [focusedVideoId]: arr }));
                      const rIdx = arr.findIndex((r: any) => r.id === focusedReplyId);
                      const targetReplyIdx = rIdx >= 0 ? rIdx : 0;
                      setDeckSource('comments');
                      setDeckActiveIndex(targetReplyIdx);
                      deckActiveIndexRef.current = targetReplyIdx;
                      deckPanX.setValue(0);
                      setIsDeckPaused(false);
                      setIsPaused(true);
                      setIsDeckMode(true);
                    })
                    .catch(() => {})
                    .finally(() => {
                      onClearFocus?.();
                    });
                } else {
                  onClearFocus?.();
                }
              }, 80);
            } else {
              onClearFocus?.();
            }
          }
        }

        const filterChanged =
          prevFilterRef.current.activeTab !== activeTab ||
          prevFilterRef.current.selectedTopic !== selectedTopic;
        if (filterChanged) {
          prevFilterRef.current = { activeTab, selectedTopic };
          setCurrentIndex(0);
          setTimeout(() => {
            flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
          }, 20);
        }
      } catch {
        // Keep currently loaded real reels on transient network error
      } finally {
        setLoadingFeed(false);
      }
    };

    if (isVisible) {
      void syncHomeFeed();
      if (authToken) {
        api
          .get('/notifications')
          .then((res) => {
            const list = res.data?.notifications;
            if (Array.isArray(list) && list.some((n: any) => !n.isRead)) {
              setHasUnreadNotif(true);
            }
          })
          .catch(() => {});
      }
    }
    const onNewNotif = (notif: any) => {
      setHasUnreadNotif(true);
      setPopupNotif({
        title: notif?.title || 'Notification',
        body: notif?.body || 'You have a new update.',
      });
      if (popupNotifTimerRef.current) clearTimeout(popupNotifTimerRef.current);
      popupNotifTimerRef.current = setTimeout(() => setPopupNotif(null), 5000);
    };
    const onFeedNew = (payload: any) => {
      if (payload?.userId && payload.userId === authUser?.id) {
        void syncHomeFeed();
      } else {
        setHasNewFeedBanner(true);
      }
    };
    const onShareUpdated = (payload: any) => {
      if (!payload?.videoId || typeof payload.shareCount !== 'number') return;
      setVideos((prev) =>
        prev.map((v) => (v.id === payload.videoId ? { ...v, shareCount: payload.shareCount } : v))
      );
    };
    let socket: any;
    try {
      socket = getSyncSocket();
      socket.on('admin:content_updated', syncHomeFeed);
      socket.on('follow:new', syncHomeFeed);
      socket.on('follow:removed', syncHomeFeed);
      socket.on('follow_request:accepted', syncHomeFeed);
      socket.on('notification:new', onNewNotif);
      socket.on('feed:new', onFeedNew);
      socket.on('video:share_updated', onShareUpdated);
    } catch {}
    const onFocus = () => {
      if (isVisible) void syncHomeFeed();
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('focus', onFocus);

    return () => {
      if (socket) {
        socket.off('admin:content_updated', syncHomeFeed);
        socket.off('follow:new', syncHomeFeed);
        socket.off('follow:removed', syncHomeFeed);
        socket.off('follow_request:accepted', syncHomeFeed);
        socket.off('notification:new', onNewNotif);
        socket.off('feed:new', onFeedNew);
        socket.off('video:share_updated', onShareUpdated);
      }
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.removeEventListener('focus', onFocus);
    };
  }, [activeTab, selectedTopic, authUser?.id, authToken, isVisible, refreshKey, focusedVideoId, focusedReplyId]);

  // Current active index in full-screen vertical feed
  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    const curId = videos[currentIndex]?.id;
    if (curId && !String(curId).startsWith('deck-')) {
      sessionShownIdsRef.current.add(curId);
    }
  }, [currentIndex, videos]);

  // Deck Mode toggle (triggered by clicking preview card or grid icon)
  const [isDeckMode, setIsDeckMode] = useState(false);

  // Deck Mode origin: 'reel' (from preview card) or 'comments' (from VideoCommentsModal)
  const [deckSource, setDeckSource] = useState<'reel' | 'comments'>('reel');

  // Video Comments Modal (Grid of 15 replies)
  const [isVideoCommentsOpen, setIsVideoCommentsOpen] = useState(false);

  // New Reply Modal (15s video recorder/uploader)
  const [selectedVideoForReply, setSelectedVideoForReply] = useState<any | null>(null);
  const [repliesByVideoId, setRepliesByVideoId] = useState<Record<string, any[]>>({});
  const [loadingRepliesById, setLoadingRepliesById] = useState<Record<string, boolean>>({});
  const currentVideoReplies = repliesByVideoId[videos[currentIndex]?.id] || [];
  const currentReelId = videos[currentIndex]?.id || null;

  // Active index when browsing in 3D Card Deck mode
  const [deckActiveIndex, setDeckActiveIndex] = useState(0);

  // Mini Preview Deck scrub index (0 = first video comment 1/N)
  const [miniDeckIndex, setMiniDeckIndex] = useState(0);
  const miniDeckIndexRef = useRef(0);
  miniDeckIndexRef.current = miniDeckIndex;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const lastScrubX = useRef(0);

  const handleOpenDeckFromMini = () => {
    if (isDeckMode) {
      // In deck mode, clicking small card switches the active 3D card directly to it
      setDeckActiveIndex(miniDeckIndexRef.current);
      deckActiveIndexRef.current = miniDeckIndexRef.current;
      deckPanX.setValue(0);
      return;
    }
    setDeckSource('reel');
    setDeckActiveIndex(miniDeckIndexRef.current);
    deckActiveIndexRef.current = miniDeckIndexRef.current;
    deckPanX.setValue(0);
    setIsDeckPaused(false);
    setIsPaused(true);
    setIsDeckMode(true);
  };

  // Handle click on mini deck to shuffle cards (right side advances, left side goes back)
  const handleMiniDeckClick = (clientX: number, targetElem: any) => {
    if (!targetElem) {
      setMiniDeckIndex((prev) => Math.min(videos.length - 1, prev + 1));
      return;
    }
    const rect = targetElem.getBoundingClientRect ? targetElem.getBoundingClientRect() : null;
    if (rect && rect.width > 0) {
      const relativeX = clientX - rect.left;
      // If clicked on the right half -> advance to next card
      if (relativeX >= rect.width / 2) {
        setMiniDeckIndex((prev) => Math.min(videos.length - 1, prev + 1));
      } else {
        // If clicked on the left half -> go back to previous card
        setMiniDeckIndex((prev) => Math.max(0, prev - 1));
      }
    } else {
      setMiniDeckIndex((prev) => Math.min(videos.length - 1, prev + 1));
    }
  };

  const miniCardPanX = useRef(new Animated.Value(0)).current;
  const miniDragStartXRef = useRef<number | null>(null);
  const miniDidDragRef = useRef(false);
  const miniReplyLenRef = useRef(0);
  miniReplyLenRef.current = currentVideoReplies.length;

  const stepMiniDeck = (dir: 1 | -1) => {
    const len = miniReplyLenRef.current;
    if (len <= 1) {
      miniCardPanX.setValue(0);
      return;
    }
    miniCardPanX.stopAnimation();
    Animated.timing(miniCardPanX, {
      toValue: dir * -36,
      duration: 95,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (!finished) {
        miniCardPanX.setValue(0);
        return;
      }
      setMiniDeckIndex((prev) => (prev + dir + len) % len);
      miniCardPanX.setValue(dir * 28);
      Animated.spring(miniCardPanX, {
        toValue: 0,
        friction: 7,
        tension: 80,
        useNativeDriver: false,
      }).start();
    });
  };

  const stepMiniDeckRef = useRef(stepMiniDeck);
  stepMiniDeckRef.current = stepMiniDeck;

  const miniPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (_, gestureState) =>
        Math.abs(gestureState.dx) > 5 && Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
      onMoveShouldSetPanResponder: (_, gestureState) =>
        Math.abs(gestureState.dx) > 5 && Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        lastScrubX.current = 0;
        miniDidDragRef.current = false;
      },
      onPanResponderMove: (_, gestureState) => {
        if (Math.abs(gestureState.dx) > 8) miniDidDragRef.current = true;
        miniCardPanX.setValue(Math.max(-42, Math.min(42, gestureState.dx * 0.7)));
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx < -14) {
          stepMiniDeckRef.current(1);
        } else if (gestureState.dx > 14) {
          stepMiniDeckRef.current(-1);
        } else {
          Animated.spring(miniCardPanX, {
            toValue: 0,
            friction: 7,
            tension: 65,
            useNativeDriver: false,
          }).start();
        }
        setTimeout(() => {
          miniDidDragRef.current = false;
        }, 60);
      },
      onPanResponderTerminate: () => {
        miniDidDragRef.current = false;
        Animated.spring(miniCardPanX, {
          toValue: 0,
          friction: 7,
          tension: 65,
          useNativeDriver: false,
        }).start();
      },
    })
  ).current;

  // Sound ON by default unless user explicitly muted
  const [isMuted, setIsMuted] = useState<boolean>(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('besides_reels_muted');
      if (saved === '1') return true;
    }
    return false;
  });
  const userWantsMutedRef = useRef<boolean>(isMuted);
  const isVisibleRef = useRef<boolean>(isVisible);
  isVisibleRef.current = isVisible;
  const isDeckModeRef = useRef<boolean>(false);
  const [appState, setAppState] = useState(AppState.currentState);
  const [bufferingById, setBufferingById] = useState<Record<string, boolean>>({});
  const [errorById, setErrorById] = useState<Record<string, boolean>>({});
  const [retryKeyById, setRetryKeyById] = useState<Record<string, number>>({});
  const [videoNaturalSizeById, setVideoNaturalSizeById] = useState<
    Record<string, { width: number; height: number }>
  >({});

  const recordVideoNaturalSize = useCallback((videoId: string, width: number, height: number) => {
    if (!videoId || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return;
    }
    setVideoNaturalSizeById((prev) => {
      const existing = prev[videoId];
      if (existing && existing.width === width && existing.height === height) return prev;
      return { ...prev, [videoId]: { width, height } };
    });
  }, []);

  const getAdaptiveVideoFit = useCallback(
    (videoId: string, cardW: number, cardH: number): 'contain' | 'cover' => {
      const dims = videoNaturalSizeById[videoId];
      if (!dims || cardW <= 0 || cardH <= 0) return 'contain';
      const videoAspect = dims.width / dims.height;
      const containerAspect = cardW / cardH;
      // Only use 'cover' when the video naturally matches portrait orientation without cutting sides (>5% crop)
      return videoAspect <= containerAspect * 1.05 ? 'cover' : 'contain';
    },
    [videoNaturalSizeById]
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const unlockSound = () => {
      if (!userWantsMutedRef.current && isVisibleRef.current) {
        setIsMuted(false);
        if (isDeckModeRef.current && deckVideoRef.current) {
          deckVideoRef.current.muted = false;
        } else if (!isDeckModeRef.current) {
          const activeId = videos[currentIndexRef.current]?.id;
          const activeEl = activeId ? webVideoRefs.current[activeId] : null;
          if (activeEl) activeEl.muted = false;
        }
      }
      window.removeEventListener('pointerdown', unlockSound);
      window.removeEventListener('touchstart', unlockSound);
      window.removeEventListener('keydown', unlockSound);
    };
    window.addEventListener('pointerdown', unlockSound, { passive: true });
    window.addEventListener('touchstart', unlockSound, { passive: true });
    window.addEventListener('keydown', unlockSound, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockSound);
      window.removeEventListener('touchstart', unlockSound);
      window.removeEventListener('keydown', unlockSound);
    };
  }, []);

  const toggleGlobalMute = () => {
    const next = !isMuted;
    userWantsMutedRef.current = next;
    if (Platform.OS === 'web') {
      const activeItem = videos[currentIndex];
      Object.entries(webVideoRefs.current).forEach(([vidId, el]) => {
        if (!el) return;
        if (!isDeckMode && activeItem?.id === vidId) {
          el.muted = next;
          if (!next && el.paused && !isPaused) {
            el.play?.().catch(() => {});
          }
        } else {
          el.muted = true;
        }
      });
      if (deckVideoRef.current) {
        deckVideoRef.current.muted = next;
        if (!next && deckVideoRef.current.paused && isDeckMode && !isDeckPaused) {
          deckVideoRef.current.play?.().catch(() => {});
        }
      }
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem('besides_reels_muted', next ? '1' : '0');
        } catch {}
      }
    }
    setIsMuted(next);
    showToastNotice(next ? 'Muted' : 'Sound On');
  };

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 85 }).current;
  const activeReelStartRef = useRef<number>(Date.now());
  const prevTrackedReelIdRef = useRef<string | null>(null);
  const progressRef = useRef<number>(0);

  useEffect(() => {
    const activeReel = videos[currentIndex];
    const prevId = prevTrackedReelIdRef.current;
    if (prevId && prevId !== activeReel?.id) {
      const elapsedSec = Math.max(0, (Date.now() - activeReelStartRef.current) / 1000);
      if (elapsedSec < 2.5 && progressRef.current < 0.25) {
        trackInteractionEvent({ targetType: 'video', targetId: prevId, eventType: 'skip', watchDuration: elapsedSec });
      } else {
        trackInteractionEvent({ targetType: 'video', targetId: prevId, eventType: 'watch_duration', watchDuration: elapsedSec });
        if (progressRef.current >= 0.85) {
          trackInteractionEvent({ targetType: 'video', targetId: prevId, eventType: 'complete', watchDuration: elapsedSec });
        }
      }
    }
    if (activeReel?.id && activeReel.id !== prevId && isVisible) {
      prevTrackedReelIdRef.current = activeReel.id;
      activeReelStartRef.current = Date.now();
      progressRef.current = 0;
      trackInteractionEvent({ targetType: 'video', targetId: activeReel.id, eventType: 'impression' });
      trackInteractionEvent({ targetType: 'video', targetId: activeReel.id, eventType: 'start' });
    }
  }, [currentIndex, videos[currentIndex]?.id, isVisible]);

  const viewabilityTimerRef = useRef<any>(null);
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: any[] }) => {
    if (viewableItems && viewableItems.length > 0 && typeof viewableItems[0].index === 'number') {
      const nextIdx = viewableItems[0].index;
      if (viewabilityTimerRef.current) clearTimeout(viewabilityTimerRef.current);
      viewabilityTimerRef.current = setTimeout(() => {
        setCurrentIndex((prev) => {
          if (prev !== nextIdx) {
            setIsPaused(false);
            setExpandedCaptionId(null);
          }
          return nextIdx;
        });
      }, 120);
    }
  }).current;

  // Play/pause states & brief auto-hiding tap flash
  const [isPaused, setIsPaused] = useState(false);
  const [isFastForward, setIsFastForward] = useState(false);
  const wasLongPressRef = useRef(false);
  const [isDeckPaused, setIsDeckPaused] = useState(false);
  const [deckElapsedSec, setDeckElapsedSec] = useState(0);
  const [playPauseFlash, setPlayPauseFlash] = useState<'play' | 'pause' | null>(null);
  const flashTimerRef = useRef<any>(null);
  const [heartBursts, setHeartBursts] = useState<DoubleTapHeartBurstItem[]>([]);
  const lastVideoTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<any>(null);
  const lastWebTapCoordsRef = useRef<{ x: number; y: number } | null>(null);
  const [deckHeartBursts, setDeckHeartBursts] = useState<DoubleTapHeartBurstItem[]>([]);
  const lastDeckTapRef = useRef<number>(0);
  const singleDeckTapTimerRef = useRef<any>(null);
  const lastWebDeckTapCoordsRef = useRef<{ x: number; y: number } | null>(null);

  const captureWebPointerCoords = (
    e: any,
    coordsRef: React.MutableRefObject<{ x: number; y: number } | null>
  ) => {
    if (Platform.OS !== 'web') return;
    const rect = e?.currentTarget?.getBoundingClientRect?.();
    const clientX =
      typeof e?.clientX === 'number'
        ? e.clientX
        : e?.nativeEvent?.clientX ?? e?.touches?.[0]?.clientX ?? e?.changedTouches?.[0]?.clientX;
    const clientY =
      typeof e?.clientY === 'number'
        ? e.clientY
        : e?.nativeEvent?.clientY ?? e?.touches?.[0]?.clientY ?? e?.changedTouches?.[0]?.clientY;
    if (rect && typeof clientX === 'number' && typeof clientY === 'number') {
      coordsRef.current = { x: clientX - rect.left, y: clientY - rect.top };
    }
  };

  const resolveTapCoords = (
    e: any,
    storedRef: React.MutableRefObject<{ x: number; y: number } | null>,
    fallbackX: number,
    fallbackY: number
  ) => {
    const locX = e?.nativeEvent?.locationX;
    const locY = e?.nativeEvent?.locationY;
    if (typeof locX === 'number' && locX > 0 && typeof locY === 'number' && locY > 0) {
      return { x: locX, y: locY };
    }
    if (Platform.OS === 'web') {
      const rect = e?.currentTarget?.getBoundingClientRect?.();
      const clientX =
        e?.nativeEvent?.clientX ??
        e?.clientX ??
        e?.nativeEvent?.touches?.[0]?.clientX ??
        e?.nativeEvent?.changedTouches?.[0]?.clientX;
      const clientY =
        e?.nativeEvent?.clientY ??
        e?.clientY ??
        e?.nativeEvent?.touches?.[0]?.clientY ??
        e?.nativeEvent?.changedTouches?.[0]?.clientY;
      if (rect && typeof clientX === 'number' && typeof clientY === 'number') {
        return { x: clientX - rect.left, y: clientY - rect.top };
      }
      const offX = e?.nativeEvent?.offsetX;
      const offY = e?.nativeEvent?.offsetY;
      if (typeof offX === 'number' && offX > 0 && typeof offY === 'number' && offY > 0) {
        return { x: offX, y: offY };
      }
      if (storedRef.current) {
        return storedRef.current;
      }
    }
    return { x: fallbackX, y: fallbackY };
  };
  const [deckBufferingById, setDeckBufferingById] = useState<Record<string, boolean>>({});
  const lastReelPosByIdRef = useRef<Record<string, number>>({});
  const lastDeckPosByIdRef = useRef<Record<string, number>>({});

  const togglePlayPause = () => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    setPlayPauseFlash(null);
    setIsPaused((prev) => !prev);
  };

  // Comments, Share, Three-Dots Menu, Edit, Report, Block & Delete modals
  const [selectedVideoForComments, setSelectedVideoForComments] = useState<any | null>(null);
  const [selectedVideoForShare, setSelectedVideoForShare] = useState<any | null>(null);
  const [menuReel, setMenuReel] = useState<any | null>(null);
  const [editingReel, setEditingReel] = useState<any | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCaption, setEditCaption] = useState('');
  const [editCategory, setEditCategory] = useState('General');
  const [editAudience, setEditAudience] = useState<'public' | 'followers'>('public');
  const [editCommentsEnabled, setEditCommentsEnabled] = useState(true);
  const [editSharingEnabled, setEditSharingEnabled] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [playbackProgress, setPlaybackProgress] = useState(0);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [expandedCaptionId, setExpandedCaptionId] = useState<string | null>(null);
  const progressBarRectRef = useRef<{ left: number; width: number }>({ left: 0, width: WINDOW_WIDTH || 380 });
  const viewedIdsRef = useRef<Set<string>>(new Set());
  const [reportingReel, setReportingReel] = useState<any | null>(null);
  const [blockingUser, setBlockingUser] = useState<any | null>(null);
  const [selectedSoundSheet, setSelectedSoundSheet] = useState<any | null>(null);
  const [soundSheetPlaying, setSoundSheetPlaying] = useState(false);
  const soundSheetAudioRef = useRef<HTMLAudioElement | null>(null);

  const stopSoundSheetAudio = () => {
    setSoundSheetPlaying(false);
    if (Platform.OS === 'web') {
      try {
        if (soundSheetAudioRef.current) {
          soundSheetAudioRef.current.onended = null;
          soundSheetAudioRef.current.onerror = null;
          soundSheetAudioRef.current.pause();
          soundSheetAudioRef.current.src = '';
          soundSheetAudioRef.current = null;
        }
      } catch {}
    }
  };

  useEffect(() => {
    if (!selectedSoundSheet) {
      stopSoundSheetAudio();
    }
    return () => {
      stopSoundSheetAudio();
    };
  }, [selectedSoundSheet]);
  const [confirmDeleteReel, setConfirmDeleteReel] = useState<any | null>(null);
  const [deletingReel, setDeletingReel] = useState(false);

  // Screen container dimensions (initialized from window dimensions so there is 0 layout jump on start)
  const [containerHeight, setContainerHeight] = useState<number>(WINDOW_HEIGHT || 720);
  const [containerWidth, setContainerWidth] = useState<number>(WINDOW_WIDTH || 380);

  const hasOverlayModalOpen =
    isVideoCommentsOpen ||
    Boolean(selectedVideoForComments) ||
    Boolean(selectedVideoForShare) ||
    Boolean(selectedVideoForReply) ||
    Boolean(menuReel) ||
    Boolean(editingReel) ||
    Boolean(reportingReel) ||
    Boolean(blockingUser) ||
    Boolean(confirmDeleteReel);

  const webVideoRefs = useRef<Record<string, any>>({});
  const nativeVideoRefs = useRef<Record<string, any>>({});
  const deckVideoRef = useRef<any>(null);

  const setReelPlaybackSpeed = (videoId: string, fast: boolean) => {
    setIsFastForward(fast);
    const rate = fast ? 2.0 : 1.0;
    const webEl = webVideoRefs.current[videoId];
    if (webEl) {
      try {
        webEl.playbackRate = rate;
        if (fast && webEl.paused) {
          safePlayWebVideo(webEl);
        }
      } catch {}
    }
    const nativeEl = nativeVideoRefs.current[videoId];
    if (nativeEl?.setRateAsync) {
      nativeEl.setRateAsync(rate, true).catch(() => {});
    }
  };

  const imageMusicAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const activeItem = videos[currentIndex];
    const shouldPlayImageMusic =
      activeItem?.mediaType === 'image' &&
      Boolean(activeItem?.music?.id || activeItem?.music?.audioUrl) &&
      isVisible &&
      appState === 'active' &&
      !isPaused &&
      !isMuted &&
      !isDeckMode &&
      !hasOverlayModalOpen;

    if (!shouldPlayImageMusic || Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.Audio === 'undefined') {
      try {
        if (imageMusicAudioRef.current) {
          imageMusicAudioRef.current.pause();
          imageMusicAudioRef.current.src = '';
          imageMusicAudioRef.current = null;
        }
      } catch {}
      return;
    }

    const playUrl = resolveMusicStreamUrl(activeItem.music);
    if (!playUrl) return;
    try {
      const audio = new window.Audio(playUrl);
      audio.loop = true;
      audio.volume = 0.8;
      imageMusicAudioRef.current = audio;
      audio.play().catch(() => {});
    } catch {}

    return () => {
      try {
        if (imageMusicAudioRef.current) {
          imageMusicAudioRef.current.pause();
          imageMusicAudioRef.current.src = '';
          imageMusicAudioRef.current = null;
        }
      } catch {}
    };
  }, [videos, currentIndex, isVisible, appState, isPaused, isMuted, isDeckMode, hasOverlayModalOpen]);

  const safePlayWebVideo = (el: any) => {
    if (!el || typeof el.play !== 'function') return;
    el.muted = isMuted;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Browser autoplay policy blocks unmuted playback before user gesture:
        // fall back to muted autoplay so the video never stays frozen.
        if (!el.muted) {
          el.muted = true;
          setIsMuted(true);
          el.play?.().catch(() => {});
        }
      });
    }
  };

  useEffect(() => {
    setMiniDeckIndex(0);
    miniCardPanX.setValue(0);
    setIsFastForward(false);
    Object.values(webVideoRefs.current).forEach((el: any) => {
      try {
        if (el) el.playbackRate = 1.0;
      } catch {}
    });
  }, [currentReelId]);

  useEffect(() => {
    if (isDeckMode && deckSource === 'comments') {
      setMiniDeckIndex(deckActiveIndex);
    }
  }, [isDeckMode, deckSource, deckActiveIndex]);

  useEffect(() => {
    isDeckModeRef.current = isDeckMode;
    if (Platform.OS !== 'web') return;
    const activeItem = videos[currentIndex];
    const shouldPlayActive = Boolean(
      activeItem && !isDeckMode && isVisible && appState === 'active' && !isPaused && !hasOverlayModalOpen
    );
    const shouldPlayDeck = Boolean(
      isDeckMode && isVisible && appState === 'active' && !isDeckPaused && !hasOverlayModalOpen
    );
    Object.entries(webVideoRefs.current).forEach(([vidId, el]) => {
      if (!el) return;
      if (shouldPlayActive && activeItem?.id === vidId) {
        el.muted = isMuted;
        if (el.paused) safePlayWebVideo(el);
      } else {
        el.muted = true;
        if (!el.paused) el.pause?.();
      }
    });
    if (deckVideoRef.current) {
      if (shouldPlayDeck) {
        deckVideoRef.current.muted = isMuted;
        if (deckVideoRef.current.paused) safePlayWebVideo(deckVideoRef.current);
      } else {
        deckVideoRef.current.muted = true;
        if (!deckVideoRef.current.paused) deckVideoRef.current.pause?.();
      }
    }
  }, [currentIndex, isPaused, isDeckMode, isDeckPaused, isVisible, appState, isMuted, hasOverlayModalOpen, videos]);

  useEffect(() => {
    setPlaybackProgress(0);
    const activeItem = videos[currentIndex];
    if (!activeItem?.id || isDeckMode || !isVisible || appState !== 'active' || isPaused || hasOverlayModalOpen) {
      return;
    }
    if (viewedIdsRef.current.has(activeItem.id)) return;
    const t = setTimeout(() => {
      viewedIdsRef.current.add(activeItem.id);
      trackVideoView(activeItem.id, 2, authUser?.id).catch(() => {});
      setVideos((prev) =>
        prev.map((v) => (v.id === activeItem.id ? { ...v, viewCount: (v.viewCount || 0) + 1 } : v))
      );
    }, 2000);
    return () => clearTimeout(t);
  }, [currentIndex, isPaused, isDeckMode, isVisible, appState, hasOverlayModalOpen, videos.length]);

  const flatListRef = useRef<FlatList>(null);

  useEffect(() => {
    if (!focusedVideoId || videos.length === 0 || focusedReplyId) return;
    const targetIdx = videos.findIndex((v) => v.id === focusedVideoId);
    if (targetIdx >= 0) {
      setIsDeckMode(false);
      setCurrentIndex(targetIdx);
      setTimeout(() => {
        flatListRef.current?.scrollToIndex({ index: targetIdx, animated: true });
      }, 150);
    }
  }, [focusedVideoId, focusedReplyId, videos]);
  const deckPanX = useRef(new Animated.Value(0)).current;
  const deckActiveIndexRef = useRef(0);

  useEffect(() => {
    deckActiveIndexRef.current = deckActiveIndex;
  }, [deckActiveIndex]);

  // Open 3D Card Deck Mode from Reel Preview Card
  const handleOpenDeckMode = () => {
    setDeckSource('reel');
    setDeckActiveIndex(currentIndex);
    deckActiveIndexRef.current = currentIndex;
    deckPanX.setValue(0);
    setIsDeckPaused(false);
    setIsDeckMode(true);
  };

  // Open 3D Card Deck Mode from Video Comments Grid
  const handleOpenDeckFromComments = (index: number) => {
    setDeckSource('comments');
    setDeckActiveIndex(index);
    deckActiveIndexRef.current = index;
    deckPanX.setValue(0);
    setIsDeckPaused(false);
    setIsDeckMode(true);
  };

  // Close 3D Card Deck and return to Video Comments Grid
  const handleCloseDeckToComments = () => {
    setIsDeckMode(false);
    if (deckSource === 'comments') {
      setIsVideoCommentsOpen(true);
    }
  };

  // Advance to next card in the deck (with smooth slide animation)
  const activeDeckList =
    deckSource === 'comments' && currentVideoReplies.length > 0 ? currentVideoReplies : videos;
  const activeDeckLenRef = useRef(0);
  activeDeckLenRef.current = activeDeckList.length;
  const isDeckAnimatingRef = useRef(false);

  const nextCard = () => {
    const maxLen = activeDeckLenRef.current;
    if (isDeckAnimatingRef.current || deckActiveIndexRef.current >= maxLen - 1) return;
    isDeckAnimatingRef.current = true;
    Animated.timing(deckPanX, {
      toValue: -260,
      duration: 145,
      useNativeDriver: false,
    }).start(() => {
      const next = Math.min(maxLen - 1, deckActiveIndexRef.current + 1);
      deckActiveIndexRef.current = next;
      setDeckActiveIndex(next);
      deckPanX.setValue(0);
      isDeckAnimatingRef.current = false;
    });
  };

  // Return to previous card in the deck
  const prevCard = () => {
    if (isDeckAnimatingRef.current || deckActiveIndexRef.current <= 0) return;
    isDeckAnimatingRef.current = true;
    Animated.timing(deckPanX, {
      toValue: 260,
      duration: 145,
      useNativeDriver: false,
    }).start(() => {
      const next = Math.max(0, deckActiveIndexRef.current - 1);
      deckActiveIndexRef.current = next;
      setDeckActiveIndex(next);
      deckPanX.setValue(0);
      isDeckAnimatingRef.current = false;
    });
  };

  const nextCardRef = useRef(nextCard);
  nextCardRef.current = nextCard;
  const prevCardRef = useRef(prevCard);
  prevCardRef.current = prevCard;

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = deckVideoRef.current;
    if (!el) return;
    const shouldPlay =
      isDeckMode && isVisible && appState === 'active' && !isDeckPaused && !hasOverlayModalOpen;
    el.muted = isMuted || !shouldPlay;
    if (shouldPlay) {
      if (el.paused) safePlayWebVideo(el);
    } else if (!el.paused) {
      el.pause?.();
    }
  }, [isDeckMode, deckActiveIndex, isDeckPaused, isVisible, appState, hasOverlayModalOpen, isMuted]);

  // Keyboard navigation for web
  useEffect(() => {
    if (Platform.OS === 'web' && isDeckMode) {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          nextCardRef.current();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          prevCardRef.current();
        } else if (e.key === 'Escape') {
          setIsDeckMode(false);
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isDeckMode]);

  // PanResponder for smooth horizontal deck card swiping without getting stuck
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (_, gestureState) =>
        !isDeckAnimatingRef.current &&
        Math.abs(gestureState.dx) > 8 &&
        Math.abs(gestureState.dx) >= Math.abs(gestureState.dy),
      onMoveShouldSetPanResponder: (_, gestureState) =>
        !isDeckAnimatingRef.current &&
        Math.abs(gestureState.dx) > 8 &&
        Math.abs(gestureState.dx) >= Math.abs(gestureState.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, gestureState) => {
        if (!isDeckAnimatingRef.current) {
          deckPanX.setValue(gestureState.dx);
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        const maxLen = activeDeckLenRef.current;
        const dx = gestureState.dx;
        const vx = gestureState.vx;
        if ((dx < -35 || vx < -0.35) && deckActiveIndexRef.current < maxLen - 1) {
          nextCardRef.current();
        } else if ((dx > 35 || vx > 0.35) && deckActiveIndexRef.current > 0) {
          prevCardRef.current();
        } else {
          Animated.spring(deckPanX, {
            toValue: 0,
            friction: 7,
            tension: 70,
            useNativeDriver: false,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        isDeckAnimatingRef.current = false;
        Animated.spring(deckPanX, {
          toValue: 0,
          friction: 7,
          tension: 70,
          useNativeDriver: false,
        }).start();
      },
    })
  ).current;

  // Close Deck Mode and resume full-screen playback of the selected card
  const handleSelectReelFromDeck = (index: number) => {
    setCurrentIndex(index);
    setIsPaused(false);
    setIsDeckMode(false);
    setTimeout(() => {
      flatListRef.current?.scrollToIndex({
        index,
        animated: true,
      });
    }, 50);
  };

  const toggleLike = (index: number) => {
    setVideos((prev) => {
      const updated = [...prev];
      const cur = updated[index];
      if (!cur) return prev;
      const wasLiked = cur.isLiked;
      updated[index] = {
        ...cur,
        isLiked: !wasLiked,
        likeCount: cur.likeCount + (wasLiked ? -1 : 1),
      };
      toggleLikeVideo(cur.id).catch(() => {});
      if (!wasLiked) {
        trackInteractionEvent({ targetType: 'video', targetId: cur.id, eventType: 'like' });
      }
      return updated;
    });
  };

  const ensureLike = (index: number) => {
    setVideos((prev) => {
      const updated = [...prev];
      const cur = updated[index];
      if (!cur || cur.isLiked) return prev;
      updated[index] = {
        ...cur,
        isLiked: true,
        likeCount: cur.likeCount + 1,
      };
      toggleLikeVideo(cur.id).catch(() => {});
      trackInteractionEvent({ targetType: 'video', targetId: cur.id, eventType: 'like' });
      return updated;
    });
  };

  const toggleDeckLike = (replyItem: any, index: number) => {
    if (deckSource === 'comments') {
      const parentId = videos[currentIndex]?.id;
      const targetReplyId = replyItem?.id;
      if (!parentId || !targetReplyId) return;
      setRepliesByVideoId((prev) => {
        const list = [...(prev[parentId] || [])];
        const cur = list[index] || replyItem;
        if (!cur) return prev;
        const wasLiked = Boolean(cur.isLiked);
        list[index] = {
          ...cur,
          isLiked: !wasLiked,
          likeCount: Math.max(0, (cur.likeCount || 0) + (wasLiked ? -1 : 1)),
        };
        return { ...prev, [parentId]: list };
      });
      toggleLikeVideoReply(parentId, targetReplyId)
        .then((res) => {
          if (res?.success) {
            setRepliesByVideoId((prev) => {
              const list = [...(prev[parentId] || [])];
              const idx = list.findIndex((r) => r.id === targetReplyId);
              if (idx >= 0) {
                list[idx] = {
                  ...list[idx],
                  isLiked: Boolean(res.isLiked),
                  likeCount: typeof res.likeCount === 'number' ? res.likeCount : list[idx].likeCount,
                };
              }
              return { ...prev, [parentId]: list };
            });
          }
        })
        .catch(() => {});
      return;
    }
    toggleLike(index);
  };

  const ensureDeckLike = (replyItem: any, index: number) => {
    if (deckSource !== 'comments') {
      ensureLike(index);
      return;
    }
    const parentId = videos[currentIndex]?.id;
    const targetReplyId = replyItem?.id;
    if (!parentId || !targetReplyId) return;
    const existingList = repliesByVideoId[parentId] || [];
    const cur = existingList.find((r) => r.id === targetReplyId) || replyItem;
    if (!cur || cur.isLiked) return;

    setRepliesByVideoId((prev) => {
      const list = [...(prev[parentId] || [])];
      const idx = list.findIndex((r) => r.id === targetReplyId);
      if (idx >= 0 && !list[idx].isLiked) {
        list[idx] = {
          ...list[idx],
          isLiked: true,
          likeCount: (list[idx].likeCount || 0) + 1,
        };
      }
      return { ...prev, [parentId]: list };
    });

    toggleLikeVideoReply(parentId, targetReplyId)
      .then((res) => {
        if (res?.success) {
          setRepliesByVideoId((prev) => {
            const list = [...(prev[parentId] || [])];
            const idx = list.findIndex((r) => r.id === targetReplyId);
            if (idx >= 0) {
              list[idx] = {
                ...list[idx],
                isLiked: Boolean(res.isLiked),
                likeCount: typeof res.likeCount === 'number' ? res.likeCount : list[idx].likeCount,
              };
            }
            return { ...prev, [parentId]: list };
          });
        }
      })
      .catch(() => {});
  };

  const toggleSave = (index: number) => {
    const cur = videos[index];
    if (!cur?.id) return;
    const nextSaved = !cur.isSaved;
    setVideos((prev) =>
      prev.map((v, i) => (i === index ? { ...v, isSaved: nextSaved } : v))
    );
    showToastNotice(nextSaved ? 'Saved to bookmarks' : 'Removed from bookmarks');
    toggleSaveVideo(cur.id).catch(() => {});
    if (nextSaved) {
      trackInteractionEvent({ targetType: 'video', targetId: cur.id, eventType: 'save' });
    }
  };

  const toggleFollow = async (index: number) => {
    const cur = videos[index];
    const targetKey = cur?.user?.id || cur?.user?.username;
    if (!cur || !targetKey || targetKey === 'official') return;

    const isSameCreator = (v: any) =>
      (cur.user?.id && v.user?.id === cur.user.id) ||
      (cur.user?.username && v.user?.username === cur.user.username);

    const st = cur.relationshipStatus || (cur.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING');
    const handle = cur.user?.username ? `@${cur.user.username}` : 'creator';
    try {
      if (st === 'FOLLOWING' || st === 'MUTUAL') {
        const r = await unfollowUser(targetKey);
        setVideos((prev) =>
          prev.map((v) =>
            isSameCreator(v)
              ? { ...v, isFollowing: false, relationshipStatus: r.relationshipStatus || 'NOT_FOLLOWING', requestId: null }
              : v
          )
        );
        onFollowChanged?.();
        showToastNotice(`Unfollowed ${handle}`);
      } else if (st === 'REQUESTED' && cur.requestId) {
        await cancelFollowRequestApi(cur.requestId);
        setVideos((prev) =>
          prev.map((v) =>
            isSameCreator(v)
              ? { ...v, isFollowing: false, relationshipStatus: 'NOT_FOLLOWING', requestId: null }
              : v
          )
        );
        onFollowChanged?.();
        showToastNotice(`Cancelled request to ${handle}`);
      } else {
        const r = await followUser(targetKey);
        const nextStatus = r.relationshipStatus || (r.isFollowing ? 'FOLLOWING' : 'REQUESTED');
        setVideos((prev) =>
          prev.map((v) =>
            isSameCreator(v)
              ? {
                  ...v,
                  isFollowing: Boolean(r.isFollowing),
                  relationshipStatus: nextStatus,
                  requestId: r.requestId || null,
                }
              : v
          )
        );
        onFollowChanged?.();
        if (r.isFollowing && cur.id) {
          trackInteractionEvent({ targetType: 'video', targetId: cur.id, eventType: 'follow' });
        }
        showToastNotice(
          r.isFollowing ? `✓ Following ${handle}` : `Follow request sent to ${handle}`
        );
      }
    } catch (err: any) {
      showToastNotice(err?.response?.data?.message || 'Sign in to follow creators', true);
    }
  };

  const scrollToNext = () => {
    if (currentIndex < videos.length - 1) {
      const nextIdx = currentIndex + 1;
      setCurrentIndex(nextIdx);
      flatListRef.current?.scrollToIndex({ index: nextIdx, animated: true });
    }
  };

  // Next preview video details
  const nextReelIndex = (currentIndex + 1) % videos.length;
  const nextReel = videos[nextReelIndex];

  // =========================================================================
  // 1. RENDER FULL-SCREEN VERTICAL REEL ITEM
  // =========================================================================
  const renderVideoItem = ({ item, index }: { item: any; index: number }) => {
    const isFocused =
      index === currentIndex &&
      !isDeckMode &&
      isVisible &&
      appState === 'active' &&
      !hasOverlayModalOpen;
    const webPreload =
      index >= currentIndex && index <= currentIndex + 2
        ? 'auto'
        : Math.abs(index - currentIndex) <= 3
        ? 'metadata'
        : 'none';
    const cardHeight = containerHeight > 0 ? containerHeight : 660;
    const itemRepliesList = repliesByVideoId[item.id];
    const hasMiniReplies = itemRepliesList
      ? itemRepliesList.length > 0
      : (item.commentCount ?? 0) > 0;
    const adaptiveFit = getAdaptiveVideoFit(item.id, containerWidth, cardHeight);

    return (
      <View
        style={[styles.videoContainer, { height: cardHeight }]}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w > 0 && Math.abs(w - containerWidth) > 1) {
            setContainerWidth(w);
          }
        }}
      >
        {/* Poster / Fallback preview behind video so scrolling never flashes black */}
        {item.thumbnailUrl ? (
          <Image
            source={{ uri: item.thumbnailUrl }}
            style={StyleSheet.absoluteFillObject}
            resizeMode={adaptiveFit}
          />
        ) : null}

        {/* Full-screen Media Player (Image for TEXT/PHOTO posts; HTML5 <video> / expo-av for Reels) */}
        {item.mediaType === 'image' ? (
          <Image
            source={{ uri: item.videoUrl }}
            style={[StyleSheet.absoluteFillObject, { backgroundColor: '#000000' }]}
            resizeMode="contain"
          />
        ) : Platform.OS === 'web' ? (
          // @ts-ignore react-native-web renders native HTML5 video
          <video
            key={`${item.id}-${retryKeyById[item.id] || 0}`}
            src={item.videoUrl}
            poster={item.thumbnailUrl || undefined}
            autoPlay={isFocused && !isPaused}
            loop
            muted={isMuted || isDeckMode || !isVisible || hasOverlayModalOpen}
            playsInline
            preload={webPreload}
            ref={(el: any) => {
              if (el) {
                webVideoRefs.current[item.id] = el;
                el.muted = isMuted || isDeckMode || !isVisible || hasOverlayModalOpen;
              } else {
                delete webVideoRefs.current[item.id];
              }
            }}
            onLoadStart={() => {
              setBufferingById((prev) => ({ ...prev, [item.id]: true }));
              setErrorById((prev) => ({ ...prev, [item.id]: false }));
            }}
            onLoadedMetadata={(e: any) => {
              setBufferingById((prev) => ({ ...prev, [item.id]: false }));
              const el = e?.currentTarget;
              if (el?.videoWidth && el?.videoHeight) {
                recordVideoNaturalSize(item.id, el.videoWidth, el.videoHeight);
              }
            }}
            onLoadedData={(e: any) => {
              setBufferingById((prev) => ({ ...prev, [item.id]: false }));
              const el = e?.currentTarget;
              if (isFocused && !isPaused && el?.paused) {
                safePlayWebVideo(el);
              }
            }}
            onCanPlay={(e: any) => {
              setBufferingById((prev) => ({ ...prev, [item.id]: false }));
              const el = e?.currentTarget;
              if (isFocused && !isPaused && el?.paused) {
                safePlayWebVideo(el);
              }
            }}
            onPlaying={() => {
              setBufferingById((prev) => ({ ...prev, [item.id]: false }));
            }}
            onError={() => {
              setBufferingById((prev) => ({ ...prev, [item.id]: false }));
              setErrorById((prev) => ({ ...prev, [item.id]: true }));
            }}
            onTimeUpdate={(e: any) => {
              if (!isFocused) return;
              setBufferingById((prev) => (prev[item.id] ? { ...prev, [item.id]: false } : prev));
              const el = e?.currentTarget;
              if (el && el.duration > 0 && Number.isFinite(el.duration)) {
                const p = Math.min(1, Math.max(0, el.currentTime / el.duration));
                progressRef.current = Math.max(progressRef.current, p);
                setPlaybackProgress(p);
              }
            }}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: adaptiveFit,
              pointerEvents: 'none',
              backgroundColor: 'transparent',
            }}
          />
        ) : (
          <Video
            key={`${item.id}-${retryKeyById[item.id] || 0}`}
            ref={(el: any) => {
              if (el) nativeVideoRefs.current[item.id] = el;
              else delete nativeVideoRefs.current[item.id];
            }}
            source={{ uri: item.videoUrl }}
            style={[StyleSheet.absoluteFillObject, { width: '100%', height: '100%', overflow: 'hidden' }]}
            videoStyle={{ width: '100%', height: '100%', objectFit: adaptiveFit } as any}
            resizeMode={adaptiveFit === 'cover' ? ResizeMode.COVER : ResizeMode.CONTAIN}
            shouldPlay={isFocused && (!isPaused || isFastForward)}
            rate={isFocused && isFastForward ? 2.0 : 1.0}
            shouldCorrectPitch
            isLooping
            isMuted={isMuted || isDeckMode || !isVisible || hasOverlayModalOpen}
            useNativeControls={false}
            onLoadStart={() => {
              lastReelPosByIdRef.current[item.id] = -1;
              setBufferingById((prev) => ({ ...prev, [item.id]: true }));
              setErrorById((prev) => ({ ...prev, [item.id]: false }));
            }}
            onReadyForDisplay={(e: any) => {
              setBufferingById((prev) => ({ ...prev, [item.id]: false }));
              const ns = e?.naturalSize;
              if (ns?.width && ns?.height) {
                recordVideoNaturalSize(item.id, ns.width, ns.height);
              }
            }}
            onError={() => {
              setBufferingById((prev) => ({ ...prev, [item.id]: false }));
              setErrorById((prev) => ({ ...prev, [item.id]: true }));
            }}
            onPlaybackStatusUpdate={(st: any) => {
              if (st?.isLoaded) {
                const pos = typeof st.positionMillis === 'number' ? st.positionMillis : 0;
                const prevPos = lastReelPosByIdRef.current[item.id] ?? -1;
                const isAdvancing = pos > prevPos && pos > 0;
                lastReelPosByIdRef.current[item.id] = pos;
                const shouldShowLoader = Boolean(st.isBuffering) && !isAdvancing && !isPaused;
                setBufferingById((prev) =>
                  prev[item.id] === shouldShowLoader
                    ? prev
                    : { ...prev, [item.id]: shouldShowLoader }
                );
                if (isFocused && st?.durationMillis > 0) {
                  setPlaybackProgress(Math.min(1, Math.max(0, pos / st.durationMillis)));
                }
              }
            }}
          />
        )}

        {isFocused && bufferingById[item.id] && !errorById[item.id] && (
          <VideoSkeletonLoader variant="reel" />
        )}

        {isFocused && errorById[item.id] && (
          <TouchableOpacity
            style={styles.centerPlayPauseOverlay}
            onPress={() => {
              setErrorById((prev) => ({ ...prev, [item.id]: false }));
              setRetryKeyById((prev) => ({ ...prev, [item.id]: (prev[item.id] || 0) + 1 }));
            }}
            activeOpacity={0.85}
          >
            <View style={{ backgroundColor: 'rgba(0,0,0,0.75)', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>
                Video unavailable — Tap to retry
              </Text>
            </View>
          </TouchableOpacity>
        )}

        {/* Soft top vignette only (no bottom darkening) */}
        <LinearGradient
          colors={['rgba(0,0,0,0.28)', 'transparent', 'transparent']}
          style={StyleSheet.absoluteFillObject}
          pointerEvents="none"
        />

        {/* Tap video to Pause / Resume, or Press & Hold for 2x Speed */}
        {!isDeckMode && (
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            activeOpacity={1}
            delayLongPress={250}
            {...(Platform.OS === 'web'
              ? ({
                  onPointerDown: (e: any) => captureWebPointerCoords(e, lastWebTapCoordsRef),
                } as any)
              : {})}
            onLongPress={() => {
              wasLongPressRef.current = true;
              setReelPlaybackSpeed(item.id, true);
            }}
            onPressOut={() => {
              if (wasLongPressRef.current || isFastForward) {
                setReelPlaybackSpeed(item.id, false);
              }
            }}
            onPress={(e: any) => {
              if (wasLongPressRef.current) {
                wasLongPressRef.current = false;
                return;
              }
              const now = Date.now();
              const tapWindowMs = Platform.OS === 'web' ? 360 : 260;
              if (now - lastVideoTapRef.current < tapWindowMs) {
                lastVideoTapRef.current = 0;
                if (singleTapTimerRef.current) {
                  clearTimeout(singleTapTimerRef.current);
                  singleTapTimerRef.current = null;
                }
                const { x, y } = resolveTapCoords(
                  e,
                  lastWebTapCoordsRef,
                  (containerWidth || WINDOW_WIDTH) / 2,
                  (containerHeight || WINDOW_HEIGHT) / 2
                );
                const burstId = `${item.id}_${now}_${Math.random().toString(36).slice(2, 6)}`;
                setHeartBursts((prev) => [...prev.slice(-4), { id: burstId, videoId: item.id, x, y }]);
                ensureLike(index);
              } else {
                lastVideoTapRef.current = now;
                if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
                singleTapTimerRef.current = setTimeout(() => {
                  singleTapTimerRef.current = null;
                  togglePlayPause();
                }, tapWindowMs);
              }
            }}
          >
            {/* Double-Tap Cyan-Pink Gradient Heart Bursts */}
            {heartBursts
              .filter((b) => b.videoId === item.id)
              .map((burst) => (
                <DoubleTapHeartBurst
                  key={burst.id}
                  x={burst.x}
                  y={burst.y}
                  onComplete={() => {
                    setHeartBursts((prev) => prev.filter((b) => b.id !== burst.id));
                  }}
                />
              ))}

            {/* 2x Speed Indicator Pill while holding */}
            {isFocused && isFastForward ? (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: 72,
                  alignSelf: 'center',
                  backgroundColor: 'rgba(15, 11, 26, 0.78)',
                  borderWidth: 1,
                  borderColor: 'rgba(255, 255, 255, 0.22)',
                  paddingHorizontal: 14,
                  paddingVertical: 6,
                  borderRadius: 18,
                  zIndex: 40,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800', letterSpacing: 0.3 }}>
                  2x Speed ››
                </Text>
              </View>
            ) : null}

            {/* Center Pink-Purple-Blue Gradient Play Icon when paused */}
            {isFocused && isPaused && !isFastForward ? (
              <View style={styles.centerPlayPauseOverlay} pointerEvents="none">
                <GradientPlayIcon size={76} />
              </View>
            ) : null}
          </TouchableOpacity>
        )}

        {/* Floating Mute Button (Hidden in deck mode so background is clean) */}
        {!isDeckMode && (
          <TouchableOpacity
            style={styles.muteButton}
            onPress={toggleGlobalMute}
            activeOpacity={0.8}
          >
            {isMuted ? (
              <VolumeX size={20} color="#FFFFFF" strokeWidth={2.1} />
            ) : (
              <Volume2 size={20} color="#FFFFFF" strokeWidth={2.1} />
            )}
          </TouchableOpacity>
        )}

        {/* Right Side: Action Column (Elevated above Video Replies card when present, lower when absent) */}
        {!isDeckMode && (
          <View
            style={[
              styles.rightActionsColumn,
              !hasMiniReplies && { bottom: 58 },
              containerHeight < 620 && { gap: 8, bottom: hasMiniReplies ? 182 : 50 },
            ]}
          >
            {/* 1. Like Heart */}
            <TouchableOpacity
              style={styles.actionItem}
              onPress={() => toggleLike(index)}
              activeOpacity={0.7}
            >
              <View style={styles.cameraCircleBtn}>
                <Heart
                  size={28}
                  color={item.isLiked ? '#EF4444' : '#FFFFFF'}
                  fill={item.isLiked ? '#EF4444' : 'none'}
                  strokeWidth={2.15}
                />
              </View>
              <Text style={styles.actionText}>
                {item.likeCount > 999
                  ? `${(item.likeCount / 1000).toFixed(1)}K`
                  : item.likeCount}
              </Text>
            </TouchableOpacity>

            {/* 2. Video Comments / Replies Button -> Opens 3-Column Video Comments Sheet */}
            <TouchableOpacity
              style={[styles.actionItem, !item.commentsEnabled && { opacity: 0.45 }]}
              onPress={() => {
                if (!item.commentsEnabled) {
                  showToastNotice('Comments are disabled on this Reel', true);
                  return;
                }
                setIsPaused(true);
                setIsVideoCommentsOpen(true);
                if (item.id) {
                  trackInteractionEvent({ targetType: 'video', targetId: item.id, eventType: 'reply_open' });
                }
              }}
              activeOpacity={0.85}
            >
              <View style={styles.cameraCircleBtn}>
                <VideoRepliesStackIcon size={27} color="#FFFFFF" strokeWidth={2.0} />
              </View>
              <Text style={styles.actionText}>{item.commentCount ?? 0}</Text>
            </TouchableOpacity>

            {/* 3. Share Paper Airplane (Share Reel directly to Chat without duplicating) */}
            <TouchableOpacity
              style={[styles.actionItem, !item.sharingEnabled && { opacity: 0.45 }]}
              onPress={() => {
                if (!item.sharingEnabled) {
                  showToastNotice('Sharing is disabled on this Reel', true);
                  return;
                }
                setSelectedVideoForShare(item);
              }}
              activeOpacity={0.7}
            >
              <View style={styles.cameraCircleBtn}>
                <Send
                  size={26}
                  color="#FFFFFF"
                  strokeWidth={2.15}
                />
              </View>
              <Text style={styles.actionText}>
                {item.shareCount > 999
                  ? `${(item.shareCount / 1000).toFixed(1)}K`
                  : item.shareCount}
              </Text>
            </TouchableOpacity>

            {/* 4. Three Dots Menu (Replaces standalone video reply button) */}
            <TouchableOpacity
              style={styles.actionItem}
              onPress={() => setMenuReel(item)}
              activeOpacity={0.8}
            >
              <View style={styles.threeDotsBtn}>
                <MoreVertical size={26} color="#FFFFFF" strokeWidth={2.2} />
              </View>
            </TouchableOpacity>
          </View>
        )}

        {/* Bottom Left: Creator Info, Caption, Music Row */}
        <View
          style={[
            styles.bottomCreatorContainer,
            !hasMiniReplies && { right: 76 },
            isDeckMode && { opacity: 0.75 },
          ]}
        >
          <View style={styles.creatorRow}>
              <TouchableOpacity
                onPress={() => onOpenProfile && onOpenProfile(item.user.username)}
                activeOpacity={0.8}
              >
                {item.user.avatarUrl ? (
                  <Image source={{ uri: item.user.avatarUrl }} style={styles.creatorAvatar} />
                ) : (
                  <View style={[styles.creatorAvatar, { backgroundColor: '#5B21B6', alignItems: 'center', justifyContent: 'center' }]}>
                    <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>
                      {(item.user.fullName || item.user.username || 'U').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => onOpenProfile && onOpenProfile(item.user.username)}
                activeOpacity={0.8}
              >
                <Text style={styles.creatorUsername}>{item.user.username}</Text>
              </TouchableOpacity>

              {/* Follow Button (Follow / Following / Requested / Follow Back) */}
              {item.relationshipStatus === 'SELF' ? null : (
                <TouchableOpacity
                  onPress={() => toggleFollow(index)}
                  activeOpacity={0.85}
                  style={[
                    { borderRadius: 999, overflow: 'hidden' },
                    item.isFollowing && { borderWidth: 1, borderColor: '#10B981' },
                    item.relationshipStatus === 'REQUESTED' && { borderWidth: 1, borderColor: '#F59E0B' },
                  ]}
                >
                  <LinearGradient
                    colors={
                      item.isFollowing
                        ? ['rgba(16, 185, 129, 0.28)', 'rgba(5, 150, 105, 0.22)']
                        : item.relationshipStatus === 'REQUESTED'
                        ? ['rgba(245, 158, 11, 0.28)', 'rgba(217, 119, 6, 0.2)']
                        : [colors.gradientStart, colors.gradientEnd]
                    }
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.followButtonGradient}
                  >
                    {item.isFollowing ? (
                      <View style={styles.followingRow}>
                        <Check size={11} color="#34D399" strokeWidth={3} style={{ marginRight: 3 }} />
                        <Text style={[styles.followButtonText, { color: '#D1FAE5' }]}>Following</Text>
                      </View>
                    ) : (
                      <Text style={styles.followButtonText}>
                        {item.relationshipStatus === 'REQUESTED'
                          ? 'Requested'
                          : item.relationshipStatus === 'FOLLOWED_BY'
                          ? 'Follow Back'
                          : 'Follow'}
                      </Text>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setExpandedCaptionId((prev) => (prev === item.id ? null : item.id))}
            >
              {expandedCaptionId === item.id && item.title ? (
                <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '800', marginBottom: 2 }}>
                  {item.title}
                </Text>
              ) : null}

              {item.caption ? (
                <Text
                  style={styles.captionText}
                  numberOfLines={expandedCaptionId === item.id ? undefined : 1}
                >
                  {item.caption}
                </Text>
              ) : null}

              {expandedCaptionId === item.id && Array.isArray(item.hashtags) && item.hashtags.length > 0 && (
                <Text style={{ color: '#00F2FE', fontSize: 11.5, fontWeight: '700', marginTop: 3 }}>
                  {item.hashtags.map((h: string) => `#${h.replace(/^#/, '')}`).join(' ')}
                </Text>
              )}

              {expandedCaptionId === item.id && (item.locationName || (item.taggedUsers && item.taggedUsers.length > 0)) && (
                <Text style={{ color: '#CBD5E1', fontSize: 11, fontWeight: '600', marginTop: 3 }}>
                  {item.locationName ? `📍 ${item.locationName}` : ''}
                  {item.locationName && item.taggedUsers?.length ? ' • ' : ''}
                  {item.taggedUsers?.length
                    ? `with ${item.taggedUsers.map((t: any) => `@${t.username}`).join(', ')}`
                    : ''}
                </Text>
              )}
            </TouchableOpacity>

            {/* Music & Views Row */}
            <View style={[styles.musicRow, { justifyContent: 'space-between', paddingRight: 4 }]}>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  const m = item.music;
                  const title = m?.title || 'Original Audio';
                  const artist = m?.artist || `@${item.user?.username || 'besides'}`;
                  const reelCount = videos.filter(
                    (v) => (m?.id && v.music?.id === m.id) || v.music?.title === title
                  ).length;
                  setSelectedSoundSheet({
                    id: m?.id || null,
                    title,
                    artist,
                    audioUrl: m?.audioUrl || null,
                    coverUrl: m?.coverUrl || item.user?.avatarUrl || null,
                    duration: m?.duration || 30,
                    reelCount: Math.max(1, reelCount),
                    isOriginal: !m?.id,
                  });
                }}
                style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}
              >
                <Music size={12} color="#FFFFFF" style={{ marginRight: 6 }} />
                <Text style={styles.musicText} numberOfLines={1}>
                  {item.music?.title
                    ? `${item.music.title}${item.music?.artist ? ` • ${item.music.artist}` : ''}`
                    : `Original Audio • @${item.user?.username || 'besides'}`}
                </Text>
              </TouchableOpacity>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Eye size={11} color="#CBD5E1" />
                <Text style={{ color: '#CBD5E1', fontSize: 11, fontWeight: '700' }}>
                  {item.viewCount ?? 0}
                </Text>
              </View>
            </View>
          </View>

        {/* Playback progress bar removed per UI update */}

        {/* Floating Mini Preview Deck (Bottom-right on every active reel) */}
        {!isDeckMode &&
          !selectedVideoForReply &&
          !isVideoCommentsOpen &&
          !selectedVideoForComments &&
          index === currentIndex &&
          renderMiniPreviewDeck(index, item)}
      </View>
    );
  };

  // =========================================================================
  // 1.5 RENDER MINI PREVIEW DECK (Reusable helper for reel items & deck mode)
  // Supports both:
  // 1) Click/Tap: Side wings shuffle, center card/badge opens 3D Pop-Up Reels Card
  // 2) Swipe/Slide: Dragging horizontally slides through cards one-by-one!
  // =========================================================================
  const renderMiniPreviewDeck = (reelIndex?: number, reelItem?: any) => {
    const replyList = currentVideoReplies;
    const isFetchingReplies = Boolean(
      reelItem?.id &&
        (loadingRepliesById[reelItem.id] ||
          ((reelItem.commentCount ?? 0) > 0 && repliesByVideoId[reelItem.id] === undefined))
    );
    if (replyList.length === 0) {
      if (!isFetchingReplies) return null;
      return (
        <View style={styles.floatingMiniPreviewDeck} pointerEvents="none">
          <View
            style={[
              styles.miniCardMain,
              {
                backgroundColor: 'rgba(18, 14, 34, 0.86)',
                alignItems: 'center',
                justifyContent: 'center',
              },
            ]}
          >
            <MiniThreeDotsLoader />
          </View>
        </View>
      );
    }
    const safeIdx = miniDeckIndex % replyList.length;
    const activeReply = replyList[safeIdx];
    const renderMiniReplyVisual = (replyItem: any, imgStyle: any, blurPx = 0, isActiveMini = false) => {
      const activeParentId = reelItem?.id || videos[currentIndex]?.id;
      const allowMiniStream = !activeParentId || !bufferingById[activeParentId];
      if (isActiveMini && replyItem?.videoUrl && allowMiniStream) {
        const shouldPlayMini = !isDeckMode && isVisible && appState === 'active' && !hasOverlayModalOpen;
        if (Platform.OS === 'web') {
          return (
            <View
              style={{
                width: '100%',
                height: '100%',
                backgroundColor: '#130E24',
                position: 'relative',
                borderRadius: 9.5,
                overflow: 'hidden',
              }}
            >
              {replyItem?.thumbnailUrl ? (
                <Image
                  source={{ uri: replyItem.thumbnailUrl }}
                  style={[StyleSheet.absoluteFillObject, { borderRadius: 9.5 }]}
                  resizeMode="cover"
                />
              ) : null}
              {/* @ts-ignore web muted autoplay mini video comment */}
              <video
                key={replyItem.id || replyItem.videoUrl}
                src={replyItem.thumbnailUrl ? replyItem.videoUrl : `${replyItem.videoUrl}#t=0.1`}
                poster={replyItem.thumbnailUrl || undefined}
                autoPlay={shouldPlayMini}
                loop
                muted
                playsInline
                preload="metadata"
                ref={(el: any) => {
                  if (el) {
                    el.muted = true;
                    el.defaultMuted = true;
                    el.playsInline = true;
                    if (shouldPlayMini && el.paused) {
                      el.play().catch(() => {});
                    }
                  }
                }}
                onLoadedData={(e: any) => {
                  const el = e?.currentTarget;
                  if (el && shouldPlayMini && el.paused) {
                    el.muted = true;
                    el.play().catch(() => {});
                  }
                }}
                onCanPlay={(e: any) => {
                  const el = e?.currentTarget;
                  if (el && shouldPlayMini && el.paused) {
                    el.muted = true;
                    el.play().catch(() => {});
                  }
                }}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  borderRadius: 9.5,
                  overflow: 'hidden',
                  transform: 'translateZ(0)',
                  pointerEvents: 'none',
                  backgroundColor: 'transparent',
                }}
              />
            </View>
          );
        }
        return (
          <View key={`mini-native-${replyItem.id || replyItem.videoUrl}`} style={{ width: '100%', height: '100%', backgroundColor: '#130E24', position: 'relative' }}>
            {replyItem?.thumbnailUrl ? (
              <Image
                source={{ uri: replyItem.thumbnailUrl }}
                style={StyleSheet.absoluteFillObject}
                resizeMode="cover"
              />
            ) : null}
            <Video
              key={replyItem.id || replyItem.videoUrl}
              source={{ uri: replyItem.videoUrl }}
              style={StyleSheet.absoluteFillObject}
              resizeMode={ResizeMode.COVER}
              shouldPlay={shouldPlayMini}
              isLooping
              isMuted
            />
          </View>
        );
      }
      if (replyItem?.thumbnailUrl) {
        return (
          <Image
            source={{ uri: replyItem.thumbnailUrl }}
            style={[
              imgStyle,
              blurPx > 0 && Platform.OS === 'web' ? ({ filter: `blur(${blurPx}px)` } as any) : null,
            ]}
            blurRadius={blurPx}
          />
        );
      }
      if (Platform.OS === 'web' && replyItem?.videoUrl) {
        return (
          // @ts-ignore web video frame preview
          <video
            src={`${replyItem.videoUrl}#t=0.5`}
            muted
            playsInline
            preload="metadata"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              borderRadius: 9,
              overflow: 'hidden',
              transform: 'translateZ(0)',
              pointerEvents: 'none',
              backgroundColor: '#130E24',
              ...(blurPx > 0 ? { filter: `blur(${blurPx}px)` } : {}),
            }}
          />
        );
      }
      return (
        <View style={[imgStyle, { backgroundColor: '#161129', alignItems: 'center', justifyContent: 'center' }]}>
          <Play size={16} color="rgba(255,255,255,0.75)" />
        </View>
      );
    };

    return (
      <View
        style={[
          styles.floatingMiniPreviewDeck,
          isDeckMode && styles.floatingMiniPreviewDeckBehind,
        ]}
        {...(Platform.OS !== 'web' ? miniPanResponder.panHandlers : {})}
        {...(Platform.OS === 'web'
          ? ({
              onPointerDown: (e: any) => {
                miniDragStartXRef.current = e.clientX;
                miniDidDragRef.current = false;
              },
              onPointerMove: (e: any) => {
                if (miniDragStartXRef.current === null) return;
                const dx = e.clientX - miniDragStartXRef.current;
                if (Math.abs(dx) > 8) {
                  miniDidDragRef.current = true;
                  miniCardPanX.setValue(Math.max(-42, Math.min(42, dx * 0.7)));
                }
              },
              onPointerUp: (e: any) => {
                if (miniDragStartXRef.current === null) {
                  Animated.spring(miniCardPanX, {
                    toValue: 0,
                    friction: 7,
                    tension: 65,
                    useNativeDriver: false,
                  }).start();
                  return;
                }
                const dx = e.clientX - miniDragStartXRef.current;
                miniDragStartXRef.current = null;
                if (dx < -14) {
                  stepMiniDeck(1);
                } else if (dx > 14) {
                  stepMiniDeck(-1);
                } else {
                  Animated.spring(miniCardPanX, {
                    toValue: 0,
                    friction: 7,
                    tension: 65,
                    useNativeDriver: false,
                  }).start();
                }
                setTimeout(() => {
                  miniDidDragRef.current = false;
                }, 60);
              },
              onPointerCancel: () => {
                miniDragStartXRef.current = null;
                miniDidDragRef.current = false;
                Animated.spring(miniCardPanX, {
                  toValue: 0,
                  friction: 7,
                  tension: 65,
                  useNativeDriver: false,
                }).start();
              },
            } as any)
          : {})}
      >
        {/* Stacked Cards behind to the LEFT (sequential layers) */}
        {safeIdx > 1 && (
          <View style={styles.miniStackLeft2} pointerEvents="none">
            {renderMiniReplyVisual(replyList[safeIdx - 2], styles.miniStackImg, 0)}
            <View style={styles.miniStackTintDark} />
          </View>
        )}
        {safeIdx > 0 && (
          <View style={styles.miniStackLeft1} pointerEvents="none">
            {renderMiniReplyVisual(replyList[safeIdx - 1], styles.miniStackImg, 0)}
            <View style={styles.miniStackTint} />
          </View>
        )}

        {/* LEFT SIDE CLICK TO SHUFFLE PREVIOUS REPLY */}
        <TouchableOpacity
          style={styles.miniStackLeftTouchZone}
          onPress={() => {
            if (miniDidDragRef.current) return;
            stepMiniDeck(-1);
          }}
          activeOpacity={0.7}
        />

        {/* Stacked Cards behind to the RIGHT (sequential layers) */}
        {safeIdx + 2 < replyList.length && (
          <View style={styles.miniStackRight2} pointerEvents="none">
            {renderMiniReplyVisual(replyList[safeIdx + 2], styles.miniStackImg, 0)}
            <View style={styles.miniStackTintDark} />
          </View>
        )}
        {safeIdx < replyList.length - 1 && (
          <View style={styles.miniStackRight1} pointerEvents="none">
            {renderMiniReplyVisual(replyList[safeIdx + 1], styles.miniStackImg, 0)}
            <View style={styles.miniStackTint} />
          </View>
        )}

        {/* RIGHT SIDE CLICK TO SHUFFLE NEXT REPLY */}
        <TouchableOpacity
          style={styles.miniStackRightTouchZone}
          onPress={() => {
            if (miniDidDragRef.current) return;
            stepMiniDeck(1);
          }}
          activeOpacity={0.7}
        />

        {/* ACTIVE SMALL CARD */}
        <Animated.View
          style={[
            styles.miniCardMain,
            {
              transform: [{ translateX: miniCardPanX }],
            },
          ]}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            onPress={() => {
              if (miniDidDragRef.current) return;
              if (isDeckMode) {
                setIsDeckMode(false);
                setIsVideoCommentsOpen(false);
                setIsPaused(false);
              } else {
                handleOpenDeckFromComments(safeIdx);
              }
            }}
            activeOpacity={0.88}
          >
            {renderMiniReplyVisual(activeReply, styles.deckThumbnail, 0, true)}

            <LinearGradient
              colors={['transparent', 'rgba(0,0,0,0.55)']}
              style={StyleSheet.absoluteFillObject}
              pointerEvents="none"
            />

            <View style={styles.deckAvatarBadge} pointerEvents="none">
              <Image
                source={{ uri: activeReply?.user?.avatarUrl }}
                style={styles.deckAvatarImg}
              />
            </View>
          </TouchableOpacity>
        </Animated.View>

        {/* Top Floating Badge */}
        <Animated.View
          style={[
            styles.deckBadge,
            {
              transform: [{ translateX: miniCardPanX }],
            },
          ]}
        >
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center' }}
            onPress={() => {
              if (isDeckMode) {
                setDeckActiveIndex(safeIdx);
                setDeckElapsedSec(0);
                if (replyList.length > 1) {
                  setMiniDeckIndex((safeIdx + 1) % replyList.length);
                }
              } else {
                handleOpenDeckFromComments(safeIdx);
              }
            }}
            activeOpacity={0.8}
          >
            <VideoIcon size={12} color="#22C55E" fill="#22C55E" style={{ marginRight: 3.5 }} />
            <Text style={styles.deckBadgeText}>
              {`${safeIdx + 1}/${replyList.length}`}
            </Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    );
  };

  // =========================================================================
  // 2. RENDER 3D STACKED CARD DECK (Matching user's reference video 200%)
  // Cards are physically stacked on top of one another ("oka danimida inkoti unnay")
  // Swiping horizontally reveals them one-by-one from the stack.
  // =========================================================================
  const renderDeckCard = (item: any, index: number, diff: number) => {
    const isActive = diff === 0;

    let cardTransform: any[] = [];
    let cardOpacity: any = 1;
    let cardZIndex = 10;

    if (isActive) {
      cardZIndex = 40;
      cardTransform = [
        { translateX: deckPanX },
        {
          rotate: deckPanX.interpolate({
            inputRange: [-300, 0, 300],
            outputRange: ['-5deg', '0deg', '5deg'],
            extrapolate: 'clamp',
          }),
        },
        {
          scale: deckPanX.interpolate({
            inputRange: [-300, 0, 300],
            outputRange: [0.96, 1, 0.96],
            extrapolate: 'clamp',
          }),
        },
      ];
      cardOpacity = deckPanX.interpolate({
        inputRange: [-320, -180, 0, 180, 320],
        outputRange: [0.45, 0.96, 1, 0.96, 0.45],
        extrapolate: 'clamp',
      });
    } else if (diff === 1) {
      cardZIndex = 30;
      cardTransform = [
        {
          translateX: deckPanX.interpolate({
            inputRange: [-250, 0],
            outputRange: [0, 26],
            extrapolate: 'clamp',
          }),
        },
        {
          scale: deckPanX.interpolate({
            inputRange: [-250, 0],
            outputRange: [1, 0.94],
            extrapolate: 'clamp',
          }),
        },
      ];
      cardOpacity = deckPanX.interpolate({
        inputRange: [-250, 0],
        outputRange: [1, 0.88],
        extrapolate: 'clamp',
      });
    } else if (diff === 2) {
      cardZIndex = 20;
      cardTransform = [
        {
          translateX: deckPanX.interpolate({
            inputRange: [-250, 0],
            outputRange: [26, 46],
            extrapolate: 'clamp',
          }),
        },
        {
          scale: deckPanX.interpolate({
            inputRange: [-250, 0],
            outputRange: [0.94, 0.88],
            extrapolate: 'clamp',
          }),
        },
      ];
      cardOpacity = deckPanX.interpolate({
        inputRange: [-250, 0],
        outputRange: [0.88, 0.68],
        extrapolate: 'clamp',
      });
    } else if (diff === 3) {
      cardZIndex = 10;
      cardTransform = [
        {
          translateX: deckPanX.interpolate({
            inputRange: [-250, 0],
            outputRange: [46, 62],
            extrapolate: 'clamp',
          }),
        },
        {
          scale: deckPanX.interpolate({
            inputRange: [-250, 0],
            outputRange: [0.88, 0.82],
            extrapolate: 'clamp',
          }),
        },
      ];
      cardOpacity = deckPanX.interpolate({
        inputRange: [-250, 0],
        outputRange: [0.68, 0.45],
        extrapolate: 'clamp',
      });
    } else if (diff === -1) {
      cardZIndex = 30;
      cardTransform = [
        {
          translateX: deckPanX.interpolate({
            inputRange: [0, 250],
            outputRange: [-26, 0],
            extrapolate: 'clamp',
          }),
        },
        {
          scale: deckPanX.interpolate({
            inputRange: [0, 250],
            outputRange: [0.94, 1],
            extrapolate: 'clamp',
          }),
        },
      ];
      cardOpacity = deckPanX.interpolate({
        inputRange: [0, 250],
        outputRange: [0.88, 1],
        extrapolate: 'clamp',
      });
    } else if (diff === -2) {
      cardZIndex = 20;
      cardTransform = [
        {
          translateX: deckPanX.interpolate({
            inputRange: [0, 250],
            outputRange: [-46, -26],
            extrapolate: 'clamp',
          }),
        },
        {
          scale: deckPanX.interpolate({
            inputRange: [0, 250],
            outputRange: [0.88, 0.94],
            extrapolate: 'clamp',
          }),
        },
      ];
      cardOpacity = deckPanX.interpolate({
        inputRange: [0, 250],
        outputRange: [0.68, 0.88],
        extrapolate: 'clamp',
      });
    } else if (diff === -3) {
      cardZIndex = 10;
      cardTransform = [
        {
          translateX: deckPanX.interpolate({
            inputRange: [0, 250],
            outputRange: [-62, -46],
            extrapolate: 'clamp',
          }),
        },
        {
          scale: deckPanX.interpolate({
            inputRange: [0, 250],
            outputRange: [0.82, 0.88],
            extrapolate: 'clamp',
          }),
        },
      ];
      cardOpacity = deckPanX.interpolate({
        inputRange: [0, 250],
        outputRange: [0.45, 0.68],
        extrapolate: 'clamp',
      });
    }

    return (
      <Animated.View
        key={item.id}
        style={[
          styles.stackedDeckCardWrapper,
          {
            zIndex: cardZIndex,
            opacity: cardOpacity,
            transform: cardTransform,
          },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.floatingDeckCard,
            {
              borderColor: isActive
                ? 'rgba(255, 255, 255, 0.22)'
                : 'rgba(255, 255, 255, 0.12)',
              shadowColor: '#000000',
            },
          ]}
          {...(Platform.OS === 'web'
            ? ({
                onPointerDown: (e: any) => captureWebPointerCoords(e, lastWebDeckTapCoordsRef),
              } as any)
            : {})}
          onPress={(e: any) => {
            if (isActive) {
              const now = Date.now();
              const tapWindowMs = Platform.OS === 'web' ? 360 : 260;
              if (now - lastDeckTapRef.current < tapWindowMs) {
                lastDeckTapRef.current = 0;
                if (singleDeckTapTimerRef.current) {
                  clearTimeout(singleDeckTapTimerRef.current);
                  singleDeckTapTimerRef.current = null;
                }
                const { x, y } = resolveTapCoords(e, lastWebDeckTapCoordsRef, 155, 215);
                const burstId = `deck_${item.id}_${now}_${Math.random().toString(36).slice(2, 6)}`;
                setDeckHeartBursts((prev) => [...prev.slice(-4), { id: burstId, videoId: item.id, x, y }]);
                ensureDeckLike(item, index);
              } else {
                lastDeckTapRef.current = now;
                if (singleDeckTapTimerRef.current) clearTimeout(singleDeckTapTimerRef.current);
                singleDeckTapTimerRef.current = setTimeout(() => {
                  singleDeckTapTimerRef.current = null;
                  setIsDeckPaused((prev) => !prev);
                }, tapWindowMs);
              }
            } else if (diff > 0) {
              nextCard();
            } else {
              prevCard();
            }
          }}
          activeOpacity={isActive ? 0.95 : 0.85}
        >
          {/* Double-Tap Cyan-Pink Gradient Heart Bursts on Video Comment Card */}
          {isActive &&
            deckHeartBursts
              .filter((b) => b.videoId === item.id)
              .map((burst) => (
                <DoubleTapHeartBurst
                  key={burst.id}
                  x={burst.x}
                  y={burst.y}
                  onComplete={() => {
                    setDeckHeartBursts((prev) => prev.filter((b) => b.id !== burst.id));
                  }}
                />
              ))}
          {/* Card Media Preview (Sharp on all cards, transparent video so thumbnails never go black) */}
          {item.thumbnailUrl ? (
            <Image
              source={{ uri: item.thumbnailUrl }}
              style={StyleSheet.absoluteFillObject}
              resizeMode="cover"
            />
          ) : !isActive && Platform.OS === 'web' && item.videoUrl ? (
            // @ts-ignore web video frame preview when thumbnailUrl is missing
            <video
              src={`${item.videoUrl}#t=0.5`}
              muted
              playsInline
              preload="metadata"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                pointerEvents: 'none',
                backgroundColor: 'transparent',
              }}
            />
          ) : null}
          {!isActive && (
            <View
              style={[StyleSheet.absoluteFillObject, { backgroundColor: 'rgba(10, 8, 20, 0.22)' }]}
              pointerEvents="none"
            />
          )}

          {isActive && (
            Platform.OS === 'web' ? (
              // @ts-ignore
              <video
                key={`deck-${item.id}`}
                src={item.videoUrl}
                poster={item.thumbnailUrl || undefined}
                autoPlay={isDeckMode && isVisible && appState === 'active' && !isDeckPaused && !hasOverlayModalOpen}
                loop
                preload="auto"
                muted={isMuted || !isDeckMode || !isVisible || hasOverlayModalOpen}
                playsInline
                onLoadStart={() => {
                  lastDeckPosByIdRef.current[item.id] = -1;
                  setDeckBufferingById((prev) => ({ ...prev, [item.id]: true }));
                }}
                onWaiting={(e: any) => {
                  const el = e?.currentTarget;
                  if (el && !el.paused && el.readyState < 3) {
                    setDeckBufferingById((prev) => ({ ...prev, [item.id]: true }));
                  }
                }}
                onLoadedData={(e: any) => {
                  setDeckBufferingById((prev) => ({ ...prev, [item.id]: false }));
                  const el = e?.currentTarget;
                  if (isDeckMode && isVisible && appState === 'active' && !isDeckPaused && !hasOverlayModalOpen && el?.paused) {
                    safePlayWebVideo(el);
                  }
                }}
                onCanPlay={(e: any) => {
                  setDeckBufferingById((prev) => ({ ...prev, [item.id]: false }));
                  const el = e?.currentTarget;
                  if (isDeckMode && isVisible && appState === 'active' && !isDeckPaused && !hasOverlayModalOpen && el?.paused) {
                    safePlayWebVideo(el);
                  }
                }}
                onPlaying={() => {
                  setDeckBufferingById((prev) => ({ ...prev, [item.id]: false }));
                }}
                onError={() => {
                  setDeckBufferingById((prev) => ({ ...prev, [item.id]: false }));
                }}
                onTimeUpdate={(e: any) => {
                  setDeckBufferingById((prev) => (prev[item.id] ? { ...prev, [item.id]: false } : prev));
                  const el = e?.currentTarget;
                  if (el && Number.isFinite(el.currentTime)) {
                    setDeckElapsedSec(Math.floor(el.currentTime));
                  }
                }}
                ref={(el: any) => {
                  deckVideoRef.current = el;
                  if (!el) return;
                  const canPlayDeck = isDeckMode && isVisible && appState === 'active' && !isDeckPaused && !hasOverlayModalOpen;
                  el.muted = isMuted || !canPlayDeck;
                  if (canPlayDeck && el.paused) {
                    safePlayWebVideo(el);
                  } else if (!canPlayDeck && !el.paused) {
                    el.pause?.();
                  }
                }}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  backgroundColor: 'transparent',
                }}
              />
            ) : isActive ? (
              <Video
                source={{ uri: item.videoUrl }}
                style={[StyleSheet.absoluteFillObject, { width: '100%', height: '100%', overflow: 'hidden' }]}
                videoStyle={{ width: '100%', height: '100%', objectFit: 'contain' } as any}
                resizeMode={ResizeMode.CONTAIN}
                shouldPlay={isDeckMode && isVisible && appState === 'active' && !isDeckPaused && !hasOverlayModalOpen}
                isLooping
                isMuted={isMuted || !isDeckMode || !isVisible || hasOverlayModalOpen}
                useNativeControls={false}
                onLoadStart={() => {
                  lastDeckPosByIdRef.current[item.id] = -1;
                  setDeckBufferingById((prev) => ({ ...prev, [item.id]: true }));
                }}
                onReadyForDisplay={() => {
                  setDeckBufferingById((prev) => ({ ...prev, [item.id]: false }));
                }}
                onError={() => {
                  setDeckBufferingById((prev) => ({ ...prev, [item.id]: false }));
                }}
                onPlaybackStatusUpdate={(st: any) => {
                  if (st?.isLoaded) {
                    const pos = typeof st.positionMillis === 'number' ? st.positionMillis : 0;
                    const prevPos = lastDeckPosByIdRef.current[item.id] ?? -1;
                    const isAdvancing = pos > prevPos && pos > 0;
                    lastDeckPosByIdRef.current[item.id] = pos;
                    const shouldShowLoader = Boolean(st.isBuffering) && !isAdvancing && !isDeckPaused;
                    setDeckBufferingById((prev) =>
                      prev[item.id] === shouldShowLoader
                        ? prev
                        : { ...prev, [item.id]: shouldShowLoader }
                    );
                    if (typeof st.positionMillis === 'number') {
                      setDeckElapsedSec(Math.floor(pos / 1000));
                    }
                  }
                }}
              />
            ) : null
          )}

          {isActive && deckBufferingById[item.id] && (
            <VideoSkeletonLoader variant="card" />
          )}

          {/* Vignette */}
          <LinearGradient
            colors={['rgba(0,0,0,0.65)', 'transparent', 'rgba(0,0,0,0.88)']}
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
          />

          {/* Center Play Indicator on Active Card when paused */}
          {isActive && isDeckPaused && (
            <View style={styles.centerPlayPauseOverlay} pointerEvents="none">
              <GradientPlayIcon size={64} />
            </View>
          )}

          {/* Top Bar on Active Card (avatar + ↩ @creator + 2x2 Grid + Mute) */}
          {isActive && (
            <View style={styles.deckCardTopBar}>
              <View style={[styles.deckCardUserRow, { flex: 1, minWidth: 0, marginRight: 8 }]}>
                <TouchableOpacity
                  onPress={() => {
                    if (deckSource === 'comments') {
                      handleCloseDeckToComments();
                    } else {
                      setIsDeckMode(false);
                    }
                  }}
                  activeOpacity={0.7}
                  style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 4, flexShrink: 0 }}
                >
                  {item.user?.avatarUrl ? (
                    <Image source={{ uri: item.user.avatarUrl }} style={styles.deckCardTopAvatar} />
                  ) : null}
                  <Undo2 size={13} color="#FFFFFF" style={{ marginRight: 4 }} />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => onOpenProfile && onOpenProfile(item.user.username)}
                  activeOpacity={0.7}
                  style={{ flexShrink: 1, minWidth: 0 }}
                >
                  <Text
                    style={styles.deckCardUsername}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    @{item.user.username}
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0 }}>
                {/* Delete Video Comment (available to reply author AND parent reel owner) */}
                {deckSource === 'comments' &&
                  authUser?.id &&
                  ((item.user?.id && item.user.id === authUser.id) ||
                    (videos[currentIndex]?.user?.id && videos[currentIndex].user.id === authUser.id)) && (
                    <TouchableOpacity
                      style={[
                        styles.deckCardMuteBtn,
                        {
                          marginRight: 6,
                          backgroundColor: 'rgba(239, 68, 68, 0.82)',
                          borderColor: 'rgba(255, 255, 255, 0.25)',
                        },
                      ]}
                      onPress={() => {
                        const vidId = videos[currentIndex]?.id;
                        if (!vidId) return;
                        const runDelete = async () => {
                          try {
                            const res = await deleteVideoReply(vidId, item.id);
                            if (res?.success) {
                              const remaining = (repliesByVideoId[vidId] || []).filter((r) => r.id !== item.id);
                              setRepliesByVideoId((prev) => ({ ...prev, [vidId]: remaining }));
                              setVideos((prev) =>
                                prev.map((v) =>
                                  v.id === vidId
                                    ? { ...v, commentCount: res.commentCount ?? Math.max(0, (v.commentCount || 1) - 1) }
                                    : v
                                )
                              );
                              if (remaining.length === 0) {
                                setIsDeckMode(false);
                              } else {
                                const nextIdx = Math.min(deckActiveIndex, remaining.length - 1);
                                setDeckActiveIndex(nextIdx);
                                setMiniDeckIndex(nextIdx);
                              }
                              showToastNotice('Deleted video reply');
                            } else {
                              showToastNotice(res?.message || 'Failed to delete video reply');
                            }
                          } catch (err: any) {
                            showToastNotice(err?.response?.data?.message || 'Failed to delete video reply');
                          }
                        };
                        if (Platform.OS === 'web') {
                          if (typeof window !== 'undefined' && window.confirm('Delete this video comment?')) {
                            runDelete();
                          }
                        } else {
                          Alert.alert('Delete Video Comment', 'Are you sure you want to delete this video comment?', [
                            { text: 'Cancel', style: 'cancel' },
                            { text: 'Delete', style: 'destructive', onPress: runDelete },
                          ]);
                        }
                      }}
                      activeOpacity={0.8}
                    >
                      <Trash2 size={14} color="#FFFFFF" />
                    </TouchableOpacity>
                  )}

                {/* 2x2 Grid Button -> Opens all Video Replies Grid */}
                <TouchableOpacity
                  style={[styles.deckCardMuteBtn, { marginRight: 8 }]}
                  onPress={() => {
                    setIsDeckMode(false);
                    setIsPaused(true);
                    setIsVideoCommentsOpen(true);
                  }}
                  activeOpacity={0.8}
                >
                  <VideoRepliesStackIcon size={16} color="#FFFFFF" strokeWidth={2} />
                </TouchableOpacity>

                {/* Volume Button */}
                <TouchableOpacity
                  style={styles.deckCardMuteBtn}
                  onPress={toggleGlobalMute}
                  activeOpacity={0.8}
                >
                  {isMuted ? (
                    <VolumeX size={15} color="#FFFFFF" />
                  ) : (
                    <Volume2 size={15} color="#FFFFFF" />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Bottom Meta on Active Card */}
          {isActive && (
            <View style={styles.deckCardBottomMeta}>
              <View style={styles.deckCardCreatorRow}>
                <TouchableOpacity
                  onPress={() => onOpenProfile && onOpenProfile(item.user.username)}
                  activeOpacity={0.8}
                >
                  <Image source={{ uri: item.user.avatarUrl }} style={styles.deckCardAvatar} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <TouchableOpacity
                    onPress={() => onOpenProfile && onOpenProfile(item.user.username)}
                    activeOpacity={0.8}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Text style={styles.deckCardCreatorName}>{item.user.username}</Text>
                      <Text style={styles.deckCardTimeAgo}>• {item.timeAgo || '5d'}</Text>
                    </View>
                  </TouchableOpacity>
                  {item.caption ? (
                    <Text style={styles.deckCardCaption} numberOfLines={2}>
                      {item.caption}
                    </Text>
                  ) : null}
                </View>
                <TouchableOpacity
                  onPress={(e: any) => {
                    e?.stopPropagation?.();
                    toggleDeckLike(item, index);
                  }}
                  style={styles.deckCardLikeBtn}
                  activeOpacity={0.75}
                >
                  <Heart
                    size={22}
                    color={item.isLiked ? '#EF4444' : '#FFFFFF'}
                    fill={item.isLiked ? '#EF4444' : 'none'}
                  />
                  <Text style={styles.deckCardLikeCount}>
                    {(item.likeCount ?? 0) > 999 ? `${((item.likeCount ?? 0) / 1000).toFixed(1)}K` : (item.likeCount ?? 0)}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </TouchableOpacity>
      </Animated.View>
    );
  };

  // Fetch real video replies whenever the active reel changes
  useEffect(() => {
    const activeVid = videos[currentIndex];
    if (!activeVid?.id || String(activeVid.id).startsWith('deck-')) {
      return;
    }
    let cancelled = false;
    const needsLoader =
      repliesByVideoId[activeVid.id] === undefined && (activeVid.commentCount ?? 0) > 0;
    if (needsLoader) {
      setLoadingRepliesById((prev) => ({ ...prev, [activeVid.id]: true }));
    }
    fetchVideoReplies(activeVid.id)
      .then((list) => {
        if (!cancelled) {
          const arr = Array.isArray(list) ? list : [];
          setRepliesByVideoId((prev) => ({
            ...prev,
            [activeVid.id]: arr,
          }));
          arr.slice(0, 2).forEach((r: any) => {
            if (r?.thumbnailUrl && typeof Image.prefetch === 'function') {
              Image.prefetch(r.thumbnailUrl).catch(() => {});
            }
          });
        }
      })
      .catch(() => {
        if (!cancelled && repliesByVideoId[activeVid.id] === undefined) {
          setRepliesByVideoId((prev) => ({
            ...prev,
            [activeVid.id]: [],
          }));
        }
      })
      .finally(() => {
        setLoadingRepliesById((prev) =>
          prev[activeVid.id] ? { ...prev, [activeVid.id]: false } : prev
        );
      });

    // Prefetch replies & thumbnails for the next 2 reels so swiping shows video comments immediately
    const upcoming = [videos[currentIndex + 1], videos[currentIndex + 2]].filter(
      (v) =>
        v?.id &&
        !String(v.id).startsWith('deck-') &&
        (v.commentCount ?? 0) > 0 &&
        repliesByVideoId[v.id] === undefined
    );
    upcoming.forEach((nextVid) => {
      fetchVideoReplies(nextVid.id)
        .then((list) => {
          if (cancelled) return;
          const arr = Array.isArray(list) ? list : [];
          setRepliesByVideoId((prev) =>
            prev[nextVid.id] !== undefined ? prev : { ...prev, [nextVid.id]: arr }
          );
          arr.slice(0, 2).forEach((r: any) => {
            if (r?.thumbnailUrl && typeof Image.prefetch === 'function') {
              Image.prefetch(r.thumbnailUrl).catch(() => {});
            }
          });
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [currentIndex, videos[currentIndex]?.id]);

  // Render cards in order from back-to-front so DOM layering is 100% physically stacked
  const renderStackedCards = () => {
    const deckList = activeDeckList;
    const list: { item: any; index: number; diff: number }[] = [];

    // Right peeking cards (diff > 0): render from furthest (diff = 3) to closest (diff = 1)
    if (deckActiveIndex + 3 < deckList.length) {
      list.push({ item: deckList[deckActiveIndex + 3], index: deckActiveIndex + 3, diff: 3 });
    }
    if (deckActiveIndex + 2 < deckList.length) {
      list.push({ item: deckList[deckActiveIndex + 2], index: deckActiveIndex + 2, diff: 2 });
    }
    if (deckActiveIndex + 1 < deckList.length) {
      list.push({ item: deckList[deckActiveIndex + 1], index: deckActiveIndex + 1, diff: 1 });
    }
    // Left peeking cards (diff < 0): render from furthest (diff = -3) to closest (diff = -1)
    if (deckActiveIndex - 3 >= 0) {
      list.push({ item: deckList[deckActiveIndex - 3], index: deckActiveIndex - 3, diff: -3 });
    }
    if (deckActiveIndex - 2 >= 0) {
      list.push({ item: deckList[deckActiveIndex - 2], index: deckActiveIndex - 2, diff: -2 });
    }
    if (deckActiveIndex - 1 >= 0) {
      list.push({ item: deckList[deckActiveIndex - 1], index: deckActiveIndex - 1, diff: -1 });
    }
    // Top active card (diff = 0)
    if (deckActiveIndex < deckList.length) {
      list.push({ item: deckList[deckActiveIndex], index: deckActiveIndex, diff: 0 });
    }

    return list.map(({ item, index, diff }) => renderDeckCard(item, index, diff));
  };

  return (
    <View
      style={[styles.container, !isDark && { backgroundColor: colors.background }]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        const innerH = Math.max(400, height - 60);
        if (innerH > 0 && innerH !== containerHeight) {
          setContainerHeight(innerH);
        }
        if (width > 0 && width !== containerWidth) {
          setContainerWidth(width);
        }
      }}
    >
      {/* 1. TOP HEADER BAR */}
      <View style={styles.topHeaderBar}>
          {/* Left: Transparent Besides Logo (or Close pill when viewing focused Reel) */}
          {focusedVideoId && onClearFocus ? (
            <TouchableOpacity
              style={[styles.logoCircleWrapper, { borderColor: 'rgba(255,255,255,0.28)' }]}
              onPress={() => {
                onClearFocus();
                setCurrentIndex(0);
                flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
              }}
              activeOpacity={0.8}
            >
              <X size={18} color="#FFFFFF" strokeWidth={2.5} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.logoCircleWrapper} activeOpacity={0.8}>
              <Image
                source={require('../../assets/logo.png')}
                style={styles.headerLogoImg}
                resizeMode="contain"
              />
            </TouchableOpacity>
          )}

          {/* Center: Following | For You Switcher (Clean minimal text + underline) */}
          <View style={styles.segmentedSwitcher}>
            <TouchableOpacity
              style={[
                styles.switchTab,
                activeTab === 'following' && styles.switchTabActive,
              ]}
              onPress={() => setActiveTab('following')}
              activeOpacity={0.8}
            >
              <Text style={activeTab === 'following' ? styles.activeTabText : styles.inactiveTabText}>
                Following
              </Text>
              {activeTab === 'following' && <View style={styles.activeTabUnderline} />}
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.switchTab,
                activeTab === 'for_you' && styles.switchTabActive,
              ]}
              onPress={() => setActiveTab('for_you')}
              activeOpacity={0.8}
            >
              <Text style={activeTab === 'for_you' ? styles.activeTabText : styles.inactiveTabText}>
                For You
              </Text>
              {activeTab === 'for_you' && <View style={styles.activeTabUnderline} />}
            </TouchableOpacity>
          </View>

          {/* Right: Search & Bell Buttons */}
          <View style={styles.rightTopButtons}>
            <TouchableOpacity
              style={styles.topCircleIconBtn}
              onPress={onOpenSearch}
              activeOpacity={0.8}
            >
              <Search size={21} color="#FFFFFF" strokeWidth={2.1} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.topCircleIconBtn, { position: 'relative' }]}
              onPress={() => {
                setHasUnreadNotif(false);
                setPopupNotif(null);
                (onOpenNotifications || onOpenChat)();
              }}
              activeOpacity={0.8}
            >
              <Bell size={21} color="#FFFFFF" strokeWidth={2.1} />
              {hasUnreadNotif && (
                <View
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 7,
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: '#EF4444',
                    borderWidth: 1.5,
                    borderColor: '#0E0A14',
                  }}
                />
              )}
            </TouchableOpacity>
          </View>
        </View>

      {/* Live New Reels Available Pill (real-time Socket.IO feed:new) */}
      {hasNewFeedBanner && !popupNotif && (
        <TouchableOpacity
          activeOpacity={0.88}
          onPress={() => {
            setHasNewFeedBanner(false);
            void handleRefreshFeed();
          }}
          style={{
            position: 'absolute',
            top: 64,
            alignSelf: 'center',
            zIndex: 145,
            backgroundColor: 'rgba(224, 40, 125, 0.92)',
            paddingHorizontal: 16,
            paddingVertical: 8,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: 'rgba(255, 255, 255, 0.25)',
            shadowColor: '#000',
            shadowOpacity: 0.4,
            shadowRadius: 8,
          }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' }}>
            ↑ New Reels available • Tap to refresh
          </Text>
        </TouchableOpacity>
      )}

      {/* Live In-App Pop-Up Notification Banner */}
      {popupNotif && (
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => {
            setHasUnreadNotif(false);
            setPopupNotif(null);
            (onOpenNotifications || onOpenChat)();
          }}
          style={{
            position: 'absolute',
            top: 64,
            left: 16,
            right: 16,
            zIndex: 150,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            backgroundColor: 'rgba(18, 13, 32, 0.96)',
            paddingHorizontal: 14,
            paddingVertical: 11,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: 'rgba(224, 40, 125, 0.55)',
            shadowColor: '#000',
            shadowOpacity: 0.45,
            shadowRadius: 12,
          }}
        >
          <View
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              backgroundColor: 'rgba(224, 40, 125, 0.2)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Bell size={16} color="#F472B6" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }} numberOfLines={1}>
              {popupNotif.title}
            </Text>
            <Text style={{ color: '#CBD5E1', fontSize: 12, marginTop: 1 }} numberOfLines={2}>
              {popupNotif.body}
            </Text>
          </View>
          <TouchableOpacity onPress={() => setPopupNotif(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <X size={16} color="#94A3B8" />
          </TouchableOpacity>
        </TouchableOpacity>
      )}

      {/* Floating Besides-Themed Glass Feedback Toast */}
      {followToast && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: 92,
            alignSelf: 'center',
            zIndex: 120,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            backgroundColor: 'rgba(15, 11, 26, 0.9)',
            paddingHorizontal: 14,
            paddingVertical: 8,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: followToast.isError
              ? 'rgba(239, 68, 68, 0.55)'
              : 'rgba(224, 40, 125, 0.5)',
            shadowColor: followToast.isError ? '#EF4444' : '#E0287D',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.35,
            shadowRadius: 10,
            elevation: 8,
          }}
        >
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: 4,
              backgroundColor: followToast.isError ? '#EF4444' : '#00F2FE',
            }}
          />
          <Text style={{ color: '#F8FAFC', fontSize: 12, fontWeight: '700', letterSpacing: 0.2 }}>
            {followToast.text}
          </Text>
        </View>
      )}

      {/* Top category filter pills removed per updated Reels UI */}

      {/* 2. FULL-SCREEN VERTICAL REEL FEED (Dedicated strictly to real Video Reels) */}
      {loadingFeed && videos.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0B0814' }}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={{ color: '#94A3B8', fontSize: 13, marginTop: 12, fontWeight: '600' }}>
            Loading Reels...
          </Text>
        </View>
      ) : videos.length === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, backgroundColor: '#0B0814' }}>
          <Text style={{ color: '#FFFFFF', fontSize: 17, fontWeight: '800', marginBottom: 8 }}>
            {activeTab === 'following' ? 'No Following Reels Yet' : 'No Reels Yet'}
          </Text>
          <Text style={{ color: '#94A3B8', fontSize: 13, textAlign: 'center', marginBottom: 18 }}>
            {activeTab === 'following'
              ? 'Follow creators on For You or Explore to see their Reels here.'
              : 'Tap the + button below to upload or record your first Reel.'}
          </Text>
          {activeTab === 'following' && (
            <TouchableOpacity
              onPress={() => setActiveTab('for_you')}
              style={{ paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20, backgroundColor: colors.primary }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>Browse For You</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <FlatList
          ref={flatListRef}
          data={videos}
          renderItem={renderVideoItem}
          keyExtractor={(item) => item.id}
          extraData={`${currentIndex}-${isPaused}-${isMuted}-${isDeckMode}-${isVisible}`}
          pagingEnabled
          showsVerticalScrollIndicator={false}
          getItemLayout={(_, index) => {
            const h = containerHeight > 0 ? containerHeight : 660;
            return { length: h, offset: h * index, index };
          }}
          onScrollToIndexFailed={({ index }) => {
            const h = containerHeight > 0 ? containerHeight : 660;
            setTimeout(() => {
              flatListRef.current?.scrollToOffset({ offset: h * index, animated: false });
            }, 100);
          }}
          snapToInterval={containerHeight > 0 ? containerHeight : 660}
          snapToAlignment="start"
          decelerationRate="fast"
          viewabilityConfig={viewabilityConfig}
          onViewableItemsChanged={onViewableItemsChanged}
          refreshControl={
            <RefreshControl
              refreshing={refreshingFeed}
              onRefresh={handleRefreshFeed}
              tintColor={colors.primary}
              colors={[colors.primary, '#00D2FF']}
              progressBackgroundColor="#14111D"
            />
          }
          windowSize={5}
          initialNumToRender={3}
          maxToRenderPerBatch={3}
          removeClippedSubviews={Platform.OS !== 'web'}
          style={styles.flatList}
        />
      )}

      {/* 3. 3D STACKED CARD DECK OVERLAY (Cards physically stacked on top of each other) */}
      {isDeckMode && (
        <View style={styles.deckModeOverlay}>
          {/* Semi-transparent Dimmer: tapping outside resumes the current Reel */}
          <TouchableOpacity
            style={styles.deckBackdropDimmer}
            onPress={() => {
              setIsDeckMode(false);
              setIsVideoCommentsOpen(false);
              setIsPaused(false);
            }}
            activeOpacity={1}
          />

          {/* Interactive Stacked Cards Area */}
          <View style={styles.deckCarouselWrapper} {...panResponder.panHandlers}>
            <View style={styles.stackedDeckContainer}>
              {renderStackedCards()}
            </View>
          </View>

          {/* Bottom Deck Indicator Pill (Directly below the main Deck Card) */}
          <TouchableOpacity
            style={styles.deckResumeIndicator}
            onPress={() => {
              if (deckSource === 'comments') {
                setIsDeckMode(false);
                setIsVideoCommentsOpen(false);
                setIsPaused(false);
              } else {
                handleSelectReelFromDeck(deckActiveIndex);
              }
            }}
            activeOpacity={0.85}
          >
            <View style={styles.deckIndicatorRow}>
              <Text style={{ fontWeight: '900', color: '#FFFFFF', fontSize: 12 }}>
                {`${deckActiveIndex + 1}/${Math.max(1, activeDeckList.length)}`}
              </Text>
              <Text style={styles.deckResumeDot}> • </Text>
              <Undo2 size={12} color="#CBD5E1" style={{ marginRight: 4 }} />
              <Text style={styles.deckResumeText} numberOfLines={1}>
                {`Tap the Reel to resume • ${Math.floor(deckElapsedSec / 60)}:${String(deckElapsedSec % 60).padStart(2, '0')}`}
              </Text>
            </View>
          </TouchableOpacity>

          {/* Mini preview deck inside Deck Mode Overlay beside resume pill */}
          {!selectedVideoForReply && !isVideoCommentsOpen && !selectedVideoForComments && (
            renderMiniPreviewDeck()
          )}
        </View>
      )}

      {/* 5. VIDEO COMMENTS 3-COLUMN MODAL */}
      <VideoCommentsModal
        visible={isVideoCommentsOpen}
        parentVideo={videos[currentIndex]}
        replies={currentVideoReplies}
        currentUserId={authUser?.id}
        currentViewingIndex={isDeckMode ? deckActiveIndex : -1}
        onClose={() => setIsVideoCommentsOpen(false)}
        onSelectReply={(index) => {
          setIsVideoCommentsOpen(false);
          handleOpenDeckFromComments(index);
        }}
        onOpenRecordReply={() => {
          setIsVideoCommentsOpen(false);
          setSelectedVideoForReply(videos[currentIndex]);
        }}
        onEditReply={async (replyId, nextCaption) => {
          const vidId = videos[currentIndex]?.id;
          if (!vidId) return;
          const res = await updateVideoReply(vidId, replyId, nextCaption);
          if (res?.success) {
            setRepliesByVideoId((prev) => ({
              ...prev,
              [vidId]: (prev[vidId] || []).map((r) =>
                r.id === replyId ? { ...r, caption: res.reply?.caption ?? nextCaption } : r
              ),
            }));
            showToastNotice('Updated video reply');
          }
        }}
        onDeleteReply={async (replyId) => {
          const vidId = videos[currentIndex]?.id;
          if (!vidId) return;
          try {
            const res = await deleteVideoReply(vidId, replyId);
            if (res?.success) {
              setRepliesByVideoId((prev) => ({
                ...prev,
                [vidId]: (prev[vidId] || []).filter((r) => r.id !== replyId),
              }));
              setVideos((prev) =>
                prev.map((v) =>
                  v.id === vidId
                    ? { ...v, commentCount: res.commentCount ?? Math.max(0, (v.commentCount || 1) - 1) }
                    : v
                )
              );
              showToastNotice('Deleted video reply');
            } else {
              showToastNotice(res?.message || 'Failed to delete video reply');
            }
          } catch (err: any) {
            showToastNotice(err?.response?.data?.message || 'Failed to delete video reply');
          }
        }}
      />

      {/* 6. NEW VIDEO REPLY MODAL */}
      {selectedVideoForReply && (
        <NewReplyModal
          visible={true}
          video={selectedVideoForReply}
          onClose={() => setSelectedVideoForReply(null)}
          onReplyPosted={(reply, nextCommentCount) => {
            if (!reply) return;
            trackInteractionEvent({ targetType: 'video', targetId: reply.videoId, eventType: 'reply_create' });
            setRepliesByVideoId((prev) => ({
              ...prev,
              [reply.videoId]: [reply, ...(prev[reply.videoId] || [])],
            }));
            setVideos((prev) =>
              prev.map((v) =>
                v.id === reply.videoId
                  ? { ...v, commentCount: nextCommentCount ?? (v.commentCount || 0) + 1 }
                  : v
              )
            );
          }}
        />
      )}

      {/* 7. COMMENTS MODAL */}
      {selectedVideoForComments && (
        <CommentsModal
          visible={true}
          video={selectedVideoForComments}
          onClose={() => setSelectedVideoForComments(null)}
          onOpenRecordReply={() => {
            const target = selectedVideoForComments;
            setSelectedVideoForComments(null);
            setSelectedVideoForReply(target);
          }}
        />
      )}

      {/* 8. SHARE REEL TO CHAT MODAL */}
      <ShareReelModal
        visible={Boolean(selectedVideoForShare)}
        video={selectedVideoForShare}
        onClose={() => setSelectedVideoForShare(null)}
        onShared={(_convId, nextShareCount) => {
          const targetId = selectedVideoForShare?.id;
          if (!targetId) return;
          trackInteractionEvent({ targetType: 'video', targetId, eventType: 'share' });
          setVideos((prev) =>
            prev.map((v) =>
              v.id === targetId
                ? {
                    ...v,
                    shareCount:
                      typeof nextShareCount === 'number'
                        ? nextShareCount
                        : (v.shareCount || 0) + 1,
                  }
                : v
            )
          );
          setSelectedVideoForShare((prev: any) =>
            prev && prev.id === targetId
              ? {
                  ...prev,
                  shareCount:
                    typeof nextShareCount === 'number'
                      ? nextShareCount
                      : (prev.shareCount || 0) + 1,
                }
              : prev
          );
        }}
      />

      {/* 9. INSTAGRAM-STYLE THREE-DOTS ACTION SHEET */}
      {menuReel && (
        <View style={styles.reelSheetOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            activeOpacity={1}
            onPress={() => setMenuReel(null)}
          />
          <View
            style={[
              styles.reelSheetCard,
              !isDark && { backgroundColor: '#FFFFFF', borderTopColor: colors.cardBorder },
            ]}
          >
            <View
              style={[
                styles.reelSheetHandle,
                !isDark && { backgroundColor: 'rgba(15, 23, 42, 0.18)' },
              ]}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 15, fontWeight: '800' }}>
                @{menuReel.user?.username || 'reel'}
              </Text>
              <TouchableOpacity onPress={() => setMenuReel(null)}>
                <X size={18} color={isDark ? '#94A3B8' : colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Quick Save / Bookmark */}
            <TouchableOpacity
              style={[styles.reelSheetRow, !isDark && { borderBottomColor: colors.cardBorder }]}
              onPress={() => {
                const idx = videos.findIndex((v) => v.id === menuReel.id);
                if (idx >= 0) toggleSave(idx);
                setMenuReel(null);
              }}
            >
              <Bookmark size={18} color={menuReel.isSaved ? '#F59E0B' : isDark ? '#FFFFFF' : colors.text} />
              <Text style={[styles.reelSheetRowText, !isDark && { color: colors.text }]}>
                {menuReel.isSaved ? 'Remove from Bookmarks' : 'Save Reel'}
              </Text>
            </TouchableOpacity>

            {menuReel.relationshipStatus === 'SELF' || (authUser?.id && menuReel.user?.id === authUser.id) ? (
              <>
                <TouchableOpacity
                  style={[styles.reelSheetRow, !isDark && { borderBottomColor: colors.cardBorder }]}
                  onPress={() => {
                    setEditTitle(menuReel.title || '');
                    setEditCaption(menuReel.caption || '');
                    setEditCategory(menuReel.category || 'General');
                    setEditAudience(menuReel.audience === 'followers' ? 'followers' : 'public');
                    setEditCommentsEnabled(menuReel.commentsEnabled !== false);
                    setEditSharingEnabled(menuReel.sharingEnabled !== false);
                    setEditingReel(menuReel);
                    setMenuReel(null);
                  }}
                >
                  <Edit3 size={18} color={isDark ? '#00F2FE' : '#0284C7'} />
                  <Text style={[styles.reelSheetRowText, !isDark && { color: colors.text }]}>Edit Post</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.reelSheetRow, { borderBottomWidth: 0 }]}
                  onPress={() => {
                    setConfirmDeleteReel(menuReel);
                    setMenuReel(null);
                  }}
                >
                  <Trash2 size={18} color="#EF4444" />
                  <Text style={[styles.reelSheetRowText, { color: isDark ? '#FCA5A5' : '#DC2626' }]}>Delete Reel</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  style={[styles.reelSheetRow, !isDark && { borderBottomColor: colors.cardBorder }]}
                  onPress={() => {
                    const targetId = menuReel.id;
                    trackInteractionEvent({ targetType: 'video', targetId, eventType: 'not_interested' });
                    setVideos((prev) => prev.filter((v) => v.id !== targetId));
                    setMenuReel(null);
                    showToastNotice('Reel hidden from feed');
                  }}
                >
                  <EyeOff size={18} color={isDark ? '#CBD5E1' : colors.textSecondary} />
                  <Text style={[styles.reelSheetRowText, !isDark && { color: colors.text }]}>Not Interested / Hide</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.reelSheetRow, !isDark && { borderBottomColor: colors.cardBorder }]}
                  onPress={() => {
                    setReportingReel(menuReel);
                    setMenuReel(null);
                  }}
                >
                  <Flag size={18} color="#F59E0B" />
                  <Text style={[styles.reelSheetRowText, { color: isDark ? '#FDE68A' : '#D97706' }]}>Report Reel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.reelSheetRow, { borderBottomWidth: 0 }]}
                  onPress={() => {
                    setBlockingUser(menuReel.user);
                    setMenuReel(null);
                  }}
                >
                  <Ban size={18} color="#EF4444" />
                  <Text style={[styles.reelSheetRowText, { color: isDark ? '#FCA5A5' : '#DC2626' }]}>
                    Block / Restrict @{menuReel.user?.username}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      )}

      {/* 10. EDIT OWN REEL MODAL */}
      {editingReel && (
        <View style={styles.centerModalOverlay}>
          <View
            style={[
              styles.centerModalCard,
              { maxWidth: 330 },
              !isDark && { backgroundColor: '#FFFFFF', borderColor: colors.cardBorder },
            ]}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 16, fontWeight: '800' }}>Edit Reel</Text>
              <TouchableOpacity onPress={() => setEditingReel(null)}>
                <X size={18} color={isDark ? '#94A3B8' : colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: isDark ? '#94A3B8' : colors.textSecondary, fontSize: 11.5, marginBottom: 4 }}>Title</Text>
            <TextInput
              value={editTitle}
              onChangeText={setEditTitle}
              placeholder="Optional title..."
              placeholderTextColor={isDark ? '#64748B' : colors.textMuted}
              style={[
                styles.editModalInput,
                !isDark && { backgroundColor: colors.background, borderColor: colors.cardBorder, color: colors.text },
              ]}
            />
            <Text style={{ color: isDark ? '#94A3B8' : colors.textSecondary, fontSize: 11.5, marginBottom: 4, marginTop: 10 }}>Caption</Text>
            <TextInput
              value={editCaption}
              onChangeText={setEditCaption}
              placeholder="Write a caption..."
              placeholderTextColor={isDark ? '#64748B' : colors.textMuted}
              multiline
              style={[
                styles.editModalInput,
                { minHeight: 68, textAlignVertical: 'top' },
                !isDark && { backgroundColor: colors.background, borderColor: colors.cardBorder, color: colors.text },
              ]}
            />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              {(['public', 'followers'] as const).map((aud) => (
                <TouchableOpacity
                  key={aud}
                  onPress={() => setEditAudience(aud)}
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    borderRadius: 10,
                    alignItems: 'center',
                    backgroundColor:
                      editAudience === aud
                        ? isDark
                          ? 'rgba(224,40,125,0.28)'
                          : 'rgba(224,40,125,0.12)'
                        : isDark
                        ? 'rgba(255,255,255,0.06)'
                        : '#F1F5F9',
                    borderWidth: 1,
                    borderColor:
                      editAudience === aud
                        ? colors.primary
                        : isDark
                        ? 'rgba(255,255,255,0.12)'
                        : colors.cardBorder,
                  }}
                >
                  <Text
                    style={{
                      color: editAudience === aud && !isDark ? colors.primary : isDark ? '#FFFFFF' : colors.text,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  >
                    {aud === 'public' ? 'Public' : 'Followers Only'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              {TOPIC_CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                <TouchableOpacity
                  key={cat}
                  onPress={() => setEditCategory(cat)}
                  activeOpacity={0.8}
                  style={{
                    paddingHorizontal: 11,
                    paddingVertical: 6,
                    borderRadius: 12,
                    backgroundColor:
                      editCategory === cat
                        ? colors.primary
                        : isDark
                        ? 'rgba(255,255,255,0.08)'
                        : '#F1F5F9',
                    borderWidth: 1,
                    borderColor:
                      editCategory === cat
                        ? colors.primary
                        : isDark
                        ? 'rgba(255,255,255,0.1)'
                        : colors.cardBorder,
                  }}
                >
                  <Text
                    style={{
                      color: editCategory === cat ? '#FFFFFF' : isDark ? '#FFFFFF' : colors.text,
                      fontSize: 11.5,
                      fontWeight: '700',
                    }}
                  >
                    {cat}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setEditCommentsEnabled((v) => !v)}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, paddingVertical: 4 }}
            >
              <Text style={{ color: isDark ? '#CBD5E1' : colors.text, fontSize: 12.5, fontWeight: '600' }}>Allow Comments</Text>
              <View
                style={{
                  width: 44,
                  height: 24,
                  borderRadius: 12,
                  backgroundColor: editCommentsEnabled ? colors.primary : isDark ? '#334155' : '#CBD5E1',
                  padding: 2,
                  justifyContent: 'center',
                  alignItems: editCommentsEnabled ? 'flex-end' : 'flex-start',
                }}
              >
                <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' }} />
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setEditSharingEnabled((v) => !v)}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, paddingVertical: 4 }}
            >
              <Text style={{ color: isDark ? '#CBD5E1' : colors.text, fontSize: 12.5, fontWeight: '600' }}>Allow Sharing</Text>
              <View
                style={{
                  width: 44,
                  height: 24,
                  borderRadius: 12,
                  backgroundColor: editSharingEnabled ? colors.primary : isDark ? '#334155' : '#CBD5E1',
                  padding: 2,
                  justifyContent: 'center',
                  alignItems: editSharingEnabled ? 'flex-end' : 'flex-start',
                }}
              >
                <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' }} />
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={savingEdit}
              onPress={async () => {
                setSavingEdit(true);
                try {
                  const res = await updateReelMetadata(editingReel.id, {
                    title: editTitle.trim() || null,
                    caption: editCaption.trim(),
                    category: editCategory,
                    audience: editAudience,
                    commentsEnabled: editCommentsEnabled,
                    sharingEnabled: editSharingEnabled,
                  });
                  if (res?.success) {
                    setVideos((prev) =>
                      prev.map((v) =>
                        v.id === editingReel.id
                          ? {
                              ...v,
                              title: res.video?.title ?? (editTitle.trim() || null),
                              caption: res.video?.caption ?? editCaption.trim(),
                              category: editCategory,
                              audience: editAudience,
                              commentsEnabled: editCommentsEnabled,
                              sharingEnabled: editSharingEnabled,
                            }
                          : v
                      )
                    );
                    setEditingReel(null);
                    showToastNotice('Reel updated');
                  } else {
                    showToastNotice(res?.message || 'Failed to update Reel', true);
                  }
                } catch (err: any) {
                  showToastNotice(err?.response?.data?.message || 'Failed to update Reel', true);
                } finally {
                  setSavingEdit(false);
                }
              }}
              style={{ marginTop: 14, borderRadius: 12, overflow: 'hidden' }}
            >
              <LinearGradient
                colors={[colors.gradientStart, colors.gradientEnd]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={{ paddingVertical: 11, alignItems: 'center' }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 11. REPORT REEL REASON MODAL */}
      {reportingReel && (
        <View style={styles.centerModalOverlay}>
          <View
            style={[
              styles.centerModalCard,
              { maxWidth: 320 },
              !isDark && { backgroundColor: '#FFFFFF', borderColor: colors.cardBorder },
            ]}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 16, fontWeight: '800' }}>Report Reel</Text>
              <TouchableOpacity onPress={() => setReportingReel(null)}>
                <X size={18} color={isDark ? '#94A3B8' : colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: isDark ? '#94A3B8' : colors.textSecondary, fontSize: 12.5, marginBottom: 12 }}>
              Why are you reporting this Reel?
            </Text>
            {['Spam or misleading', 'Inappropriate content', 'Harassment or hate speech', 'Copyright infringement'].map((reason) => (
              <TouchableOpacity
                key={reason}
                style={[styles.reelSheetRow, !isDark && { borderBottomColor: colors.cardBorder }]}
                onPress={async () => {
                  const targetId = reportingReel.id;
                  setReportingReel(null);
                  try {
                    await reportVideo(targetId, reason);
                    showToastNotice('Report submitted. Thank you.');
                  } catch {
                    showToastNotice('Could not submit report', true);
                  }
                }}
              >
                <Flag size={15} color="#F59E0B" />
                <Text style={[styles.reelSheetRowText, !isDark && { color: colors.text }]}>{reason}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      {/* 12. BLOCK / RESTRICT USER CONFIRMATION */}
      {blockingUser && (
        <View style={styles.centerModalOverlay}>
          <View
            style={[
              styles.centerModalCard,
              { maxWidth: 310, borderColor: 'rgba(239,68,68,0.45)' },
              !isDark && { backgroundColor: '#FFFFFF' },
            ]}
          >
            <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 16, fontWeight: '800', marginBottom: 8 }}>
              Block @{blockingUser.username}?
            </Text>
            <Text style={{ color: isDark ? '#94A3B8' : colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 16 }}>
              They will no longer be able to follow you, message you, or appear in your Reels feed.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setBlockingUser(null)}
                style={{
                  flex: 1,
                  paddingVertical: 11,
                  borderRadius: 12,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9',
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 13, fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={async () => {
                  const target = blockingUser;
                  setBlockingUser(null);
                  try {
                    await blockUser(target.id);
                    setVideos((prev) => prev.filter((v) => v.user?.id !== target.id));
                    showToastNotice(`Blocked @${target.username}`);
                    onFollowChanged?.();
                  } catch {
                    showToastNotice('Failed to block user', true);
                  }
                }}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: '#EF4444', alignItems: 'center' }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>Block</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* 14. SOUND DETAILS SHEET (Opened by tapping song row on any Reel) */}
      {selectedSoundSheet && (
        <View
          style={{
            ...StyleSheet.absoluteFillObject,
            backgroundColor: 'rgba(0,0,0,0.68)',
            zIndex: 270,
            justifyContent: 'flex-end',
          }}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            activeOpacity={1}
            onPress={() => setSelectedSoundSheet(null)}
          />
          <View
            style={{
              backgroundColor: isDark ? '#120E24' : '#FFFFFF',
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              borderTopWidth: 1,
              borderColor: isDark ? 'rgba(255,255,255,0.14)' : colors.cardBorder,
              padding: 18,
              paddingBottom: 96,
            }}
          >
            <View
              style={[
                styles.reelSheetHandle,
                !isDark && { backgroundColor: 'rgba(15, 23, 42, 0.18)' },
              ]}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 16, fontWeight: '800' }}>Sound Details</Text>
              <TouchableOpacity onPress={() => setSelectedSoundSheet(null)}>
                <X size={18} color={isDark ? '#94A3B8' : colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              {selectedSoundSheet.coverUrl ? (
                <Image
                  source={{ uri: selectedSoundSheet.coverUrl }}
                  style={{ width: 60, height: 60, borderRadius: 12, backgroundColor: isDark ? '#1E1B3A' : '#F1F5F9' }}
                />
              ) : (
                <View
                  style={{
                    width: 60,
                    height: 60,
                    borderRadius: 12,
                    backgroundColor: 'rgba(236,72,153,0.18)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Music size={24} color="#EC4899" />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 15, fontWeight: '800' }} numberOfLines={1}>
                  {selectedSoundSheet.title}
                </Text>
                <Text style={{ color: isDark ? '#CBD5E1' : colors.textSecondary, fontSize: 12.5, marginTop: 2 }} numberOfLines={1}>
                  {selectedSoundSheet.artist}
                </Text>
                <Text style={{ color: isDark ? '#94A3B8' : colors.textMuted, fontSize: 11.5, marginTop: 3 }}>
                  {selectedSoundSheet.reelCount} {selectedSoundSheet.reelCount === 1 ? 'Reel' : 'Reels'}
                  {selectedSoundSheet.duration
                    ? ` • ${Math.floor(selectedSoundSheet.duration / 60)}:${String(
                        Math.floor(selectedSoundSheet.duration % 60)
                      ).padStart(2, '0')}`
                    : ''}
                </Text>
              </View>
              {selectedSoundSheet.id && Platform.OS === 'web' && (
                <TouchableOpacity
                  onPress={() => {
                    if (soundSheetPlaying) {
                      stopSoundSheetAudio();
                      return;
                    }
                    const url = resolveMusicStreamUrl(selectedSoundSheet);
                    if (!url || typeof window === 'undefined' || typeof window.Audio === 'undefined') return;
                    stopSoundSheetAudio();
                    setSoundSheetPlaying(true);
                    try {
                      const audio = new window.Audio(url);
                      audio.preload = 'auto';
                      audio.onended = () => setSoundSheetPlaying(false);
                      audio.onerror = () => setSoundSheetPlaying(false);
                      soundSheetAudioRef.current = audio;
                      audio.play().catch(() => setSoundSheetPlaying(false));
                    } catch {
                      setSoundSheetPlaying(false);
                    }
                  }}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : '#F1F5F9',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {soundSheetPlaying ? (
                    <Pause size={15} color={isDark ? '#FFFFFF' : colors.text} fill={isDark ? '#FFFFFF' : colors.text} />
                  ) : (
                    <Play size={16} color={isDark ? '#FFFFFF' : colors.text} fill={isDark ? '#FFFFFF' : colors.text} style={{ marginLeft: 2 }} />
                  )}
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity
              activeOpacity={0.9}
              onPress={() => {
                const trackPayload = selectedSoundSheet.id
                  ? {
                      id: selectedSoundSheet.id,
                      title: selectedSoundSheet.title,
                      artist: selectedSoundSheet.artist,
                      audioUrl: selectedSoundSheet.audioUrl || resolveMusicStreamUrl(selectedSoundSheet),
                      duration: Number(selectedSoundSheet.duration || 30),
                      coverUrl: selectedSoundSheet.coverUrl || null,
                    }
                  : null;
                stopSoundSheetAudio();
                setSelectedSoundSheet(null);
                onUseSound?.(trackPayload);
              }}
              style={{ borderRadius: 14, overflow: 'hidden' }}
            >
              <LinearGradient
                colors={[colors.gradientStart, colors.gradientEnd]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={{ paddingVertical: 13, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}
              >
                <Music size={16} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '800' }}>
                  {selectedSoundSheet.id ? 'Use This Sound' : 'Create Video'}
                </Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 13. DELETE OWN REEL CONFIRMATION OVERLAY */}
      {confirmDeleteReel && (
        <View
          style={{
            ...StyleSheet.absoluteFillObject,
            backgroundColor: 'rgba(0,0,0,0.75)',
            zIndex: 260,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 24,
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 310,
              backgroundColor: isDark ? '#161129' : '#FFFFFF',
              borderRadius: 20,
              borderWidth: 1,
              borderColor: 'rgba(239, 68, 68, 0.45)',
              padding: 18,
            }}
          >
            <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 16, fontWeight: '800', marginBottom: 8 }}>
              Delete Reel?
            </Text>
            <Text style={{ color: isDark ? '#94A3B8' : colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 16 }}>
              This will permanently remove your posted Reel from Besides.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setConfirmDeleteReel(null)}
                disabled={deletingReel}
                style={{
                  flex: 1,
                  paddingVertical: 11,
                  borderRadius: 12,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9',
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: isDark ? '#FFFFFF' : colors.text, fontSize: 13, fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={deletingReel}
                onPress={async () => {
                  if (!confirmDeleteReel?.id) return;
                  setDeletingReel(true);
                  try {
                    const res = await deleteMyVideo(confirmDeleteReel.id);
                    if (res?.success) {
                      const deletedId = confirmDeleteReel.id;
                      setVideos((prev) => {
                        const next = prev.filter((v) => v.id !== deletedId);
                        if (currentIndex >= next.length && next.length > 0) {
                          setCurrentIndex(next.length - 1);
                        }
                        return next;
                      });
                      setConfirmDeleteReel(null);
                      showToastNotice('Reel deleted');
                      onFollowChanged?.();
                    }
                  } catch {
                    showToastNotice('Failed to delete Reel', true);
                  } finally {
                    setDeletingReel(false);
                  }
                }}
                style={{
                  flex: 1,
                  paddingVertical: 11,
                  borderRadius: 12,
                  backgroundColor: '#EF4444',
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>
                  {deletingReel ? 'Deleting...' : 'Delete'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
    paddingBottom: 60,
    position: 'relative',
    overflow: 'hidden',
  },
  flatList: {
    flex: 1,
  },
  videoContainer: {
    width: '100%',
    position: 'relative',
    backgroundColor: '#000000',
  },

  // 1. TOP HEADER BAR (Responsive so Logo/Close, Switcher, Location, Search & Bell fit on 360px mobile screens)
  topHeaderBar: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 14 : 10,
    left: 0,
    right: 0,
    zIndex: 100,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 12,
    paddingRight: 14,
    gap: 4,
  },
  logoCircleWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerLogoImg: {
    width: 28,
    height: 28,
  },
  segmentedSwitcher: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'transparent',
    gap: 16,
    flexShrink: 1,
  },
  switchTab: {
    paddingHorizontal: 4,
    paddingTop: 4,
    paddingBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  switchTabActive: {
    backgroundColor: 'transparent',
  },
  activeTabUnderline: {
    position: 'absolute',
    bottom: 0,
    width: 22,
    height: 2,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
  activeTabText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    textShadowColor: 'rgba(0, 0, 0, 0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  inactiveTabText: {
    color: 'rgba(255, 255, 255, 0.62)',
    fontSize: 14,
    fontWeight: '600',
    textShadowColor: 'rgba(0, 0, 0, 0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  rightTopButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: 6,
  },
  topCircleIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  // MUTE BUTTON
  muteButton: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 98 : 66,
    right: 14,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 90,
  },

  // RIGHT ACTIONS COLUMN (Shifted upward cleanly above bottom-right Video Replies card)
  rightActionsColumn: {
    position: 'absolute',
    right: 14,
    bottom: 192,
    alignItems: 'center',
    zIndex: 20,
    gap: 12,
  },
  actionItem: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 1,
    textShadowColor: 'rgba(0, 0, 0, 0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  commentGridBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.45,
    shadowRadius: 8,
    elevation: 6,
  },
  shareIconContainer: {
    width: 38,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraCircleBtn: {
    width: 38,
    paddingVertical: 1,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  threeDotsBtn: {
    width: 38,
    height: 34,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reelSheetOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    zIndex: 260,
    justifyContent: 'flex-end',
  },
  reelSheetCard: {
    backgroundColor: '#161129',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 108,
  },
  reelSheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignSelf: 'center',
    marginBottom: 12,
  },
  reelSheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  reelSheetRowText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  centerModalOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.75)',
    zIndex: 265,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  centerModalCard: {
    width: '100%',
    backgroundColor: '#161129',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    padding: 18,
  },
  editModalInput: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#FFFFFF',
    fontSize: 13,
  },

  // 3D STACKED PREVIEW DECK (Anchored at bottom-right above navigation bar)
  floatingMiniPreviewDeck: {
    position: 'absolute',
    bottom: 10,
    right: 8,
    width: 114,
    height: 132,
    zIndex: 300,
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer', userSelect: 'none', touchAction: 'none' } : {}),
  },
  floatingMiniPreviewDeckSingle: {
    right: 8,
    width: 124,
    alignItems: 'center',
  },
  floatingMiniPreviewDeckBehind: {
    zIndex: 170,
    opacity: 0.9,
    right: 8,
    bottom: 84,
    transform: [{ scale: 0.96 }],
  },
  miniCardMain: {
    width: 84,
    height: 112,
    marginTop: 14,
    borderRadius: 11,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.24)',
    backgroundColor: '#1E1836',
    position: 'relative',
    zIndex: 15,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 8,
    elevation: 8,
  },
  miniStackImg: {
    width: '100%',
    height: '100%',
  },
  miniStackTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  miniStackTintDark: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
  },
  miniStackTintDarker: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.76)',
  },

  // Left stack layers
  miniStackLeftTouchZone: {
    position: 'absolute',
    left: 0,
    top: 4,
    width: 26,
    height: 118,
    zIndex: 35,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  miniStackRightTouchZone: {
    position: 'absolute',
    right: 0,
    top: 4,
    width: 26,
    height: 118,
    zIndex: 35,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  miniStackLeft1: {
    position: 'absolute',
    left: 6,
    top: 22,
    width: 76,
    height: 100,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    zIndex: 10,
  },
  miniStackLeft2: {
    position: 'absolute',
    left: 0,
    top: 26,
    width: 70,
    height: 92,
    borderRadius: 9,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    zIndex: 8,
  },
  miniStackLeft3: {
    position: 'absolute',
    left: -5,
    top: 30,
    width: 64,
    height: 82,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    zIndex: 6,
  },

  // Right stack layers
  miniStackRight1: {
    position: 'absolute',
    right: 6,
    top: 22,
    width: 76,
    height: 100,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    zIndex: 10,
  },
  miniStackRight2: {
    position: 'absolute',
    right: 0,
    top: 26,
    width: 70,
    height: 92,
    borderRadius: 9,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    zIndex: 8,
  },
  miniStackRight3: {
    position: 'absolute',
    right: -5,
    top: 14,
    width: 94,
    height: 96,
    borderRadius: 15,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    zIndex: 6,
  },

  deckThumbnail: {
    width: '100%',
    height: '100%',
  },
  deckBadge: {
    position: 'absolute',
    top: -3,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#161420',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    zIndex: 25,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.6,
    shadowRadius: 3,
    elevation: 6,
  },
  deckBadgeText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  deckAvatarBadge: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#22C55E',
    backgroundColor: '#120F1D',
    zIndex: 20,
  },
  deckAvatarImg: {
    width: '100%',
    height: '100%',
  },

  // BOTTOM CREATOR INFO
  bottomCreatorContainer: {
    position: 'absolute',
    bottom: 14,
    left: 16,
    right: 148,
    zIndex: 25,
  },
  creatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    zIndex: 30,
  },
  creatorAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    marginRight: 8,
  },
  creatorUsername: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    marginRight: 10,
    textShadowColor: 'rgba(0, 0, 0, 0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  followButtonGradient: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 14,
  },
  followButtonText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  followingRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  captionText: {
    color: '#FFFFFF',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    marginBottom: 8,
    textShadowColor: 'rgba(0, 0, 0, 0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  musicRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  musicText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    opacity: 0.9,
  },

  // =========================================================================
  // 3D HORIZONTAL CARD DECK CAROUSEL OVERLAY
  // =========================================================================
  deckModeOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'transparent',
    zIndex: 150,
    justifyContent: 'flex-start',
    paddingTop: Platform.OS === 'ios' ? 62 : 46,
    paddingBottom: 70,
  },
  deckBackdropDimmer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  deckCarouselWrapper: {
    width: '100%',
    height: CARD_HEIGHT + 14,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 200,
    ...(Platform.OS === 'web' ? { touchAction: 'none', userSelect: 'none' } : {}),
  },
  stackedDeckContainer: {
    width: '100%',
    height: CARD_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  stackedDeckCardWrapper: {
    position: 'absolute',
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingDeckCard: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#161129',
    position: 'relative',
    borderWidth: 1.5,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.65,
    shadowRadius: 20,
    elevation: 14,
  },
  deckCardTopBar: {
    position: 'absolute',
    top: 14,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  deckCardUserRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  deckCardTopAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    marginRight: 4,
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
  deckCardUsername: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  deckCardMuteBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  deckCardBottomMeta: {
    position: 'absolute',
    bottom: 26,
    left: 14,
    right: 14,
    zIndex: 35,
  },
  deckCardCreatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  deckCardAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    marginRight: 10,
  },
  deckCardCreatorName: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  deckCardTimeAgo: {
    color: '#94A3B8',
    fontSize: 11,
    marginLeft: 4,
    fontWeight: '500',
  },
  deckCardCaption: {
    color: '#FFFFFF',
    fontSize: 12,
    marginTop: 2,
    opacity: 0.95,
  },
  deckCardLikeBtn: {
    marginLeft: 8,
    padding: 8,
    zIndex: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deckCardLikeCount: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 2,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  deckResumeIndicator: {
    alignSelf: 'center',
    marginTop: 10,
    backgroundColor: 'rgba(22, 17, 41, 0.95)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 8,
    zIndex: 320,
    maxWidth: 280,
  },
  deckIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  deckResumeDot: {
    color: '#CBD5E1',
    fontSize: 12,
  },
  deckResumeText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  centerPlayPauseOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 15,
  },
  centerPlayPauseCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 6,
  },
});
