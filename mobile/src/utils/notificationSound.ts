import { Platform, Vibration } from 'react-native';
import { Audio } from 'expo-av';

let soundModeConfigured = false;
const NOTIFICATION_SOUND = require('../../assets/notification.wav');

/**
 * Plays a short two-tone in-app notification chime + subtle vibration
 * across Android APK, iOS, and Web without throwing if audio is busy or muted.
 */
export const playInAppNotificationFeedback = async (): Promise<void> => {
  try {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') return;
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.32);
      return;
    }

    // Native Android / iOS vibration feedback
    try {
      Vibration.vibrate(Platform.OS === 'android' ? [0, 120, 70, 120] : 180);
    } catch {}

    // Configure audio mode once so chime plays smoothly & ducks Reel audio
    if (!soundModeConfigured) {
      try {
        await Audio.setAudioModeAsync({
          playsInSilentModeIOS: true,
          shouldDuckAndroid: true,
          staysActiveInBackground: false,
        });
        soundModeConfigured = true;
      } catch {}
    }

    const { sound } = await Audio.Sound.createAsync(NOTIFICATION_SOUND, {
      shouldPlay: true,
      volume: 1.0,
    });

    let unloaded = false;
    const cleanup = () => {
      if (unloaded) return;
      unloaded = true;
      void sound.unloadAsync().catch(() => {});
    };

    const fallbackTimer = setTimeout(cleanup, 2500);
    sound.setOnPlaybackStatusUpdate((status) => {
      if (status.isLoaded && status.didJustFinish) {
        clearTimeout(fallbackTimer);
        cleanup();
      }
    });
  } catch {
    // Never interrupt app UX if audio playback fails
  }
};
