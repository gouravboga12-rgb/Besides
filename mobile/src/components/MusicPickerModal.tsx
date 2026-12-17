import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Audio } from 'expo-av';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, Music, Pause, Play, Search, Sliders, Volume2, X } from 'lucide-react-native';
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
}

const GENRES = ['Trending', 'Pop', 'Hip-Hop/Rap', 'Electronic', 'R&B/Soul', 'Chill', 'World'];
const VOL_STEPS = [0, 25, 50, 75, 100];

const fmtSec = (sec: number) => {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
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
}) => {
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('Trending');
  const [tracks, setTracks] = useState<MusicTrackItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [bufferingId, setBufferingId] = useState<string | null>(null);
  const [tab, setTab] = useState<'browse' | 'mix'>('browse');

  const webAudioRef = useRef<HTMLAudioElement | null>(null);
  const nativeSoundRef = useRef<Audio.Sound | null>(null);
  const playReqIdRef = useRef(0);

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
    setTab(selectedTrack ? 'browse' : 'browse');
  }, [visible]);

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
        audio.volume = Math.max(0.1, Math.min(1, musicVolume / 100));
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
              <View style={{ flex: 1 }}>
                <Text style={styles.selectedTitle} numberOfLines={1}>
                  Selected: {selectedTrack.title}
                </Text>
                <Text style={styles.selectedSub} numberOfLines={1}>
                  {selectedTrack.artist} • Start {fmtSec(musicStartOffset)} • Music {musicVolume}% / Mic {originalVolume}%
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
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 20 }}>
              {/* Song Start Section Selector */}
              <View style={styles.mixCard}>
                <Text style={styles.mixLabel}>Song Start Position ({fmtSec(musicStartOffset)} / {fmtSec(selectedTrack.duration)})</Text>
                <View style={styles.waveBarTrack}>
                  <View
                    style={[
                      styles.waveBarFill,
                      {
                        left: `${Math.min(85, (musicStartOffset / Math.max(1, selectedTrack.duration)) * 100)}%`,
                      },
                    ]}
                  />
                </View>
                <View style={styles.offsetRow}>
                  {[-10, -5, -1, 1, 5, 10].map((delta) => (
                    <TouchableOpacity
                      key={delta}
                      onPress={() => {
                        const maxOff = Math.max(0, Math.floor((selectedTrack.duration || 30) - 5));
                        const next = Math.min(maxOff, Math.max(0, musicStartOffset + delta));
                        onChangeStartOffset(next);
                      }}
                      style={styles.stepPill}
                    >
                      <Text style={styles.stepPillText}>{delta > 0 ? `+${delta}s` : `${delta}s`}</Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity
                    onPress={() => void togglePlayPreview(selectedTrack, musicStartOffset)}
                    style={styles.previewSectionBtn}
                  >
                    {playingId === selectedTrack.id ? (
                      <Pause size={14} color="#FFFFFF" />
                    ) : (
                      <Play size={14} color="#FFFFFF" />
                    )}
                    <Text style={styles.previewSectionText}>Preview</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Volume Controls */}
              <View style={styles.mixCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <Volume2 size={15} color="#00F2FE" />
                  <Text style={styles.mixLabel}>Original Audio (Mic): {originalVolume}%</Text>
                </View>
                <View style={styles.volRow}>
                  {VOL_STEPS.map((v) => (
                    <TouchableOpacity
                      key={`orig-${v}`}
                      onPress={() => onChangeOriginalVolume(v)}
                      style={[styles.volPill, originalVolume === v && styles.volPillActive]}
                    >
                      <Text style={[styles.volPillText, originalVolume === v && styles.volPillTextActive]}>{v}%</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, marginBottom: 8 }}>
                  <Music size={15} color="#EC4899" />
                  <Text style={styles.mixLabel}>Background Music: {musicVolume}%</Text>
                </View>
                <View style={styles.volRow}>
                  {VOL_STEPS.map((v) => (
                    <TouchableOpacity
                      key={`mus-${v}`}
                      onPress={() => onChangeMusicVolume(v)}
                      style={[styles.volPill, musicVolume === v && styles.volPillActive]}
                    >
                      <Text style={[styles.volPillText, musicVolume === v && styles.volPillTextActive]}>{v}%</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <TouchableOpacity
                onPress={() => {
                  void stopPreview();
                  onClose();
                }}
                activeOpacity={0.9}
                style={{ marginTop: 8 }}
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
    height: '72%',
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
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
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
    fontSize: 13,
    fontWeight: '700',
  },
  waveBarTrack: {
    height: 10,
    borderRadius: 5,
    backgroundColor: 'rgba(255,255,255,0.1)',
    marginVertical: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  waveBarFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: '22%',
    borderRadius: 5,
    backgroundColor: '#EC4899',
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
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#A855F7',
    marginLeft: 'auto',
  },
  previewSectionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  volRow: {
    flexDirection: 'row',
    gap: 8,
  },
  volPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
  },
  volPillActive: {
    backgroundColor: '#EC4899',
  },
  volPillText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
  },
  volPillTextActive: {
    color: '#FFFFFF',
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
