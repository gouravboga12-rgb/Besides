import React, { useState } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  Linking,
  Platform,
} from 'react-native';
import { MobileModal } from './MobileModal';
import { Video, ResizeMode, Audio } from 'expo-av';
import {
  Play,
  Pause,
  FileText,
  Download,
  Volume2,
  Clapperboard,
  Trash2,
  X,
} from 'lucide-react-native';
import { chatApi } from '../services/chatApi';

interface ChatMediaAttachmentProps {
  message: any;
  isSelf: boolean;
  onOpenReel?: (videoId: string) => void;
  canDelete?: boolean;
  onDelete?: () => void;
}

export const ChatMediaAttachment: React.FC<ChatMediaAttachmentProps> = ({
  message,
  isSelf,
  onOpenReel,
  canDelete = false,
  onDelete,
}) => {
  const [signedUrl, setSignedUrl] = useState<string | null>(message.mediaUrl || null);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [soundObj, setSoundObj] = useState<Audio.Sound | null>(null);

  const ensureFreshUrl = async (): Promise<string | null> => {
    if (message.mediaId) {
      try {
        const fresh = await chatApi.refreshMediaUrl(message.mediaId);
        if (fresh) {
          setSignedUrl(fresh);
          return fresh;
        }
      } catch {}
    }
    return signedUrl;
  };

  // 1. Original Shared Reel Card (zero video duplication)
  if (message.videoReferenceId && message.sharedVideo) {
    const reel = message.sharedVideo;
    const thumb =
      reel.thumbnailUrl ||
      (reel.mediaType === 'image' ? reel.videoUrl : null) ||
      'https://images.unsplash.com/photo-1611162617474-5b21e879e113?w=400';

    return (
      <TouchableOpacity
        style={styles.reelCard}
        onPress={() => onOpenReel?.(reel.id)}
        activeOpacity={0.85}
      >
        <Image source={{ uri: thumb }} style={styles.reelThumb} resizeMode="cover" />
        <View style={styles.reelOverlay}>
          <View style={styles.reelPlayBadge}>
            <Clapperboard size={13} color="#FFFFFF" />
            <Text style={styles.reelBadgeText}>Reel</Text>
          </View>
          <View style={styles.reelMeta}>
            <Text style={styles.reelCreator} numberOfLines={1}>
              @{reel.user?.username || 'creator'}
            </Text>
            {reel.caption ? (
              <Text style={styles.reelCaption} numberOfLines={2}>
                {reel.caption}
              </Text>
            ) : null}
          </View>
        </View>
      </TouchableOpacity>
    );
  }

  if (!signedUrl) return null;

  const mediaType = message.mediaType || message.messageType;

  // 2. Image Attachment
  if (mediaType === 'image') {
    return (
      <>
        <TouchableOpacity onPress={() => setZoomOpen(true)} activeOpacity={0.9}>
          <Image
            source={{ uri: signedUrl }}
            style={styles.mediaImage}
            resizeMode="cover"
            onError={() => {
              void ensureFreshUrl();
            }}
          />
        </TouchableOpacity>

        <MobileModal visible={zoomOpen} transparent animationType="fade" onRequestClose={() => setZoomOpen(false)}>
          <View style={styles.zoomBackdrop}>
            <View style={{ position: 'absolute', top: 24, right: 18, zIndex: 10, flexDirection: 'row', gap: 12 }}>
              {canDelete && onDelete ? (
                <TouchableOpacity
                  style={{ padding: 8, backgroundColor: 'rgba(239,68,68,0.22)', borderRadius: 20 }}
                  onPress={() => {
                    setZoomOpen(false);
                    onDelete();
                  }}
                >
                  <Trash2 size={20} color="#FCA5A5" />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={{ padding: 8 }} onPress={() => setZoomOpen(false)}>
                <X size={24} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <Image source={{ uri: signedUrl }} style={styles.zoomImage} resizeMode="contain" />
          </View>
        </MobileModal>
      </>
    );
  }

  // 3. Video Attachment
  if (mediaType === 'video') {
    return (
      <View style={styles.videoWrap}>
        <Video
          source={{ uri: signedUrl }}
          style={styles.mediaVideo}
          resizeMode={ResizeMode.COVER}
          useNativeControls
          isLooping={false}
          onError={() => {
            void ensureFreshUrl();
          }}
        />
      </View>
    );
  }

  // 4. Voice / Audio Attachment
  if (mediaType === 'voice' || mediaType === 'audio') {
    const toggleAudio = async () => {
      try {
        if (audioPlaying && soundObj) {
          await soundObj.pauseAsync();
          setAudioPlaying(false);
          return;
        }
        const url = (await ensureFreshUrl()) || signedUrl;
        if (!url) return;
        if (soundObj) {
          await soundObj.playAsync();
          setAudioPlaying(true);
          return;
        }
        const { sound } = await Audio.Sound.createAsync({ uri: url }, { shouldPlay: true });
        setSoundObj(sound);
        setAudioPlaying(true);
        sound.setOnPlaybackStatusUpdate((status: any) => {
          if (status?.didJustFinish) {
            setAudioPlaying(false);
          }
        });
      } catch {}
    };

    return (
      <TouchableOpacity
        style={[
          styles.audioCard,
          { backgroundColor: isSelf ? 'rgba(255,255,255,0.16)' : 'rgba(224,40,125,0.12)' },
        ]}
        onPress={toggleAudio}
        activeOpacity={0.8}
      >
        <View style={styles.audioBtn}>
          {audioPlaying ? <Pause size={15} color="#FFFFFF" /> : <Play size={15} color="#FFFFFF" />}
        </View>
        <Volume2 size={15} color={isSelf ? '#FFFFFF' : '#E0287D'} style={{ marginRight: 6 }} />
        <Text style={[styles.audioLabel, { color: isSelf ? '#FFFFFF' : '#E2E8F0' }]} numberOfLines={1}>
          {mediaType === 'voice' ? 'Voice message' : message.mediaFileName || 'Audio clip'}
        </Text>
      </TouchableOpacity>
    );
  }

  // 5. Document / File Attachment
  const openDoc = async () => {
    const url = (await ensureFreshUrl()) || signedUrl;
    if (!url) return;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      await Linking.openURL(url);
    }
  };

  const sizeKb = message.mediaSize ? `${Math.max(1, Math.round(message.mediaSize / 1024))} KB` : 'File';

  return (
    <TouchableOpacity
      style={[
        styles.docCard,
        { backgroundColor: isSelf ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.08)' },
      ]}
      onPress={openDoc}
      activeOpacity={0.8}
    >
      <FileText size={20} color={isSelf ? '#FFFFFF' : '#00F2FE'} style={{ marginRight: 8 }} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.docName, { color: isSelf ? '#FFFFFF' : '#F8FAFC' }]} numberOfLines={1}>
          {message.mediaFileName || 'Attachment'}
        </Text>
        <Text style={[styles.docSize, { color: isSelf ? '#F1F5F9' : '#94A3B8' }]}>{sizeKb}</Text>
      </View>
      <Download size={16} color={isSelf ? '#FFFFFF' : '#00F2FE'} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  mediaImage: {
    width: 210,
    height: 165,
    borderRadius: 12,
    marginTop: 4,
  },
  zoomBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.94)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomClose: {
    position: 'absolute',
    top: 28,
    right: 22,
    zIndex: 10,
    padding: 8,
  },
  zoomImage: {
    width: '92%',
    height: '82%',
  },
  videoWrap: {
    width: 220,
    height: 170,
    borderRadius: 12,
    overflow: 'hidden',
    marginTop: 4,
    backgroundColor: '#000',
  },
  mediaVideo: {
    width: '100%',
    height: '100%',
  },
  audioCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    minWidth: 175,
    marginTop: 2,
  },
  audioBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E0287D',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  audioLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    flex: 1,
  },
  docCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 12,
    minWidth: 195,
    marginTop: 2,
  },
  docName: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  docSize: {
    fontSize: 10.5,
    marginTop: 1,
  },
  reelCard: {
    width: 195,
    height: 255,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#120D1D',
    marginTop: 2,
    position: 'relative',
  },
  reelThumb: {
    width: '100%',
    height: '100%',
  },
  reelOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
    padding: 10,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  reelPlayBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(224, 40, 125, 0.9)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  reelBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  reelMeta: {
    backgroundColor: 'rgba(11, 8, 20, 0.72)',
    borderRadius: 10,
    padding: 8,
  },
  reelCreator: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  reelCaption: {
    color: '#CBD5E1',
    fontSize: 11,
    marginTop: 2,
  },
});
