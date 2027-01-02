import React, { useState, useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ScrollView,
  Dimensions,
  TextInput,
  Share,
  Platform,
  Animated,
  PanResponder,
  Pressable,
} from 'react-native';
import { MobileModal } from '../components/MobileModal';
import {
  Settings,
  Bell,
  Camera,
  Volume2,
  VolumeX,
  Share2,
  Clapperboard,
  CornerDownRight,
  Heart,
  Plus,
  Play,
  X,
  Check,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  Lock,
  Trash2,
  Mic,
  Square,
  Pause,
  MoreVertical,
  Ban,
} from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Audio, Video, ResizeMode } from 'expo-av';
import { useTheme } from '../theme/ThemeContext';
import { useAuth, UserLocationPayload } from '../context/AuthContext';
import api, {
  API_BASE_URL,
  blockUser,
  cancelFollowRequestApi,
  deleteMyVideo,
  deleteVideoReply,
  fetchFollowRequests,
  fetchMyDrafts,
  fetchUserLikedVideos,
  fetchUserVideoReplies,
  fetchUserVideos,
  followUser,
  getSyncSocket,
  unfollowUser,
  updateReelMetadata,
  uploadVoiceBio,
  deleteMyVoiceBio,
} from '../services/api';
import { UsernameField, UsernameAvailabilityStatus } from '../components/UsernameField';
import { LocationAutocompleteField } from '../components/LocationAutocompleteField';
import { FollowersListModal, FollowersModalTab } from '../components/FollowersListModal';
import { AvatarCropModal, AvatarCropSource } from '../components/AvatarCropModal';
import { validateUsername } from '../utils/username';
import * as ImagePicker from 'expo-image-picker';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// Module-level singleton controller so no Profile voice bio / TTS can leak across navigation or fast switches
let activeProfileVoiceSeq = 0;
let activeNativeProfileSound: Audio.Sound | null = null;
let activeWebProfileAudio: any = null;

export const stopAllProfileVoiceAudio = async () => {
  activeProfileVoiceSeq += 1;
  if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
  const webAudio = activeWebProfileAudio;
  activeWebProfileAudio = null;
  if (webAudio) {
    try {
      webAudio.pause?.();
      webAudio.src = '';
    } catch {}
  }
  const nativeSound = activeNativeProfileSound;
  activeNativeProfileSound = null;
  if (nativeSound) {
    try {
      await nativeSound.stopAsync();
    } catch {}
    try {
      await nativeSound.unloadAsync();
    } catch {}
  }
};

interface ProfileScreenProps {
  userId?: string;
  refreshKey?: number;
  isVisible?: boolean;
  onOpenSettings: () => void;
  onOpenNotifications?: () => void;
  hasUnreadNotif?: boolean;
  onBack?: () => void;
  onSelectVideo?: (video: any) => void;
  onNavigateCreate?: () => void;
  onMessageUser?: (userId: string) => void;
  onOpenProfile?: (userId: string) => void;
}

const resolveProfileData = (targetId: string, authUser: any) => {
  if (!targetId || targetId === authUser?.id || targetId === authUser?.username) {
    return {
      id: authUser?.id || '',
      fullName: authUser?.fullName || 'Besides User',
      username: authUser?.username || 'user',
      accountType: authUser?.accountType || 'public',
      userLocation: authUser?.userLocation || null,
      avatarUrl:
        authUser?.profile?.avatarUrl ||
        'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=500',
      stats: {
        moments: authUser?.stats?.videos ?? 0,
        audience: authUser?.followerCount ?? authUser?.stats?.audience ?? 0,
        interests: authUser?.followingCount ?? authUser?.stats?.interests ?? 0,
      },
    };
  }

  return {
    fullName: targetId.replace('.', ' ').replace(/\b\w/g, (c: string) => c.toUpperCase()),
    username: targetId,
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=500',
    stats: { moments: 0, audience: 0, interests: 0 },
  };
};

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  userId,
  refreshKey = 0,
  isVisible = true,
  onOpenSettings,
  onOpenNotifications,
  hasUnreadNotif = false,
  onBack,
  onSelectVideo,
  onNavigateCreate,
  onMessageUser,
  onOpenProfile,
}) => {
  const { colors, isDark } = useTheme();
  const { user: authUser, updateUser, setSessionToken } = useAuth();

  const isOtherUser = !!userId && userId !== authUser?.id && userId !== authUser?.username;
  const [isFollowing, setIsFollowing] = useState(false);
  const [relationshipStatus, setRelationshipStatus] = useState<string>('NOT_FOLLOWING');
  const [requestId, setRequestId] = useState<string | null>(null);
  const [canViewPrivate, setCanViewPrivate] = useState(true);
  const [pendingRequestCount, setPendingRequestCount] = useState(0);
  const [showUnfollowConfirm, setShowUnfollowConfirm] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [followError, setFollowError] = useState('');
  const [followModalTab, setFollowModalTab] = useState<FollowersModalTab | null>(null);
  const [loadingProfile, setLoadingProfile] = useState<boolean>(isOtherUser);
  const [profileBlockedUnavailable, setProfileBlockedUnavailable] = useState(false);
  const [showOtherMenu, setShowOtherMenu] = useState(false);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [blockingUser, setBlockingUser] = useState(false);
  const [profileData, setProfileData] = useState<any>(() => resolveProfileData(userId || '', authUser));

  const fetchProfileMeta = async () => {
    const targetIdentifier = isOtherUser
      ? userId
      : authUser?.id || authUser?.username;
    if (!targetIdentifier) {
      setLoadingProfile(false);
      return;
    }
    try {
      const res = await api.get(`/users/${encodeURIComponent(targetIdentifier)}`, {
        params: { _t: Date.now() },
      });
      const u = res.data?.user;
      if (u) {
        setProfileBlockedUnavailable(false);
        setIsFollowing(Boolean(u.isFollowing));
        setRelationshipStatus(u.relationshipStatus || (u.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING'));
        setRequestId(u.requestId || null);
        setCanViewPrivate(u.canViewPrivateContent !== false);
        setProfileData({
          id: u.id,
          fullName: u.fullName,
          username: u.username,
          accountType: u.accountType || 'public',
          userLocation: u.userLocation || null,
          avatarUrl:
            u.profile?.avatarUrl ||
            'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=500',
          stats: {
            moments: u.stats?.videos ?? 0,
            audience: u.stats?.audience ?? 0,
            interests: u.stats?.interests ?? 0,
          },
        });
      }
    } catch (err: any) {
      if (err?.response?.status === 403) {
        setProfileBlockedUnavailable(true);
        void stopAllProfileVoiceAudio();
        setIsPlayingVoice(false);
      }
    }
    setLoadingProfile(false);
    if (!isOtherUser && authUser?.id) {
      fetchFollowRequests(1, 5)
        .then((rq) => setPendingRequestCount(rq?.total || 0))
        .catch(() => {});
    }
  };

  useEffect(() => {
    setProfileBlockedUnavailable(false);
    if (isOtherUser) {
      setLoadingProfile(true);
    } else {
      setLoadingProfile(false);
      setProfileData(resolveProfileData(userId || '', authUser));
    }
    void fetchProfileMeta();
  }, [userId, authUser?.id, authUser?.fullName, authUser?.username, refreshKey]);

  // Tabs: 'moments' | 'video_comments' | 'liked'
  const PROFILE_TABS: ('moments' | 'video_comments' | 'liked')[] = [
    'moments',
    'video_comments',
    'liked',
  ];
  const [activeTab, setActiveTab] = useState<'moments' | 'video_comments' | 'liked'>('moments');
  const activeTabRef = useRef<'moments' | 'video_comments' | 'liked'>('moments');
  activeTabRef.current = activeTab;
  const tabSwipeX = useRef(new Animated.Value(0)).current;

  const switchProfileTab = (nextTab: 'moments' | 'video_comments' | 'liked') => {
    const curIdx = PROFILE_TABS.indexOf(activeTabRef.current);
    const nextIdx = PROFILE_TABS.indexOf(nextTab);
    if (curIdx === nextIdx || nextIdx < 0) {
      Animated.spring(tabSwipeX, {
        toValue: 0,
        friction: 8,
        tension: 90,
        useNativeDriver: false,
      }).start();
      return;
    }
    const slideFrom = nextIdx > curIdx ? 36 : -36;
    activeTabRef.current = nextTab;
    setActiveTab(nextTab);
    tabSwipeX.setValue(slideFrom);
    Animated.spring(tabSwipeX, {
      toValue: 0,
      friction: 8,
      tension: 90,
      useNativeDriver: false,
    }).start();
  };

  const switchProfileTabRef = useRef(switchProfileTab);
  switchProfileTabRef.current = switchProfileTab;

  const tabSwipeResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (_, g) =>
        Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.35,
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.35,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => {
        const clamped = Math.max(-72, Math.min(72, g.dx * 0.45));
        tabSwipeX.setValue(clamped);
      },
      onPanResponderRelease: (_, g) => {
        const curIdx = PROFILE_TABS.indexOf(activeTabRef.current);
        if ((g.dx < -40 || g.vx < -0.35) && curIdx < PROFILE_TABS.length - 1) {
          switchProfileTabRef.current(PROFILE_TABS[curIdx + 1]);
        } else if ((g.dx > 40 || g.vx > 0.35) && curIdx > 0) {
          switchProfileTabRef.current(PROFILE_TABS[curIdx - 1]);
        } else {
          Animated.spring(tabSwipeX, {
            toValue: 0,
            friction: 8,
            tension: 90,
            useNativeDriver: false,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(tabSwipeX, {
          toValue: 0,
          friction: 8,
          tension: 90,
          useNativeDriver: false,
        }).start();
      },
    })
  ).current;

  // Moments list (synced from live backend + socket)
  const [moments, setMoments] = useState<any[]>([]);
  const [draftMoments, setDraftMoments] = useState<any[]>([]);
  const [videoComments, setVideoComments] = useState<any[]>([]);
  const [likedMoments, setLikedMoments] = useState<any[]>([]);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [pendingAvatarCrop, setPendingAvatarCrop] = useState<AvatarCropSource | null>(null);
  const [confirmDeleteVideo, setConfirmDeleteVideo] = useState<any | null>(null);
  const [deletingVideo, setDeletingVideo] = useState(false);

  const syncProfileMoments = async () => {
    const targetIdentifier = isOtherUser
      ? userId
      : authUser?.id || authUser?.username || profileData.username;
    if (!targetIdentifier) {
      setMoments([]);
      setLikedMoments([]);
      return;
    }

    try {
      const [videosList, likedList, repliesList] = await Promise.all([
        fetchUserVideos(targetIdentifier).catch(() => []),
        fetchUserLikedVideos(targetIdentifier).catch(() => []),
        fetchUserVideoReplies(targetIdentifier).catch(() => []),
      ]);

      const mappedMoments = (Array.isArray(videosList) ? videosList : []).map((v: any) => ({
        id: v.id,
        videoUrl: v.videoUrl,
        mediaType: v.mediaType,
        thumbnailUrl:
          v.thumbnailUrl && !String(v.thumbnailUrl).includes('photo-1611162617474')
            ? v.thumbnailUrl
            : v.mediaType === 'image'
            ? v.videoUrl
            : null,
        views: v.viewCount || 0,
        caption: v.caption,
      }));
      setMoments(mappedMoments);
      setProfileData((prev: any) => ({
        ...prev,
        stats: { ...prev.stats, moments: mappedMoments.length },
      }));

      const mappedLiked = (Array.isArray(likedList) ? likedList : []).map((v: any) => ({
        id: v.id,
        videoUrl: v.videoUrl,
        mediaType: v.mediaType,
        thumbnailUrl:
          v.thumbnailUrl && !String(v.thumbnailUrl).includes('photo-1611162617474')
            ? v.thumbnailUrl
            : v.mediaType === 'image'
            ? v.videoUrl
            : null,
        views: v.viewCount || 0,
        caption: v.caption,
      }));
      setLikedMoments(mappedLiked);
      setVideoComments(Array.isArray(repliesList) ? repliesList : []);
      if (!isOtherUser && authUser?.id) {
        fetchMyDrafts()
          .then((d) => setDraftMoments(Array.isArray(d) ? d : []))
          .catch(() => setDraftMoments([]));
      } else {
        setDraftMoments([]);
      }
    } catch {
      setMoments([]);
      setLikedMoments([]);
      setVideoComments([]);
    }
  };

  useEffect(() => {
    syncProfileMoments();
    let socket: any;
    try {
      socket = getSyncSocket();
      const onFollowChanged = () => {
        void fetchProfileMeta();
        void syncProfileMoments();
      };
      socket.on('admin:content_updated', syncProfileMoments);
      socket.on('video_reply:new', syncProfileMoments);
      socket.on('video_reply:deleted', syncProfileMoments);
      socket.on('follow:new', onFollowChanged);
      socket.on('follow:removed', onFollowChanged);
      socket.on('follow_request:new', onFollowChanged);
      socket.on('follow_request:accepted', onFollowChanged);
      socket.on('follow_request:rejected', onFollowChanged);
      return () => {
        socket.off('admin:content_updated', syncProfileMoments);
        socket.off('video_reply:new', syncProfileMoments);
        socket.off('video_reply:deleted', syncProfileMoments);
        socket.off('follow:new', onFollowChanged);
        socket.off('follow:removed', onFollowChanged);
        socket.off('follow_request:new', onFollowChanged);
        socket.off('follow_request:accepted', onFollowChanged);
        socket.off('follow_request:rejected', onFollowChanged);
      };
    } catch {}
  }, [userId, authUser?.id, authUser?.username, isOtherUser, refreshKey]);

  const handleUploadAvatar = async () => {
    if (isOtherUser || uploadingAvatar) return;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.95,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setPendingAvatarCrop({
        uri: asset.uri,
        width: asset.width,
        height: asset.height,
      });
    } catch {}
  };

  const uploadCroppedAvatar = async (croppedUri: string) => {
    if (isOtherUser || uploadingAvatar) return;
    setPendingAvatarCrop(null);
    setUploadingAvatar(true);
    try {
      // Optimistic preview across Profile & BottomNavBar
      setProfileData((prev: any) => ({ ...prev, avatarUrl: croppedUri }));
      if (updateUser) {
        updateUser({
          profile: { ...authUser?.profile, avatarUrl: croppedUri },
        });
      }

      const formData = new FormData();
      if (
        Platform.OS === 'web' &&
        (croppedUri.startsWith('blob:') || croppedUri.startsWith('data:'))
      ) {
        const resp = await fetch(croppedUri);
        const blob = await resp.blob();
        formData.append('avatar', blob as any, `avatar_${Date.now()}.jpg`);
      } else {
        formData.append('avatar', {
          uri: croppedUri,
          name: `avatar_${Date.now()}.jpg`,
          type: 'image/jpeg',
        } as any);
      }

      const res = await api.put('/users/profile', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const savedUrl = res.data?.profile?.avatarUrl;
      if (savedUrl) {
        setProfileData((prev: any) => ({ ...prev, avatarUrl: savedUrl }));
        if (updateUser) {
          updateUser({ profile: { ...authUser?.profile, avatarUrl: savedUrl } });
        }
      }
    } catch {
      // Optimistic preview remains active even if offline
    } finally {
      setUploadingAvatar(false);
    }
  };

  // Voice Bio Audio playback state
  const [isPlayingVoice, setIsPlayingVoice] = useState(false);
  const avatarScale = useRef(new Animated.Value(1)).current;
  const ringPulse = useRef(new Animated.Value(0)).current;

  // Animate avatar zoom and glow ring during voice bio speaking
  useEffect(() => {
    if (isPlayingVoice) {
      // Smoothly zoom up avatar to 1.25x
      Animated.spring(avatarScale, {
        toValue: 1.25,
        friction: 5,
        tension: 40,
        useNativeDriver: true,
      }).start();

      // Pulsing green glow ring around avatar
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(ringPulse, {
            toValue: 1,
            duration: 650,
            useNativeDriver: true,
          }),
          Animated.timing(ringPulse, {
            toValue: 0,
            duration: 650,
            useNativeDriver: true,
          }),
        ])
      );
      loop.start();

      return () => {
        loop.stop();
      };
    } else {
      // Smoothly return avatar to original scale (1.0)
      Animated.spring(avatarScale, {
        toValue: 1,
        friction: 6,
        tension: 50,
        useNativeDriver: true,
      }).start();
      ringPulse.setValue(0);
    }
  }, [isPlayingVoice]);

  const nativeVoiceSoundRef = useRef<Audio.Sound | null>(null);
  const webVoiceAudioRef = useRef<any>(null);

  // Custom Voice Bio recorder modal state (max 30s)
  const [showVoiceRecorder, setShowVoiceRecorder] = useState(false);
  const [isRecordingBio, setIsRecordingBio] = useState(false);
  const [recordBioSeconds, setRecordBioSeconds] = useState(0);
  const [recordedBioUri, setRecordedBioUri] = useState<string | null>(null);
  const [recordedBioBlob, setRecordedBioBlob] = useState<Blob | null>(null);
  const [recordedBioDuration, setRecordedBioDuration] = useState(0);
  const [isPreviewingBio, setIsPreviewingBio] = useState(false);
  const [savingVoiceBio, setSavingVoiceBio] = useState(false);
  const [confirmDeleteBio, setConfirmDeleteBio] = useState(false);
  const [voiceBioError, setVoiceBioError] = useState('');
  const bioTimerRef = useRef<any>(null);
  const bioNativeRecRef = useRef<Audio.Recording | null>(null);
  const bioWebRecRef = useRef<any>(null);
  const bioWebChunksRef = useRef<Blob[]>([]);
  const bioPreviewSoundRef = useRef<Audio.Sound | null>(null);
  const bioPreviewWebAudioRef = useRef<any>(null);

  const isMountedRef = useRef(true);
  const isVisibleRef = useRef(isVisible);

  useEffect(() => {
    isVisibleRef.current = isVisible;
    if (!isVisible) {
      void stopAllProfileVoiceAudio();
      setIsPlayingVoice(false);
    }
  }, [isVisible]);

  useEffect(() => {
    isMountedRef.current = true;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        void stopAllProfileVoiceAudio();
        if (isMountedRef.current) setIsPlayingVoice(false);
      }
    });
    return () => {
      isMountedRef.current = false;
      sub.remove();
      void stopAllProfileVoiceAudio();
    };
  }, []);

  const stopNativeVoiceSound = async () => {
    await stopAllProfileVoiceAudio();
    if (isMountedRef.current) {
      setIsPlayingVoice(false);
    }
  };

  const stopBioPreview = async () => {
    setIsPreviewingBio(false);
    try {
      if (bioPreviewSoundRef.current) {
        await bioPreviewSoundRef.current.stopAsync().catch(() => {});
        await bioPreviewSoundRef.current.unloadAsync().catch(() => {});
        bioPreviewSoundRef.current = null;
      }
      if (bioPreviewWebAudioRef.current) {
        bioPreviewWebAudioRef.current.pause?.();
        bioPreviewWebAudioRef.current = null;
      }
    } catch {}
  };

  const stopBioRecording = async () => {
    if (bioTimerRef.current) {
      clearInterval(bioTimerRef.current);
      bioTimerRef.current = null;
    }
    setIsRecordingBio(false);
    try {
      if (Platform.OS === 'web') {
        if (bioWebRecRef.current && bioWebRecRef.current.state !== 'inactive') {
          bioWebRecRef.current.stop();
        }
      } else if (bioNativeRecRef.current) {
        const rec = bioNativeRecRef.current;
        bioNativeRecRef.current = null;
        await rec.stopAndUnloadAsync();
        const uri = rec.getURI();
        if (uri) {
          setRecordedBioUri(uri);
          setRecordedBioBlob(null);
          setRecordedBioDuration((prev) => Math.max(1, prev || recordBioSeconds));
        }
      }
    } catch {}
  };

  const startBioRecording = async () => {
    setVoiceBioError('');
    await stopNativeVoiceSound();
    await stopBioPreview();
    setRecordedBioUri(null);
    setRecordedBioBlob(null);
    setRecordBioSeconds(0);
    setRecordedBioDuration(0);

    try {
      if (Platform.OS === 'web') {
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
          setVoiceBioError('Microphone recording is not supported in this browser.');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mimeType =
          typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : 'audio/mp4';
        const recorder = new MediaRecorder(stream, { mimeType });
        bioWebChunksRef.current = [];
        recorder.ondataavailable = (ev: any) => {
          if (ev.data && ev.data.size > 0) bioWebChunksRef.current.push(ev.data);
        };
        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(bioWebChunksRef.current, { type: mimeType });
          const url = URL.createObjectURL(blob);
          setRecordedBioBlob(blob);
          setRecordedBioUri(url);
        };
        bioWebRecRef.current = recorder;
        recorder.start();
      } else {
        const perm = await Audio.requestPermissionsAsync();
        if (!perm.granted) {
          setVoiceBioError('Microphone permission is required to record your Voice Bio.');
          return;
        }
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: true,
          playsInSilentModeIOS: true,
        });
        const { recording } = await Audio.Recording.createAsync(
          Audio.RecordingOptionsPresets.HIGH_QUALITY
        );
        bioNativeRecRef.current = recording;
      }

      setIsRecordingBio(true);
      let elapsed = 0;
      bioTimerRef.current = setInterval(() => {
        elapsed += 1;
        setRecordBioSeconds(elapsed);
        setRecordedBioDuration(elapsed);
        if (elapsed >= 30) {
          void stopBioRecording();
        }
      }, 1000);
    } catch (err: any) {
      setVoiceBioError(err?.message || 'Could not start microphone recording.');
      setIsRecordingBio(false);
    }
  };

  const togglePreviewRecordedBio = async () => {
    if (isPreviewingBio) {
      await stopBioPreview();
      return;
    }
    if (!recordedBioUri) return;
    try {
      setIsPreviewingBio(true);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const audio = new (window as any).Audio(recordedBioUri);
        bioPreviewWebAudioRef.current = audio;
        audio.onended = () => setIsPreviewingBio(false);
        audio.onerror = () => setIsPreviewingBio(false);
        await audio.play();
      } else {
        await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true }).catch(() => {});
        const { sound } = await Audio.Sound.createAsync(
          { uri: recordedBioUri },
          { shouldPlay: true },
          (status: any) => {
            if (status?.isLoaded && status.didJustFinish) {
              setIsPreviewingBio(false);
            }
          }
        );
        bioPreviewSoundRef.current = sound;
      }
    } catch {
      setIsPreviewingBio(false);
    }
  };

  const handleSaveVoiceBio = async () => {
    if (!recordedBioUri && !recordedBioBlob) return;
    setSavingVoiceBio(true);
    setVoiceBioError('');
    try {
      const saved = await uploadVoiceBio({
        uri: recordedBioUri || undefined,
        blob: recordedBioBlob || undefined,
        durationSec: Math.max(1, recordedBioDuration || recordBioSeconds || 1),
      });
      if (saved) {
        setProfileData((prev: any) => ({ ...prev, voiceBio: saved }));
        updateUser({ voiceBio: saved });
      }
      await stopBioPreview();
      setShowVoiceRecorder(false);
      setRecordedBioUri(null);
      setRecordedBioBlob(null);
      setRecordBioSeconds(0);
    } catch (err: any) {
      setVoiceBioError(err?.response?.data?.message || 'Failed to save Voice Bio.');
    } finally {
      setSavingVoiceBio(false);
    }
  };

  const handleDeleteSavedVoiceBio = async () => {
    setConfirmDeleteBio(false);
    try {
      await deleteMyVoiceBio();
      setProfileData((prev: any) => ({ ...prev, voiceBio: null }));
      updateUser({ voiceBio: undefined });
      setShowVoiceRecorder(false);
    } catch {
      setVoiceBioError('Failed to delete Voice Bio.');
    }
  };

  const closeVoiceRecorder = () => {
    if (isRecordingBio) void stopBioRecording();
    void stopBioPreview();
    setVoiceBioError('');
    setRecordedBioUri(null);
    setRecordedBioBlob(null);
    setRecordBioSeconds(0);
    setShowVoiceRecorder(false);
  };

  // Play REAL recorded Voice Bio when present, otherwise fallback to generated greeting TTS
  const playVoiceBioAudio = (audioUrl: string) => {
    if (!isVisibleRef.current || !isMountedRef.current) return;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      void (async () => {
        try {
          await stopAllProfileVoiceAudio();
          const seq = activeProfileVoiceSeq;
          if (!isVisibleRef.current || !isMountedRef.current) return;
          const audio = new (window as any).Audio(audioUrl);
          activeWebProfileAudio = audio;
          webVoiceAudioRef.current = audio;
          setIsPlayingVoice(true);
          audio.onended = () => {
            if (seq === activeProfileVoiceSeq && isMountedRef.current) {
              setIsPlayingVoice(false);
            }
          };
          audio.onerror = () => {
            if (seq === activeProfileVoiceSeq && isMountedRef.current) {
              setIsPlayingVoice(false);
            }
          };
          if (seq !== activeProfileVoiceSeq || !isVisibleRef.current || !isMountedRef.current) {
            audio.pause?.();
            audio.src = '';
            return;
          }
          await audio.play().catch(() => {
            if (seq === activeProfileVoiceSeq && isMountedRef.current) {
              setIsPlayingVoice(false);
            }
          });
        } catch {
          if (isMountedRef.current) setIsPlayingVoice(false);
        }
      })();
      return;
    }
    void (async () => {
      try {
        await stopAllProfileVoiceAudio();
        const seq = activeProfileVoiceSeq;
        if (!isVisibleRef.current || !isMountedRef.current) return;
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          playsInSilentModeIOS: true,
          staysActiveInBackground: false,
        }).catch(() => {});
        if (seq !== activeProfileVoiceSeq || !isVisibleRef.current || !isMountedRef.current) return;
        setIsPlayingVoice(true);
        const { sound } = await Audio.Sound.createAsync(
          { uri: audioUrl },
          { shouldPlay: false },
          (status: any) => {
            if (status?.isLoaded && status.didJustFinish && seq === activeProfileVoiceSeq && isMountedRef.current) {
              setIsPlayingVoice(false);
            }
          }
        );
        if (seq !== activeProfileVoiceSeq || !isVisibleRef.current || !isMountedRef.current) {
          await sound.stopAsync().catch(() => {});
          await sound.unloadAsync().catch(() => {});
          return;
        }
        activeNativeProfileSound = sound;
        nativeVoiceSoundRef.current = sound;
        await sound.playAsync().catch(() => {
          if (seq === activeProfileVoiceSeq && isMountedRef.current) {
            setIsPlayingVoice(false);
          }
        });
      } catch {
        if (isMountedRef.current) setIsPlayingVoice(false);
      }
    })();
  };

  // Speak greeting using Web Speech API on Web and expo-av TTS audio stream on Android/iOS
  const speakGreeting = (name: string) => {
    if (!isVisibleRef.current || !isMountedRef.current) return;
    if (profileData?.voiceBio?.audioUrl) {
      playVoiceBioAudio(profileData.voiceBio.audioUrl);
      return;
    }
    const cleanName = String(name || '').trim();
    if (!cleanName || cleanName === 'Besides User') return;
    const greetingText = isOtherUser
      ? `Welcome to my profile. Hi, this is ${cleanName}.`
      : `Hi, this is ${cleanName}.`;

    if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      void (async () => {
        await stopAllProfileVoiceAudio();
        const seq = activeProfileVoiceSeq;
        if (!isVisibleRef.current || !isMountedRef.current) return;
        const utterance = new SpeechSynthesisUtterance(greetingText);
        utterance.rate = 0.95;
        utterance.pitch = 1.0;
        utterance.lang = 'en-US';
        utterance.onstart = () => {
          if (seq === activeProfileVoiceSeq && isMountedRef.current && isVisibleRef.current) {
            setIsPlayingVoice(true);
          } else {
            try { window.speechSynthesis.cancel(); } catch {}
          }
        };
        utterance.onend = () => {
          if (seq === activeProfileVoiceSeq && isMountedRef.current) setIsPlayingVoice(false);
        };
        utterance.onerror = () => {
          if (seq === activeProfileVoiceSeq && isMountedRef.current) setIsPlayingVoice(false);
        };
        if (seq !== activeProfileVoiceSeq || !isVisibleRef.current || !isMountedRef.current) return;
        window.speechSynthesis.speak(utterance);
      })();
    } else {
      void (async () => {
        try {
          await stopAllProfileVoiceAudio();
          const seq = activeProfileVoiceSeq;
          if (!isVisibleRef.current || !isMountedRef.current) return;
          await Audio.setAudioModeAsync({
            playsInSilentModeIOS: true,
            staysActiveInBackground: false,
          }).catch(() => {});
          if (seq !== activeProfileVoiceSeq || !isVisibleRef.current || !isMountedRef.current) return;
          setIsPlayingVoice(true);
          const ttsUrl = `${API_BASE_URL}/users/tts?text=${encodeURIComponent(greetingText)}`;
          const { sound } = await Audio.Sound.createAsync(
            { uri: ttsUrl },
            { shouldPlay: false },
            (status: any) => {
              if (status?.isLoaded && status.didJustFinish && seq === activeProfileVoiceSeq && isMountedRef.current) {
                setIsPlayingVoice(false);
              }
            }
          );
          if (seq !== activeProfileVoiceSeq || !isVisibleRef.current || !isMountedRef.current) {
            await sound.stopAsync().catch(() => {});
            await sound.unloadAsync().catch(() => {});
            return;
          }
          activeNativeProfileSound = sound;
          nativeVoiceSoundRef.current = sound;
          await sound.playAsync().catch(() => {
            if (seq === activeProfileVoiceSeq && isMountedRef.current) {
              setIsPlayingVoice(false);
            }
          });
        } catch {
          if (isMountedRef.current) setIsPlayingVoice(false);
        }
      })();
    }
  };

  // Toggle Voice Bio audio preview
  const togglePlayVoiceBio = () => {
    if (isPlayingVoice) {
      void stopAllProfileVoiceAudio();
      setIsPlayingVoice(false);
    } else {
      speakGreeting(profileData.fullName || profileData.username);
    }
  };

  // Automatically speak greeting only when this profile is actively visible; stop immediately on leave
  useEffect(() => {
    if (!isVisible || profileBlockedUnavailable || (isOtherUser && loadingProfile)) {
      void stopAllProfileVoiceAudio();
      setIsPlayingVoice(false);
      return;
    }

    void stopAllProfileVoiceAudio();
    const timer = setTimeout(() => {
      if (isVisibleRef.current && isMountedRef.current) {
        speakGreeting(profileData.fullName || profileData.username);
      }
    }, 450);

    return () => {
      clearTimeout(timer);
      void stopAllProfileVoiceAudio();
    };
  }, [isVisible, profileBlockedUnavailable, isOtherUser, loadingProfile, userId, profileData.id, profileData.fullName, profileData.username, profileData.voiceBio?.audioUrl]);

  // Edit Profile Modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [editFullName, setEditFullName] = useState(profileData.fullName);
  const [editUsername, setEditUsername] = useState(profileData.username);
  const [editLocation, setEditLocation] = useState<UserLocationPayload | null>(
    profileData.userLocation || authUser?.userLocation || null
  );
  const [editUsernameStatus, setEditUsernameStatus] = useState<UsernameAvailabilityStatus>('unchanged');
  const [editError, setEditError] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const openEditProfileModal = () => {
    setEditFullName(profileData.fullName);
    setEditUsername(profileData.username);
    setEditLocation(profileData.userLocation || authUser?.userLocation || null);
    setEditUsernameStatus('unchanged');
    setEditError('');
    setShowEditModal(true);
  };

  // Share profile
  const handleShareProfile = async () => {
    try {
      await Share.share({
        message: `Check out @${profileData.username}'s profile on Besides: https://besides.co.in/@${profileData.username}`,
      });
    } catch (error) {
      console.log('Share error:', error);
    }
  };

  const handleSaveProfile = async () => {
    setEditError('');
    if (!editFullName.trim() || editFullName.trim().length < 2) {
      setEditError('Full name must be at least 2 characters');
      return;
    }

    const handleCheck = validateUsername(editUsername);
    if (!handleCheck.valid) {
      setEditError(handleCheck.reason || 'Invalid User ID');
      return;
    }
    if (editUsernameStatus === 'checking') {
      setEditError('Please wait while we check User ID availability');
      return;
    }
    if (editUsernameStatus === 'taken' || editUsernameStatus === 'invalid') {
      setEditError('This User ID is already taken or invalid');
      return;
    }

    setIsSavingProfile(true);
    try {
      const res = await api.put('/users/profile', {
        fullName: editFullName.trim(),
        username: handleCheck.username,
        ...(editLocation ? { location: editLocation } : {}),
      });

      if (res.data?.success) {
        const nextUsername = res.data?.user?.username || handleCheck.username;
        const nextFullName = res.data?.user?.fullName || editFullName.trim();
        const nextLocation = res.data?.user?.userLocation || editLocation;
        setProfileData((prev: any) => ({
          ...prev,
          fullName: nextFullName,
          username: nextUsername,
          userLocation: nextLocation,
        }));
        if (updateUser) {
          updateUser({
            fullName: nextFullName,
            username: nextUsername,
            ...(nextLocation ? { userLocation: nextLocation } : {}),
            ...(res.data?.user?.profile ? { profile: res.data.user.profile } : {}),
          });
        }
        if (res.data?.tokens?.accessToken && setSessionToken) {
          setSessionToken(res.data.tokens.accessToken);
        }
        setShowEditModal(false);
      } else {
        setEditError(res.data?.message || 'Failed to update profile');
      }
    } catch (err: any) {
      setEditError(err?.response?.data?.message || 'Could not update profile. Please try again.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleProfileFollowTap = async () => {
    setFollowError('');
    const targetKey = profileData.id || userId || profileData.username;
    if (!targetKey || followLoading || relationshipStatus === 'BLOCKED') return;

    if (isFollowing || relationshipStatus === 'FOLLOWING' || relationshipStatus === 'MUTUAL') {
      setShowUnfollowConfirm(true);
      return;
    }

    setFollowLoading(true);
    try {
      if (relationshipStatus === 'REQUESTED' && requestId) {
        await cancelFollowRequestApi(requestId);
        setRelationshipStatus('NOT_FOLLOWING');
        setRequestId(null);
        setIsFollowing(false);
      } else {
        const res = await followUser(targetKey);
        setIsFollowing(Boolean(res.isFollowing));
        setRelationshipStatus(res.relationshipStatus || (res.isFollowing ? 'FOLLOWING' : 'REQUESTED'));
        setRequestId(res.requestId || null);
        if (typeof res.followerCount === 'number') {
          setProfileData((prev: any) => ({
            ...prev,
            stats: { ...prev.stats, audience: res.followerCount },
          }));
        }
        if (res.isFollowing) {
          setCanViewPrivate(true);
          void syncProfileMoments();
        }
      }
    } catch (err: any) {
      setFollowError(err?.response?.data?.message || 'Sign in or try again to update follow status.');
    }
    setFollowLoading(false);
  };

  const handleConfirmUnfollow = async () => {
    setShowUnfollowConfirm(false);
    const targetKey = profileData.id || userId || profileData.username;
    if (!targetKey) return;
    setFollowLoading(true);
    try {
      const res = await unfollowUser(targetKey);
      setIsFollowing(false);
      setRelationshipStatus(res.relationshipStatus || 'NOT_FOLLOWING');
      setRequestId(null);
      if (typeof res.followerCount === 'number') {
        setProfileData((prev: any) => ({
          ...prev,
          stats: { ...prev.stats, audience: res.followerCount },
        }));
      }
      if (profileData.accountType === 'private') {
        setCanViewPrivate(false);
        setMoments([]);
      }
    } catch {}
    setFollowLoading(false);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* 1. TOP HEADER (Center Username, Right Settings Button, Left Back Button if provided) */}
      <View style={styles.header}>
        {onBack ? (
          <TouchableOpacity
            style={[
              styles.backButton,
              !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
            ]}
            onPress={() => {
              void stopAllProfileVoiceAudio();
              setIsPlayingVoice(false);
              onBack?.();
            }}
            activeOpacity={0.8}
          >
            <ChevronLeft size={20} color={colors.text} />
          </TouchableOpacity>
        ) : null}

        <View style={styles.headerCenter}>
          <Text style={[styles.headerUsername, { color: colors.text }]}>
            {isOtherUser && loadingProfile ? 'Profile' : profileData.username}
          </Text>
        </View>

        <View style={styles.headerRightActions}>
          {!isOtherUser && onOpenNotifications ? (
            <TouchableOpacity
              style={[
                styles.settingsButton,
                { position: 'relative' },
                !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
              ]}
              onPress={() => {
                void stopAllProfileVoiceAudio();
                setIsPlayingVoice(false);
                onOpenNotifications?.();
              }}
              activeOpacity={0.8}
            >
              <Bell size={18} color={colors.text} strokeWidth={2.2} />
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
                    borderColor: isDark ? '#0E0A14' : '#FFFFFF',
                  }}
                />
              )}
            </TouchableOpacity>
          ) : null}

          {isOtherUser ? (
            <TouchableOpacity
              style={[
                styles.settingsButton,
                !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
              ]}
              onPress={() => {
                if (profileBlockedUnavailable) return;
                setShowOtherMenu(true);
              }}
              activeOpacity={0.8}
              accessibilityLabel="Profile options"
            >
              <MoreVertical size={18} color={colors.text} strokeWidth={2.2} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[
                styles.settingsButton,
                !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
              ]}
              onPress={() => {
                void stopAllProfileVoiceAudio();
                setIsPlayingVoice(false);
                onOpenSettings();
              }}
              activeOpacity={0.8}
            >
              <Settings size={18} color={colors.text} strokeWidth={2.2} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {isOtherUser && loadingProfile ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : profileBlockedUnavailable ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
          <View
            style={{
              width: 68,
              height: 68,
              borderRadius: 34,
              backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 14,
            }}
          >
            <Ban size={30} color={colors.textMuted} />
          </View>
          <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 6 }}>
            Profile unavailable
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: 13, textAlign: 'center', lineHeight: 19, marginBottom: 20 }}>
            This account cannot be viewed. If you blocked this user, you can manage blocked accounts in Settings.
          </Text>
          {onBack ? (
            <TouchableOpacity
              onPress={() => {
                void stopAllProfileVoiceAudio();
                setIsPlayingVoice(false);
                onBack();
              }}
              style={{
                paddingHorizontal: 22,
                paddingVertical: 11,
                borderRadius: 12,
                backgroundColor: colors.primary,
              }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' }}>Go Back</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
      <ScrollView
        style={styles.scrollArea}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 110 }}
      >
        {/* 2. PROFILE HERO (Animated Avatar on Left, Name + Voice Bio on Right) */}
        <View style={styles.heroSection}>
          {/* Avatar with Animated Zoom & Pulsing Green Glow Ring */}
          <View style={styles.avatarWrapper}>
            {isPlayingVoice && (
              <Animated.View
                style={[
                  styles.avatarGlowRing,
                  {
                    transform: [{ scale: avatarScale }],
                    opacity: ringPulse.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.55, 1],
                    }),
                  },
                ]}
              />
            )}

            <Animated.View
              style={[
                styles.animatedAvatarContainer,
                {
                  transform: [{ scale: avatarScale }],
                  borderColor: isPlayingVoice ? '#22C55E' : 'rgba(255, 255, 255, 0.2)',
                  borderWidth: isPlayingVoice ? 2.5 : 1.5,
                },
              ]}
            >
              <Image
                source={{ uri: profileData.avatarUrl }}
                style={styles.avatarImage}
              />
            </Animated.View>

            {!isOtherUser && !isPlayingVoice && (
              <TouchableOpacity
                style={styles.cameraBadge}
                onPress={handleUploadAvatar}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={[colors.gradientStart, colors.gradientEnd]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.cameraBadgeGradient}
                >
                  <Camera size={13} color="#FFFFFF" strokeWidth={2.5} />
                </LinearGradient>
              </TouchableOpacity>
            )}
          </View>

          {/* Name, Handle, and Voice Bio Pill */}
          <View style={styles.heroMeta}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[styles.fullNameText, { color: colors.text }]}>{profileData.fullName}</Text>
              <View
                style={{
                  backgroundColor: '#22C55E',
                  borderRadius: 9,
                  width: 17,
                  height: 17,
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginLeft: 6,
                }}
              >
                <Check size={11} color="#000000" strokeWidth={3} />
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={[styles.handleText, { color: colors.textSecondary }]}>@{profileData.username}</Text>
              {profileData.accountType === 'private' && (
                <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(245,158,11,0.16)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 }}>
                  <Lock size={10} color="#FDE68A" style={{ marginRight: 3 }} />
                  <Text style={{ color: '#FDE68A', fontSize: 10, fontWeight: '700' }}>Private</Text>
                </View>
              )}
            </View>
            {profileData.userLocation?.city ? (
              <Text style={{ color: '#94A3B8', fontSize: 11.5, marginTop: 2, marginBottom: 8 }}>
                {profileData.userLocation.city}
                {profileData.userLocation.country ? `, ${profileData.userLocation.country}` : ''}
              </Text>
            ) : null}

            {/* Voice Bio Pill Button + Record Mic Button (own profile) */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <TouchableOpacity
                style={[
                  styles.voiceBioPill,
                  isPlayingVoice && {
                    borderColor: '#22C55E',
                    backgroundColor: 'rgba(34, 197, 94, 0.12)',
                  },
                ]}
                onPress={togglePlayVoiceBio}
                activeOpacity={0.8}
              >
                <Volume2 size={15} color={isPlayingVoice ? '#22C55E' : colors.text} style={{ marginRight: 6 }} />
                <Text
                  style={[
                    styles.voiceBioText,
                    { color: isPlayingVoice ? '#22C55E' : colors.text },
                    isPlayingVoice && { fontWeight: '700' },
                  ]}
                >
                  {isPlayingVoice
                    ? profileData.voiceBio?.audioUrl
                      ? 'Playing Voice Bio...'
                      : 'Speaking...'
                    : profileData.voiceBio?.audioUrl
                      ? `Voice Bio • ${Math.max(1, Math.round(profileData.voiceBio.duration || 5))}s`
                      : isOtherUser
                        ? 'Voice bio • generated voice'
                        : 'Voice bio • Tap mic to record'}
                </Text>
              </TouchableOpacity>
              {!isOtherUser && (
                <TouchableOpacity
                  onPress={() => {
                    void stopAllProfileVoiceAudio();
                    setIsPlayingVoice(false);
                    setVoiceBioError('');
                    setRecordedBioUri(null);
                    setRecordedBioBlob(null);
                    setRecordBioSeconds(0);
                    setShowVoiceRecorder(true);
                  }}
                  activeOpacity={0.8}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 15,
                    backgroundColor: 'rgba(224, 40, 125, 0.18)',
                    borderWidth: 1,
                    borderColor: 'rgba(224, 40, 125, 0.5)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Mic size={14} color="#F472B6" />
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>

        {/* 3. STATS CARD (Moments | Audience | Interests) */}
        <View
          style={[
            styles.statsCard,
            !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
          ]}
        >
          <View style={styles.statCol}>
            <Text style={[styles.statValue, { color: colors.text }]}>{profileData.stats.moments}</Text>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Moments</Text>
          </View>

          <View style={[styles.statDivider, !isDark && { backgroundColor: colors.cardBorder }]} />

          <TouchableOpacity style={styles.statCol} onPress={() => setFollowModalTab('followers')} activeOpacity={0.75}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={[styles.statValue, { color: colors.text }]}>{profileData.stats.audience}</Text>
              {!isOtherUser && pendingRequestCount > 0 && (
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary }} />
              )}
            </View>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Audience</Text>
          </TouchableOpacity>

          <View style={[styles.statDivider, !isDark && { backgroundColor: colors.cardBorder }]} />

          <TouchableOpacity style={styles.statCol} onPress={() => setFollowModalTab('following')} activeOpacity={0.75}>
            <Text style={[styles.statValue, { color: colors.text }]}>{profileData.stats.interests}</Text>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Interests</Text>
          </TouchableOpacity>
        </View>

        {!isOtherUser && pendingRequestCount > 0 && (
          <TouchableOpacity
            onPress={() => setFollowModalTab('requests')}
            style={{
              marginHorizontal: 16,
              marginBottom: 10,
              paddingHorizontal: 14,
              paddingVertical: 9,
              borderRadius: 12,
              backgroundColor: 'rgba(224, 40, 125, 0.14)',
              borderWidth: 1,
              borderColor: 'rgba(224, 40, 125, 0.38)',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }}>
              Follow Requests ({pendingRequestCount})
            </Text>
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '800' }}>Review</Text>
          </TouchableOpacity>
        )}

        {/* 4. ACTION BUTTONS ROW (Edit / Follow + Message, Share Profile, Settings Gear) */}
        {followError ? (
          <Text style={{ color: '#FCA5A5', fontSize: 11.5, textAlign: 'center', marginBottom: 8, paddingHorizontal: 16 }}>
            {followError}
          </Text>
        ) : null}
        <View style={styles.actionsRow}>
          {isOtherUser ? (
            <>
              <TouchableOpacity
                style={[
                  styles.editProfileButtonWrapper,
                  !isFollowing && relationshipStatus !== 'REQUESTED' && relationshipStatus !== 'BLOCKED'
                    ? styles.pinkShadowButton
                    : null,
                  isFollowing &&
                    (isDark
                      ? { borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' }
                      : { borderWidth: 1, borderColor: colors.cardBorder }),
                ]}
                onPress={handleProfileFollowTap}
                disabled={followLoading || relationshipStatus === 'BLOCKED'}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={
                    isFollowing
                      ? isDark
                        ? ['rgba(255,255,255,0.22)', 'rgba(255,255,255,0.12)']
                        : ['#F1F5F9', '#E2E8F0']
                      : relationshipStatus === 'REQUESTED'
                        ? isDark
                          ? ['rgba(245,158,11,0.3)', 'rgba(245,158,11,0.18)']
                          : ['rgba(245,158,11,0.18)', 'rgba(245,158,11,0.10)']
                        : [colors.gradientStart, colors.gradientEnd]
                  }
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.editProfileGradient}
                >
                  <Text
                    style={[
                      styles.editProfileText,
                      !isDark && isFollowing && { color: colors.text },
                      !isDark && relationshipStatus === 'REQUESTED' && { color: '#B45309' },
                    ]}
                  >
                    {followLoading
                      ? '...'
                      : relationshipStatus === 'BLOCKED'
                        ? 'Blocked'
                        : isFollowing
                          ? 'Following'
                          : relationshipStatus === 'REQUESTED'
                            ? 'Requested'
                            : relationshipStatus === 'FOLLOWED_BY'
                              ? 'Follow Back'
                              : 'Follow'}
                  </Text>
                </LinearGradient>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.shareProfileButton,
                  !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
                ]}
                onPress={() => {
                  void stopAllProfileVoiceAudio();
                  setIsPlayingVoice(false);
                  onMessageUser?.(profileData.id || userId || profileData.username);
                }}
                activeOpacity={0.85}
              >
                <MessageCircle
                  size={15}
                  color={isDark ? '#FFFFFF' : colors.text}
                  strokeWidth={2.2}
                  style={{ marginRight: 6 }}
                />
                <Text style={[styles.shareProfileText, !isDark && { color: colors.text }]}>Message</Text>
              </TouchableOpacity>
            </>
          ) : (
            /* A. Edit Profile Button for Self */
            <TouchableOpacity
              style={[styles.editProfileButtonWrapper, styles.pinkShadowButton]}
              onPress={openEditProfileModal}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={[colors.gradientStart, colors.gradientEnd]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.editProfileGradient}
              >
                <Text style={styles.editProfileText}>Edit Profile</Text>
              </LinearGradient>
            </TouchableOpacity>
          )}

          {/* B. Share Profile Button */}
          {!isOtherUser && (
            <TouchableOpacity
              style={[
                styles.shareProfileButton,
                !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
              ]}
              onPress={handleShareProfile}
              activeOpacity={0.8}
            >
              <Share2 size={15} color={colors.text} strokeWidth={2.2} style={{ marginRight: 6 }} />
              <Text style={[styles.shareProfileText, { color: colors.text }]}>Share Profile</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* 5. TABS BAR (Moments, Video Comments, Liked) */}
        <View style={[styles.tabsBar, !isDark && { borderBottomColor: colors.cardBorder }, { zIndex: 25 }]}>
          {/* Tab 1: Moments */}
          <TouchableOpacity
            style={styles.tabButton}
            onPress={() => switchProfileTab('moments')}
            activeOpacity={0.8}
          >
            <View style={styles.tabLabelRow}>
              <Clapperboard
                size={17}
                color={activeTab === 'moments' ? colors.primary : '#94A3B8'}
                strokeWidth={activeTab === 'moments' ? 2.6 : 2}
                style={{ marginRight: 6 }}
              />
              <Text
                style={[
                  styles.tabLabelText,
                  activeTab === 'moments' && { color: colors.primary, fontWeight: '800' },
                ]}
              >
                Moments
              </Text>
            </View>
            {activeTab === 'moments' && (
              <View style={[styles.activeUnderline, { backgroundColor: colors.primary }]} />
            )}
          </TouchableOpacity>

          {/* Tab 2: Video Comments */}
          <TouchableOpacity
            style={[styles.tabButton, { flex: 1.3 }]}
            onPress={() => switchProfileTab('video_comments')}
            activeOpacity={0.8}
          >
            <View style={styles.tabLabelRow}>
              <CornerDownRight
                size={16}
                color={activeTab === 'video_comments' ? colors.primary : '#94A3B8'}
                strokeWidth={activeTab === 'video_comments' ? 2.6 : 2}
                style={{ marginRight: 4 }}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.tabLabelText,
                  activeTab === 'video_comments' && { color: colors.primary, fontWeight: '800' },
                ]}
              >
                Video Comments
              </Text>
            </View>
            {activeTab === 'video_comments' && (
              <View style={[styles.activeUnderline, { backgroundColor: colors.primary }]} />
            )}
          </TouchableOpacity>

          {/* Tab 3: Liked */}
          <TouchableOpacity
            style={styles.tabButton}
            onPress={() => switchProfileTab('liked')}
            activeOpacity={0.8}
          >
            <View style={styles.tabLabelRow}>
              <Heart
                size={17}
                color={activeTab === 'liked' ? colors.primary : '#94A3B8'}
                strokeWidth={activeTab === 'liked' ? 2.6 : 2}
                style={{ marginRight: 6 }}
              />
              <Text
                style={[
                  styles.tabLabelText,
                  activeTab === 'liked' && { color: colors.primary, fontWeight: '800' },
                ]}
              >
                Liked
              </Text>
            </View>
            {activeTab === 'liked' && (
              <View style={[styles.activeUnderline, { backgroundColor: colors.primary }]} />
            )}
          </TouchableOpacity>
        </View>

        {/* 6. TAB CONTENT (Moments / Video Comments / Liked — swipe left/right to switch tabs) */}
        <Animated.View
          style={[
            styles.tabContentArea,
            { transform: [{ translateX: tabSwipeX }] },
          ]}
          {...tabSwipeResponder.panHandlers}
        >
          {isOtherUser && !canViewPrivate ? (
            <View style={styles.emptyStateContainer}>
              <View style={styles.emptyIconBadge}>
                <Lock size={28} color={colors.primary} strokeWidth={2.4} />
              </View>
              <Text style={[styles.emptyTitle, !isDark && { color: colors.text }]}>This Account is Private</Text>
              <Text style={[styles.emptySubtitle, !isDark && { color: colors.textSecondary }]}>
                Follow @{profileData.username} to see their Moments and liked reels.
              </Text>
            </View>
          ) : (
            <>
              {/* TAB 1: MOMENTS EMPTY STATE */}
          {activeTab === 'moments' && moments.length === 0 && (isOtherUser || draftMoments.length === 0) && (
            <View style={styles.emptyStateContainer}>
              <View style={styles.emptyIconBadge}>
                <Clapperboard size={28} color={colors.primary} strokeWidth={2.4} />
              </View>
              <Text style={[styles.emptyTitle, !isDark && { color: colors.text }]}>No Moments yet.</Text>
              <Text style={[styles.emptySubtitle, !isDark && { color: colors.textSecondary }]}>
                Tap + to record your first moment.
              </Text>
            </View>
          )}

          {/* TAB 1: MOMENTS GRID (Instagram-style Drafts + Published Reels in 3-column grid) */}
          {activeTab === 'moments' && (moments.length > 0 || (!isOtherUser && draftMoments.length > 0)) && (
            <View style={styles.videoGrid}>
              {!isOtherUser && draftMoments.map((d, idx) => (
                <TouchableOpacity
                  key={`draft-${d.id || idx}`}
                  style={[styles.gridCard, { borderWidth: 1, borderColor: 'rgba(245, 158, 11, 0.5)' }]}
                  onPress={async () => {
                    try {
                      const r = await updateReelMetadata(d.id, { status: 'published' });
                      if (r?.success) {
                        setDraftMoments((prev) => prev.filter((x) => x.id !== d.id));
                        void syncProfileMoments();
                      }
                    } catch {}
                  }}
                  activeOpacity={0.85}
                >
                  {d.thumbnailUrl ? (
                    <Image source={{ uri: d.thumbnailUrl }} style={styles.gridThumb} />
                  ) : Platform.OS === 'web' && d.videoUrl ? (
                    // @ts-ignore web video frame preview
                    <video
                      src={`${d.videoUrl}#t=0.5`}
                      muted
                      playsInline
                      preload="metadata"
                      style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none', backgroundColor: '#130E24' }}
                    />
                  ) : (
                    <View style={[styles.gridThumb, { backgroundColor: '#1B1433', alignItems: 'center', justifyContent: 'center' }]}>
                      <Play size={22} color="#FDE68A" />
                    </View>
                  )}
                  <View
                    style={{
                      position: 'absolute',
                      top: 6,
                      left: 6,
                      backgroundColor: 'rgba(245, 158, 11, 0.92)',
                      paddingHorizontal: 6,
                      paddingVertical: 2,
                      borderRadius: 6,
                    }}
                  >
                    <Text style={{ color: '#0B0814', fontSize: 9.5, fontWeight: '900', letterSpacing: 0.4 }}>
                      DRAFT
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={(e: any) => {
                      e?.stopPropagation?.();
                      setConfirmDeleteVideo(d);
                    }}
                    activeOpacity={0.8}
                    style={{
                      position: 'absolute',
                      top: 6,
                      right: 6,
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      backgroundColor: 'rgba(15, 11, 26, 0.82)',
                      borderWidth: 1,
                      borderColor: 'rgba(239, 68, 68, 0.55)',
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: 10,
                    }}
                  >
                    <Trash2 size={12} color="#FCA5A5" />
                  </TouchableOpacity>
                  <View
                    style={{
                      position: 'absolute',
                      bottom: 6,
                      left: 6,
                      right: 6,
                      backgroundColor: 'rgba(224, 40, 125, 0.92)',
                      borderRadius: 8,
                      paddingVertical: 4,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800' }}>Tap to Publish</Text>
                  </View>
                </TouchableOpacity>
              ))}
              {moments.map((item, idx) => (
                <TouchableOpacity
                  key={item.id || idx}
                  style={styles.gridCard}
                  onPress={() => {
                    void stopAllProfileVoiceAudio();
                    setIsPlayingVoice(false);
                    onSelectVideo && onSelectVideo(item);
                  }}
                  activeOpacity={0.8}
                >
                  {item.thumbnailUrl ? (
                    <Image source={{ uri: item.thumbnailUrl }} style={styles.gridThumb} />
                  ) : Platform.OS === 'web' && item.videoUrl ? (
                    // @ts-ignore web video frame preview
                    <video
                      src={`${item.videoUrl}#t=0.5`}
                      muted
                      playsInline
                      preload="metadata"
                      style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none', backgroundColor: '#130E24' }}
                    />
                  ) : item.videoUrl ? (
                    <Video
                      source={{ uri: item.videoUrl }}
                      style={styles.gridThumb}
                      resizeMode={ResizeMode.COVER}
                      shouldPlay={false}
                      isMuted
                      positionMillis={400}
                      useNativeControls={false}
                    />
                  ) : (
                    <View style={[styles.gridThumb, { backgroundColor: '#1B1433', alignItems: 'center', justifyContent: 'center' }]}>
                      <Play size={22} color="#FFFFFF" />
                    </View>
                  )}
                  <View style={styles.gridOverlay}>
                    <Play size={10} color="#FFFFFF" fill="#FFFFFF" style={{ marginRight: 4 }} />
                    <Text style={styles.gridViews}>{item.views ?? 0}</Text>
                  </View>
                  {!isOtherUser && (
                    <TouchableOpacity
                      onPress={(e: any) => {
                        e?.stopPropagation?.();
                        setConfirmDeleteVideo(item);
                      }}
                      activeOpacity={0.8}
                      style={{
                        position: 'absolute',
                        top: 6,
                        right: 6,
                        width: 26,
                        height: 26,
                        borderRadius: 13,
                        backgroundColor: 'rgba(15, 11, 26, 0.8)',
                        borderWidth: 1,
                        borderColor: 'rgba(239, 68, 68, 0.55)',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 10,
                      }}
                    >
                      <Trash2 size={13} color="#FCA5A5" />
                    </TouchableOpacity>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* TAB 2: VIDEO COMMENTS */}
          {activeTab === 'video_comments' && videoComments.length === 0 && (
            <View style={styles.emptyStateContainer}>
              <View style={styles.emptyIconBadge}>
                <CornerDownRight size={28} color={colors.primary} strokeWidth={2.4} />
              </View>
              <Text style={[styles.emptyTitle, !isDark && { color: colors.text }]}>No Video Comments yet.</Text>
              <Text style={[styles.emptySubtitle, !isDark && { color: colors.textSecondary }]}>
                Reply to a moment with a video and it'll live here.
              </Text>
            </View>
          )}
          {activeTab === 'video_comments' && videoComments.length > 0 && (
            <View style={styles.replyCommentsGrid}>
              {videoComments.map((item, idx) => {
                const dateLabel = item.createdAt
                  ? new Date(item.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
                  : `${Math.round(item.duration || 5)}s`;
                return (
                  <TouchableOpacity
                    key={item.id || idx}
                    style={styles.replyCommentCard}
                    onPress={() => {
                      void stopAllProfileVoiceAudio();
                      setIsPlayingVoice(false);
                      onSelectVideo &&
                        onSelectVideo({
                          ...item,
                          id: item.videoId || item.id,
                          replyId: item.id,
                        });
                    }}
                    activeOpacity={0.85}
                  >
                    {Platform.OS === 'web' && item.videoUrl ? (
                      // @ts-ignore web video frame preview (reliable even if thumbnailUrl is missing/broken)
                      <video
                        src={`${item.videoUrl}#t=0.5`}
                        poster={item.thumbnailUrl || undefined}
                        muted
                        playsInline
                        preload="auto"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none', backgroundColor: '#130E24' }}
                      />
                    ) : item.thumbnailUrl ? (
                      <Image source={{ uri: item.thumbnailUrl }} style={styles.gridThumb} resizeMode="cover" />
                    ) : (
                      <View style={[styles.gridThumb, { backgroundColor: '#1B1433', alignItems: 'center', justifyContent: 'center' }]}>
                        <Play size={22} color="#FFFFFF" />
                      </View>
                    )}

                    <LinearGradient
                      colors={['rgba(0,0,0,0.35)', 'transparent', 'rgba(0,0,0,0.85)']}
                      style={StyleSheet.absoluteFillObject}
                      pointerEvents="none"
                    />

                    {/* Top-left Reply Icon (Pink) */}
                    <View style={styles.replyTopLeftBadge} pointerEvents="none">
                      <CornerDownRight size={13} color="#FF5FA2" strokeWidth={2.4} />
                    </View>

                    {/* Top-right Parent Video Inset Photo */}
                    {(item.parentThumbnailUrl || item.parentVideoUrl || item.parentAvatarUrl) ? (
                      <View style={styles.replyParentInset} pointerEvents="none">
                        {Platform.OS === 'web' && item.parentVideoUrl ? (
                          // @ts-ignore web video frame preview
                          <video
                            src={`${item.parentVideoUrl}#t=0.5`}
                            poster={item.parentThumbnailUrl || item.parentAvatarUrl || undefined}
                            muted
                            playsInline
                            preload="auto"
                            style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
                          />
                        ) : (item.parentThumbnailUrl || item.parentAvatarUrl) ? (
                          <Image
                            source={{ uri: item.parentThumbnailUrl || item.parentAvatarUrl }}
                            style={{ width: '100%', height: '100%' }}
                            resizeMode="cover"
                          />
                        ) : null}
                      </View>
                    ) : null}

                    {/* Bottom-left Replier's handle + Likes & Date */}
                    <View style={styles.replyBottomMeta} pointerEvents="none">
                      <Text style={styles.replyParentHandle} numberOfLines={1}>
                        {`↩ @${item.user?.username || item.parentUsername || 'creator'}`}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
                        <Heart size={11} color="#CBD5E1" style={{ marginRight: 4 }} />
                        <Text style={styles.replyMetaSubText}>
                          {`${item.likeCount ?? 0} • ${dateLabel}`}
                        </Text>
                      </View>
                    </View>

                    {/* Delete Video Comment (available to Reel owner on their profile OR reply author) */}
                    {(!isOtherUser || (authUser?.id && item.user?.id === authUser.id)) && (
                      <TouchableOpacity
                        style={{
                          position: 'absolute',
                          bottom: 8,
                          right: 8,
                          width: 26,
                          height: 26,
                          borderRadius: 13,
                          backgroundColor: 'rgba(15, 11, 26, 0.84)',
                          borderWidth: 1,
                          borderColor: 'rgba(239, 68, 68, 0.5)',
                          alignItems: 'center',
                          justifyContent: 'center',
                          zIndex: 20,
                        }}
                        onPress={(e: any) => {
                          e?.stopPropagation?.();
                          const parentVidId = item.videoId || item.id;
                          const runDelete = async () => {
                            try {
                              const res = await deleteVideoReply(parentVidId, item.id);
                              if (res?.success) {
                                setVideoComments((prev) => prev.filter((r) => r.id !== item.id));
                              }
                            } catch {}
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
                        <Trash2 size={12} color="#FCA5A5" />
                      </TouchableOpacity>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* TAB 3: LIKED */}
          {activeTab === 'liked' && likedMoments.length === 0 && (
            <View style={styles.emptyStateContainer}>
              <View style={styles.emptyIconBadge}>
                <Heart size={28} color={colors.primary} strokeWidth={2.4} />
              </View>
              <Text style={[styles.emptyTitle, !isDark && { color: colors.text }]}>No liked content yet.</Text>
              <Text style={[styles.emptySubtitle, !isDark && { color: colors.textSecondary }]}>
                Moments and video comments you like will appear here.
              </Text>
            </View>
          )}
          {activeTab === 'liked' && likedMoments.length > 0 && (
            <View style={styles.videoGrid}>
              {likedMoments.map((item, idx) => (
                <TouchableOpacity
                  key={item.id || idx}
                  style={styles.gridCard}
                  onPress={() => {
                    void stopAllProfileVoiceAudio();
                    setIsPlayingVoice(false);
                    onSelectVideo && onSelectVideo(item);
                  }}
                  activeOpacity={0.8}
                >
                  {item.thumbnailUrl ? (
                    <Image source={{ uri: item.thumbnailUrl }} style={styles.gridThumb} />
                  ) : Platform.OS === 'web' && item.videoUrl ? (
                    // @ts-ignore web video frame preview
                    <video
                      src={`${item.videoUrl}#t=0.5`}
                      muted
                      playsInline
                      preload="metadata"
                      style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none', backgroundColor: '#130E24' }}
                    />
                  ) : item.videoUrl ? (
                    <Video
                      source={{ uri: item.videoUrl }}
                      style={styles.gridThumb}
                      resizeMode={ResizeMode.COVER}
                      shouldPlay={false}
                      isMuted
                      positionMillis={400}
                      useNativeControls={false}
                    />
                  ) : (
                    <View style={[styles.gridThumb, { backgroundColor: '#1B1433', alignItems: 'center', justifyContent: 'center' }]}>
                      <Play size={22} color="#FFFFFF" />
                    </View>
                  )}
                  <View style={styles.gridOverlay}>
                    <Play size={10} color="#FFFFFF" fill="#FFFFFF" style={{ marginRight: 4 }} />
                    <Text style={styles.gridViews}>{item.views ?? 0}</Text>
                  </View>
                  {!isOtherUser && (
                    <TouchableOpacity
                      onPress={(e: any) => {
                        e?.stopPropagation?.();
                        setConfirmDeleteVideo(item);
                      }}
                      activeOpacity={0.8}
                      style={{
                        position: 'absolute',
                        top: 6,
                        right: 6,
                        width: 26,
                        height: 26,
                        borderRadius: 13,
                        backgroundColor: 'rgba(15, 11, 26, 0.8)',
                        borderWidth: 1,
                        borderColor: 'rgba(239, 68, 68, 0.55)',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 10,
                      }}
                    >
                      <Trash2 size={13} color="#FCA5A5" />
                    </TouchableOpacity>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          )}
            </>
          )}
        </Animated.View>
      </ScrollView>
      )}

      {/* 7. EDIT PROFILE MODAL */}
      <MobileModal
        visible={showEditModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowEditModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '86%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Edit Profile</Text>
              <TouchableOpacity onPress={() => setShowEditModal(false)}>
                <X size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 8 }}
            >
              {editError ? (
                <View style={{ backgroundColor: 'rgba(239, 68, 68, 0.16)', padding: 10, borderRadius: 10, marginBottom: 12 }}>
                  <Text style={{ color: '#FCA5A5', fontSize: 12, fontWeight: '600', textAlign: 'center' }}>
                    {editError}
                  </Text>
                </View>
              ) : null}

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Full Name</Text>
                <TextInput
                  style={styles.modalInput}
                  value={editFullName}
                  onChangeText={setEditFullName}
                  placeholder="Your full name"
                  placeholderTextColor="#64748B"
                />
              </View>

              <View style={styles.inputGroup}>
                <TouchableOpacity
                  onPress={handleUploadAvatar}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    paddingVertical: 10,
                    borderRadius: 12,
                    backgroundColor: 'rgba(224, 40, 125, 0.16)',
                    borderWidth: 1,
                    borderColor: 'rgba(224, 40, 125, 0.45)',
                    marginBottom: 14,
                    marginTop: 12,
                  }}
                >
                  <Camera size={16} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>
                    {uploadingAvatar ? 'Uploading Photo...' : 'Change Profile Photo'}
                  </Text>
                </TouchableOpacity>
                <Text style={styles.inputLabel}>Unique User ID</Text>
                <UsernameField
                  value={editUsername}
                  onChangeUsername={setEditUsername}
                  onStatusChange={setEditUsernameStatus}
                  excludeUserId={authUser?.id}
                  currentUsername={authUser?.username}
                  placeholder="username"
                  compact
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Location / City</Text>
                <LocationAutocompleteField
                  value={editLocation}
                  onChange={setEditLocation}
                  placeholder="Update city or address..."
                />
              </View>

              <TouchableOpacity
                style={[styles.saveModalButton, isSavingProfile && { opacity: 0.7 }]}
                onPress={handleSaveProfile}
                disabled={isSavingProfile}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={[colors.gradientStart, colors.gradientEnd]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.saveModalGradient}
                >
                  <Check size={18} color="#FFFFFF" strokeWidth={2.5} style={{ marginRight: 6 }} />
                  <Text style={styles.saveModalText}>
                    {isSavingProfile ? 'Saving...' : 'Save Changes'}
                  </Text>
                </LinearGradient>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </MobileModal>

      <MobileModal
        visible={Boolean(confirmDeleteVideo)}
        transparent
        animationType="fade"
        onRequestClose={() => !deletingVideo && setConfirmDeleteVideo(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { maxWidth: 320 },
              !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder, borderWidth: 1 },
            ]}
          >
            <Text style={[styles.modalTitle, { marginBottom: 8, color: colors.text }]}>Delete Reel?</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 18 }}>
              This will permanently delete your posted Reel from Besides.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setConfirmDeleteVideo(null)}
                disabled={deletingVideo}
                style={{
                  flex: 1,
                  paddingVertical: 11,
                  borderRadius: 12,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.surface,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={deletingVideo}
                onPress={async () => {
                  if (!confirmDeleteVideo?.id) return;
                  setDeletingVideo(true);
                  try {
                    const res = await deleteMyVideo(confirmDeleteVideo.id);
                    if (res?.success) {
                      const deletedId = confirmDeleteVideo.id;
                      setMoments((prev) => prev.filter((m) => m.id !== deletedId));
                      setDraftMoments((prev) => prev.filter((d) => d.id !== deletedId));
                      setLikedMoments((prev) => prev.filter((m) => m.id !== deletedId));
                      setProfileData((prev: any) => ({
                        ...prev,
                        stats: {
                          ...prev.stats,
                          moments: Math.max(0, (prev.stats?.moments || 1) - 1),
                        },
                      }));
                      setConfirmDeleteVideo(null);
                      void fetchProfileMeta();
                    }
                  } catch {
                  } finally {
                    setDeletingVideo(false);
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
                  {deletingVideo ? 'Deleting...' : 'Delete'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </MobileModal>

      <FollowersListModal
        visible={Boolean(followModalTab)}
        targetUserId={profileData.id || userId || authUser?.id || ''}
        targetUsername={profileData.username}
        isSelf={!isOtherUser}
        initialTab={followModalTab || 'followers'}
        onClose={() => setFollowModalTab(null)}
        onOpenProfile={(target) => {
          void stopAllProfileVoiceAudio();
          setIsPlayingVoice(false);
          onOpenProfile?.(target);
        }}
        onMessageUser={(target) => {
          void stopAllProfileVoiceAudio();
          setIsPlayingVoice(false);
          onMessageUser?.(target);
        }}
        onCountsChanged={() => {
          void fetchProfileMeta();
        }}
      />

      <MobileModal
        visible={showUnfollowConfirm}
        transparent
        animationType="fade"
        onRequestClose={() => setShowUnfollowConfirm(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={[styles.modalTitle, { marginBottom: 8 }]}>
              Unfollow @{profileData.username}?
            </Text>
            <Text style={{ color: '#94A3B8', fontSize: 13, marginBottom: 16 }}>
              {profileData.accountType === 'private'
                ? 'If you unfollow, you will need to request permission again to see their private Moments.'
                : 'Their Moments will no longer appear in your Following feed.'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setShowUnfollowConfirm(false)}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center' }}
              >
                <Text style={{ color: '#E2E8F0', fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmUnfollow}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: '#EF4444', alignItems: 'center' }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Unfollow</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </MobileModal>

      {/* Other User Options Menu (Share / Block) */}
      <MobileModal
        visible={showOtherMenu}
        transparent
        statusBarTranslucent
        animationType="slide"
        onRequestClose={() => setShowOtherMenu(false)}
      >
        <View style={styles.actionSheetOverlay}>
          <Pressable
            style={StyleSheet.absoluteFillObject}
            onPress={() => setShowOtherMenu(false)}
          />
          <View
            style={[
              styles.actionSheetContainer,
              {
                backgroundColor: isDark ? '#161129' : '#FFFFFF',
                borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                shadowOpacity: isDark ? 0.45 : 0.12,
              },
            ]}
          >
            {/* Drag Handle Pill */}
            <View
              style={{
                width: 40,
                height: 4,
                borderRadius: 2,
                backgroundColor: isDark ? 'rgba(255,255,255,0.22)' : '#CBD5E1',
                alignSelf: 'center',
                marginBottom: 14,
              }}
            />

            {/* Identity Header Row */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: isDark ? 'rgba(255,255,255,0.09)' : '#E2E8F0',
                paddingBottom: 14,
                marginBottom: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 12 }}>
                {profileData.avatarUrl ? (
                  <Image
                    source={{ uri: profileData.avatarUrl }}
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                      marginRight: 11,
                    }}
                  />
                ) : (
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      backgroundColor: isDark ? 'rgba(224, 40, 125, 0.22)' : '#F1F5F9',
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 11,
                    }}
                  >
                    <Text
                      style={{
                        color: isDark ? '#FFFFFF' : colors.text,
                        fontSize: 15,
                        fontWeight: '800',
                      }}
                    >
                      {(profileData.fullName || profileData.username || '?').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text
                    numberOfLines={1}
                    style={{ color: colors.text, fontSize: 15, fontWeight: '800' }}
                  >
                    {profileData.fullName || profileData.username}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ color: colors.textSecondary, fontSize: 12.5, marginTop: 1 }}
                  >
                    @{profileData.username}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setShowOtherMenu(false)}
                activeOpacity={0.75}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={17} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Share Profile Row */}
            <TouchableOpacity
              activeOpacity={0.72}
              onPress={() => {
                setShowOtherMenu(false);
                void handleShareProfile();
              }}
              style={{
                width: '100%',
                flexDirection: 'row',
                alignItems: 'center',
                paddingVertical: 12,
                paddingHorizontal: 6,
                borderRadius: 14,
              }}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginRight: 12,
                }}
              >
                <Share2 size={18} color={colors.text} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>
                  Share Profile
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 1 }}>
                  Send or copy link to @{profileData.username}
                </Text>
              </View>
              <ChevronRight size={18} color={colors.textSecondary} />
            </TouchableOpacity>

            <View
              style={{
                height: StyleSheet.hairlineWidth,
                backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : '#F1F5F9',
                marginVertical: 2,
                marginHorizontal: 6,
              }}
            />

            {/* Block User Row */}
            <TouchableOpacity
              activeOpacity={0.72}
              onPress={() => {
                setShowOtherMenu(false);
                setShowBlockConfirm(true);
              }}
              style={{
                width: '100%',
                flexDirection: 'row',
                alignItems: 'center',
                paddingVertical: 12,
                paddingHorizontal: 6,
                borderRadius: 14,
              }}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginRight: 12,
                }}
              >
                <Ban size={18} color="#EF4444" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#EF4444', fontSize: 15, fontWeight: '700' }}>
                  Block @{profileData.username}
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 1 }}>
                  Hide profile, moments &amp; messages
                </Text>
              </View>
              <ChevronRight size={18} color="#EF4444" style={{ opacity: 0.7 }} />
            </TouchableOpacity>

            {/* Full-Width Cancel Button */}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setShowOtherMenu(false)}
              style={{
                width: '100%',
                marginTop: 14,
                height: 46,
                borderRadius: 14,
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  color: isDark ? '#E2E8F0' : colors.text,
                  fontSize: 14.5,
                  fontWeight: '700',
                }}
              >
                Cancel
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </MobileModal>

      {/* Block User Confirmation Modal */}
      <MobileModal
        visible={showBlockConfirm}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => !blockingUser && setShowBlockConfirm(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              !isDark && { backgroundColor: '#FFFFFF', borderColor: colors.cardBorder },
            ]}
          >
            <View style={{ alignItems: 'center', marginBottom: 12 }}>
              <View
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 24,
                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 10,
                }}
              >
                <Ban size={22} color="#EF4444" />
              </View>
              <Text style={[styles.modalTitle, { color: colors.text, textAlign: 'center' }]}>
                Block @{profileData.username}?
              </Text>
            </View>
            <Text
              style={{
                color: colors.textSecondary,
                fontSize: 13,
                lineHeight: 19,
                textAlign: 'center',
                marginBottom: 18,
              }}
            >
              They won&apos;t be able to find your profile, view your Reels or replies, or message you on Besides. Any follows between you will be removed. You can unblock them anytime in Settings → Blocked Accounts.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setShowBlockConfirm(false)}
                disabled={blockingUser}
                style={{
                  flex: 1,
                  height: 44,
                  borderRadius: 12,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: isDark ? '#E2E8F0' : colors.text, fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={blockingUser}
                onPress={async () => {
                  const targetKey = profileData.id || userId || profileData.username;
                  if (!targetKey) return;
                  setBlockingUser(true);
                  try {
                    await blockUser(targetKey);
                    void stopAllProfileVoiceAudio();
                    setIsPlayingVoice(false);
                    setShowBlockConfirm(false);
                    setShowOtherMenu(false);
                    onBack?.();
                  } catch (err: any) {
                    setFollowError(err?.response?.data?.message || 'Failed to block user.');
                    setShowBlockConfirm(false);
                  } finally {
                    setBlockingUser(false);
                  }
                }}
                style={{
                  flex: 1,
                  height: 44,
                  borderRadius: 12,
                  backgroundColor: '#EF4444',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {blockingUser ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Block</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </MobileModal>
      <AvatarCropModal
        visible={Boolean(pendingAvatarCrop)}
        source={pendingAvatarCrop}
        onCancel={() => setPendingAvatarCrop(null)}
        onConfirm={(croppedUri) => {
          void uploadCroppedAvatar(croppedUri);
        }}
      />

      {/* Custom Voice Bio Recorder Modal (max 30s) */}
      <MobileModal
        visible={showVoiceRecorder}
        transparent
        animationType="slide"
        onRequestClose={closeVoiceRecorder}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <Text style={[styles.modalTitle, { color: colors.text, marginBottom: 0 }]}>Record Voice Bio</Text>
              <TouchableOpacity onPress={closeVoiceRecorder}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: 12.5, marginBottom: 16 }}>
              Record up to 30 seconds introducing yourself. Visitors hear this when they open your profile.
            </Text>

            <View style={{ alignItems: 'center', paddingVertical: 14 }}>
              <Text style={{ color: isRecordingBio ? '#F43F5E' : colors.text, fontSize: 30, fontWeight: '900', marginBottom: 14 }}>
                {`0:${String(isRecordingBio ? recordBioSeconds : recordedBioDuration).padStart(2, '0')} / 0:30`}
              </Text>

              <TouchableOpacity
                onPress={isRecordingBio ? stopBioRecording : startBioRecording}
                activeOpacity={0.85}
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: 34,
                  backgroundColor: isRecordingBio ? '#EF4444' : '#E0287D',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {isRecordingBio ? <Square size={24} color="#FFFFFF" fill="#FFFFFF" /> : <Mic size={28} color="#FFFFFF" />}
              </TouchableOpacity>
              <Text style={{ color: colors.textMuted, fontSize: 11.5, marginTop: 8 }}>
                {isRecordingBio ? 'Tap to stop recording' : recordedBioUri ? 'Tap mic to re-record' : 'Tap mic to start'}
              </Text>
            </View>

            {voiceBioError ? (
              <Text style={{ color: '#F87171', fontSize: 12, textAlign: 'center', marginBottom: 10 }}>
                {voiceBioError}
              </Text>
            ) : null}

            {recordedBioUri && !isRecordingBio ? (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                <TouchableOpacity
                  onPress={togglePreviewRecordedBio}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingVertical: 11,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.cardBorder,
                  }}
                >
                  {isPreviewingBio ? <Pause size={15} color={colors.text} /> : <Play size={15} color={colors.text} />}
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>
                    {isPreviewingBio ? 'Pause' : 'Preview'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleSaveVoiceBio}
                  disabled={savingVoiceBio}
                  style={{
                    flex: 1.4,
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingVertical: 11,
                    borderRadius: 12,
                    backgroundColor: '#E0287D',
                    opacity: savingVoiceBio ? 0.65 : 1,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>
                    {savingVoiceBio ? 'Saving...' : 'Save Voice Bio'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {profileData?.voiceBio?.audioUrl && !isRecordingBio ? (
              <TouchableOpacity
                onPress={() => setConfirmDeleteBio(true)}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 14, paddingVertical: 8 }}
              >
                <Trash2 size={14} color="#F87171" />
                <Text style={{ color: '#F87171', fontSize: 12.5, fontWeight: '700' }}>
                  Delete Current Voice Bio
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </MobileModal>

      {/* Confirm Delete Voice Bio Modal */}
      <MobileModal
        visible={confirmDeleteBio}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmDeleteBio(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.modalTitle, { color: colors.text, marginBottom: 8 }]}>Delete Voice Bio?</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 16 }}>
              Your recorded Voice Bio will be removed and your profile will revert to the default greeting.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setConfirmDeleteBio(false)}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center' }}
              >
                <Text style={{ color: colors.text, fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleDeleteSavedVoiceBio}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: '#EF4444', alignItems: 'center' }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </MobileModal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B0814',
  },
  // 1. TOP HEADER
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
    position: 'relative',
  },
  headerCenter: {
    alignItems: 'center',
  },
  headerUsername: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  headerRightActions: {
    position: 'absolute',
    right: 16,
    top: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    zIndex: 10,
  },
  settingsButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButton: {
    position: 'absolute',
    left: 16,
    top: 10,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },

  scrollArea: {
    flex: 1,
  },

  // 2. HERO SECTION
  heroSection: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 22,
    zIndex: 20,
    overflow: 'visible',
  },
  avatarWrapper: {
    position: 'relative',
    marginRight: 20,
    alignItems: 'center',
    justifyContent: 'center',
    width: 86,
    height: 86,
    overflow: 'visible',
    zIndex: 20,
  },
  avatarGlowRing: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    borderWidth: 2.5,
    borderColor: '#22C55E',
    shadowColor: '#22C55E',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.85,
    shadowRadius: 10,
    elevation: 8,
    zIndex: 5,
  },
  animatedAvatarContainer: {
    width: 82,
    height: 82,
    borderRadius: 41,
    overflow: 'hidden',
    backgroundColor: '#161129',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    overflow: 'hidden',
    borderWidth: 2.5,
    borderColor: '#0B0814',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
    shadowRadius: 4,
    elevation: 6,
  },
  cameraBadgeGradient: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroMeta: {
    flex: 1,
    justifyContent: 'center',
  },
  fullNameText: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '900',
    letterSpacing: -0.3,
    marginBottom: 2,
  },
  handleText: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '500',
    marginBottom: 8,
  },
  voiceBioPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(224, 40, 125, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.25)',
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignSelf: 'flex-start',
  },
  voiceBioText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },

  // 3. STATS CARD
  statsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    marginHorizontal: 16,
    marginTop: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 16,
    paddingVertical: 10,
    marginBottom: 10,
  },
  statCol: {
    alignItems: 'center',
    flex: 1,
  },
  statValue: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.2,
  },
  statLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },

  // 4. ACTION BUTTONS ROW
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 10,
  },
  editProfileButtonWrapper: {
    flex: 1.4,
    borderRadius: 22,
    overflow: 'hidden',
  },
  pinkShadowButton: {
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 6,
  },
  editProfileGradient: {
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editProfileText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  shareProfileButton: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 22,
    paddingVertical: 12,
  },
  shareProfileText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  gearIconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // 5. TABS BAR
  tabsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 8,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    position: 'relative',
  },
  tabLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabLabelText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  activeUnderline: {
    position: 'absolute',
    bottom: -1,
    left: '20%',
    right: '20%',
    height: 2.5,
    borderRadius: 1.5,
  },

  // 6. TAB CONTENT AREA
  tabContentArea: {
    width: '100%',
    minHeight: 260,
    paddingTop: 2,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'flex-start',
    ...(Platform.OS === 'web' ? { touchAction: 'pan-y' } : {}),
  },
  emptyStateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  emptyIconBadge: {
    width: 58,
    height: 58,
    borderRadius: 18,
    backgroundColor: 'rgba(224, 40, 125, 0.12)',
    borderWidth: 1.5,
    borderColor: 'rgba(224, 40, 125, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.2,
    marginBottom: 8,
  },
  emptySubtitle: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 240,
  },

  // Video Grid for Moments (3-column tall vertical rectangles)
  videoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: '100%',
  },
  gridCard: {
    width: '33.33%',
    aspectRatio: 0.68,
    padding: 2,
    borderRadius: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  gridThumb: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
  },
  replyCommentsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    width: '100%',
    paddingHorizontal: 6,
    gap: 6,
  },
  replyCommentCard: {
    width: '31.8%',
    aspectRatio: 0.65,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#161129',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    position: 'relative',
    marginBottom: 6,
  },
  replyTopLeftBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(10, 8, 20, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  replyParentInset: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 36,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: '#E0287D',
    backgroundColor: '#120F1D',
    zIndex: 10,
  },
  replyBottomMeta: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    right: 6,
    zIndex: 10,
  },
  replyParentHandle: {
    color: '#FF5FA2',
    fontSize: 10.5,
    fontWeight: '800',
  },
  replyMetaSubText: {
    color: '#CBD5E1',
    fontSize: 9.5,
    fontWeight: '600',
  },
  gridOverlay: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  gridViews: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },

  // 7. MODAL
  actionSheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
    alignItems: 'stretch',
    paddingHorizontal: 0,
  },
  actionSheetContainer: {
    width: '100%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingTop: 10,
    paddingHorizontal: 16,
    paddingBottom: Platform.OS === 'ios' ? 34 : 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowRadius: 14,
    elevation: 18,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#161129',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  inputGroup: {
    marginBottom: 14,
  },
  inputLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  modalInput: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 14,
  },
  saveModalButton: {
    borderRadius: 18,
    overflow: 'hidden',
    marginTop: 8,
  },
  saveModalGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  saveModalText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
