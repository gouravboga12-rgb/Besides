import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Video as VideoPlayer, ResizeMode } from 'expo-av';
import { Camera as ExpoCamera, CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import {
  Camera,
  Check,
  Clock,
  LayoutGrid,
  Maximize2,
  Music,
  Palette,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Upload,
  Video as VideoIcon,
  X,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { postVideoReply, presignReelUpload, uploadBlobMultipartToS3, uploadToPresignedUrlWithRetry } from '../services/api';
import { compressVideoFileForUpload, compressWebVideoForUpload } from '../utils/videoCompression';
import { UploadProgressButton } from '../components/UploadProgressButton';
import { MobileModal } from '../components/MobileModal';

interface NewReplyModalProps {
  visible: boolean;
  video: any;
  onClose: () => void;
  onReplyPosted?: (replyData: any, nextCommentCount?: number) => void;
}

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

const captureCanvasFrameFromUrl = (videoUrl: string): Promise<{ blob: Blob | null; duration: number }> => {
  if (typeof document === 'undefined') {
    return Promise.resolve({ blob: null, duration: 5 });
  }
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.crossOrigin = 'anonymous';
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    let settled = false;
    let triedSecondSeek = false;

    const finish = (blob: Blob | null, dur: number) => {
      if (settled) return;
      settled = true;
      vid.src = '';
      resolve({ blob, duration: dur > 0 && Number.isFinite(dur) ? dur : 5 });
    };

    const timer = setTimeout(() => finish(null, 5), 5000);

    vid.onloadedmetadata = () => {
      const dur = vid.duration && Number.isFinite(vid.duration) ? vid.duration : 5;
      const targetTime = Math.min(1.2, Math.max(0.4, dur * 0.25));
      try {
        vid.currentTime = targetTime;
      } catch {
        // Ignore seek failure
      }
    };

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
        const w = vid.videoWidth || 480;
        const h = vid.videoHeight || 640;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          clearTimeout(timer);
          finish(null, vid.duration);
          return;
        }
        ctx.drawImage(vid, 0, 0, w, h);
        if (isCanvasMostlyBlack(ctx, w, h)) {
          if (!triedSecondSeek) {
            triedSecondSeek = true;
            const dur = vid.duration && Number.isFinite(vid.duration) ? vid.duration : 5;
            vid.currentTime = Math.max(0.2, Math.min(dur - 0.2, dur * 0.55));
            return;
          }
          clearTimeout(timer);
          // Skip uploading a solid-black frame so backend FFmpeg extracts a real one
          finish(null, vid.duration);
          return;
        }
        canvas.toBlob(
          (blob) => {
            clearTimeout(timer);
            finish(blob, vid.duration);
          },
          'image/jpeg',
          0.82
        );
      } catch {
        clearTimeout(timer);
        finish(null, vid.duration);
      }
    };

    vid.onerror = () => {
      clearTimeout(timer);
      finish(null, 5);
    };

    vid.src = videoUrl;
  });
};

export const NewReplyModal: React.FC<NewReplyModalProps> = ({
  visible,
  video,
  onClose,
  onReplyPosted,
}) => {
  const { colors } = useTheme();

  const [caption, setCaption] = useState('');
  const [hasRecordedMedia, setHasRecordedMedia] = useState(false);
  const [isPreviewPaused, setIsPreviewPaused] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedVideoUri, setRecordedVideoUri] = useState<string | null>(null);
  const [selectedVideoFile, setSelectedVideoFile] = useState<File | Blob | null>(null);
  const [selectedThumbBlob, setSelectedThumbBlob] = useState<Blob | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(5);
  const [errorMessage, setErrorMessage] = useState('');
  const [replyFilterIndex, setReplyFilterIndex] = useState(0);
  const [replyBeauty, setReplyBeauty] = useState(false);
  const [replyGrid, setReplyGrid] = useState(false);
  const [replyZoom, setReplyZoom] = useState<1 | 1.5 | 2>(1);
  const [replyTimer, setReplyTimer] = useState<0 | 3 | 10>(0);
  const [replyCountdown, setReplyCountdown] = useState<number | null>(null);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('environment');
  const [replyPreviewReady, setReplyPreviewReady] = useState(false);
  const replyPreviewStreamRef = useRef<MediaStream | null>(null);
  const nativeCameraRef = useRef<CameraView | null>(null);
  const nativeRecordingActiveRef = useRef(false);
  const nativeStoppingRef = useRef(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const [nativeCameraReady, setNativeCameraReady] = useState(false);
  const [webCameraDenied, setWebCameraDenied] = useState(false);
  const lastTapRef = useRef(0);
  const REPLY_FILTERS = ['transparent', 'rgba(245,158,11,0.14)', 'rgba(56,189,248,0.14)', 'rgba(224,40,125,0.12)'];

  const stopReplyPreview = () => {
    try {
      replyPreviewStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    replyPreviewStreamRef.current = null;
    setReplyPreviewReady(false);
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || !visible || hasRecordedMedia || isRecording) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: cameraFacing },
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
        stopReplyPreview();
        replyPreviewStreamRef.current = stream;
        setWebCameraDenied(false);
        setReplyPreviewReady(true);
        setTimeout(() => {
          if (liveVideoRef.current) {
            liveVideoRef.current.srcObject = stream;
            liveVideoRef.current.play?.().catch(() => {});
          }
        }, 50);
      })
      .catch(() => {
        if (!cancelled) {
          setReplyPreviewReady(false);
          setWebCameraDenied(true);
        }
      });
    return () => {
      cancelled = true;
      stopReplyPreview();
    };
  }, [visible, hasRecordedMedia, isRecording, cameraFacing]);

  // Re-sync native camera permission state silently when returning from phone Settings
  useEffect(() => {
    if (Platform.OS === 'web' || !visible) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && visible && !hasRecordedMedia && !cameraPermission?.granted) {
        void ExpoCamera.getCameraPermissionsAsync()
          .then((status) => {
            if (status.granted) {
              void requestCameraPermission();
              setErrorMessage('');
            }
          })
          .catch(() => {});
      }
    });
    return () => sub.remove();
  }, [visible, hasRecordedMedia, cameraPermission?.granted, requestCameraPermission]);

  const handleEnableCamera = async () => {
    setErrorMessage('');
    if (Platform.OS === 'web') {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setErrorMessage('Camera is unavailable in this browser. Use Upload instead.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: cameraFacing },
          audio: false,
        });
        stopReplyPreview();
        replyPreviewStreamRef.current = stream;
        setWebCameraDenied(false);
        setReplyPreviewReady(true);
        setTimeout(() => {
          if (liveVideoRef.current) {
            liveVideoRef.current.srcObject = stream;
            liveVideoRef.current.play?.().catch(() => {});
          }
        }, 50);
      } catch {
        setWebCameraDenied(true);
        setErrorMessage('Camera permission is blocked in your browser. Click the lock/camera icon in the address bar and allow Camera access.');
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
          setErrorMessage('Camera permission is required to record a video reply.');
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
      setErrorMessage(err?.message || 'Unable to request camera permission.');
    }
  };

  useEffect(() => {
    if (Platform.OS === 'web' || !visible || hasRecordedMedia) return;
    if (cameraPermission && !cameraPermission.granted && cameraPermission.canAskAgain) {
      void requestCameraPermission();
    }
    if (micPermission && !micPermission.granted && micPermission.canAskAgain) {
      void requestMicPermission();
    }
  }, [visible, hasRecordedMedia, cameraPermission?.granted, cameraPermission?.canAskAgain, micPermission?.granted, micPermission?.canAskAgain]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [replyUploadProgress, setReplyUploadProgress] = useState(0);
  const [isSuccess, setIsSuccess] = useState(false);

  const timerRef = useRef<any>(null);
  const progressAnim = useRef(new Animated.Value(0)).current;
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const liveVideoRef = useRef<any>(null);
  const latestThumbRef = useRef<Blob | null>(null);
  const secondsRef = useRef(0);

  const stopCameraStream = () => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    mediaRecorderRef.current = null;
    try {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    } catch {}
    mediaStreamRef.current = null;
    if (liveVideoRef.current) {
      try {
        liveVideoRef.current.srcObject = null;
      } catch {}
    }
  };

  const resetState = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    stopCameraStream();
    if (recordedVideoUri && recordedVideoUri.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(recordedVideoUri);
      } catch {}
    }
    setIsRecording(false);
    setRecordSeconds(0);
    secondsRef.current = 0;
    setHasRecordedMedia(false);
    setRecordedVideoUri(null);
    setSelectedVideoFile(null);
    setSelectedThumbBlob(null);
    latestThumbRef.current = null;
    setVideoDurationSec(5);
    setCaption('');
    setErrorMessage('');
    setIsSubmitting(false);
    setIsSuccess(false);
    progressAnim.setValue(0);
  };

  useEffect(() => {
    if (!visible) {
      if (Platform.OS !== 'web' && nativeRecordingActiveRef.current) {
        try {
          nativeCameraRef.current?.stopRecording();
        } catch {}
        nativeRecordingActiveRef.current = false;
        nativeStoppingRef.current = false;
      }
      resetState();
    }
    return () => {
      if (Platform.OS !== 'web' && nativeRecordingActiveRef.current) {
        try {
          nativeCameraRef.current?.stopRecording();
        } catch {}
        nativeRecordingActiveRef.current = false;
        nativeStoppingRef.current = false;
      }
      stopCameraStream();
    };
  }, [visible]);

  const stopRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (Platform.OS !== 'web') {
      if (nativeStoppingRef.current) return;
      nativeStoppingRef.current = true;
      try {
        nativeCameraRef.current?.stopRecording();
      } catch {}
      setIsRecording(false);
      return;
    }
    if (Platform.OS === 'web' && mediaRecorderRef.current) {
      // Grab live camera frame before stopping stream
      try {
        const vid = liveVideoRef.current as HTMLVideoElement | null;
        if (vid && vid.videoWidth > 0 && typeof document !== 'undefined') {
          const canvas = document.createElement('canvas');
          canvas.width = vid.videoWidth;
          canvas.height = vid.videoHeight;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(vid, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            (blob) => {
              if (blob) {
                latestThumbRef.current = blob;
                setSelectedThumbBlob(blob);
              }
            },
            'image/jpeg',
            0.82
          );
        }
      } catch {}

      try {
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
    }
    setIsRecording(false);
  };

  const handleStartRecording = async () => {
    setErrorMessage('');
    if (Platform.OS !== 'web' && (nativeRecordingActiveRef.current || isRecording)) {
      stopRecording();
      return;
    }
    if (isRecording) {
      stopRecording();
      return;
    }

    if (Platform.OS !== 'web') {
      try {
        const camPerm = cameraPermission?.granted ? cameraPermission : await requestCameraPermission();
        if (!camPerm.granted) {
          setErrorMessage('Camera permission is required to record a video reply.');
          return;
        }
        const micPerm = micPermission?.granted ? micPermission : await requestMicPermission();
        if (!micPerm.granted) {
          setErrorMessage('Microphone permission is required to record audio.');
          return;
        }

        if (nativeCameraRef.current && nativeCameraReady) {
          nativeRecordingActiveRef.current = true;
          nativeStoppingRef.current = false;
          secondsRef.current = 0;
          setRecordSeconds(0);
          setHasRecordedMedia(false);
          setIsRecording(true);
          progressAnim.setValue(0);
          Animated.timing(progressAnim, {
            toValue: 1,
            duration: 60000,
            useNativeDriver: false,
          }).start();
          timerRef.current = setInterval(() => {
            setRecordSeconds((prev) => {
              const next = prev + 1;
              secondsRef.current = next;
              if (next >= 60) {
                try {
                  nativeCameraRef.current?.stopRecording();
                } catch {}
                return 60;
              }
              return next;
            });
          }, 1000);
          try {
            const recorded = await nativeCameraRef.current.recordAsync({ maxDuration: 60 });
            if (recorded?.uri) {
              setRecordedVideoUri(recorded.uri);
              setVideoDurationSec(Math.min(60, Math.max(1, secondsRef.current || 3)));
              setHasRecordedMedia(true);
            }
          } catch (err: any) {
            const msg = String(err?.message || '');
            if (/already in progress/i.test(msg)) {
              try {
                nativeCameraRef.current?.stopRecording();
              } catch {}
              setErrorMessage('Stopped previous recording — tap record again.');
            } else {
              setErrorMessage(msg || 'Unable to record video reply.');
            }
          } finally {
            if (timerRef.current) clearInterval(timerRef.current);
            nativeRecordingActiveRef.current = false;
            nativeStoppingRef.current = false;
            setIsRecording(false);
          }
          return;
        }

        const picked = await ImagePicker.launchCameraAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Videos,
          videoMaxDuration: 60,
          quality: 0.7,
          videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
        });
        if (!picked.canceled && picked.assets?.[0]) {
          const asset = picked.assets[0];
          const dur = asset.duration ? Math.min(60, Math.max(1, Math.round(asset.duration / 1000))) : 5;
          setRecordedVideoUri(asset.uri);
          setVideoDurationSec(dur);
          setHasRecordedMedia(true);
        }
      } catch (err: any) {
        setErrorMessage(err?.message || 'Unable to open camera.');
      }
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMessage('Camera recording is unavailable in this browser. Use Upload video instead.');
      return;
    }

    try {
      stopReplyPreview();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: cameraFacing },
        audio: true,
      });
      mediaStreamRef.current = stream;
      recordedChunksRef.current = [];
      secondsRef.current = 0;
      setRecordSeconds(0);
      setHasRecordedMedia(false);
      setIsRecording(true);
      progressAnim.setValue(0);

      setTimeout(() => {
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          liveVideoRef.current.play?.().catch(() => {});
        }
      }, 60);

      const mimeCandidates = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
        'video/mp4',
      ];
      const chosenMime = mimeCandidates.find((m) => {
        try {
          return MediaRecorder.isTypeSupported(m);
        } catch {
          return false;
        }
      });

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime, videoBitsPerSecond: 1_500_000 })
        : new MediaRecorder(stream, { videoBitsPerSecond: 1_500_000 });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const mime = recorder.mimeType || chosenMime || 'video/webm';
        const blob = new Blob(recordedChunksRef.current, { type: mime });
        try {
          stream.getTracks().forEach((t) => t.stop());
        } catch {}
        mediaStreamRef.current = null;
        if (blob.size === 0) {
          setErrorMessage('Recorded clip was empty. Please record for at least 1 second.');
          setIsRecording(false);
          return;
        }
        const blobUrl = URL.createObjectURL(blob);
        setSelectedVideoFile(blob);
        setRecordedVideoUri(blobUrl);
        setVideoDurationSec(Math.max(1, Math.min(60, secondsRef.current || 3)));
        setHasRecordedMedia(true);
        if (!latestThumbRef.current) {
          const meta = await captureCanvasFrameFromUrl(blobUrl);
          if (meta.blob) setSelectedThumbBlob(meta.blob);
        }
      };

      recorder.start(250);

      Animated.timing(progressAnim, {
        toValue: 1,
        duration: 60000,
        useNativeDriver: false,
      }).start();

      timerRef.current = setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          secondsRef.current = next;
          if (next >= 60) {
            stopRecording();
            return 60;
          }
          return next;
        });
      }, 1000);
    } catch (err: any) {
      stopCameraStream();
      setIsRecording(false);
      setErrorMessage(err?.message || 'Camera access denied. Allow camera/microphone or upload a video.');
    }
  };

  const handleUploadVideo = async () => {
    setErrorMessage('');
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'video/*';
      input.style.position = 'fixed';
      input.style.left = '-9999px';
      input.style.top = '0';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.onchange = async () => {
        const file = input.files?.[0];
        try {
          if (input.parentNode) input.parentNode.removeChild(input);
        } catch {}
        if (!file) return;
        const objectUrl = URL.createObjectURL(file);
        const meta = await captureCanvasFrameFromUrl(objectUrl);
        if (meta.duration > 60.5) {
          URL.revokeObjectURL(objectUrl);
          setErrorMessage('Video replies can be up to 60 seconds long.');
          return;
        }
        setSelectedVideoFile(file);
        setSelectedThumbBlob(meta.blob);
        setVideoDurationSec(Math.max(1, Math.min(60, Math.round(meta.duration))));
        setRecordedVideoUri(objectUrl);
        setHasRecordedMedia(true);
      };
      input.click();
      return;
    }

    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Videos,
        videoMaxDuration: 60,
        quality: 0.7,
        videoExportPreset: ImagePicker.VideoExportPreset.MediumQuality,
      });
      if (!picked.canceled && picked.assets?.[0]) {
        const asset = picked.assets[0];
        const dur = asset.duration ? Math.min(60, Math.max(1, Math.round(asset.duration / 1000))) : 5;
        setRecordedVideoUri(asset.uri);
        setVideoDurationSec(dur);
        setHasRecordedMedia(true);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to pick video.');
    }
  };

  const handleRetake = () => {
    stopCameraStream();
    if (recordedVideoUri && recordedVideoUri.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(recordedVideoUri);
      } catch {}
    }
    setHasRecordedMedia(false);
    setRecordedVideoUri(null);
    setSelectedVideoFile(null);
    setSelectedThumbBlob(null);
    latestThumbRef.current = null;
    setRecordSeconds(0);
    secondsRef.current = 0;
    setErrorMessage('');
    progressAnim.setValue(0);
  };

  const isSubmittingRef = useRef(false);

  const handlePostReply = async () => {
    if (isSubmitting || isSubmittingRef.current) return;
    setErrorMessage('');
    if (!video?.id) {
      setErrorMessage('Cannot reply: reel reference missing.');
      return;
    }
    if (!hasRecordedMedia || !recordedVideoUri) {
      setErrorMessage('Please record a reply or upload a video first.');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setReplyUploadProgress(5);
    try {
      const safeDuration = Math.max(1, Math.min(60, videoDurationSec || 5));
      const safeCaption = caption.trim() || 'Video Reply';
      let uploadSourceUri = recordedVideoUri;
      let alreadyCompressed = false;
      if (Platform.OS !== 'web' && recordedVideoUri) {
        const compNative = await compressVideoFileForUpload(recordedVideoUri, (frac) =>
          setReplyUploadProgress(5 + Math.round(frac * 28))
        );
        uploadSourceUri = compNative.uri;
        alreadyCompressed = compNative.compressed;
      }
      setReplyUploadProgress(35);

      let res: any = null;
      let uploadedViaPresign = false;

      // Fast direct-to-S3 upload (parallel multipart on Web > 5 MB, presigned PUT otherwise)
      try {
        const nativeReplyUri = Platform.OS !== 'web' ? uploadSourceUri : null;
        let videoBlob: Blob | File | null = null;
        let mime = 'video/mp4';
        if (!nativeReplyUri) {
          const rawBlob =
            Platform.OS === 'web' && selectedVideoFile
              ? selectedVideoFile
              : await (await fetch(uploadSourceUri)).blob();
          if (Platform.OS === 'web' && rawBlob.size > 2 * 1024 * 1024) {
            setReplyUploadProgress(10);
            const compWeb = await compressWebVideoForUpload(rawBlob, (frac) =>
              setReplyUploadProgress(10 + Math.round(frac * 25))
            );
            videoBlob = compWeb.blob;
            alreadyCompressed = compWeb.compressed;
            mime = compWeb.contentType;
          } else {
            videoBlob = rawBlob;
            mime = videoBlob.type || (Platform.OS === 'web' ? 'video/webm' : 'video/mp4');
          }
        }

        let vidPublicUrlFinal: string | null = null;
        if (Platform.OS === 'web' && videoBlob && videoBlob.size > 5 * 1024 * 1024) {
          try {
            setReplyUploadProgress(40);
            const multi = await uploadBlobMultipartToS3(
              videoBlob,
              mime,
              (fraction) => setReplyUploadProgress(40 + Math.round(fraction * 50)),
              'videos'
            );
            if (multi.ok && multi.publicUrl) {
              vidPublicUrlFinal = multi.publicUrl;
            }
          } catch {}
        }

        const presign = await presignReelUpload(mime, 'image/jpeg');

        const vidUploadUrl = presign?.video?.uploadUrl || presign?.videoUploadUrl;
        const vidPublicUrl = presign?.video?.publicUrl || presign?.videoPublicUrl;
        const vidMime = presign?.video?.signedContentType || mime;
        const thumbUploadUrl = presign?.thumbnail?.uploadUrl || presign?.thumbnailUploadUrl;
        const thumbPublicUrl = presign?.thumbnail?.publicUrl || presign?.thumbnailPublicUrl;

        if (!vidPublicUrlFinal && vidUploadUrl && vidPublicUrl) {
          setReplyUploadProgress(40);
          const putVideo = await uploadToPresignedUrlWithRetry(
            vidUploadUrl,
            nativeReplyUri || (videoBlob as Blob | File),
            vidMime,
            (fraction) => setReplyUploadProgress(40 + Math.round(fraction * 50))
          );
          if (putVideo.ok) {
            vidPublicUrlFinal = vidPublicUrl;
          }
        }

        if (vidPublicUrlFinal) {
          let uploadedThumbUrl: string | null = null;
          const thumbBlob = selectedThumbBlob || latestThumbRef.current;
          if (thumbBlob && thumbUploadUrl && thumbPublicUrl) {
            const putThumb = await uploadToPresignedUrlWithRetry(
              thumbUploadUrl,
              thumbBlob,
              presign?.thumbnail?.signedContentType || 'image/jpeg',
              undefined,
              1
            ).catch(() => ({ ok: false, status: 0 }));
            if (putThumb.ok) {
              uploadedThumbUrl = thumbPublicUrl;
            }
          }
          res = await postVideoReply(video.id, {
            videoUrl: vidPublicUrlFinal,
            thumbnailUrl: uploadedThumbUrl,
            caption: safeCaption,
            duration: safeDuration,
            alreadyCompressed,
          });
          uploadedViaPresign = true;
        }
      } catch {
        // Fall back to multipart FormData upload below
      }

      if (!uploadedViaPresign) {
        const formData = new FormData();
        if (Platform.OS === 'web') {
          const blobToUpload =
            selectedVideoFile || (await (await fetch(recordedVideoUri)).blob());
          const mime = blobToUpload.type || 'video/webm';
          const ext = mime.includes('mp4') ? 'mp4' : 'webm';
          formData.append('video', blobToUpload as any, `reply_${Date.now()}.${ext}`);
          const thumbToUpload = selectedThumbBlob || latestThumbRef.current;
          if (thumbToUpload) {
            formData.append('thumbnail', thumbToUpload as any, `reply_thumb_${Date.now()}.jpg`);
          }
        } else {
          formData.append('video', {
            uri: uploadSourceUri,
            name: `reply_${Date.now()}.mp4`,
            type: 'video/mp4',
          } as any);
        }

        formData.append('caption', safeCaption);
        formData.append('duration', String(safeDuration));
        if (alreadyCompressed) formData.append('alreadyCompressed', 'true');
        res = await postVideoReply(video.id, formData);
      }
      if (res?.success && res?.reply) {
        setIsSuccess(true);
        onReplyPosted?.(res.reply, res.commentCount);
        setTimeout(() => {
          onClose();
        }, 550);
      } else {
        setErrorMessage(res?.message || 'Failed to upload video reply.');
      }
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.message || err?.message || 'Upload failed. Please try again.');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const triggerReplyShutter = () => {
    if (isRecording) {
      void handleStartRecording();
      return;
    }
    if (replyTimer > 0 && replyCountdown === null) {
      let left = replyTimer;
      setReplyCountdown(left);
      const iv = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          clearInterval(iv);
          setReplyCountdown(null);
          void handleStartRecording();
        } else {
          setReplyCountdown(left);
        }
      }, 1000);
      return;
    }
    void handleStartRecording();
  };

  if (!hasRecordedMedia) {
    return (
      <MobileModal
        visible={visible}
        transparent
        animationType="slide"
        onRequestClose={onClose}
      >
        <View style={styles.replyStudioRoot}>
          {(isRecording || replyPreviewReady) && Platform.OS === 'web' ? (
            // @ts-ignore react-native-web renders native HTML video
            <video
              ref={(el: any) => {
                liveVideoRef.current = el;
                const activeStream = mediaStreamRef.current || replyPreviewStreamRef.current;
                if (el && activeStream && el.srcObject !== activeStream) {
                  el.srcObject = activeStream;
                  el.play?.().catch(() => {});
                }
              }}
              autoPlay
              muted
              playsInline
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                backgroundColor: '#050508',
                transform: `scale(${replyZoom})`,
              }}
            />
          ) : Platform.OS !== 'web' ? (
            cameraPermission?.granted ? (
              <CameraView
                ref={nativeCameraRef}
                style={StyleSheet.absoluteFillObject}
                facing={cameraFacing === 'user' ? 'front' : 'back'}
                mode="video"
                zoom={replyZoom === 2 ? 0.35 : replyZoom === 1.5 ? 0.18 : 0}
                mirror={false}
                onCameraReady={() => {
                  setNativeCameraReady(true);
                  setReplyPreviewReady(true);
                  setErrorMessage('');
                }}
                onMountError={(e) => {
                  setNativeCameraReady(false);
                  setErrorMessage(e?.message || 'Unable to connect to device camera');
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
          ) : webCameraDenied && !replyPreviewReady && !isRecording ? (
            <LinearGradient
              colors={['#1E1B3A', '#110D24', '#080612']}
              style={[StyleSheet.absoluteFillObject, { justifyContent: 'center', alignItems: 'center', padding: 24, zIndex: 25 }]}
            >
              <Camera size={40} color="rgba(255,255,255,0.75)" style={{ marginBottom: 12 }} />
              <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700', textAlign: 'center', marginBottom: 12 }}>
                Camera access is needed to record a video reply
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

          {/* Double-tap anywhere on camera stage to flip front/back camera (only when camera is granted/active) */}
          {(Platform.OS === 'web' ? replyPreviewReady : Boolean(cameraPermission?.granted)) && (
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => {
                if (Platform.OS !== 'web' && isRecording) return;
                const now = Date.now();
                if (now - lastTapRef.current < 320) {
                  lastTapRef.current = 0;
                  setCameraFacing((prev) => (prev === 'user' ? 'environment' : 'user'));
                } else {
                  lastTapRef.current = now;
                }
              }}
              style={StyleSheet.absoluteFillObject}
            />
          )}

          {(REPLY_FILTERS[replyFilterIndex] !== 'transparent' || replyBeauty) && (
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFillObject,
                {
                  backgroundColor: replyBeauty
                    ? 'rgba(255, 214, 232, 0.12)'
                    : REPLY_FILTERS[replyFilterIndex],
                },
              ]}
            />
          )}

          {replyGrid && (
            <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
              <View style={{ position: 'absolute', top: '33%', left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.22)' }} />
              <View style={{ position: 'absolute', top: '66%', left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.22)' }} />
              <View style={{ position: 'absolute', left: '33%', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.22)' }} />
              <View style={{ position: 'absolute', left: '66%', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.22)' }} />
            </View>
          )}

          {(!replyPreviewReady || replyCountdown !== null) && !isRecording && (
            <View pointerEvents="none" style={styles.replyFocusBox}>
              <View style={[styles.replyFocusCorner, { top: 0, left: 0, borderTopWidth: 2, borderLeftWidth: 2 }]} />
              <View style={[styles.replyFocusCorner, { top: 0, right: 0, borderTopWidth: 2, borderRightWidth: 2 }]} />
              <View style={[styles.replyFocusCorner, { bottom: 0, left: 0, borderBottomWidth: 2, borderLeftWidth: 2 }]} />
              <View style={[styles.replyFocusCorner, { bottom: 0, right: 0, borderBottomWidth: 2, borderRightWidth: 2 }]} />
              {replyCountdown !== null ? (
                <Text style={{ color: '#FFFFFF', fontSize: 42, fontWeight: '900' }}>{replyCountdown}</Text>
              ) : (
                <Camera size={26} color="rgba(255,255,255,0.55)" />
              )}
            </View>
          )}

          <View style={styles.replyStudioTopBar}>
            <TouchableOpacity onPress={onClose} style={styles.replyStudioCircleBtn} activeOpacity={0.8}>
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
            <View style={styles.replyStudioSoundPill}>
              <Music size={13} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.replyStudioSoundText}>Video Reply • 15s</Text>
            </View>
            <View style={{ width: 38 }} />
          </View>

          <View style={styles.replyStudioRail}>
            <TouchableOpacity
              style={styles.replyToolItem}
              onPress={async () => {
                if (Platform.OS !== 'web' && isRecording) return;
                const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
                setCameraFacing(nextFacing);
                if (isRecording && Platform.OS === 'web' && navigator.mediaDevices?.getUserMedia && mediaStreamRef.current) {
                  try {
                    const newVidStream = await navigator.mediaDevices.getUserMedia({
                      video: { facingMode: { exact: nextFacing } },
                      audio: false,
                    }).catch(() =>
                      navigator.mediaDevices.getUserMedia({
                        video: { facingMode: nextFacing },
                        audio: false,
                      })
                    );
                    const newTrack = newVidStream.getVideoTracks()[0];
                    if (newTrack) {
                      mediaStreamRef.current.getVideoTracks().forEach((t) => {
                        mediaStreamRef.current?.removeTrack(t);
                        t.stop();
                      });
                      mediaStreamRef.current.addTrack(newTrack);
                      if (liveVideoRef.current) {
                        liveVideoRef.current.srcObject = mediaStreamRef.current;
                        liveVideoRef.current.play?.().catch(() => {});
                      }
                    }
                  } catch {}
                }
              }}
              activeOpacity={0.8}
            >
              <View style={styles.replyToolCircle}>
                <RefreshCw size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.replyToolLabel}>Flip</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.replyToolItem} onPress={() => setReplyBeauty((b) => !b)} activeOpacity={0.8}>
              <View style={[styles.replyToolCircle, replyBeauty && styles.replyToolCircleActive]}>
                <Sparkles size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.replyToolLabel}>Beauty</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.replyToolItem} onPress={() => setReplyTimer((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))} activeOpacity={0.8}>
              <View style={[styles.replyToolCircle, replyTimer > 0 && styles.replyToolCircleActive]}>
                <Clock size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.replyToolLabel}>{replyTimer > 0 ? `${replyTimer}s` : 'Timer'}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.replyToolItem} onPress={() => setReplyGrid((g) => !g)} activeOpacity={0.8}>
              <View style={[styles.replyToolCircle, replyGrid && styles.replyToolCircleActive]}>
                <LayoutGrid size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.replyToolLabel}>Grid</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.replyToolItem} onPress={() => setReplyZoom((z) => (z === 1 ? 1.5 : z === 1.5 ? 2 : 1))} activeOpacity={0.8}>
              <View style={[styles.replyToolCircle, replyZoom > 1 && styles.replyToolCircleActive]}>
                <Maximize2 size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.replyToolLabel}>{replyZoom === 1 ? 'Zoom' : `${replyZoom}x`}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.replyToolItem} onPress={() => setReplyFilterIndex((i) => (i + 1) % REPLY_FILTERS.length)} activeOpacity={0.8}>
              <View style={[styles.replyToolCircle, replyFilterIndex > 0 && styles.replyToolCircleActive]}>
                <Palette size={18} color="#FFFFFF" />
              </View>
              <Text style={styles.replyToolLabel}>Filters</Text>
            </TouchableOpacity>
          </View>

          {isRecording && (
            <View style={[styles.recordingHeader, { top: 68, left: 16 }]}>
              <View style={styles.redDot} />
              <Text style={styles.recordingTimerText}>
                0:{recordSeconds < 10 ? `0${recordSeconds}` : recordSeconds} / 0:15
              </Text>
            </View>
          )}

          {errorMessage ? (
            <View style={[styles.errorBanner, { position: 'absolute', bottom: 185, left: 18, right: 18, zIndex: 30 }]}>
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          <View style={styles.replyStudioBottom}>
            <View style={styles.replyDurationRow}>
              <View style={styles.replyDurationPillActive}>
                <Text style={styles.replyDurationTextActive}>60s</Text>
              </View>
            </View>

            <View style={styles.replyShutterRow}>
              <TouchableOpacity
                style={styles.replyGalleryBtn}
                onPress={handleUploadVideo}
                disabled={isRecording || isSubmitting}
                activeOpacity={0.85}
              >
                <Upload size={18} color="#FFFFFF" />
                <Text style={styles.replyGalleryLabel}>Upload</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={triggerReplyShutter}
                disabled={isSubmitting}
                activeOpacity={0.85}
                style={styles.replyShutterOuter}
              >
                <LinearGradient
                  colors={isRecording ? ['#EF4444', '#DC2626'] : [colors.gradientStart || '#E0287D', colors.gradientEnd || '#8A2BE2']}
                  style={styles.replyShutterRing}
                >
                  <View style={[styles.replyShutterInner, isRecording && styles.replyShutterInnerRec]} />
                </LinearGradient>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.replyFilterBtn}
                onPress={() => setReplyFilterIndex((i) => (i + 1) % REPLY_FILTERS.length)}
                activeOpacity={0.85}
              >
                <Sparkles size={18} color="#FFFFFF" />
                <Text style={styles.replyGalleryLabel}>Filter</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.replyBottomTabs}>
              <Text style={styles.replyBottomTabText}>CAMERA</Text>
              <View style={styles.replyBottomTabDot} />
            </View>
          </View>
        </View>
      </MobileModal>
    );
  }

  return (
    <MobileModal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <TouchableOpacity style={styles.backdropDismiss} onPress={onClose} activeOpacity={1} />
        <View style={styles.container}>
          <View style={styles.headerRow}>
            <Text style={styles.headerTitle}>New Video Reply</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {errorMessage ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <View style={styles.cameraPreviewBox}>
              {hasRecordedMedia && recordedVideoUri ? (
                <View style={StyleSheet.absoluteFillObject}>
                  <TouchableOpacity
                    style={StyleSheet.absoluteFillObject}
                    activeOpacity={0.95}
                    onPress={() => setIsPreviewPaused((p) => !p)}
                  >
                    <VideoPlayer
                      source={{ uri: recordedVideoUri }}
                      style={[StyleSheet.absoluteFillObject, { width: '100%', height: '100%', overflow: 'hidden' }]}
                      videoStyle={{ width: '100%', height: '100%', objectFit: 'contain' } as any}
                      resizeMode={ResizeMode.CONTAIN}
                      shouldPlay={!isPreviewPaused && !isSubmitting}
                      isLooping
                      isMuted={false}
                      useNativeControls={false}
                    />
                    <LinearGradient
                      colors={['rgba(0,0,0,0.35)', 'transparent', 'rgba(0,0,0,0.65)']}
                      style={StyleSheet.absoluteFillObject}
                      pointerEvents="none"
                    />
                    {isPreviewPaused && !isSubmitting ? (
                      <View
                        pointerEvents="none"
                        style={{
                          ...StyleSheet.absoluteFillObject,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <View
                          style={{
                            width: 56,
                            height: 56,
                            borderRadius: 28,
                            backgroundColor: 'rgba(11, 8, 20, 0.72)',
                            borderWidth: 1.5,
                            borderColor: 'rgba(224, 40, 125, 0.65)',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Play size={26} color={colors.primary} fill={colors.primary} />
                        </View>
                      </View>
                    ) : null}
                  </TouchableOpacity>
                  <View style={styles.recordedBadge}>
                    <VideoIcon size={12} color="#FFFFFF" style={{ marginRight: 4 }} />
                    <Text style={styles.recordedBadgeText}>{videoDurationSec}s Reply Ready</Text>
                  </View>
                  <TouchableOpacity style={styles.retakeButton} onPress={handleRetake} activeOpacity={0.8}>
                    <RotateCcw size={14} color="#FFFFFF" style={{ marginRight: 4 }} />
                    <Text style={styles.retakeText}>Retake</Text>
                  </TouchableOpacity>
                </View>
              ) : isRecording ? (
                <View style={[StyleSheet.absoluteFillObject, styles.recordingActiveContainer]}>
                  {Platform.OS === 'web' && (
                    // @ts-ignore react-native-web renders native HTML video
                    <video
                      ref={liveVideoRef}
                      autoPlay
                      muted
                      playsInline
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: '100%',
                        height: '100%',
                        objectFit: 'contain',
                        transform: 'none',
                      }}
                    />
                  )}
                  <TouchableOpacity
                    onPress={async () => {
                      const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
                      setCameraFacing(nextFacing);
                      if (Platform.OS === 'web' && navigator.mediaDevices?.getUserMedia && mediaStreamRef.current) {
                        try {
                          const newVidStream = await navigator.mediaDevices.getUserMedia({
                            video: { facingMode: { exact: nextFacing } },
                            audio: false,
                          }).catch(() =>
                            navigator.mediaDevices.getUserMedia({
                              video: { facingMode: nextFacing },
                              audio: false,
                            })
                          );
                          const newTrack = newVidStream.getVideoTracks()[0];
                          if (newTrack) {
                            mediaStreamRef.current.getVideoTracks().forEach((t) => {
                              mediaStreamRef.current?.removeTrack(t);
                              t.stop();
                            });
                            mediaStreamRef.current.addTrack(newTrack);
                            if (liveVideoRef.current) {
                              liveVideoRef.current.srcObject = mediaStreamRef.current;
                              liveVideoRef.current.play?.().catch(() => {});
                            }
                          }
                        } catch {}
                      }
                    }}
                    style={{
                      position: 'absolute',
                      top: 12,
                      right: 12,
                      zIndex: 20,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 16,
                      backgroundColor: 'rgba(15, 11, 26, 0.78)',
                      borderWidth: 1,
                      borderColor: 'rgba(255,255,255,0.22)',
                    }}
                    activeOpacity={0.8}
                  >
                    <RefreshCw size={13} color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '700' }}>
                      {cameraFacing === 'user' ? 'Front' : 'Back'}
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.recordingHeader}>
                    <View style={styles.redDot} />
                    <Text style={styles.recordingTimerText}>
                      0:{recordSeconds < 10 ? `0${recordSeconds}` : recordSeconds} / 0:60
                    </Text>
                  </View>
                  <TouchableOpacity style={styles.stopRecordingBtn} onPress={stopRecording} activeOpacity={0.85}>
                    <Square size={22} color="#FFFFFF" fill="#FFFFFF" />
                  </TouchableOpacity>
                  <View style={styles.progressBarBg}>
                    <Animated.View
                      style={[
                        styles.progressBarFill,
                        {
                          width: progressAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: ['0%', '100%'],
                          }),
                        },
                      ]}
                    />
                  </View>
                </View>
              ) : (
                <View style={styles.placeholderContainer}>
                  <TouchableOpacity
                    onPress={() => setCameraFacing((prev) => (prev === 'user' ? 'environment' : 'user'))}
                    style={{
                      position: 'absolute',
                      top: 12,
                      right: 12,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 16,
                      backgroundColor: 'rgba(255, 255, 255, 0.1)',
                      borderWidth: 1,
                      borderColor: 'rgba(255, 255, 255, 0.18)',
                    }}
                    activeOpacity={0.8}
                  >
                    <RefreshCw size={13} color="#00F2FE" />
                    <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '700' }}>
                      Camera: {cameraFacing === 'user' ? 'Front' : 'Back'}
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.cameraIconCircle}>
                    <Camera size={40} color="rgba(255, 255, 255, 0.5)" strokeWidth={1.8} />
                  </View>
                  <Text style={styles.placeholderSubtext}>
                    Record up to 60s with camera or upload a video from your device
                  </Text>
                </View>
              )}
            </View>

            <View style={styles.actionButtonsRow}>
              <TouchableOpacity
                style={styles.uploadBtn}
                onPress={handleUploadVideo}
                disabled={isRecording || isSubmitting}
                activeOpacity={0.8}
              >
                <Upload size={16} color="#FFFFFF" style={{ marginRight: 7 }} />
                <Text style={styles.uploadBtnText}>Upload video</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.recordBtnWrapper}
                onPress={handleStartRecording}
                disabled={isSubmitting}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={[colors.gradientStart || '#E0287D', colors.gradientEnd || '#8A2BE2']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.recordBtnGradient}
                >
                  {isRecording ? (
                    <>
                      <Square size={15} color="#FFFFFF" fill="#FFFFFF" style={{ marginRight: 6 }} />
                      <Text style={styles.recordBtnText}>Stop • {60 - recordSeconds}s</Text>
                    </>
                  ) : (
                    <>
                      <VideoIcon size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
                      <Text style={styles.recordBtnText}>Record • 60s</Text>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            </View>

            <View style={styles.captionSection}>
              <Text style={styles.captionLabel}>Caption</Text>
              <TextInput
                style={styles.captionInput}
                multiline
                numberOfLines={3}
                placeholder="Write a caption for your video reply..."
                placeholderTextColor="#64748B"
                value={caption}
                onChangeText={setCaption}
              />
            </View>

            <UploadProgressButton
              onPress={handlePostReply}
              disabled={!hasRecordedMedia || isSubmitting}
              isUploading={isSubmitting}
              isDone={isSuccess}
              progress={replyUploadProgress}
              idleLabel="Post Reply"
              uploadingLabel="Uploading Reply"
              doneLabel="Reply Posted!"
              gradientColors={[colors.gradientStart || '#E0287D', colors.gradientEnd || '#8A2BE2']}
              style={[styles.postReplyBtn, (!hasRecordedMedia || isSubmitting) && !isSubmitting && { opacity: 0.7 }]}
            />
          </ScrollView>
        </View>
      </View>
    </MobileModal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
  },
  backdropDismiss: {
    flex: 1,
  },
  container: {
    backgroundColor: '#0F0B1E',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.35)',
    maxHeight: '92%',
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 32,
  },
  errorBanner: {
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.4)',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  errorText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  cameraPreviewBox: {
    width: '100%',
    height: 220,
    borderRadius: 20,
    backgroundColor: '#130E26',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    overflow: 'hidden',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  cameraIconCircle: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  placeholderSubtext: {
    color: '#94A3B8',
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 18,
    fontWeight: '500',
  },
  recordingActiveContainer: {
    backgroundColor: '#0D081E',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 22,
  },
  recordingHeader: {
    position: 'absolute',
    top: 14,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.45)',
    zIndex: 10,
  },
  redDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#EF4444',
    marginRight: 7,
  },
  recordingTimerText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  stopRecordingBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  progressBarBg: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    zIndex: 10,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#E0287D',
  },
  recordedBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.5)',
  },
  recordedBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  retakeButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  retakeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  actionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    gap: 10,
  },
  uploadBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 14,
    paddingVertical: 13,
  },
  uploadBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '600',
  },
  recordBtnWrapper: {
    flex: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  recordBtnGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 14,
  },
  recordBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  captionSection: {
    marginTop: 16,
  },
  captionLabel: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
    marginBottom: 8,
  },
  captionInput: {
    backgroundColor: '#130E26',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 14,
    padding: 12,
    color: '#FFFFFF',
    fontSize: 14,
    minHeight: 76,
    textAlignVertical: 'top',
  },
  postReplyBtn: {
    marginTop: 16,
    borderRadius: 14,
    overflow: 'hidden',
  },
  postReplyGradient: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 14,
  },
  postReplyText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  successRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyStudioRoot: {
    flex: 1,
    backgroundColor: '#050508',
    position: 'relative',
  },
  replyFocusBox: {
    position: 'absolute',
    alignSelf: 'center',
    top: '38%',
    width: 110,
    height: 110,
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyFocusCorner: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderColor: 'rgba(224, 40, 125, 0.85)',
  },
  replyStudioTopBar: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 48 : 18,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 25,
  },
  replyStudioCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyStudioSoundPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  replyStudioSoundText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  replyStudioRail: {
    position: 'absolute',
    right: 12,
    top: Platform.OS === 'ios' ? 100 : 72,
    alignItems: 'center',
    gap: 12,
    zIndex: 25,
  },
  replyToolItem: {
    alignItems: 'center',
  },
  replyToolCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(15, 11, 26, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyToolCircleActive: {
    backgroundColor: 'rgba(224, 40, 125, 0.72)',
  },
  replyToolLabel: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    marginTop: 3,
  },
  replyStudioBottom: {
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
  replyDurationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  replyDurationPillActive: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 16,
  },
  replyDurationTextActive: {
    color: '#0B0B10',
    fontSize: 12.5,
    fontWeight: '900',
  },
  replyShutterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
    marginBottom: 14,
  },
  replyGalleryBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyGalleryLabel: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
    marginTop: 2,
  },
  replyShutterOuter: {
    width: 78,
    height: 78,
    borderRadius: 39,
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyShutterRing: {
    width: 78,
    height: 78,
    borderRadius: 39,
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyShutterInner: {
    width: '100%',
    height: '100%',
    borderRadius: 35,
    backgroundColor: '#FFFFFF',
  },
  replyShutterInnerRec: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
  },
  replyFilterBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  replyBottomTabs: {
    alignItems: 'center',
  },
  replyBottomTabText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  replyBottomTabDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E0287D',
    marginTop: 4,
  },
});
