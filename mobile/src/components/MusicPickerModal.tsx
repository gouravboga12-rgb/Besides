import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Audio } from 'expo-av';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, Mic, Music, Pause, Play, Search, Sliders, VolumeX, X } from 'lucide-react-native';
import { fetchMusicTracks, resolveMusicStreamUrl } from '../services/api';

export interface MusicTrackItem {
  id: string;
  title: string;
  artist: string;
  audioUrl: string;
  streamPath?: string;
  directStreamUrl?: string;
  duration: number;
  coverUrl?: string | null;
  genre?: string;
}

interface MusicPickerModalProps {
  visible: boolean;
  onClose: () => void;
  selectedTrack: MusicTrackItem | null;
  onSelectTrack: (track: MusicTrackItem | null) => void;
  musicStartOffset: number;
  onChangeStartOffset: (sec: number) => void;
  originalVolume: number;
  onChangeOriginalVolume: (vol: number) => void;
  musicVolume: number;
  onChangeMusicVolume: (vol: number) => void;
  clipDuration?: number;
}

const GENRES = ['Trending', 'Pop', 'Hip-Hop/Rap', 'Electronic', 'R&B/Soul', 'Chill', 'World'];
const WAVE_BAR_COUNT = 44;

const fmtSec = (sec: number) => {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
};

const buildWaveformBars = (seedStr: string) => {
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < WAVE_BAR_COUNT; i++) {
    hash ^= i + 1;
    hash = Math.imul(hash, 16777619);
    const norm = ((hash >>> 0) % 72) + 24; // 24%..96% height
    bars.push(norm);
  }
  return bars;
};

const getRelativeX = (e: any, viewRef: React.RefObject<any>): number | null => {
  const ne = e?.nativeEvent;
  if (typeof ne?.locationX === 'number' && Number.isFinite(ne.locationX)) {
    return ne.locationX;
  }
  const clientX =
    typeof ne?.clientX === 'number'
      ? ne.clientX
      : typeof e?.clientX === 'number'
      ? e.clientX
      : typeof ne?.touches?.[0]?.clientX === 'number'
      ? ne.touches[0].clientX
      : typeof ne?.changedTouches?.[0]?.clientX === 'number'
      ? ne.changedTouches[0].clientX
      : null;

  if (clientX !== null && viewRef.current && typeof viewRef.current.getBoundingClientRect === 'function') {
    const rect = viewRef.current.getBoundingClientRect();
    if (rect && typeof rect.left === 'number') {
      return clientX - rect.left;
    }
  }
  if (typeof ne?.offsetX === 'number' && Number.isFinite(ne.offsetX)) {
    return ne.offsetX;
  }
  return null;
};

interface InteractiveSliderProps {
  value: number;
  onChange: (val: number) => void;
  color: string;
}

const InteractiveSlider: React.FC<InteractiveSliderProps> = ({ value, onChange, color }) => {
  const [trackWidth, setTrackWidth] = useState(240);
  const trackRef = useRef<any>(null);
  const draggingRef = useRef(false);

  const updateFromEvent = (e: any) => {
    const x = getRelativeX(e, trackRef);
    const width =
      trackRef.current && typeof trackRef.current.getBoundingClientRect === 'function'
        ? trackRef.current.getBoundingClientRect().width || trackWidth
        : trackWidth;
    if (x === null || !Number.isFinite(x) || width <= 0) return;
    const pct = Math.round(Math.min(100, Math.max(0, (x / width) * 100)));
    if (Number.isFinite(pct)) {
      onChange(pct);
    }
  };

  const safeVal = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;

  return (
    <Pressable
      ref={trackRef}
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width || 240)}
      onPress={updateFromEvent}
      onTouchStart={(e) => {
        draggingRef.current = true;
        updateFromEvent(e);
      }}
      onTouchMove={updateFromEvent}
      onTouchEnd={() => {
        draggingRef.current = false;
      }}
      {...(Platform.OS === 'web'
        ? ({
            onPointerDown: (e: any) => {
              draggingRef.current = true;
              e.currentTarget?.setPointerCapture?.(e.pointerId);
              updateFromEvent(e);
            },
            onPointerMove: (e: any) => {
              if (draggingRef.current) updateFromEvent(e);
            },
            onPointerUp: () => {
              draggingRef.current = false;
            },
            onPointerCancel: () => {
              draggingRef.current = false;
            },
          } as any)
        : {})}
      style={[
        styles.sliderHitArea,
        Platform.OS === 'web' ? ({ touchAction: 'none', cursor: 'pointer', userSelect: 'none' } as any) : null,
      ]}
    >
      <View style={styles.sliderTrackBg} pointerEvents="none">
        <View style={[styles.sliderTrackFill, { width: `${safeVal}%`, backgroundColor: color }]} />
        <View
          style={[
            styles.sliderThumb,
            {
              left: `${Math.min(96, Math.max(0, safeVal))}%`,
              borderColor: color,
            },
          ]}
        />
      </View>
    </Pressable>
  );
};

export const MusicPickerModal: React.FC<MusicPickerModalProps> = ({
  visible,
  onClose,
  selectedTrack,
  onSelectTrack,
  musicStartOffset,
  onChangeStartOffset,
  originalVolume,
  onChangeOriginalVolume,
  musicVolume,
  onChangeMusicVolume,
  clipDuration = 15,
}) => {
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('Trending');
  const [tracks, setTracks] = useState<MusicTrackItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [bufferingId, setBufferingId] = useState<string | null>(null);
  const [tab, setTab] = useState<'browse' | 'mix'>('browse');
  const [waveWidth, setWaveWidth] = useState(280);

  const webAudioRef = useRef<HTMLAudioElement | null>(null);
  const nativeSoundRef = useRef<Audio.Sound | null>(null);
  const playReqIdRef = useRef(0);
  const waveRef = useRef<any>(null);
  const waveDraggingRef = useRef(false);

  const waveBars = useMemo(
    () => buildWaveformBars(selectedTrack?.id || 'default'),
    [selectedTrack?.id]
  );

  const stopPreviewSync = () => {
    playReqIdRef.current += 1;
    setPlayingId(null);
    setBufferingId(null);
    if (Platform.OS === 'web') {
      try {
        const old = webAudioRef.current;
        if (old) {
          old.onended = null;
          old.onerror = null;
          old.onplaying = null;
          old.onwaiting = null;
          old.oncanplay = null;
          old.pause();
          old.src = '';
          webAudioRef.current = null;
        }
      } catch {}
    }
  };

  const stopPreview = async () => {
    stopPreviewSync();
    if (Platform.OS !== 'web') {
      try {
        if (nativeSoundRef.current) {
          await nativeSoundRef.current.stopAsync();
          await nativeSoundRef.current.unloadAsync();
          nativeSoundRef.current = null;
        }
      } catch {}
    }
  };

  useEffect(() => {
    if (!visible) {
      void stopPreview();
      return;
    }
    setTab(selectedTrack ? 'mix' : 'browse');
  }, [visible]);

  // Live volume updates while previewing
  useEffect(() => {
    const vol = Math.max(0, Math.min(1, musicVolume / 100));
    if (Platform.OS === 'web' && webAudioRef.current) {
      try {
        webAudioRef.current.volume = vol;
      } catch {}
    } else if (nativeSoundRef.current) {
      nativeSoundRef.current.setVolumeAsync(vol).catch(() => {});
    }
  }, [musicVolume]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      fetchMusicTracks(query.trim() || undefined, genre)
        .then((list) => {
          if (!cancelled) setTracks(Array.isArray(list) ? list : []);
        })
        .catch(() => {
          if (!cancelled) setTracks([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, query.trim() ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [visible, query, genre]);

  useEffect(() => {
    return () => {
      void stopPreview();
    };
  }, []);

  const seekActivePreview = (sec: number) => {
    if (Platform.OS === 'web' && webAudioRef.current) {
      try {
        webAudioRef.current.currentTime = Math.max(0, sec);
      } catch {}
    } else if (nativeSoundRef.current) {
      nativeSoundRef.current.setPositionAsync(Math.max(0, sec * 1000)).catch(() => {});
    }
  };

  const applyStartOffset = (nextSec: number) => {
    if (!Number.isFinite(nextSec)) return;
    const dur = Math.max(15, Number(selectedTrack?.duration || 30));
    const maxOff = Math.max(0, Math.floor(dur - 5));
    const clamped = Math.min(maxOff, Math.max(0, Math.round(nextSec)));
    onChangeStartOffset(clamped);
    if (selectedTrack && playingId === selectedTrack.id) {
      seekActivePreview(clamped);
    }
  };

  const handleWaveformEvent = (e: any) => {
    const x = getRelativeX(e, waveRef);
    const width =
      waveRef.current && typeof waveRef.current.getBoundingClientRect === 'function'
        ? waveRef.current.getBoundingClientRect().width || waveWidth
        : waveWidth;
    if (x === null || !Number.isFinite(x) || width <= 0) return;
    const ratio = Math.min(1, Math.max(0, x / width));
    applyStartOffset(ratio * trackDur);
  };

  const togglePlayPreview = async (track: MusicTrackItem, startSec = 0) => {
    if (playingId === track.id || bufferingId === track.id) {
      await stopPreview();
      return;
    }

    const playUrl = resolveMusicStreamUrl(track);
    if (!playUrl) return;

    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.Audio !== 'undefined') {
      stopPreviewSync();
      const reqId = playReqIdRef.current;
      setPlayingId(track.id);
      setBufferingId(track.id);
      try {
        const audio = new window.Audio(playUrl);
        audio.preload = 'auto';
        audio.volume = Math.max(0.05, Math.min(1, musicVolume / 100));
        if (startSec > 0) {
          audio.addEventListener(
            'loadedmetadata',
            () => {
              if (playReqIdRef.current !== reqId) return;
              try {
                audio.currentTime = startSec;
              } catch {}
            },
            { once: true }
          );
        }
        audio.onplaying = () => {
          if (playReqIdRef.current !== reqId) return;
          setBufferingId(null);
          setPlayingId(track.id);
        };
        audio.onwaiting = () => {
          if (playReqIdRef.current !== reqId) return;
          setBufferingId(track.id);
        };
        audio.onended = () => {
          if (playReqIdRef.current !== reqId) return;
          setBufferingId(null);
          setPlayingId(null);
        };
        audio.onerror = () => {
          if (playReqIdRef.current !== reqId) return;
          setBufferingId(null);
          setPlayingId(null);
        };
        webAudioRef.current = audio;
        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            if (playReqIdRef.current !== reqId) return;
            setBufferingId(null);
            setPlayingId(null);
          });
        }
      } catch {
        if (playReqIdRef.current === reqId) {
          setBufferingId(null);
          setPlayingId(null);
        }
      }
      return;
    }

    await stopPreview();
    const reqId = playReqIdRef.current;
    setPlayingId(track.id);
    setBufferingId(track.id);
    try {
      const { sound } = await Audio.Sound.createAsync(
        { uri: playUrl },
        { shouldPlay: true, positionMillis: Math.max(0, startSec * 1000), volume: musicVolume / 100 }
      );
      if (playReqIdRef.current !== reqId) {
        sound.stopAsync().catch(() => {});
        sound.unloadAsync().catch(() => {});
        return;
      }
      nativeSoundRef.current = sound;
      setBufferingId(null);
      sound.setOnPlaybackStatusUpdate((st: any) => {
        if (playReqIdRef.current !== reqId) return;
        if (st?.didJustFinish) {
          setBufferingId(null);
          setPlayingId(null);
        }
      });
    } catch {
      if (playReqIdRef.current === reqId) {
        setBufferingId(null);
        setPlayingId(null);
      }
    }
  };

  if (!visible) return null;

  const safeStartOffset = Number.isFinite(musicStartOffset) ? Math.max(0, musicStartOffset) : 0;
  const trackDur = Math.max(15, Number(selectedTrack?.duration || 30));
  const clipSec = Math.min(trackDur, Math.max(5, Math.round(clipDuration || 15)));
  const startRatio = Math.min(0.9, safeStartOffset / trackDur);
  const windowRatio = Math.max(0.12, Math.min(1 - startRatio, clipSec / trackDur));

  const sheetContent = (
    <View style={styles.backdrop}>
      <View style={styles.sheet}>
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Music size={18} color="#EC4899" />
            <Text style={styles.title}>Add Sound</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {selectedTrack && (
              <TouchableOpacity
                onPress={() => setTab(tab === 'browse' ? 'mix' : 'browse')}
                style={[styles.modeBtn, tab === 'mix' && styles.modeBtnActive]}
              >
                <Sliders size={13} color="#FFFFFF" />
                <Text style={styles.modeBtnText}>{tab === 'mix' ? 'Tracks' : 'Trim & Mix'}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={18} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Selected Track Banner */}
        {selectedTrack && (
          <View style={styles.selectedBanner}>
            {selectedTrack.coverUrl ? (
              <Image source={{ uri: selectedTrack.coverUrl }} style={styles.bannerThumb} />
            ) : null}
            <View style={{ flex: 1 }}>
              <Text style={styles.selectedTitle} numberOfLines={1}>
                {selectedTrack.title}
              </Text>
              <Text style={styles.selectedSub} numberOfLines={1}>
                {selectedTrack.artist} • {fmtSec(safeStartOffset)} – {fmtSec(Math.min(trackDur, safeStartOffset + clipSec))}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                void stopPreview();
                onSelectTrack(null);
                setTab('browse');
              }}
              style={styles.removeBtn}
            >
              <Text style={styles.removeBtnText}>Remove</Text>
            </TouchableOpacity>
          </View>
        )}

        {tab === 'mix' && selectedTrack ? (
          <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
            {/* Instagram-Style Waveform Song Trimmer */}
            <View style={styles.mixCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <Text style={styles.mixLabel}>Select Song Clip</Text>
                <View style={styles.clipTimeBadge}>
                  <Text style={styles.clipTimeBadgeText}>
                    {fmtSec(safeStartOffset)} – {fmtSec(Math.min(trackDur, safeStartOffset + clipSec))} • {clipSec}s
                  </Text>
                </View>
              </View>

              <Pressable
                ref={waveRef}
                onLayout={(e) => setWaveWidth(e.nativeEvent.layout.width || 280)}
                onPress={handleWaveformEvent}
                onTouchStart={(e) => {
                  waveDraggingRef.current = true;
                  handleWaveformEvent(e);
                }}
                onTouchMove={handleWaveformEvent}
                onTouchEnd={() => {
                  waveDraggingRef.current = false;
                }}
                {...(Platform.OS === 'web'
                  ? ({
                      onPointerDown: (e: any) => {
                        waveDraggingRef.current = true;
                        e.currentTarget?.setPointerCapture?.(e.pointerId);
                        handleWaveformEvent(e);
                      },
                      onPointerMove: (e: any) => {
                        if (waveDraggingRef.current) handleWaveformEvent(e);
                      },
                      onPointerUp: () => {
                        waveDraggingRef.current = false;
                      },
                      onPointerCancel: () => {
                        waveDraggingRef.current = false;
                      },
                    } as any)
                  : {})}
                style={[
                  styles.waveformContainer,
                  Platform.OS === 'web' ? ({ touchAction: 'none', cursor: 'pointer', userSelect: 'none' } as any) : null,
                ]}
              >
                {/* Highlighted active clip window */}
                <View
                  pointerEvents="none"
                  style={[
                    styles.waveActiveWindow,
                    {
                      left: `${startRatio * 100}%`,
                      width: `${windowRatio * 100}%`,
                    },
                  ]}
                />
                {/* Vertical waveform bars */}
                <View style={styles.waveBarsRow} pointerEvents="none">
                  {waveBars.map((h, i) => {
                    const barRatio = i / WAVE_BAR_COUNT;
                    const inWindow = barRatio >= startRatio && barRatio <= startRatio + windowRatio;
                    return (
                      <View
                        key={i}
                        style={[
                          styles.waveBar,
                          {
                            height: `${h}%`,
                            backgroundColor: inWindow ? '#EC4899' : 'rgba(148,163,184,0.38)',
                          },
                        ]}
                      />
                    );
                  })}
                </View>
              </Pressable>

              <Text style={styles.waveHintText}>Tap or drag on the waveform to pick where the song starts</Text>

              <View style={styles.offsetRow}>
                {[-10, -5, 5, 10].map((delta) => (
                  <TouchableOpacity
                    key={delta}
                    onPress={() => applyStartOffset(safeStartOffset + delta)}
                    style={styles.stepPill}
                  >
                    <Text style={styles.stepPillText}>{delta > 0 ? `+${delta}s` : `${delta}s`}</Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity
                  onPress={() => void togglePlayPreview(selectedTrack, safeStartOffset)}
                  style={styles.previewSectionBtn}
                >
                  {bufferingId === selectedTrack.id ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : playingId === selectedTrack.id ? (
                    <Pause size={14} color="#FFFFFF" />
                  ) : (
                    <Play size={14} color="#FFFFFF" />
                  )}
                  <Text style={styles.previewSectionText}>
                    {playingId === selectedTrack.id ? 'Pause' : 'Preview'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Dual Audio Balance Sliders */}
            <View style={styles.mixCard}>
              <Text style={[styles.mixLabel, { marginBottom: 12 }]}>Audio Balance</Text>

              <View style={styles.sliderHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Mic size={15} color="#00F2FE" />
                  <Text style={styles.sliderTitle}>Camera / Voice Audio</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[styles.sliderPct, { color: '#00F2FE' }]}>{originalVolume}%</Text>
                  <TouchableOpacity
                    onPress={() => onChangeOriginalVolume(originalVolume === 0 ? 100 : 0)}
                    style={[styles.muteMiniBtn, originalVolume === 0 && styles.muteMiniBtnActive]}
                  >
                    <VolumeX size={12} color="#FFFFFF" />
                    <Text style={styles.muteMiniText}>{originalVolume === 0 ? 'Muted' : 'Mute'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <InteractiveSlider
                value={originalVolume}
                onChange={onChangeOriginalVolume}
                color="#00F2FE"
              />

              <View style={[styles.sliderHeaderRow, { marginTop: 14 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Music size={15} color="#EC4899" />
                  <Text style={styles.sliderTitle}>Background Music</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[styles.sliderPct, { color: '#EC4899' }]}>{musicVolume}%</Text>
                  <TouchableOpacity
                    onPress={() => onChangeMusicVolume(musicVolume === 0 ? 75 : 0)}
                    style={[styles.muteMiniBtn, musicVolume === 0 && styles.muteMiniBtnActive]}
                  >
                    <VolumeX size={12} color="#FFFFFF" />
                    <Text style={styles.muteMiniText}>{musicVolume === 0 ? 'Muted' : 'Mute'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <InteractiveSlider
                value={musicVolume}
                onChange={onChangeMusicVolume}
                color="#EC4899"
              />
            </View>

            <TouchableOpacity
              onPress={() => {
                void stopPreview();
                onClose();
              }}
              activeOpacity={0.9}
              style={{ marginTop: 4 }}
            >
              <LinearGradient colors={['#EC4899', '#A855F7']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.doneBtn}>
                <Check size={16} color="#FFFFFF" />
                <Text style={styles.doneBtnText}>Apply Sound & Mix</Text>
              </LinearGradient>
            </TouchableOpacity>
          </ScrollView>
        ) : (
          <>
            {/* Search Bar */}
            <View style={styles.searchBox}>
              <Search size={16} color="#94A3B8" />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search songs, artists..."
                placeholderTextColor="#64748B"
                style={styles.searchInput}
              />
              {query.length > 0 && (
                <TouchableOpacity onPress={() => setQuery('')}>
                  <X size={15} color="#94A3B8" />
                </TouchableOpacity>
              )}
            </View>

            {/* Genre Tabs */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.genreScroll} contentContainerStyle={{ gap: 8 }}>
              {GENRES.map((g) => {
                const active = genre === g;
                return (
                  <TouchableOpacity
                    key={g}
                    onPress={() => setGenre(g)}
                    style={[styles.genreChip, active && styles.genreChipActive]}
                  >
                    <Text style={[styles.genreText, active && styles.genreTextActive]}>{g}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Track List */}
            {loading ? (
              <View style={styles.centerState}>
                <ActivityIndicator size="small" color="#EC4899" />
                <Text style={styles.stateText}>Loading music catalog...</Text>
              </View>
            ) : tracks.length === 0 ? (
              <View style={styles.centerState}>
                <Music size={26} color="#64748B" />
                <Text style={styles.stateText}>No tracks found. Try another search.</Text>
              </View>
            ) : (
              <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 16 }}>
                {tracks.map((tr) => {
                  const isPlaying = playingId === tr.id;
                  const isSelected = selectedTrack?.id === tr.id;
                  return (
                    <View key={tr.id} style={[styles.trackRow, isSelected && styles.trackRowSelected]}>
                      <TouchableOpacity
                        onPress={() => void togglePlayPreview(tr, 0)}
                        style={styles.coverWrap}
                        activeOpacity={0.85}
                      >
                        {tr.coverUrl ? (
                          <Image source={{ uri: tr.coverUrl }} style={styles.coverImg} />
                        ) : (
                          <View style={styles.coverFallback}>
                            <Music size={18} color="#EC4899" />
                          </View>
                        )}
                        <View style={styles.playOverlay}>
                          {bufferingId === tr.id ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : isPlaying ? (
                            <Pause size={14} color="#FFFFFF" />
                          ) : (
                            <Play size={14} color="#FFFFFF" />
                          )}
                        </View>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={{ flex: 1, marginHorizontal: 10 }}
                        onPress={() => void togglePlayPreview(tr, 0)}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.trackTitle} numberOfLines={1}>
                          {tr.title}
                        </Text>
                        <Text style={styles.trackMeta} numberOfLines={1}>
                          {tr.artist} • {fmtSec(tr.duration)}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => {
                          void stopPreview();
                          onSelectTrack(tr);
                          onChangeStartOffset(0);
                          setTab('mix');
                        }}
                        activeOpacity={0.85}
                      >
                        <LinearGradient
                          colors={isSelected ? ['#22C55E', '#16A34A'] : ['#EC4899', '#A855F7']}
                          style={styles.useBtn}
                        >
                          <Text style={styles.useBtnText}>{isSelected ? 'Selected' : 'Use'}</Text>
                        </LinearGradient>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </ScrollView>
            )}
          </>
        )}
      </View>
    </View>
  );

  if (Platform.OS === 'web') {
    return <View style={styles.webFrameOverlay}>{sheetContent}</View>;
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      {sheetContent}
    </Modal>
  );
};

const styles = StyleSheet.create({
  webFrameOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 200,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'flex-end',
  },
  sheet: {
    height: '76%',
    backgroundColor: '#0D0B16',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: 'rgba(236,72,153,0.28)',
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  modeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  modeBtnActive: {
    backgroundColor: '#EC4899',
  },
  modeBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(236,72,153,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(236,72,153,0.4)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
    gap: 10,
  },
  bannerThumb: {
    width: 34,
    height: 34,
    borderRadius: 8,
  },
  selectedTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  selectedSub: {
    color: '#CBD5E1',
    fontSize: 11,
    marginTop: 2,
  },
  removeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(239,68,68,0.22)',
  },
  removeBtnText: {
    color: '#FCA5A5',
    fontSize: 11,
    fontWeight: '700',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  searchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    marginLeft: 8,
  },
  genreScroll: {
    maxHeight: 38,
    marginBottom: 10,
  },
  genreChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  genreChipActive: {
    backgroundColor: '#EC4899',
  },
  genreText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '600',
  },
  genreTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  stateText: {
    color: '#94A3B8',
    fontSize: 13,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 12,
    marginBottom: 4,
  },
  trackRowSelected: {
    backgroundColor: 'rgba(236,72,153,0.12)',
  },
  coverWrap: {
    width: 46,
    height: 46,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#1E1B3A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverImg: {
    width: '100%',
    height: '100%',
  },
  coverFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playOverlay: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  trackMeta: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 2,
  },
  useBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  useBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  mixCard: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  mixLabel: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  clipTimeBadge: {
    backgroundColor: 'rgba(236,72,153,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(236,72,153,0.45)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  clipTimeBadgeText: {
    color: '#F9A8D4',
    fontSize: 11,
    fontWeight: '700',
  },
  waveformContainer: {
    height: 54,
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderRadius: 10,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  waveActiveWindow: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(236,72,153,0.18)',
    borderLeftWidth: 2,
    borderRightWidth: 2,
    borderColor: '#EC4899',
  },
  waveBarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 40,
  },
  waveBar: {
    width: 3,
    borderRadius: 2,
  },
  waveHintText: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 6,
    marginBottom: 10,
  },
  offsetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
  },
  stepPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.09)',
  },
  stepPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  previewSectionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#A855F7',
    marginLeft: 'auto',
  },
  previewSectionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  sliderHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  sliderTitle: {
    color: '#E2E8F0',
    fontSize: 12.5,
    fontWeight: '700',
  },
  sliderPct: {
    fontSize: 12,
    fontWeight: '800',
    minWidth: 36,
    textAlign: 'right',
  },
  muteMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  muteMiniBtnActive: {
    backgroundColor: 'rgba(239,68,68,0.45)',
  },
  muteMiniText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  sliderHitArea: {
    height: 28,
    justifyContent: 'center',
  },
  sliderTrackBg: {
    height: 7,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.12)',
    position: 'relative',
    justifyContent: 'center',
  },
  sliderTrackFill: {
    height: 7,
    borderRadius: 4,
  },
  sliderThumb: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    borderWidth: 2.5,
    marginLeft: -9,
  },
  doneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 14,
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
