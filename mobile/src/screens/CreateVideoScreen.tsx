import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Audio, Video as VideoPlayer, ResizeMode } from 'expo-av';
import { Camera as ExpoCamera, CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system';
import {
  Camera,
  Check,
  Clock,
  Film,
  Globe,
  Hash,
  LayoutGrid,
  Link2,
  Lock,
  Maximize2,
  Music,
  Palette,
  RefreshCw,
  RotateCcw,
  Scissors,
  Send,
  Sparkles,
  Square,
  Type,
  Upload,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import api, { API_BASE_URL, ensureMusicTrack, fetchChallenges, fetchMusicTracks, getAuthToken, presignReelUpload, publishReel, resolveMusicStreamUrl, uploadBlobMultipartToS3, uploadToPresignedUrlWithRetry } from '../services/api';
import { compressVideoFileForUpload, compressWebVideoForUpload } from '../utils/videoCompression';
import { LocationAutocompleteField, SelectedLocationValue } from '../components/LocationAutocompleteField';
import { MusicPickerModal, MusicTrackItem } from '../components/MusicPickerModal';
import { GradientPlayIcon } from '../components/GradientPlayIcon';
import { UploadProgressButton } from '../components/UploadProgressButton';

interface CreateVideoScreenProps {
  onClose: () => void;
  onPublishSuccess?: (videoId?: string, isDraft?: boolean) => void;
  initialMusicTrack?: MusicTrackItem | null;
}

const CATEGORIES = [
  'Travel',
  'Food',
  'Fashion',
  'Fitness',
  'Entertainment',
  'Education',
  'Tech',
  'Sports',
  'Lifestyle',
  'Comedy',
];

const FILTERS = [
  { id: 'normal', label: 'Normal', color: 'transparent', css: 'none' },
  { id: 'warm', label: 'Warm', color: 'rgba(245, 158, 11, 0.14)', css: 'saturate(1.18) brightness(1.04) sepia(0.18)' },
  { id: 'cool', label: 'Cool', color: 'rgba(56, 189, 248, 0.14)', css: 'saturate(1.08) contrast(1.04) hue-rotate(12deg)' },
  { id: 'vivid', label: 'Vivid', color: 'rgba(224, 40, 125, 0.10)', css: 'saturate(1.38) contrast(1.12)' },
  { id: 'vintage', label: 'Vintage', color: 'rgba(180, 130, 70, 0.16)', css: 'sepia(0.38) contrast(1.08) saturate(0.82)' },
  { id: 'bw', label: 'B&W', color: 'rgba(0, 0, 0, 0.12)', css: 'grayscale(1) contrast(1.12)' },
  { id: 'cinema', label: 'Cinema', color: 'rgba(20, 184, 166, 0.10)', css: 'contrast(1.15) saturate(1.12) brightness(0.96)' },
];

const TEXT_GRADIENTS: [string, string][] = [
  ['#EC4899', '#A855F7'],
  ['#0EA5E9', '#6366F1'],
  ['#F59E0B', '#EF4444'],
  ['#10B981', '#059669'],
  ['#1E1B4B', '#312E81'],
];

const isCanvasMostlyBlack = (ctx: CanvasRenderingContext2D, w: number, h: number): boolean => {
  try {
    const sampleW = Math.min(32, Math.max(8, w));
    const sampleH = Math.min(32, Math.max(8, h));
    const tmp = document.createElement('canvas');
    tmp.width = sampleW;
    tmp.height = sampleH;
    const tctx = tmp.getContext('2d');
    if (!tctx) return false;
    tctx.drawImage(ctx.canvas, 0, 0, sampleW, sampleH);
    const data = tctx.getImageData(0, 0, sampleW, sampleH).data;
    let totalLum = 0;
    const pixels = sampleW * sampleH;
    for (let i = 0; i < data.length; i += 4) {
      totalLum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    return totalLum / pixels < 12;
  } catch {
    return false;
  }
};

const captureVideoMetaAndThumb = (
  videoUrl: string
): Promise<{ blob: Blob | null; duration: number; width: number; height: number }> => {
  if (typeof document === 'undefined') {
    return Promise.resolve({ blob: null, duration: 15, width: 720, height: 1280 });
  }
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.crossOrigin = 'anonymous';
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    let settled = false;
    let triedSecondSeek = false;

    const finish = (blob: Blob | null, dur: number, w: number, h: number) => {
      if (settled) return;
      settled = true;
      vid.src = '';
      resolve({
        blob,
        duration: dur > 0 && Number.isFinite(dur) ? dur : 15,
        width: w || 720,
        height: h || 1280,
      });
    };

    const timer = setTimeout(() => finish(null, 15, 720, 1280), 5000);

    const seekFirst = () => {
      try {
        const dur = vid.duration && Number.isFinite(vid.duration) ? vid.duration : 15;
        vid.currentTime = Math.min(1.2, Math.max(0.4, dur * 0.25));
      } catch {}
    };

    vid.onloadedmetadata = seekFirst;

    vid.onseeked = () => {
      try {
        if (vid.readyState < 2) {
          setTimeout(() => {
            if (!settled) {
              try { vid.currentTime = vid.currentTime; } catch {}
            }
          }, 120);
          return;
        }
        const w = vid.videoWidth || 720;
        const h = vid.videoHeight || 1280;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          clearTimeout(timer);
          finish(null, vid.duration, w, h);
          return;
        }
        ctx.drawImage(vid, 0, 0, w, h);
        if (isCanvasMostlyBlack(ctx, w, h)) {
          if (!triedSecondSeek) {
            triedSecondSeek = true;
            const dur = vid.duration && Number.isFinite(vid.duration) ? vid.duration : 15;
            vid.currentTime = Math.max(0.2, Math.min(dur - 0.2, dur * 0.55));
            return;
          }
          clearTimeout(timer);
          // Skip uploading a solid-black frame so backend FFmpeg extracts a real one
          finish(null, vid.duration, w, h);
          return;
        }
        canvas.toBlob(
          (blob) => {
            clearTimeout(timer);
            finish(blob, vid.duration, w, h);
          },
          'image/jpeg',
          0.82
        );
      } catch {
        clearTimeout(timer);
        finish(null, vid.duration, vid.videoWidth, vid.videoHeight);
      }
    };

    vid.onerror = () => {
      clearTimeout(timer);
      finish(null, 15, 720, 1280);
    };

    vid.src = videoUrl;
  });
};

export const CreateVideoScreen: React.FC<CreateVideoScreenProps> = ({
  onClose,
  onPublishSuccess,
  initialMusicTrack = null,
}) => {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  // Step 1: Capture / Select video
  const [videoUri, setVideoUri] = useState<string | null>(null);
  const [videoFile, setVideoFile] = useState<File | Blob | null>(null);
  const [thumbBlob, setThumbBlob] = useState<Blob | null>(null);
  const [durationSec, setDurationSec] = useState<number>(0);
  const [fileSizeMb, setFileSizeMb] = useState<number>(0);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: 720,
    height: 1280,
  });

  // Webcam recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('environment');
  const [cameraPreviewReady, setCameraPreviewReady] = useState(false);
  const previewStreamRef = useRef<MediaStream | null>(null);
  const [studioDuration, setStudioDuration] = useState<'3m' | '60s' | '15s' | 'PHOTO' | 'TEXT'>('15s');
  const [previewPaused, setPreviewPaused] = useState(false);
  const [capturedMediaType, setCapturedMediaType] = useState<'video' | 'image'>('video');
  const [textModeContent, setTextModeContent] = useState('');
  const [textModeBgIdx, setTextModeBgIdx] = useState(0);
  const [studioTab, setStudioTab] = useState<'LIVE' | 'CAMERA' | 'CREATE'>('CAMERA');
  const [showGridOverlay, setShowGridOverlay] = useState(false);
  const [beautyEnabled, setBeautyEnabled] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<1 | 1.5 | 2>(1);
  const [timerMode, setTimerMode] = useState<0 | 3 | 10>(0);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const liveVideoRef = useRef<any>(null);
  const nativeCameraRef = useRef<CameraView | null>(null);
  const nativeRecordingActiveRef = useRef(false);
  const nativeStoppingRef = useRef(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const [nativeCameraReady, setNativeCameraReady] = useState(false);
  const [webCameraDenied, setWebCameraDenied] = useState(false);
  const timerRef = useRef<any>(null);
  const secondsRef = useRef(0);
  const lastCameraTapRef = useRef(0);

  // Step 2: Editing state
  const [selectedFilter, setSelectedFilter] = useState(FILTERS[0]);
  const [textOverlay, setTextOverlay] = useState('');
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(60);
  const [originalVolume, setOriginalVolume] = useState(100);

  // Step 3: Metadata, Tagging, Location, Challenge & Privacy
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [hashtagInput, setHashtagInput] = useState('');
  const [customHashtags, setCustomHashtags] = useState<string[]>([]);
  const [trendingHashtags, setTrendingHashtags] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('Travel');
  const [challenges, setChallenges] = useState<any[]>([]);
  const [selectedChallengeId, setSelectedChallengeId] = useState<string | null>(null);
  const [musicTracks, setMusicTracks] = useState<any[]>([]);
  const [selectedMusicId, setSelectedMusicId] = useState<string | null>(initialMusicTrack?.id || null);
  const [selectedMusicTrack, setSelectedMusicTrack] = useState<MusicTrackItem | null>(initialMusicTrack);
  const [musicModalVisible, setMusicModalVisible] = useState(false);
  const [uploadChoiceVisible, setUploadChoiceVisible] = useState(false);
  const [externalUrlInput, setExternalUrlInput] = useState('');
  const [externalUrlError, setExternalUrlError] = useState<string | null>(null);
  const [musicStartOffset, setMusicStartOffset] = useState(0);
  const [musicVolume, setMusicVolume] = useState(75);
  const recordAudioRef = useRef<HTMLAudioElement | null>(null);
  const editAudioRef = useRef<HTMLAudioElement | null>(null);
  const nativeEditSoundRef = useRef<Audio.Sound | null>(null);
  const editVideoRef = useRef<VideoPlayer | null>(null);
  const [locationVal, setLocationVal] = useState<SelectedLocationValue | null>(null);

  // People Tagging
  const [tagQuery, setTagQuery] = useState('');
  const [tagResults, setTagResults] = useState<any[]>([]);
  const [taggedUsers, setTaggedUsers] = useState<any[]>([]);

  // Privacy & Audience
  const [audience, setAudience] = useState<'public' | 'followers'>('public');
  const [commentsEnabled, setCommentsEnabled] = useState(true);
  const [sharingEnabled, setSharingEnabled] = useState(true);
  const [downloadsEnabled, setDownloadsEnabled] = useState(true);
  const [remixEnabled, setRemixEnabled] = useState(true);

  // Publishing state
  const [publishing, setPublishing] = useState(false);
  const [publishMode, setPublishMode] = useState<'publish' | 'draft' | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [draftSavedNotice, setDraftSavedNotice] = useState(false);
  const [publishedNotice, setPublishedNotice] = useState(false);

  useEffect(() => {
    fetchChallenges().then(setChallenges).catch(() => {});
    fetchMusicTracks().then(setMusicTracks).catch(() => {});
    api
      .get('/explore', { params: { tab: 'hashtags' } })
      .then((r) => {
        if (Array.isArray(r.data?.trendingHashtags)) {
          setTrendingHashtags(r.data.trendingHashtags.slice(0, 10));
        }
      })
      .catch(() => {});
    return () => {
      stopWebcam();
      stopMusicPreviewAudio();
    };
  }, []);

  useEffect(() => {
    const q = tagQuery.trim().replace(/^@+/, '');
    if (q.length < 2) {
      setTagResults([]);
      return;
    }
    const t = setTimeout(() => {
      api
        .get('/explore', { params: { tab: 'users', q } })
        .then((res) => setTagResults(Array.isArray(res.data?.users) ? res.data.users.slice(0, 5) : []))
        .catch(() => setTagResults([]));
    }, 300);
    return () => clearTimeout(t);
  }, [tagQuery]);

  const stopPreviewStream = () => {
    try {
      previewStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    previewStreamRef.current = null;
    setCameraPreviewReady(false);
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || videoUri || isRecording) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: cameraFacing,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        try {
          const track = stream.getVideoTracks()[0];
          const caps: any = track?.getCapabilities?.();
          if (caps?.zoom) {
            track.applyConstraints({ advanced: [{ zoom: 1 }] } as any).catch(() => {});
          }
        } catch {}
        stopPreviewStream();
        previewStreamRef.current = stream;
        setWebCameraDenied(false);
        setCameraPreviewReady(true);
        setTimeout(() => {
          if (liveVideoRef.current) {
            liveVideoRef.current.srcObject = stream;
            liveVideoRef.current.play?.().catch(() => {});
          }
        }, 50);
      })
      .catch(() => {
        if (!cancelled) {
          setCameraPreviewReady(false);
          setWebCameraDenied(true);
        }
      });
    return () => {
      cancelled = true;
      stopPreviewStream();
    };
  }, [videoUri, isRecording, cameraFacing]);

  // Re-sync native camera permission state silently when returning from phone Settings
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !videoUri && !cameraPermission?.granted) {
        void ExpoCamera.getCameraPermissionsAsync()
          .then((status) => {
            if (status.granted) {
              void requestCameraPermission();
              setCameraError(null);
            }
          })
          .catch(() => {});
      }
    });
    return () => sub.remove();
  }, [videoUri, cameraPermission?.granted, requestCameraPermission]);

  const handleEnableCamera = async () => {
    setCameraError(null);
    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera is unavailable in this browser. Use Upload Video instead.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: cameraFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        stopPreviewStream();
        previewStreamRef.current = stream;
        setWebCameraDenied(false);
        setCameraPreviewReady(true);
        setTimeout(() => {
          if (liveVideoRef.current) {
            liveVideoRef.current.srcObject = stream;
            liveVideoRef.current.play?.().catch(() => {});
          }
        }, 50);
      } catch {
        setWebCameraDenied(true);
        setCameraError('Camera permission is blocked in your browser. Click the lock/camera icon in the address bar and allow Camera access.');
      }
      return;
    }

    try {
      if (cameraPermission && !cameraPermission.granted && !cameraPermission.canAskAgain) {
        await Linking.openSettings();
        return;
      }
      const camRes = await requestCameraPermission();
      if (!camRes.granted) {
        if (!camRes.canAskAgain) {
          await Linking.openSettings();
        } else {
          setCameraError('Camera permission is required to record a Reel.');
        }
        return;
      }
      if (micPermission && !micPermission.granted) {
        if (!micPermission.canAskAgain) {
          await Linking.openSettings();
        } else {
          await requestMicPermission();
        }
      }
    } catch (err: any) {
      setCameraError(err?.message || 'Unable to request camera permission.');
    }
  };

  useEffect(() => {
    if (Platform.OS === 'web' || videoUri || studioDuration === 'TEXT') return;
    if (cameraPermission && !cameraPermission.granted && cameraPermission.canAskAgain) {
      void requestCameraPermission();
    }
    if (micPermission && !micPermission.granted && micPermission.canAskAgain) {
      void requestMicPermission();
    }
  }, [videoUri, studioDuration, cameraPermission?.granted, cameraPermission?.canAskAgain, micPermission?.granted, micPermission?.canAskAgain]);

  const stopMusicPreviewAudio = () => {
    try {
      if (recordAudioRef.current) {
        recordAudioRef.current.pause();
        recordAudioRef.current.src = '';
        recordAudioRef.current = null;
      }
    } catch {}
    try {
      if (editAudioRef.current) {
        editAudioRef.current.pause();
        editAudioRef.current.src = '';
        editAudioRef.current = null;
      }
    } catch {}
  };

  const stopWebcam = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    stopMusicPreviewAudio();
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    } catch {}
    recorderRef.current = null;
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    streamRef.current = null;
  };

  // Clean up any active native recording if the user exits mid-recording
  useEffect(() => {
    return () => {
      if (Platform.OS !== 'web' && nativeRecordingActiveRef.current) {
        try {
          nativeCameraRef.current?.stopRecording();
        } catch {}
        nativeRecordingActiveRef.current = false;
        nativeStoppingRef.current = false;
      }
    };
  }, []);

  const handleStartRecord = async () => {
    setCameraError(null);

    if (Platform.OS !== 'web') {
      if (nativeRecordingActiveRef.current || isRecording) {
        if (nativeStoppingRef.current) return;
        nativeStoppingRef.current = true;
        if (timerRef.current) clearInterval(timerRef.current);
        stopMusicPreviewAudio();
        try {
          nativeCameraRef.current?.stopRecording();
        } catch {}
        setIsRecording(false);
        return;
      }

      const camPerm = cameraPermission?.granted ? cameraPermission : await requestCameraPermission();
      if (!camPerm.granted) {
        setCameraError('Camera permission is required to record a Reel.');
        return;
      }
      const micPerm = micPermission?.granted ? micPermission : await requestMicPermission();
      if (!micPerm.granted) {
        setCameraError('Microphone permission is required to record audio.');
        return;
      }

      if (nativeCameraRef.current && nativeCameraReady) {
        const maxDurationSec = studioDuration === '3m' ? 180 : studioDuration === '60s' ? 60 : 15;
        nativeRecordingActiveRef.current = true;
        nativeStoppingRef.current = false;
        secondsRef.current = 0;
        setRecordSeconds(0);
        setIsRecording(true);
        timerRef.current = setInterval(() => {
          setRecordSeconds((prev) => {
            const next = prev + 1;
            secondsRef.current = next;
            if (next >= maxDurationSec) {
              try {
                nativeCameraRef.current?.stopRecording();
              } catch {}
              return maxDurationSec;
            }
            return next;
          });
        }, 1000);
        try {
          const recorded = await nativeCameraRef.current.recordAsync({ maxDuration: maxDurationSec });
          if (recorded?.uri) {
            setCapturedMediaType('video');
            setVideoFile(null);
            setVideoUri(recorded.uri);
            const dur = Math.max(1, secondsRef.current || 1);
            setDurationSec(dur);
            setTrimEnd(dur);
          }
        } catch (err: any) {
          const msg = String(err?.message || '');
          if (/already in progress/i.test(msg)) {
            try {
              nativeCameraRef.current?.stopRecording();
            } catch {}
            setCameraError('Stopped previous recording — tap record again.');
          } else {
            setCameraError(msg || 'Unable to record video on this device.');
          }
        } finally {
          if (timerRef.current) clearInterval(timerRef.current);
          stopMusicPreviewAudio();
          nativeRecordingActiveRef.current = false;
          nativeStoppingRef.current = false;
          setIsRecording(false);
        }
        return;
      }

      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setCameraError('Camera permission is required to record a Reel.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Videos,
        videoMaxDuration: 180,
        quality: 0.85,
      });
      if (!res.canceled && res.assets?.[0]) {
        const asset = res.assets[0];
        const dur = asset.duration ? Math.max(1, Math.round(asset.duration / 1000)) : 15;
        setVideoUri(asset.uri);
        setDurationSec(dur);
        setTrimEnd(dur);
      }
      return;
    }

    if (isRecording) {
      stopWebcam();
      setIsRecording(false);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setCameraError('Camera recording is unavailable in this browser. Use Upload Video instead.');
      return;
    }

    try {
      stopPreviewStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: cameraFacing,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      chunksRef.current = [];
      secondsRef.current = 0;
      setRecordSeconds(0);
      setIsRecording(true);

      setTimeout(() => {
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          liveVideoRef.current.play?.().catch(() => {});
        }
      }, 60);

      const mimes = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
      const chosen = mimes.find((m) => {
        try {
          return MediaRecorder.isTypeSupported(m);
        } catch {
          return false;
        }
      });
      const rec = chosen
        ? new MediaRecorder(stream, { mimeType: chosen, videoBitsPerSecond: 2200000 })
        : new MediaRecorder(stream, { videoBitsPerSecond: 2200000 });
      recorderRef.current = rec;

      // Sync-play selected background music during recording
      const recMusicUrl = resolveMusicStreamUrl(selectedMusicTrack);
      if (recMusicUrl && typeof window !== 'undefined' && typeof window.Audio !== 'undefined') {
        try {
          const recAudio = new window.Audio(recMusicUrl);
          recAudio.preload = 'auto';
          if (musicStartOffset > 0) {
            recAudio.addEventListener(
              'loadedmetadata',
              () => {
                try {
                  recAudio.currentTime = musicStartOffset;
                } catch {}
              },
              { once: true }
            );
          }
          recAudio.volume = Math.max(0, Math.min(1, musicVolume / 100));
          recAudio.loop = true;
          recordAudioRef.current = recAudio;
          recAudio.play().catch(() => {});
        } catch {}
      }

      const maxDurationSec = studioDuration === '3m' ? 180 : studioDuration === '60s' ? 60 : 15;
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || chosen || 'video/webm' });
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (blob.size === 0) return;
        const url = URL.createObjectURL(blob);
        const meta = await captureVideoMetaAndThumb(url);
        setVideoFile(blob);
        setThumbBlob(meta.blob);
        setVideoUri(url);
        const dur = Math.max(1, secondsRef.current || Math.round(meta.duration));
        setDurationSec(dur);
        setTrimEnd(dur);
        setFileSizeMb(Number((blob.size / (1024 * 1024)).toFixed(2)));
        setDimensions({ width: meta.width, height: meta.height });
      };
      rec.start(250);
      timerRef.current = setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          secondsRef.current = next;
          if (next >= maxDurationSec) {
            stopWebcam();
            setIsRecording(false);
            return maxDurationSec;
          }
          return next;
        });
      }, 1000);
    } catch (err: any) {
      setCameraError(err?.message || 'Camera access denied. Use Upload Video from your device.');
      setIsRecording(false);
    }
  };

  const handlePickVideo = async () => {
    setCameraError(null);
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'video/*';
      input.style.position = 'fixed';
      input.style.left = '-9999px';
      input.style.top = '0';
      input.style.opacity = '0';
      document.body.appendChild(input);

      const cleanupInput = () => {
        try {
          if (input.parentNode) input.parentNode.removeChild(input);
        } catch {}
      };

      input.onchange = async () => {
        const file = input.files?.[0];
        cleanupInput();
        if (!file) return;
        const sizeMb = file.size / (1024 * 1024);
        if (sizeMb > 150) {
          setCameraError('Video must be under 150 MB.');
          return;
        }
        const url = URL.createObjectURL(file);
        stopPreviewStream();
        setCapturedMediaType('video');
        setVideoFile(file);
        setVideoUri(url);
        setDurationSec(15);
        setTrimEnd(15);
        setFileSizeMb(Number(sizeMb.toFixed(2)));
        setDimensions({ width: 720, height: 1280 });

        // Extract duration/thumbnail in background so iOS Safari transitions to preview immediately
        captureVideoMetaAndThumb(url)
          .then((meta) => {
            setThumbBlob(meta.blob);
            const dur = Math.max(1, Math.round(meta.duration));
            setDurationSec(dur);
            setTrimEnd(dur);
            setDimensions({ width: meta.width, height: meta.height });
          })
          .catch(() => {});
      };
      input.click();
      return;
    }

    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Videos,
      quality: 0.85,
    });
    if (!res.canceled && res.assets?.[0]) {
      const asset = res.assets[0];
      const dur = asset.duration ? Math.max(1, Math.round(asset.duration / 1000)) : 15;
      setVideoUri(asset.uri);
      setDurationSec(dur);
      setTrimEnd(dur);
    }
  };

  const activeCssFilter = (() => {
    const base = selectedFilter?.css && selectedFilter.css !== 'none' ? selectedFilter.css : '';
    const beauty = beautyEnabled ? 'brightness(1.06) contrast(0.96) saturate(1.06)' : '';
    return [base, beauty].filter(Boolean).join(' ') || 'none';
  })();

  const handleCapturePhoto = async () => {
    setCameraError(null);
    if (Platform.OS !== 'web') {
      const camPerm = cameraPermission?.granted ? cameraPermission : await requestCameraPermission();
      if (!camPerm.granted) {
        setCameraError('Camera permission is required to take a photo.');
        return;
      }
      if (nativeCameraRef.current && nativeCameraReady) {
        try {
          const photo = await nativeCameraRef.current.takePictureAsync({ quality: 0.9 });
          if (photo?.uri) {
            setCapturedMediaType('image');
            setVideoFile(null);
            setVideoUri(photo.uri);
            setDurationSec(5);
            setTrimEnd(5);
            setDimensions({ width: photo.width || 720, height: photo.height || 1280 });
            return;
          }
        } catch (err: any) {
          setCameraError(err?.message || 'Unable to capture photo.');
          return;
        }
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.9,
      });
      if (!res.canceled && res.assets?.[0]) {
        const asset = res.assets[0];
        setCapturedMediaType('image');
        setVideoFile(null);
        setVideoUri(asset.uri);
        setDurationSec(5);
        setTrimEnd(5);
        setDimensions({ width: asset.width || 720, height: asset.height || 1280 });
      }
      return;
    }

    const vid = liveVideoRef.current;
    if (!vid || !vid.videoWidth || typeof document === 'undefined') {
      setCameraError('Camera is not ready yet. Allow camera access or use Upload.');
      return;
    }
    const w = vid.videoWidth || 720;
    const h = vid.videoHeight || 1280;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (activeCssFilter !== 'none') {
      ctx.filter = activeCssFilter;
    }
    ctx.drawImage(vid, 0, 0, w, h);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        stopPreviewStream();
        setCapturedMediaType('image');
        setVideoFile(blob);
        setThumbBlob(blob);
        setVideoUri(url);
        setDurationSec(5);
        setTrimEnd(5);
        setFileSizeMb(Number((blob.size / (1024 * 1024)).toFixed(2)));
        setDimensions({ width: w, height: h });
      },
      'image/jpeg',
      0.92
    );
  };

  const handleCaptureTextCard = () => {
    setCameraError(null);
    const trimmed = textModeContent.trim();
    if (!trimmed) {
      setCameraError('Type some text first to create a Text post.');
      return;
    }
    if (typeof document === 'undefined') return;
    const w = 720;
    const h = 1280;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const [c1, c2] = TEXT_GRADIENTS[textModeBgIdx] || TEXT_GRADIENTS[0];
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 44px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const maxWidth = w - 110;
    const words = trimmed.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);

    const lineHeight = 58;
    const startY = h / 2 - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, w / 2, startY + idx * lineHeight);
    });

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        stopPreviewStream();
        setCapturedMediaType('image');
        setVideoFile(blob);
        setThumbBlob(blob);
        setVideoUri(url);
        setCaption(trimmed);
        setDurationSec(5);
        setTrimEnd(5);
        setFileSizeMb(Number((blob.size / (1024 * 1024)).toFixed(2)));
        setDimensions({ width: w, height: h });
      },
      'image/jpeg',
      0.92
    );
  };

  const handleLoadExternalVideoUrl = async () => {
    const cleaned = externalUrlInput.trim();
    if (!/^https?:\/\/.+/i.test(cleaned)) {
      setExternalUrlError('Enter a valid http:// or https:// video URL.');
      return;
    }
    setExternalUrlError(null);
    setUploadChoiceVisible(false);
    setCameraError(null);
    const meta = await captureVideoMetaAndThumb(cleaned);
    setCapturedMediaType('video');
    setVideoFile(null);
    setThumbBlob(meta.blob);
    setVideoUri(cleaned);
    const dur = Math.max(1, Math.round(meta.duration || 15));
    setDurationSec(dur);
    setTrimEnd(dur);
    setFileSizeMb(0);
    setDimensions({ width: meta.width || 720, height: meta.height || 1280 });
  };

  const handlePublish = async (asDraft = false) => {
    if (!videoUri) return;
    setPublishError(null);
    setDraftSavedNotice(false);
    setPublishedNotice(false);
    setPublishing(true);
    setPublishMode(asDraft ? 'draft' : 'publish');
    setUploadProgress(15);

    try {
      const isExternalUrl = !videoFile && /^https?:\/\//i.test(videoUri);
      let finalVideoUrl = isExternalUrl ? videoUri : '';
      let finalThumbUrl: string | null = null;
      let originalS3Key: string | null = null;
      let thumbnailS3Key: string | null = null;
      let s3UploadError: string | null = null;

      let blobToUpload: Blob | File | null = null;
      let contentType = capturedMediaType === 'image' ? 'image/jpeg' : 'video/mp4';
      let alreadyCompressed = false;
      let compressedNativeUri: string | null = null;

      if (!isExternalUrl) {
        let nativeUploadTarget = Platform.OS !== 'web' && !videoFile && videoUri ? videoUri : null;
        if (nativeUploadTarget && capturedMediaType === 'video') {
          setUploadProgress(15);
          const compNative = await compressVideoFileForUpload(nativeUploadTarget, (frac) =>
            setUploadProgress(15 + Math.round(frac * 22))
          );
          nativeUploadTarget = compNative.uri;
          compressedNativeUri = compNative.uri;
          alreadyCompressed = compNative.compressed;
          setUploadProgress(38);
        }
        if (!nativeUploadTarget) {
          const rawBlob = videoFile || (await (await fetch(videoUri)).blob());
          if (Platform.OS === 'web' && capturedMediaType === 'video' && rawBlob.size > 2 * 1024 * 1024) {
            setUploadProgress(15);
            const compWeb = await compressWebVideoForUpload(rawBlob, (frac) =>
              setUploadProgress(15 + Math.round(frac * 22))
            );
            blobToUpload = compWeb.blob;
            alreadyCompressed = compWeb.compressed;
            contentType = compWeb.contentType;
            setUploadProgress(38);
          } else {
            blobToUpload = rawBlob;
            const rawContentType = blobToUpload?.type || (capturedMediaType === 'image' ? 'image/jpeg' : 'video/mp4');
            contentType = rawContentType.split(';')[0].trim().toLowerCase() || (capturedMediaType === 'image' ? 'image/jpeg' : 'video/mp4');
          }
        } else {
          contentType = capturedMediaType === 'image' ? 'image/jpeg' : 'video/mp4';
        }

        // 1a. On Web for files > 5 MB, try parallel S3 Multipart Upload (3 concurrent 5 MB chunks)
        if (
          Platform.OS === 'web' &&
          capturedMediaType === 'video' &&
          blobToUpload &&
          blobToUpload.size > 5 * 1024 * 1024
        ) {
          try {
            setUploadProgress(40);
            const multi = await uploadBlobMultipartToS3(
              blobToUpload,
              contentType,
              (fraction) => setUploadProgress(40 + Math.round(fraction * 34)),
              'videos'
            );
            if (multi.ok && multi.publicUrl) {
              finalVideoUrl = multi.publicUrl;
              originalS3Key = multi.key;
            }
          } catch (e: any) {
            s3UploadError = e?.message || 'Multipart S3 upload error';
          }
        }

        // 1b. Direct S3 pre-signed PUT upload (native binary stream, or web <= 5 MB / multipart fallback)
        if (!finalVideoUrl || (thumbBlob && !finalThumbUrl)) {
          try {
            const presign = await presignReelUpload(contentType, 'image/jpeg');
            if (!finalVideoUrl && presign?.video?.uploadUrl && presign?.video?.publicUrl) {
              setUploadProgress(40);
              const putContentType = presign.video.signedContentType || contentType;
              const putVid = await uploadToPresignedUrlWithRetry(
                presign.video.uploadUrl,
                nativeUploadTarget || (blobToUpload as Blob | File),
                putContentType,
                (fraction) => setUploadProgress(40 + Math.round(fraction * 34))
              );
              if (putVid.ok) {
                finalVideoUrl = presign.video.publicUrl;
                originalS3Key = presign.video.key;
              } else {
                s3UploadError = `S3 video upload failed (HTTP ${putVid.status})`;
              }
            }
            if (thumbBlob && presign?.thumbnail?.uploadUrl && presign?.thumbnail?.publicUrl) {
              const putThumb = await uploadToPresignedUrlWithRetry(
                presign.thumbnail.uploadUrl,
                thumbBlob,
                presign.thumbnail.signedContentType || 'image/jpeg',
                undefined,
                1
              ).catch(() => ({ ok: false, status: 0 }));
              if (putThumb.ok) {
                finalThumbUrl = presign.thumbnail.publicUrl;
                thumbnailS3Key = presign.thumbnail.key;
              }
            }
          } catch (e: any) {
            s3UploadError = e?.message || 'Direct S3 upload error';
          }
        }
      }

      setUploadProgress(75);

      if (!finalVideoUrl) {
        const sizeBytes = (blobToUpload as any)?.size || 0;
        if (Platform.OS === 'web' && sizeBytes > 4 * 1024 * 1024) {
          throw new Error(s3UploadError || 'Video is larger than 4 MB and direct S3 upload failed. Please retry.');
        }
        const formData = new FormData();
        const ext = contentType.includes('jpeg') || contentType.includes('jpg')
          ? 'jpg'
          : contentType.includes('png')
            ? 'png'
            : contentType.includes('webm')
              ? 'webm'
              : contentType.includes('quicktime')
                ? 'mov'
                : 'mp4';
        if (Platform.OS !== 'web' && !blobToUpload) {
          let fallbackUri = compressedNativeUri || videoUri;
          let tempFallbackUri: string | null = null;
          try {
            if (fallbackUri.startsWith('content://') && FileSystem.cacheDirectory) {
              tempFallbackUri = `${FileSystem.cacheDirectory}besides_fallback_${Date.now()}.${ext}`;
              await FileSystem.copyAsync({ from: fallbackUri, to: tempFallbackUri });
              fallbackUri = tempFallbackUri;
            }
            const token = getAuthToken();
            const params: Record<string, string> = {
              caption: caption.trim(),
              category: selectedCategory,
              mediaType: capturedMediaType,
              filterId: selectedFilter.id,
              beautyEnabled: String(beautyEnabled),
              duration: String(Math.max(1, trimEnd - trimStart)),
              width: String(dimensions.width),
              height: String(dimensions.height),
              originalVolume: String(originalVolume),
              trimStart: String(trimStart),
              trimEnd: String(trimEnd),
              audience,
              commentsEnabled: String(commentsEnabled),
              sharingEnabled: String(sharingEnabled),
              downloadsEnabled: String(downloadsEnabled),
              remixEnabled: String(remixEnabled),
              status: asDraft ? 'draft' : 'published',
            };
            if (title.trim()) params.title = title.trim();
            if (locationVal?.address || locationVal?.city) {
              params.locationName = locationVal.address || locationVal.city || '';
            }
            if (locationVal?.latitude !== undefined) params.latitude = String(locationVal.latitude);
            if (locationVal?.longitude !== undefined) params.longitude = String(locationVal.longitude);
            if (selectedChallengeId) params.challengeId = selectedChallengeId;
            if (selectedMusicId) params.musicTrackId = selectedMusicId;
            if (selectedMusicTrack) {
              params.musicAudioUrl = selectedMusicTrack.audioUrl;
              params.musicTitle = selectedMusicTrack.title;
              params.musicArtist = selectedMusicTrack.artist;
              if (selectedMusicTrack.coverUrl) params.musicCoverUrl = selectedMusicTrack.coverUrl;
              params.musicDuration = String(selectedMusicTrack.duration || 30);
              params.musicStartOffset = String(musicStartOffset);
              params.musicVolume = String(musicVolume);
            }
            if (taggedUsers.length > 0) {
              params.taggedUserIds = JSON.stringify(taggedUsers.map((u) => u.id));
            }
            if (customHashtags.length > 0) {
              params.hashtags = customHashtags.join(',');
            }
            const directRes = await FileSystem.uploadAsync(
              `${API_BASE_URL}/videos/upload`,
              fallbackUri,
              {
                httpMethod: 'POST',
                uploadType: FileSystem.FileSystemUploadType.MULTIPART,
                fieldName: 'video',
                mimeType: contentType,
                parameters: params,
                headers: token ? { Authorization: `Bearer ${token}` } : undefined,
              }
            );
            const parsed = JSON.parse(directRes.body || '{}');
            setUploadProgress(100);
            if (directRes.status >= 200 && directRes.status < 300 && parsed?.success) {
              if (asDraft) {
                setDraftSavedNotice(true);
                setTimeout(() => {
                  onPublishSuccess?.(parsed?.video?.id, true);
                  onClose();
                }, 900);
              } else {
                setPublishedNotice(true);
                setTimeout(() => {
                  onPublishSuccess?.(parsed?.video?.id, false);
                  onClose();
                }, 1100);
              }
              return;
            }
            throw new Error(parsed?.message || s3UploadError || `Upload failed (HTTP ${directRes.status})`);
          } finally {
            if (tempFallbackUri) {
              void FileSystem.deleteAsync(tempFallbackUri, { idempotent: true }).catch(() => {});
            }
          }
        } else {
          formData.append('video', blobToUpload as any, `reel_${Date.now()}.${ext}`);
        }
        if (thumbBlob) {
          formData.append('thumbnail', thumbBlob as any, `thumb_${Date.now()}.jpg`);
        }
        if (title.trim()) formData.append('title', title.trim());
        formData.append('caption', caption.trim());
        formData.append('category', selectedCategory);
        formData.append('mediaType', capturedMediaType);
        formData.append('filterId', selectedFilter.id);
        formData.append('beautyEnabled', String(beautyEnabled));
        formData.append('duration', String(Math.max(1, trimEnd - trimStart)));
        formData.append('width', String(dimensions.width));
        formData.append('height', String(dimensions.height));
        if (locationVal?.address || locationVal?.city) {
          formData.append('locationName', locationVal.address || locationVal.city || '');
        }
        if (locationVal?.latitude !== undefined) formData.append('latitude', String(locationVal.latitude));
        if (locationVal?.longitude !== undefined) formData.append('longitude', String(locationVal.longitude));
        if (selectedChallengeId) formData.append('challengeId', selectedChallengeId);
        if (selectedMusicId) formData.append('musicTrackId', selectedMusicId);
        if (selectedMusicTrack) {
          formData.append('musicAudioUrl', selectedMusicTrack.audioUrl);
          formData.append('musicTitle', selectedMusicTrack.title);
          formData.append('musicArtist', selectedMusicTrack.artist);
          if (selectedMusicTrack.coverUrl) formData.append('musicCoverUrl', selectedMusicTrack.coverUrl);
          formData.append('musicDuration', String(selectedMusicTrack.duration || 30));
          formData.append('musicStartOffset', String(musicStartOffset));
          formData.append('musicVolume', String(musicVolume));
        }
        formData.append('originalVolume', String(originalVolume));
        formData.append('trimStart', String(trimStart));
        formData.append('trimEnd', String(trimEnd));
        formData.append('audience', audience);
        formData.append('commentsEnabled', String(commentsEnabled));
        formData.append('sharingEnabled', String(sharingEnabled));
        formData.append('downloadsEnabled', String(downloadsEnabled));
        formData.append('remixEnabled', String(remixEnabled));
        formData.append('status', asDraft ? 'draft' : 'published');
        if (taggedUsers.length > 0) {
          formData.append('taggedUserIds', JSON.stringify(taggedUsers.map((u) => u.id)));
        }
        if (customHashtags.length > 0) {
          formData.append('hashtags', customHashtags.join(','));
        }
        const upRes = await api.post('/videos/upload', formData, { timeout: 120000 });
        setUploadProgress(100);
        if (upRes.data?.success) {
          if (asDraft) {
            setDraftSavedNotice(true);
            setTimeout(() => {
              onPublishSuccess?.(upRes.data?.video?.id, true);
              onClose();
            }, 900);
          } else {
            setPublishedNotice(true);
            setTimeout(() => {
              onPublishSuccess?.(upRes.data?.video?.id, false);
              onClose();
            }, 1100);
          }
          return;
        }
        throw new Error(upRes.data?.message || s3UploadError || 'Failed to upload Reel.');
      }

      const pubRes = await publishReel({
        videoUrl: finalVideoUrl,
        thumbnailUrl: finalThumbUrl,
        originalS3Key,
        thumbnailS3Key,
        title: title.trim() || null,
        caption: caption.trim(),
        category: selectedCategory,
        mediaType: capturedMediaType,
        filterId: selectedFilter.id,
        beautyEnabled,
        duration: Math.max(1, trimEnd - trimStart),
        width: dimensions.width,
        height: dimensions.height,
        locationName: locationVal?.address || locationVal?.city || null,
        latitude: locationVal?.latitude ?? null,
        longitude: locationVal?.longitude ?? null,
        challengeId: selectedChallengeId,
        musicTrackId: selectedMusicId,
        ...(selectedMusicTrack
          ? {
              musicAudioUrl: selectedMusicTrack.audioUrl,
              musicTitle: selectedMusicTrack.title,
              musicArtist: selectedMusicTrack.artist,
              musicCoverUrl: selectedMusicTrack.coverUrl || null,
              musicDuration: selectedMusicTrack.duration || 30,
              musicStartOffset,
              musicVolume,
            }
          : {}),
        originalVolume,
        trimStart,
        trimEnd,
        audience,
        commentsEnabled,
        sharingEnabled,
        downloadsEnabled,
        remixEnabled,
        taggedUserIds: taggedUsers.map((u) => u.id),
        hashtags: customHashtags,
        status: asDraft ? 'draft' : 'published',
        alreadyCompressed,
      });

      setUploadProgress(100);
      if (pubRes?.success) {
        if (asDraft) {
          setDraftSavedNotice(true);
          setTimeout(() => {
            onPublishSuccess?.(pubRes?.video?.id, true);
            onClose();
          }, 900);
        } else {
          setPublishedNotice(true);
          setTimeout(() => {
            onPublishSuccess?.(pubRes?.video?.id, false);
            onClose();
          }, 1100);
        }
      } else {
        setPublishError(pubRes?.message || 'Failed to publish Reel.');
      }
    } catch (err: any) {
      setPublishError(err?.response?.data?.message || err?.message || 'Upload failed. Please retry.');
    } finally {
      setPublishing(false);
      setPublishMode(null);
    }
  };

  const stopNativeEditSound = async () => {
    const snd = nativeEditSoundRef.current;
    nativeEditSoundRef.current = null;
    if (snd) {
      try {
        await snd.stopAsync();
      } catch {}
      try {
        await snd.unloadAsync();
      } catch {}
    }
  };

  useEffect(() => {
    if (!videoUri || musicModalVisible || publishing || !selectedMusicTrack?.audioUrl || musicVolume <= 0) {
      try {
        if (editAudioRef.current) {
          editAudioRef.current.pause();
          editAudioRef.current.src = '';
          editAudioRef.current = null;
        }
      } catch {}
      void stopNativeEditSound();
      return;
    }

    const editMusicUrl = resolveMusicStreamUrl(selectedMusicTrack);
    if (!editMusicUrl) return;

    let cancelled = false;
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && typeof window.Audio !== 'undefined') {
        try {
          const audio = new window.Audio(editMusicUrl);
          audio.preload = 'auto';
          if (musicStartOffset > 0) {
            audio.addEventListener(
              'loadedmetadata',
              () => {
                try {
                  audio.currentTime = musicStartOffset;
                } catch {}
              },
              { once: true }
            );
          }
          audio.volume = Math.max(0, Math.min(1, musicVolume / 100));
          audio.loop = true;
          editAudioRef.current = audio;
          if (!previewPaused) {
            audio.play().catch(() => {});
          }
        } catch {}
      }
    } else {
      void stopNativeEditSound().then(async () => {
        if (cancelled) return;
        try {
          const { sound } = await Audio.Sound.createAsync(
            { uri: editMusicUrl },
            {
              shouldPlay: !previewPaused,
              isLooping: true,
              volume: Math.max(0, Math.min(1, musicVolume / 100)),
              positionMillis: Math.max(0, Math.round(musicStartOffset * 1000)),
            }
          );
          if (cancelled) {
            await sound.unloadAsync().catch(() => {});
            return;
          }
          nativeEditSoundRef.current = sound;
        } catch {}
      });
    }

    return () => {
      cancelled = true;
      try {
        if (editAudioRef.current) {
          editAudioRef.current.pause();
          editAudioRef.current.src = '';
          editAudioRef.current = null;
        }
      } catch {}
      void stopNativeEditSound();
    };
  }, [videoUri, musicModalVisible, publishing, selectedMusicTrack?.id, selectedMusicTrack?.audioUrl, musicStartOffset]);

  useEffect(() => {
    const vol = Math.max(0, Math.min(1, musicVolume / 100));
    if (Platform.OS === 'web' && editAudioRef.current) {
      try {
        editAudioRef.current.volume = vol;
        if (previewPaused || vol <= 0) {
          editAudioRef.current.pause();
        } else {
          editAudioRef.current.play().catch(() => {});
        }
      } catch {}
    } else if (Platform.OS !== 'web' && nativeEditSoundRef.current) {
      void (async () => {
        try {
          await nativeEditSoundRef.current?.setVolumeAsync(vol);
          if (previewPaused || vol <= 0) {
            await nativeEditSoundRef.current?.pauseAsync();
          } else {
            await nativeEditSoundRef.current?.playAsync();
          }
        } catch {}
      })();
    }
  }, [previewPaused, musicVolume]);

  const musicModalNode = (
    <MusicPickerModal
      visible={musicModalVisible}
      onClose={() => setMusicModalVisible(false)}
      selectedTrack={selectedMusicTrack}
      onSelectTrack={(tr) => {
        setSelectedMusicTrack(tr);
        setSelectedMusicId(tr ? tr.id : null);
        if (tr) {
          void ensureMusicTrack(tr).catch(() => {});
        }
      }}
      musicStartOffset={musicStartOffset}
      onChangeStartOffset={setMusicStartOffset}
      originalVolume={originalVolume}
      onChangeOriginalVolume={setOriginalVolume}
      musicVolume={musicVolume}
      onChangeMusicVolume={setMusicVolume}
      clipDuration={Math.max(5, (trimEnd - trimStart) || durationSec || 15)}
    />
  );

  // ==================== VIEW 1: TIKTOK-STYLE CAMERA & UPLOAD STUDIO ====================
  if (!videoUri) {
    const activeFilterColor = selectedFilter?.color || 'transparent';
    const selectedTrackObj = selectedMusicTrack || musicTracks.find((m) => m.id === selectedMusicId);
    const handleFlipCamera = async () => {
      if (Platform.OS !== 'web' && isRecording) return;
      const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
      setCameraFacing(nextFacing);
      if (Platform.OS === 'web' && isRecording && navigator.mediaDevices?.getUserMedia && streamRef.current) {
        try {
          const newVidStream = await navigator.mediaDevices
            .getUserMedia({
              video: { facingMode: { exact: nextFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: false,
            })
            .catch(() =>
              navigator.mediaDevices.getUserMedia({
                video: { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: false,
              })
            );
          const newTrack = newVidStream.getVideoTracks()[0];
          if (newTrack) {
            streamRef.current.getVideoTracks().forEach((t) => {
              streamRef.current?.removeTrack(t);
              t.stop();
            });
            streamRef.current.addTrack(newTrack);
            if (liveVideoRef.current) {
              liveVideoRef.current.srcObject = streamRef.current;
              liveVideoRef.current.play?.().catch(() => {});
            }
          }
        } catch {}
      }
    };

    const handleStageTap = () => {
      if (studioDuration === 'TEXT') return;
      const now = Date.now();
      if (now - lastCameraTapRef.current < 320) {
        lastCameraTapRef.current = 0;
        void handleFlipCamera();
      } else {
        lastCameraTapRef.current = now;
      }
    };

    const cycleFilter = () => {
      const idx = FILTERS.findIndex((f) => f.id === selectedFilter?.id);
      const nextIdx = (idx + 1) % FILTERS.length;
      setSelectedFilter(FILTERS[nextIdx]);
    };
    const triggerShutter = () => {
      if (studioDuration === 'TEXT') {
        handleCaptureTextCard();
        return;
      }
      if (studioDuration === 'PHOTO') {
        if (timerMode > 0 && countdownSec === null) {
          let left = timerMode;
          setCountdownSec(left);
          const iv = setInterval(() => {
            left -= 1;
            if (left <= 0) {
              clearInterval(iv);
              setCountdownSec(null);
              void handleCapturePhoto();
            } else {
              setCountdownSec(left);
            }
          }, 1000);
          return;
        }
        void handleCapturePhoto();
        return;
      }
      if (isRecording) {
        void handleStartRecord();
        return;
      }
      setCapturedMediaType('video');
      if (timerMode > 0 && countdownSec === null) {
        let left = timerMode;
        setCountdownSec(left);
        const iv = setInterval(() => {
          left -= 1;
          if (left <= 0) {
            clearInterval(iv);
            setCountdownSec(null);
            void handleStartRecord();
          } else {
            setCountdownSec(left);
          }
        }, 1000);
        return;
      }
      void handleStartRecord();
    };

    return (
      <View style={[styles.container, { backgroundColor: '#050508' }]}>
        {/* Full-bleed Camera Stage */}
        <View style={styles.studioFullStage}>
          {studioDuration === 'TEXT' ? (
            <LinearGradient
              colors={TEXT_GRADIENTS[textModeBgIdx] || TEXT_GRADIENTS[0]}
              style={[StyleSheet.absoluteFillObject, { justifyContent: 'center', alignItems: 'center', paddingHorizontal: 28 }]}
            >
              <TextInput
                value={textModeContent}
                onChangeText={setTextModeContent}
                placeholder="Type your thought, quote, or update..."
                placeholderTextColor="rgba(255,255,255,0.65)"
                multiline
                maxLength={220}
                style={{
                  color: '#FFFFFF',
                  fontSize: 22,
                  fontWeight: '800',
                  textAlign: 'center',
                  width: '100%',
                  minHeight: 120,
                }}
              />
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
                {TEXT_GRADIENTS.map((pair, idx) => (
                  <TouchableOpacity
                    key={idx}
                    onPress={() => setTextModeBgIdx(idx)}
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 13,
                      borderWidth: 2,
                      borderColor: textModeBgIdx === idx ? '#FFFFFF' : 'rgba(255,255,255,0.35)',
                      overflow: 'hidden',
                    }}
                  >
                    <LinearGradient colors={pair} style={{ flex: 1 }} />
                  </TouchableOpacity>
                ))}
              </View>
            </LinearGradient>
          ) : (isRecording || cameraPreviewReady) && Platform.OS === 'web' ? (
            // @ts-ignore web video element
            <video
              ref={(el: any) => {
                liveVideoRef.current = el;
                const activeStream = streamRef.current || previewStreamRef.current;
                if (el && activeStream && el.srcObject !== activeStream) {
                  el.srcObject = activeStream;
                  el.play?.().catch(() => {});
                }
              }}
              autoPlay
              muted
              playsInline
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                backgroundColor: '#050508',
                filter: activeCssFilter,
                transform: `scale(${zoomLevel})`,
              }}
            />
          ) : Platform.OS !== 'web' ? (
            cameraPermission?.granted ? (
              <CameraView
                ref={nativeCameraRef}
                style={StyleSheet.absoluteFillObject}
                facing={cameraFacing === 'user' ? 'front' : 'back'}
                mode={studioDuration === 'PHOTO' ? 'picture' : 'video'}
                zoom={zoomLevel === 2 ? 0.35 : zoomLevel === 1.5 ? 0.18 : 0}
                mirror={false}
                onCameraReady={() => {
                  setNativeCameraReady(true);
                  setCameraPreviewReady(true);
                  setCameraError(null);
                }}
                onMountError={(e) => {
                  setNativeCameraReady(false);
                  setCameraError(e?.message || 'Unable to connect to device camera');
                }}
              />
            ) : (
              <LinearGradient
                colors={['#1E1B3A', '#110D24', '#080612']}
                style={[StyleSheet.absoluteFillObject, { justifyContent: 'center', alignItems: 'center', padding: 24 }]}
              >
                <Camera size={40} color="rgba(255,255,255,0.75)" style={{ marginBottom: 12 }} />
                <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700', textAlign: 'center', marginBottom: 12 }}>
                  Camera permission is needed to connect to your camera
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    void handleEnableCamera();
                  }}
                  style={{ backgroundColor: '#FE2C55', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999 }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>
                    {cameraPermission && !cameraPermission.canAskAgain ? 'Open Camera Settings' : 'Enable Camera'}
                  </Text>
                </TouchableOpacity>
              </LinearGradient>
            )
          ) : webCameraDenied && !cameraPreviewReady && !isRecording ? (
            <LinearGradient
              colors={['#1E1B3A', '#110D24', '#080612']}
              style={[StyleSheet.absoluteFillObject, { justifyContent: 'center', alignItems: 'center', padding: 24, zIndex: 25 }]}
            >
              <Camera size={40} color="rgba(255,255,255,0.75)" style={{ marginBottom: 12 }} />
              <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700', textAlign: 'center', marginBottom: 12 }}>
                Camera access is needed to record live video
              </Text>
              <TouchableOpacity
                onPress={() => {
                  void handleEnableCamera();
                }}
                style={{ backgroundColor: '#FE2C55', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999 }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>Enable Camera</Text>
              </TouchableOpacity>
            </LinearGradient>
          ) : (
            <LinearGradient
              colors={['#1E1B3A', '#110D24', '#080612']}
              style={StyleSheet.absoluteFillObject}
            />
          )}

          {/* Double-tap anywhere on camera stage to flip front/back camera (only when camera is granted/active so it never blocks Enable Camera) */}
          {studioDuration !== 'TEXT' && (Platform.OS === 'web' ? cameraPreviewReady : Boolean(cameraPermission?.granted)) && (
            <TouchableOpacity
              activeOpacity={1}
              onPress={handleStageTap}
              style={StyleSheet.absoluteFillObject}
            />
          )}

          {/* Filter / Beauty Tint */}
          {(activeFilterColor !== 'transparent' || beautyEnabled) && (
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFillObject,
                {
                  backgroundColor: beautyEnabled
                    ? 'rgba(255, 214, 232, 0.12)'
                    : activeFilterColor,
                },
              ]}
            />
          )}

          {/* Optional 3x3 Rule-of-Thirds Grid */}
          {showGridOverlay && (
            <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
              <View style={{ position: 'absolute', top: '33%', left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.22)' }} />
              <View style={{ position: 'absolute', top: '66%', left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.22)' }} />
              <View style={{ position: 'absolute', left: '33%', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.22)' }} />
              <View style={{ position: 'absolute', left: '66%', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.22)' }} />
            </View>
          )}

          {/* Center Focus Brackets (only shown if camera preview isn't active yet or countdown running) */}
          {studioDuration !== 'TEXT' && (!cameraPreviewReady || countdownSec !== null) && !isRecording && (
            <View pointerEvents="none" style={styles.studioFocusBox}>
              <View style={[styles.focusCorner, { top: 0, left: 0, borderTopWidth: 2, borderLeftWidth: 2 }]} />
              <View style={[styles.focusCorner, { top: 0, right: 0, borderTopWidth: 2, borderRightWidth: 2 }]} />
              <View style={[styles.focusCorner, { bottom: 0, left: 0, borderBottomWidth: 2, borderLeftWidth: 2 }]} />
              <View style={[styles.focusCorner, { bottom: 0, right: 0, borderBottomWidth: 2, borderRightWidth: 2 }]} />
              {countdownSec !== null ? (
                <Text style={{ color: '#FFFFFF', fontSize: 44, fontWeight: '900' }}>{countdownSec}</Text>
              ) : (
                <Camera size={28} color="rgba(255,255,255,0.55)" />
              )}
            </View>
          )}

          {/* Top Bar: Close (X) + Add Sound Pill */}
          <View style={styles.studioTopBar}>
            <TouchableOpacity onPress={onClose} style={styles.studioCircleBtn} activeOpacity={0.8}>
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setMusicModalVisible(true)}
              style={styles.studioAddSoundPill}
              activeOpacity={0.85}
            >
              <Music size={14} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.studioAddSoundText} numberOfLines={1}>
                {selectedTrackObj ? selectedTrackObj.title : 'Add sound'}
              </Text>
            </TouchableOpacity>
            <View style={{ width: 38 }} />
          </View>

          {/* Right Vertical Tool Rail */}
          <View style={styles.studioRightRail}>
            <TouchableOpacity
              style={styles.studioToolItem}
              onPress={() => void handleFlipCamera()}
              activeOpacity={0.8}
            >
              <View style={styles.studioToolCircle}>
                <RefreshCw size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.studioToolLabel}>Flip</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.studioToolItem}
              onPress={() => setBeautyEnabled((b) => !b)}
              activeOpacity={0.8}
            >
              <View style={[styles.studioToolCircle, beautyEnabled && styles.studioToolCircleActive]}>
                <Sparkles size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.studioToolLabel}>Beauty</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.studioToolItem}
              onPress={() => setTimerMode((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))}
              activeOpacity={0.8}
            >
              <View style={[styles.studioToolCircle, timerMode > 0 && styles.studioToolCircleActive]}>
                <Clock size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.studioToolLabel}>{timerMode > 0 ? `${timerMode}s` : 'Timer'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.studioToolItem}
              onPress={() => setShowGridOverlay((g) => !g)}
              activeOpacity={0.8}
            >
              <View style={[styles.studioToolCircle, showGridOverlay && styles.studioToolCircleActive]}>
                <LayoutGrid size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.studioToolLabel}>Grid</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.studioToolItem}
              onPress={() => setZoomLevel((z) => (z === 1 ? 1.5 : z === 1.5 ? 2 : 1))}
              activeOpacity={0.8}
            >
              <View style={[styles.studioToolCircle, zoomLevel > 1 && styles.studioToolCircleActive]}>
                <Maximize2 size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.studioToolLabel}>{zoomLevel === 1 ? 'Zoom' : `${zoomLevel}x`}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.studioToolItem}
              onPress={cycleFilter}
              activeOpacity={0.8}
            >
              <View style={[styles.studioToolCircle, selectedFilter?.id !== 'normal' && styles.studioToolCircleActive]}>
                <Palette size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.studioToolLabel}>Filters</Text>
            </TouchableOpacity>
          </View>

          {/* Recording Timer Badge */}
          {isRecording && (
            <View style={[styles.recBadge, { top: 68, left: 16 }]}>
              <View style={styles.recDot} />
              <Text style={styles.recText}>
                {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, '0')} / {studioDuration === '3m' ? '3:00' : studioDuration === '60s' ? '1:00' : '0:15'}
              </Text>
            </View>
          )}

          {/* Error Notice */}
          {cameraError && (
            <View style={[styles.errorBox, { position: 'absolute', bottom: 185, left: 18, right: 18, zIndex: 30 }]}>
              <Text style={styles.errorText}>{cameraError}</Text>
            </View>
          )}

          {/* Bottom Controls Overlay */}
          <View style={styles.studioBottomOverlay}>
            {/* Duration / Mode Selector Row */}
            <View style={styles.studioDurationRow}>
              {(['3m', '60s', '15s', 'PHOTO', 'TEXT'] as const).map((mode) => {
                const active = studioDuration === mode;
                return (
                  <TouchableOpacity
                    key={mode}
                    onPress={() => setStudioDuration(mode)}
                    style={[styles.studioDurationPill, active && styles.studioDurationPillActive]}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.studioDurationText, active && styles.studioDurationTextActive]}>
                      {mode}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Shutter & Gallery Upload Row */}
            <View style={styles.studioShutterRow}>
              <TouchableOpacity
                style={styles.studioGalleryBtn}
                onPress={() => {
                  setExternalUrlError(null);
                  setUploadChoiceVisible(true);
                }}
                activeOpacity={0.85}
              >
                <Upload size={18} color="#FFFFFF" />
                <Text style={styles.studioGalleryLabel}>Upload</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={triggerShutter}
                activeOpacity={0.85}
                style={styles.studioShutterOuter}
              >
                <LinearGradient
                  colors={isRecording ? ['#EF4444', '#DC2626'] : [colors.gradientStart, colors.gradientEnd]}
                  style={styles.studioShutterRing}
                >
                  <View style={[styles.studioShutterInner, isRecording && styles.studioShutterInnerRec]} />
                </LinearGradient>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.studioQuickFilterBtn}
                onPress={cycleFilter}
                activeOpacity={0.85}
              >
                <Sparkles size={18} color="#FFFFFF" />
                <Text style={styles.studioGalleryLabel}>{selectedFilter?.label || 'Normal'}</Text>
              </TouchableOpacity>
            </View>

            {/* Bottom Mode Tabs: LIVE | CAMERA | CREATE */}
            <View style={styles.studioBottomTabs}>
              {(['LIVE', 'CAMERA', 'CREATE'] as const).map((tab) => {
                const active = studioTab === tab;
                return (
                  <TouchableOpacity
                    key={tab}
                    onPress={() => {
                      setStudioTab(tab);
                      if (tab === 'CREATE') {
                        void handlePickVideo();
                      }
                    }}
                    style={styles.studioBottomTabBtn}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.studioBottomTabText, active && styles.studioBottomTabTextActive]}>
                      {tab}
                    </Text>
                    {active && <View style={styles.studioBottomTabDot} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>
        {uploadChoiceVisible && (
          <View
            style={{
              ...StyleSheet.absoluteFillObject,
              backgroundColor: 'rgba(0,0,0,0.7)',
              zIndex: 180,
              justifyContent: 'flex-end',
            }}
          >
            <View
              style={{
                backgroundColor: colors.card,
                borderTopLeftRadius: 22,
                borderTopRightRadius: 22,
                borderTopWidth: 1,
                borderColor: isDark ? 'rgba(236,72,153,0.3)' : colors.cardBorder,
                padding: 18,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>Upload or Add External Video</Text>
                <TouchableOpacity onPress={() => setUploadChoiceVisible(false)}>
                  <X size={18} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                onPress={() => {
                  setUploadChoiceVisible(false);
                  void handlePickVideo();
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  backgroundColor: 'rgba(236,72,153,0.14)',
                  borderWidth: 1,
                  borderColor: 'rgba(236,72,153,0.4)',
                  borderRadius: 12,
                  padding: 13,
                  marginBottom: 12,
                }}
              >
                <Upload size={18} color="#EC4899" />
                <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>Upload Video from Device</Text>
              </TouchableOpacity>

              <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginBottom: 6 }}>
                Or paste an external video URL (.mp4 / .webm)
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <View style={[styles.inputRow, { flex: 1, marginBottom: 0 }]}>
                  <Link2 size={15} color="#94A3B8" style={{ marginRight: 8 }} />
                  <TextInput
                    value={externalUrlInput}
                    onChangeText={setExternalUrlInput}
                    placeholder="https://example.com/video.mp4"
                    placeholderTextColor="#64748B"
                    autoCapitalize="none"
                    style={styles.input}
                  />
                </View>
                <TouchableOpacity
                  onPress={() => void handleLoadExternalVideoUrl()}
                  style={{
                    backgroundColor: colors.primary,
                    paddingHorizontal: 14,
                    paddingVertical: 11,
                    borderRadius: 12,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '800' }}>Load</Text>
                </TouchableOpacity>
              </View>
              {externalUrlError && (
                <Text style={{ color: '#FCA5A5', fontSize: 12, marginTop: 6 }}>{externalUrlError}</Text>
              )}
            </View>
          </View>
        )}
        {musicModalNode}
      </View>
    );
  }

  // ==================== VIEW 2: EDIT, TAG, PRIVACY & PUBLISH ====================
  return (
    <View style={[styles.container, !isDark && { backgroundColor: colors.background }]}>
      <View style={[styles.topHeader, !isDark && { borderBottomColor: colors.cardBorder }]}>
        <TouchableOpacity
          onPress={() => {
            setVideoUri(null);
            setVideoFile(null);
            setThumbBlob(null);
          }}
          style={[styles.iconBtn, !isDark && { backgroundColor: colors.surface }]}
        >
          <RotateCcw size={18} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, !isDark && { color: colors.text }]}>Edit & Publish Reel</Text>
        <TouchableOpacity onPress={onClose} style={[styles.iconBtn, !isDark && { backgroundColor: colors.surface }]}>
          <X size={20} color={colors.text} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Video / Image Preview */}
        <View style={styles.previewBox}>
          {capturedMediaType === 'image' ? (
            <Image
              source={{ uri: videoUri }}
              style={[StyleSheet.absoluteFillObject, { width: '100%', height: '100%' }]}
              resizeMode="contain"
            />
          ) : (
            <VideoPlayer
              ref={editVideoRef}
              source={{ uri: videoUri }}
              style={[StyleSheet.absoluteFillObject, { width: '100%', height: '100%', overflow: 'hidden' }]}
              videoStyle={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                ...(Platform.OS === 'web' ? { filter: activeCssFilter } : {}),
              } as any}
              resizeMode={ResizeMode.CONTAIN}
              shouldPlay={!previewPaused}
              isLooping
              volume={Math.max(0, Math.min(1, originalVolume / 100))}
              isMuted={originalVolume === 0}
              useNativeControls={false}
            />
          )}
          <View style={[StyleSheet.absoluteFillObject, { backgroundColor: selectedFilter.color }]} pointerEvents="none" />
          {capturedMediaType !== 'image' && (
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => {
                setPreviewPaused((prev) => {
                  const next = !prev;
                  try {
                    if (editVideoRef.current) {
                      if (next) void editVideoRef.current.pauseAsync().catch(() => {});
                      else void editVideoRef.current.playAsync().catch(() => {});
                    }
                  } catch {}
                  try {
                    if (editAudioRef.current) {
                      if (next) editAudioRef.current.pause();
                      else editAudioRef.current.play?.().catch(() => {});
                    }
                    if (nativeEditSoundRef.current) {
                      if (next) void nativeEditSoundRef.current.pauseAsync().catch(() => {});
                      else void nativeEditSoundRef.current.playAsync().catch(() => {});
                    }
                  } catch {}
                  return next;
                });
              }}
              style={[StyleSheet.absoluteFillObject, { justifyContent: 'center', alignItems: 'center' }]}
            >
              {previewPaused ? <GradientPlayIcon size={64} /> : null}
            </TouchableOpacity>
          )}
          {textOverlay.trim() ? (
            <View style={styles.overlayTextPill} pointerEvents="none">
              <Text style={styles.overlayText}>{textOverlay}</Text>
            </View>
          ) : null}
          <View style={styles.metaBadge}>
            <Text style={styles.metaBadgeText}>
              {durationSec}s {fileSizeMb > 0 ? `• ${fileSizeMb} MB` : ''} • {dimensions.width}×{dimensions.height}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => setOriginalVolume((v) => (v === 0 ? 100 : 0))}
            activeOpacity={0.85}
            style={{
              position: 'absolute',
              top: 10,
              right: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5,
              backgroundColor: originalVolume === 0 ? 'rgba(239,68,68,0.82)' : 'rgba(15,23,42,0.82)',
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.2)',
            }}
          >
            {originalVolume === 0 ? (
              <VolumeX size={14} color="#FFFFFF" />
            ) : (
              <Volume2 size={14} color="#00F2FE" />
            )}
            <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '700' }}>
              {originalVolume === 0 ? 'Muted' : 'Unmuted'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Filters */}
        <Text style={styles.sectionLabel}>
          <Sparkles size={13} color={colors.primary} /> Filter & Overlay
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
          {FILTERS.map((f) => (
            <TouchableOpacity
              key={f.id}
              onPress={() => setSelectedFilter(f)}
              style={[styles.chip, selectedFilter.id === f.id && styles.chipActive]}
            >
              <Text style={styles.chipText}>{f.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={styles.inputRow}>
          <Type size={15} color="#94A3B8" style={{ marginRight: 8 }} />
          <TextInput
            value={textOverlay}
            onChangeText={setTextOverlay}
            placeholder="Optional on-screen text overlay..."
            placeholderTextColor="#64748B"
            style={styles.input}
          />
        </View>

        {/* Trim & Audio Volume */}
        <Text style={styles.sectionLabel}>
          <Scissors size={13} color={colors.primary} /> Trim & Audio
        </Text>
        <View style={styles.trimRow}>
          <Text style={styles.trimText}>Start: {trimStart}s</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity onPress={() => setTrimStart((s) => Math.max(0, s - 1))} style={styles.stepBtn}>
              <Text style={styles.stepBtnText}>-</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setTrimStart((s) => Math.min(trimEnd - 1, s + 1))} style={styles.stepBtn}>
              <Text style={styles.stepBtnText}>+</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.trimText}>End: {trimEnd}s</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity onPress={() => setTrimEnd((e) => Math.max(trimStart + 1, e - 1))} style={styles.stepBtn}>
              <Text style={styles.stepBtnText}>-</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setTrimEnd((e) => Math.min(durationSec || 180, e + 1))} style={styles.stepBtn}>
              <Text style={styles.stepBtnText}>+</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.switchRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Music size={15} color="#00F2FE" />
            <Text style={styles.switchLabel}>Original Video Audio</Text>
          </View>
          <Switch
            value={originalVolume > 0}
            onValueChange={(v) => setOriginalVolume(v ? 100 : 0)}
            trackColor={{ false: '#334155', true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <Text style={styles.sectionLabel}>Background Music / Sound</Text>
        <TouchableOpacity
          onPress={() => setMusicModalVisible(true)}
          style={[styles.switchRow, { marginBottom: 12 }]}
          activeOpacity={0.85}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <Music size={16} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.switchLabel} numberOfLines={1}>
                {selectedMusicTrack
                  ? `${selectedMusicTrack.title} • ${selectedMusicTrack.artist}`
                  : 'Add or Change Music'}
              </Text>
              <Text style={{ color: '#94A3B8', fontSize: 11, marginTop: 2 }}>
                {selectedMusicTrack
                  ? `Start ${musicStartOffset}s • Music ${musicVolume}% • Mic ${originalVolume}%`
                  : 'Browse trending songs, trim start & mix volume'}
              </Text>
            </View>
          </View>
          <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '800' }}>
            {selectedMusicTrack ? 'Edit' : 'Browse'}
          </Text>
        </TouchableOpacity>

        {/* Title & Caption */}
        <Text style={styles.sectionLabel}>
          <Hash size={13} color={colors.primary} /> Title & Caption
        </Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="Reel title (optional)"
          placeholderTextColor="#64748B"
          style={[styles.textBox, { marginBottom: 8 }]}
        />
        <TextInput
          value={caption}
          onChangeText={setCaption}
          placeholder="Write a caption, add #hashtags and @mentions..."
          placeholderTextColor="#64748B"
          multiline
          numberOfLines={3}
          style={[styles.textBox, { minHeight: 74, textAlignVertical: 'top', marginBottom: 12 }]}
        />

        {/* Custom & Popular Hashtags */}
        <Text style={styles.sectionLabel}>
          <Hash size={13} color={colors.primary} /> Hashtags (Create your own or tap popular)
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
          <TextInput
            value={hashtagInput}
            onChangeText={setHashtagInput}
            placeholder="Type #hashtag (e.g. herbalhairoil)..."
            placeholderTextColor="#64748B"
            onSubmitEditing={() => {
              const clean = hashtagInput.trim().replace(/^#+/, '').toLowerCase().replace(/[^a-z0-9_]/g, '');
              if (clean && !customHashtags.includes(clean)) {
                setCustomHashtags((prev) => [...prev, clean].slice(0, 15));
              }
              setHashtagInput('');
            }}
            style={[styles.textBox, { flex: 1 }]}
          />
          <TouchableOpacity
            onPress={() => {
              const clean = hashtagInput.trim().replace(/^#+/, '').toLowerCase().replace(/[^a-z0-9_]/g, '');
              if (clean && !customHashtags.includes(clean)) {
                setCustomHashtags((prev) => [...prev, clean].slice(0, 15));
              }
              setHashtagInput('');
            }}
            style={{
              paddingHorizontal: 14,
              borderRadius: 12,
              backgroundColor: colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' }}>+ Add</Text>
          </TouchableOpacity>
        </View>
        {customHashtags.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            {customHashtags.map((tag) => (
              <TouchableOpacity
                key={tag}
                onPress={() => setCustomHashtags((prev) => prev.filter((t) => t !== tag))}
                style={styles.taggedChip}
              >
                <Text style={{ color: '#00F2FE', fontSize: 12, fontWeight: '700' }}>#{tag} ✕</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
        {trendingHashtags.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
            {trendingHashtags.map((ht) => {
              const name = String(ht.name || '').toLowerCase();
              const active = customHashtags.includes(name);
              return (
                <TouchableOpacity
                  key={ht.id || name}
                  onPress={() =>
                    setCustomHashtags((prev) =>
                      prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name].slice(0, 15)
                    )
                  }
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={styles.chipText}>
                    #{name} {ht.videoCount ? `(${ht.videoCount})` : ''}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {/* Category & Challenge */}
        <Text style={styles.sectionLabel}>Category</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
          {CATEGORIES.map((cat) => (
            <TouchableOpacity
              key={cat}
              onPress={() => setSelectedCategory(cat)}
              style={[styles.chip, selectedCategory === cat && styles.chipActive]}
            >
              <Text style={styles.chipText}>{cat}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {challenges.length > 0 && (
          <>
            <Text style={styles.sectionLabel}>Challenge (Optional)</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {challenges.map((ch) => {
                const active = selectedChallengeId === ch.id;
                return (
                  <TouchableOpacity
                    key={ch.id}
                    onPress={() => setSelectedChallengeId(active ? null : ch.id)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={styles.chipText}>🏆 {ch.title}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </>
        )}

        {/* Tag People */}
        <Text style={styles.sectionLabel}>
          <UserPlus size={13} color={colors.primary} /> Tag People
        </Text>
        <TextInput
          value={tagQuery}
          onChangeText={setTagQuery}
          placeholder="Search @username to tag..."
          placeholderTextColor="#64748B"
          style={[styles.textBox, { marginBottom: 6 }]}
        />
        {tagResults.length > 0 && (
          <View style={styles.tagDropdown}>
            {tagResults.map((u) => (
              <TouchableOpacity
                key={u.id}
                onPress={() => {
                  if (!taggedUsers.some((t) => t.id === u.id)) {
                    setTaggedUsers((prev) => [...prev, u]);
                  }
                  setTagQuery('');
                  setTagResults([]);
                }}
                style={styles.tagRow}
              >
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>@{u.username}</Text>
                <Text style={{ color: '#94A3B8', fontSize: 11.5 }}>{u.fullName}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
        {taggedUsers.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {taggedUsers.map((u) => (
              <TouchableOpacity
                key={u.id}
                onPress={() => setTaggedUsers((prev) => prev.filter((t) => t.id !== u.id))}
                style={styles.taggedChip}
              >
                <Text style={{ color: isDark ? '#FFFFFF' : colors.primary, fontSize: 12, fontWeight: '700' }}>@{u.username} ✕</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Location */}
        <Text style={styles.sectionLabel}>Location (Optional)</Text>
        <LocationAutocompleteField
          value={locationVal}
          onChange={setLocationVal}
          placeholder="Add city or place..."
        />

        {/* Privacy & Audience */}
        <Text style={styles.sectionLabel}>Audience & Interaction Controls</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
          <TouchableOpacity
            onPress={() => setAudience('public')}
            style={[styles.audienceBtn, audience === 'public' && styles.chipActive]}
          >
            <Globe size={14} color="#FFFFFF" />
            <Text style={styles.chipText}>Public</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setAudience('followers')}
            style={[styles.audienceBtn, audience === 'followers' && styles.chipActive]}
          >
            <Users size={14} color="#FFFFFF" />
            <Text style={styles.chipText}>Followers Only</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Allow Comments</Text>
          <Switch value={commentsEnabled} onValueChange={setCommentsEnabled} trackColor={{ false: '#334155', true: colors.primary }} thumbColor="#FFF" />
        </View>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Allow Sharing</Text>
          <Switch value={sharingEnabled} onValueChange={setSharingEnabled} trackColor={{ false: '#334155', true: colors.primary }} thumbColor="#FFF" />
        </View>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Allow Downloads</Text>
          <Switch value={downloadsEnabled} onValueChange={setDownloadsEnabled} trackColor={{ false: '#334155', true: colors.primary }} thumbColor="#FFF" />
        </View>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Allow Remixing</Text>
          <Switch value={remixEnabled} onValueChange={setRemixEnabled} trackColor={{ false: '#334155', true: colors.primary }} thumbColor="#FFF" />
        </View>

        {publishError && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{publishError}</Text>
          </View>
        )}

        {publishedNotice && (
          <View
            style={{
              backgroundColor: 'rgba(16, 185, 129, 0.18)',
              borderWidth: 1,
              borderColor: 'rgba(16, 185, 129, 0.5)',
              borderRadius: 12,
              padding: 12,
              marginTop: 10,
            }}
          >
            <Text style={{ color: '#6EE7B7', fontSize: 13, fontWeight: '800', textAlign: 'center' }}>
              ✓ Posted! Your Reel is now live on Besides.
            </Text>
          </View>
        )}

        {draftSavedNotice && (
          <View
            style={{
              backgroundColor: 'rgba(16, 185, 129, 0.16)',
              borderWidth: 1,
              borderColor: 'rgba(16, 185, 129, 0.45)',
              borderRadius: 12,
              padding: 10,
              marginTop: 10,
            }}
          >
            <Text style={{ color: '#6EE7B7', fontSize: 12.5, fontWeight: '700', textAlign: 'center' }}>
              ✓ Saved to Drafts! Only visible in your Profile → Moments (Drafts).
            </Text>
          </View>
        )}

        {/* Publish & Draft Actions */}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
          <TouchableOpacity
            onPress={() => handlePublish(true)}
            disabled={publishing}
            style={styles.draftBtn}
          >
            {publishing && publishMode === 'draft' ? (
              <>
                <ActivityIndicator size="small" color="#FDE68A" style={{ marginRight: 6 }} />
                <Text style={{ color: '#FDE68A', fontWeight: '700', fontSize: 13 }}>Saving Draft...</Text>
              </>
            ) : (
              <>
                <Lock size={15} color={colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={{ color: colors.textSecondary, fontWeight: '700', fontSize: 13 }}>Save Draft</Text>
              </>
            )}
          </TouchableOpacity>

          <UploadProgressButton
            onPress={() => handlePublish(false)}
            disabled={publishing}
            isUploading={publishing && publishMode === 'publish'}
            isDone={publishedNotice}
            progress={uploadProgress}
            idleLabel="Publish Reel"
            uploadingLabel="Uploading Post"
            doneLabel="Posted!"
            gradientColors={[colors.gradientStart, colors.gradientEnd]}
          />
        </View>
      </ScrollView>
      {musicModalNode}
    </View>
  );
};

const createStyles = (colors: any, isDark: boolean) =>
  StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: isDark ? 'rgba(255,255,255,0.08)' : colors.cardBorder,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerPill: { flexDirection: 'row', alignItems: 'center' },
  headerTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  captureStage: {
    flex: 1,
    margin: 16,
    borderRadius: 22,
    backgroundColor: '#130E26',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyStage: { alignItems: 'center', paddingHorizontal: 28 },
  stageIconCircle: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: 'rgba(224,40,125,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  stageHeadline: { color: '#FFFFFF', fontSize: 19, fontWeight: '800', marginBottom: 8 },
  stageSub: { color: '#94A3B8', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  recBadge: {
    position: 'absolute',
    top: 14,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  recDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#EF4444', marginRight: 6 },
  recText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
  captureFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  galleryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    borderRadius: 16,
    paddingVertical: 14,
  },
  galleryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  recordBtnWrap: { flex: 1, borderRadius: 16, overflow: 'hidden' },
  recordBtnGrad: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
  },
  recordBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  previewBox: {
    width: '100%',
    height: 240,
    borderRadius: 18,
    backgroundColor: '#000000',
    overflow: 'hidden',
    marginBottom: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayTextPill: {
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  overlayText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  metaBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.68)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  metaBadgeText: { color: '#CBD5E1', fontSize: 10.5, fontWeight: '600' },
  sectionLabel: { color: colors.text, fontSize: 12.5, fontWeight: '800', marginBottom: 7, marginTop: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : colors.card,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.cardBorder,
    marginRight: 8,
  },
  chipActive: { backgroundColor: isDark ? 'rgba(224,40,125,0.28)' : 'rgba(224,40,125,0.14)', borderColor: '#E0287D' },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: isDark ? '#161129' : colors.inputBg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255,255,255,0.1)' : colors.inputBorder,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 12,
  },
  input: { flex: 1, color: colors.text, fontSize: 13 },
  textBox: {
    backgroundColor: isDark ? '#161129' : colors.inputBg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255,255,255,0.1)' : colors.inputBorder,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 13,
  },
  trimRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: isDark ? '#161129' : colors.card,
    borderWidth: isDark ? 0 : 1,
    borderColor: colors.cardBorder,
    borderRadius: 12,
    padding: 10,
    marginBottom: 8,
  },
  trimText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  stepBtn: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { color: colors.text, fontWeight: '800' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: isDark ? 'rgba(255,255,255,0.08)' : colors.cardBorder,
  },
  switchLabel: { color: colors.text, fontSize: 13, fontWeight: '600' },
  tagDropdown: {
    backgroundColor: isDark ? '#161129' : colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.cardBorder,
    marginBottom: 8,
  },
  tagRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 0.5,
    borderBottomColor: isDark ? 'rgba(255,255,255,0.06)' : colors.cardBorder,
  },
  taggedChip: {
    backgroundColor: 'rgba(224,40,125,0.22)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  audienceBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : colors.card,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255,255,255,0.12)' : colors.cardBorder,
  },
  draftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.card,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255,255,255,0.14)' : colors.cardBorder,
  },
  publishGrad: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
  },
  publishText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  errorBox: {
    backgroundColor: 'rgba(239,68,68,0.16)',
    borderRadius: 12,
    padding: 10,
    marginHorizontal: 16,
    marginTop: 8,
  },
  errorText: { color: '#FCA5A5', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  studioFullStage: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  studioFocusBox: {
    position: 'absolute',
    alignSelf: 'center',
    top: '38%',
    width: 110,
    height: 110,
    alignItems: 'center',
    justifyContent: 'center',
  },
  focusCorner: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderColor: 'rgba(224, 40, 125, 0.85)',
  },
  studioTopBar: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 48 : 18,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 25,
  },
  studioCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  studioAddSoundPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    maxWidth: 190,
  },
  studioAddSoundText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  studioRightRail: {
    position: 'absolute',
    right: 12,
    top: Platform.OS === 'ios' ? 100 : 72,
    alignItems: 'center',
    gap: 12,
    zIndex: 25,
  },
  studioToolItem: {
    alignItems: 'center',
  },
  studioToolCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(15, 11, 26, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  studioToolCircleActive: {
    backgroundColor: 'rgba(224, 40, 125, 0.72)',
  },
  studioToolLabel: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    marginTop: 3,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  studioBottomOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingBottom: Platform.OS === 'ios' ? 28 : 18,
    paddingTop: 12,
    alignItems: 'center',
    backgroundColor: 'rgba(5, 5, 10, 0.45)',
    zIndex: 25,
  },
  studioDurationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  studioDurationPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
  },
  studioDurationPillActive: {
    backgroundColor: '#FFFFFF',
  },
  studioDurationText: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontSize: 12.5,
    fontWeight: '700',
  },
  studioDurationTextActive: {
    color: '#0B0B10',
    fontWeight: '900',
  },
  studioShutterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
    marginBottom: 16,
  },
  studioGalleryBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  studioGalleryLabel: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
    marginTop: 2,
  },
  studioShutterOuter: {
    width: 78,
    height: 78,
    borderRadius: 39,
    alignItems: 'center',
    justifyContent: 'center',
  },
  studioShutterRing: {
    width: 78,
    height: 78,
    borderRadius: 39,
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  studioShutterInner: {
    width: '100%',
    height: '100%',
    borderRadius: 35,
    backgroundColor: '#FFFFFF',
  },
  studioShutterInnerRec: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
  },
  studioQuickFilterBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  studioBottomTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 26,
  },
  studioBottomTabBtn: {
    alignItems: 'center',
  },
  studioBottomTabText: {
    color: 'rgba(255, 255, 255, 0.65)',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  studioBottomTabTextActive: {
    color: '#FFFFFF',
  },
  studioBottomTabDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E0287D',
    marginTop: 4,
  },
});
