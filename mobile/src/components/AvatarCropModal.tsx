import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import * as FileSystem from 'expo-file-system';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, Minus, Plus, RotateCcw, X, Move } from 'lucide-react-native';
import { MobileModal } from './MobileModal';
import { useTheme } from '../theme/ThemeContext';

const CROP_SIZE = 260;
const OUTPUT_SIZE = 512;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

export interface AvatarCropSource {
  uri: string;
  width?: number;
  height?: number;
}

interface AvatarCropModalProps {
  visible: boolean;
  source: AvatarCropSource | null;
  onCancel: () => void;
  onConfirm: (croppedUri: string) => void;
}

const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

/**
 * Cross-platform circular avatar cropper supporting drag-to-position,
 * pinch/wheel/slider zoom (1x-3x), and 512x512 JPEG export on Web & Native.
 */
export const AvatarCropModal: React.FC<AvatarCropModalProps> = ({
  visible,
  source,
  onCancel,
  onConfirm,
}) => {
  const { colors, isDark } = useTheme();
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 512, h: 512 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [exporting, setExporting] = useState(false);
  const [nativeWebHtml, setNativeWebHtml] = useState<string | null>(null);
  const [sliderWidth, setSliderWidth] = useState(200);

  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const dragStartPanRef = useRef({ x: 0, y: 0 });
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef(1);
  const webPointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const imgSizeRef = useRef(imgSize);

  zoomRef.current = zoom;
  panRef.current = pan;
  imgSizeRef.current = imgSize;

  const getBaseDims = (w: number, h: number) => {
    const safeW = Math.max(1, w);
    const safeH = Math.max(1, h);
    const coverScale = Math.max(CROP_SIZE / safeW, CROP_SIZE / safeH);
    return {
      baseW: safeW * coverScale,
      baseH: safeH * coverScale,
    };
  };

  const clampPan = (nextX: number, nextY: number, z: number, w = imgSizeRef.current.w, h = imgSizeRef.current.h) => {
    const { baseW, baseH } = getBaseDims(w, h);
    const dispW = baseW * z;
    const dispH = baseH * z;
    const maxX = Math.max(0, (dispW - CROP_SIZE) / 2);
    const maxY = Math.max(0, (dispH - CROP_SIZE) / 2);
    return {
      x: clamp(nextX, -maxX, maxX),
      y: clamp(nextY, -maxY, maxY),
    };
  };

  useEffect(() => {
    if (!visible || !source?.uri) return;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setExporting(false);
    setNativeWebHtml(null);

    if (source.width && source.height) {
      setImgSize({ w: source.width, h: source.height });
    } else {
      Image.getSize(
        source.uri,
        (w, h) => {
          if (w > 0 && h > 0) setImgSize({ w, h });
        },
        () => setImgSize({ w: 512, h: 512 })
      );
    }
  }, [visible, source?.uri, source?.width, source?.height]);

  const applyZoom = (nextZoomRaw: number) => {
    const nextZoom = Number(clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM).toFixed(2));
    const ratio = nextZoom / Math.max(0.01, zoomRef.current);
    const clamped = clampPan(panRef.current.x * ratio, panRef.current.y * ratio, nextZoom);
    zoomRef.current = nextZoom;
    panRef.current = clamped;
    setZoom(nextZoom);
    setPan(clamped);
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt) => {
        const touches = evt.nativeEvent.touches;
        dragStartPanRef.current = { ...panRef.current };
        if (touches && touches.length >= 2) {
          const dx = touches[0].pageX - touches[1].pageX;
          const dy = touches[0].pageY - touches[1].pageY;
          pinchStartDistRef.current = Math.hypot(dx, dy);
          pinchStartZoomRef.current = zoomRef.current;
        } else {
          pinchStartDistRef.current = null;
        }
      },
      onPanResponderMove: (evt, gestureState) => {
        const touches = evt.nativeEvent.touches;
        if (touches && touches.length >= 2) {
          const dx = touches[0].pageX - touches[1].pageX;
          const dy = touches[0].pageY - touches[1].pageY;
          const dist = Math.hypot(dx, dy);
          if (pinchStartDistRef.current === null) {
            pinchStartDistRef.current = dist;
            pinchStartZoomRef.current = zoomRef.current;
            return;
          }
          if (pinchStartDistRef.current > 0) {
            const scaleFactor = dist / pinchStartDistRef.current;
            const nextZoom = clamp(pinchStartZoomRef.current * scaleFactor, MIN_ZOOM, MAX_ZOOM);
            const clamped = clampPan(panRef.current.x, panRef.current.y, nextZoom);
            setZoom(nextZoom);
            setPan(clamped);
          }
          return;
        }
        pinchStartDistRef.current = null;
        const clamped = clampPan(
          dragStartPanRef.current.x + gestureState.dx,
          dragStartPanRef.current.y + gestureState.dy,
          zoomRef.current
        );
        setPan(clamped);
      },
      onPanResponderRelease: () => {
        pinchStartDistRef.current = null;
      },
      onPanResponderTerminate: () => {
        pinchStartDistRef.current = null;
      },
    })
  ).current;

  const { baseW, baseH } = getBaseDims(imgSize.w, imgSize.h);
  const dispW = baseW * zoom;
  const dispH = baseH * zoom;
  const imgLeft = (CROP_SIZE - dispW) / 2 + pan.x;
  const imgTop = (CROP_SIZE - dispH) / 2 + pan.y;

  const handleConfirm = async () => {
    if (!source?.uri || exporting) return;
    setExporting(true);

    const ratio = OUTPUT_SIZE / CROP_SIZE;
    const drawX = imgLeft * ratio;
    const drawY = imgTop * ratio;
    const drawW = dispW * ratio;
    const drawH = dispH * ratio;

    if (Platform.OS === 'web') {
      try {
        const htmlImg = await new Promise<HTMLImageElement>((resolve, reject) => {
          const im = new (window as any).Image();
          im.crossOrigin = 'anonymous';
          im.onload = () => resolve(im);
          im.onerror = (err: any) => reject(err);
          im.src = source.uri;
        });
        const canvas = document.createElement('canvas');
        canvas.width = OUTPUT_SIZE;
        canvas.height = OUTPUT_SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
        ctx.drawImage(htmlImg, drawX, drawY, drawW, drawH);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
        setExporting(false);
        onConfirm(dataUrl);
      } catch {
        setExporting(false);
        onConfirm(source.uri);
      }
      return;
    }

    // Native (Android / iOS): crop using offscreen WebView HTML5 Canvas (no new native module required)
    try {
      let dataSrc = source.uri;
      if (!dataSrc.startsWith('data:')) {
        const b64 = await FileSystem.readAsStringAsync(source.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const lower = source.uri.toLowerCase();
        const mime = lower.endsWith('.png') ? 'image/png' : 'image/jpeg';
        dataSrc = `data:${mime};base64,${b64}`;
      }
      const html = `<!DOCTYPE html><html><body><script>
        (function(){
          try {
            var img = new Image();
            img.onload = function() {
              var c = document.createElement('canvas');
              c.width = ${OUTPUT_SIZE};
              c.height = ${OUTPUT_SIZE};
              var ctx = c.getContext('2d');
              ctx.fillStyle = '#000000';
              ctx.fillRect(0, 0, ${OUTPUT_SIZE}, ${OUTPUT_SIZE});
              ctx.drawImage(img, ${drawX}, ${drawY}, ${drawW}, ${drawH});
              var out = c.toDataURL('image/jpeg', 0.9);
              window.ReactNativeWebView.postMessage(JSON.stringify({ ok: true, dataUrl: out }));
            };
            img.onerror = function() {
              window.ReactNativeWebView.postMessage(JSON.stringify({ ok: false }));
            };
            img.src = ${JSON.stringify(dataSrc)};
          } catch (e) {
            window.ReactNativeWebView.postMessage(JSON.stringify({ ok: false }));
          }
        })();
      </script></body></html>`;
      setNativeWebHtml(html);
    } catch {
      setExporting(false);
      onConfirm(source.uri);
    }
  };

  const handleNativeWebMessage = async (event: any) => {
    setNativeWebHtml(null);
    try {
      const payload = JSON.parse(event?.nativeEvent?.data || '{}');
      if (payload?.ok && typeof payload.dataUrl === 'string') {
        const base64Part = payload.dataUrl.split(',')[1];
        if (base64Part && FileSystem.cacheDirectory) {
          const outUri = `${FileSystem.cacheDirectory}avatar_crop_${Date.now()}.jpg`;
          await FileSystem.writeAsStringAsync(outUri, base64Part, {
            encoding: FileSystem.EncodingType.Base64,
          });
          setExporting(false);
          onConfirm(outUri);
          return;
        }
      }
    } catch {}
    setExporting(false);
    if (source?.uri) onConfirm(source.uri);
  };

  const zoomPercent = (zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM);

  return (
    <MobileModal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: isDark ? '#161129' : '#FFFFFF',
              borderColor: colors.cardBorder,
            },
          ]}
        >
          {/* Header */}
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>Adjust Profile Photo</Text>
            <TouchableOpacity onPress={onCancel} disabled={exporting} style={styles.iconBtn}>
              <X size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            Drag to position • Pinch or slide to zoom
          </Text>

          {/* Square crop viewport with circular mask overlay */}
          <View style={styles.cropOuterWrap}>
            <View
              style={styles.cropViewport}
              {...(Platform.OS !== 'web' ? panResponder.panHandlers : {})}
              {...(Platform.OS === 'web'
                ? ({
                    onPointerDown: (e: any) => {
                      webPointerOriginRef.current = { x: e.clientX, y: e.clientY };
                      dragStartPanRef.current = { ...panRef.current };
                      e.currentTarget?.setPointerCapture?.(e.pointerId);
                    },
                    onPointerMove: (e: any) => {
                      if (!webPointerOriginRef.current) return;
                      const dx = e.clientX - webPointerOriginRef.current.x;
                      const dy = e.clientY - webPointerOriginRef.current.y;
                      const clamped = clampPan(
                        dragStartPanRef.current.x + dx,
                        dragStartPanRef.current.y + dy,
                        zoomRef.current
                      );
                      setPan(clamped);
                    },
                    onPointerUp: () => {
                      webPointerOriginRef.current = null;
                    },
                    onPointerCancel: () => {
                      webPointerOriginRef.current = null;
                    },
                    onWheel: (e: any) => {
                      e.preventDefault?.();
                      const delta = e.deltaY < 0 ? 0.14 : -0.14;
                      applyZoom(zoomRef.current + delta);
                    },
                  } as any)
                : {})}
            >
              {source?.uri ? (
                <Image
                  source={{ uri: source.uri }}
                  resizeMode="cover"
                  style={{
                    position: 'absolute',
                    left: imgLeft,
                    top: imgTop,
                    width: dispW,
                    height: dispH,
                  }}
                />
              ) : null}

              {/* Circular framing ring with darkened corners */}
              <View style={styles.circleRingOverlay} pointerEvents="none" />
              <View style={styles.circleBorderOverlay} pointerEvents="none" />
              <View style={styles.dragChip} pointerEvents="none">
                <Move size={11} color="#FFFFFF" />
                <Text style={styles.dragChipText}>Drag</Text>
              </View>
            </View>
          </View>

          {/* Zoom Controls (- Slider + Reset) */}
          <View style={styles.zoomSection}>
            <TouchableOpacity
              onPress={() => applyZoom(zoom - 0.25)}
              style={[
                styles.zoomCircleBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9',
                  borderColor: colors.cardBorder,
                },
              ]}
              activeOpacity={0.75}
            >
              <Minus size={16} color={colors.text} />
            </TouchableOpacity>

            <View
              style={styles.sliderTouchArea}
              onLayout={(e) => setSliderWidth(Math.max(80, e.nativeEvent.layout.width))}
              onStartShouldSetResponder={() => true}
              onResponderGrant={(e) => {
                const ratio = clamp(e.nativeEvent.locationX / sliderWidth, 0, 1);
                applyZoom(MIN_ZOOM + ratio * (MAX_ZOOM - MIN_ZOOM));
              }}
              onResponderMove={(e) => {
                const ratio = clamp(e.nativeEvent.locationX / sliderWidth, 0, 1);
                applyZoom(MIN_ZOOM + ratio * (MAX_ZOOM - MIN_ZOOM));
              }}
            >
              <View
                style={[
                  styles.sliderTrack,
                  { backgroundColor: isDark ? 'rgba(255,255,255,0.16)' : '#E2E8F0' },
                ]}
              >
                <LinearGradient
                  colors={[colors.gradientStart, colors.gradientEnd]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[styles.sliderFill, { width: `${Math.round(zoomPercent * 100)}%` as any }]}
                />
              </View>
              <View
                style={[
                  styles.sliderThumb,
                  {
                    left: Math.max(0, Math.min(sliderWidth - 18, zoomPercent * (sliderWidth - 18))),
                    backgroundColor: colors.primary,
                    borderColor: '#FFFFFF',
                  },
                ]}
              />
            </View>

            <TouchableOpacity
              onPress={() => applyZoom(zoom + 0.25)}
              style={[
                styles.zoomCircleBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9',
                  borderColor: colors.cardBorder,
                },
              ]}
              activeOpacity={0.75}
            >
              <Plus size={16} color={colors.text} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              style={[
                styles.resetBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9',
                  borderColor: colors.cardBorder,
                },
              ]}
              activeOpacity={0.75}
            >
              <RotateCcw size={13} color={colors.textSecondary} />
              <Text style={{ color: colors.text, fontSize: 11, fontWeight: '700', marginLeft: 4 }}>
                {zoom.toFixed(1)}x
              </Text>
            </TouchableOpacity>
          </View>

          {/* Action Buttons */}
          <View style={styles.actionsRow}>
            <TouchableOpacity
              onPress={onCancel}
              disabled={exporting}
              style={[
                styles.cancelBtn,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9',
                  borderColor: colors.cardBorder,
                },
              ]}
              activeOpacity={0.8}
            >
              <Text style={{ color: colors.text, fontSize: 13.5, fontWeight: '700' }}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleConfirm}
              disabled={exporting}
              style={styles.confirmWrap}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={[colors.gradientStart, colors.gradientEnd]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.confirmGrad}
              >
                {exporting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Check size={16} color="#FFFFFF" strokeWidth={2.8} style={{ marginRight: 6 }} />
                    <Text style={styles.confirmText}>Apply & Save</Text>
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Hidden WebView canvas cropper for native Android/iOS (no extra native modules) */}
      {Platform.OS !== 'web' && nativeWebHtml ? (
        <View style={{ width: 1, height: 1, opacity: 0, position: 'absolute', left: -9999 }} pointerEvents="none">
          <WebView
            originWhitelist={['*']}
            source={{ html: nativeWebHtml }}
            javaScriptEnabled
            onMessage={handleNativeWebMessage}
          />
        </View>
      ) : null}
    </MobileModal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 4, 14, 0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  iconBtn: {
    padding: 4,
  },
  hint: {
    fontSize: 12,
    marginTop: 4,
    marginBottom: 14,
  },
  cropOuterWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  cropViewport: {
    width: CROP_SIZE,
    height: CROP_SIZE,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#090712',
    position: 'relative',
    ...(Platform.OS === 'web' ? ({ cursor: 'grab', userSelect: 'none', touchAction: 'none' } as any) : {}),
  },
  circleRingOverlay: {
    position: 'absolute',
    top: -120,
    left: -120,
    width: CROP_SIZE + 240,
    height: CROP_SIZE + 240,
    borderRadius: (CROP_SIZE + 240) / 2,
    borderWidth: 122,
    borderColor: 'rgba(8, 6, 16, 0.62)',
  },
  circleBorderOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: CROP_SIZE / 2,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.72)',
  },
  dragChip: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.58)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  dragChipText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  zoomSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 16,
  },
  zoomCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderTouchArea: {
    flex: 1,
    height: 32,
    justifyContent: 'center',
    position: 'relative',
    ...(Platform.OS === 'web' ? { cursor: 'pointer', touchAction: 'none' } : {}),
  },
  sliderTrack: {
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  sliderFill: {
    height: '100%',
    borderRadius: 3,
  },
  sliderThumb: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
    elevation: 3,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmWrap: {
    flex: 1.4,
    borderRadius: 22,
    overflow: 'hidden',
  },
  confirmGrad: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
});
