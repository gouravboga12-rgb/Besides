import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, Send } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';

interface UploadProgressButtonProps {
  onPress: () => void;
  disabled?: boolean;
  isUploading: boolean;
  isDone?: boolean;
  progress: number;
  idleLabel?: string;
  uploadingLabel?: string;
  doneLabel?: string;
  gradientColors?: [string, string];
  style?: any;
}

export const UploadProgressButton: React.FC<UploadProgressButtonProps> = ({
  onPress,
  disabled = false,
  isUploading,
  isDone = false,
  progress,
  idleLabel = 'Publish Reel',
  uploadingLabel = 'Uploading Post',
  doneLabel = 'Posted!',
  gradientColors = ['#EC4899', '#8B5CF6'],
  style,
}) => {
  const { colors, isDark } = useTheme();
  const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));
  const progressAnim = useRef(new Animated.Value(clampedProgress)).current;
  const dot1 = useRef(new Animated.Value(0.35)).current;
  const dot2 = useRef(new Animated.Value(0.35)).current;
  const dot3 = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: clampedProgress,
      duration: 240,
      useNativeDriver: false,
    }).start();
  }, [clampedProgress, progressAnim]);

  useEffect(() => {
    if (!isUploading) return;
    const pulse = (val: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(val, { toValue: 1, duration: 280, useNativeDriver: true }),
          Animated.timing(val, { toValue: 0.35, duration: 280, useNativeDriver: true }),
          Animated.delay(Math.max(0, 420 - delay)),
        ])
      );
    const a1 = pulse(dot1, 0);
    const a2 = pulse(dot2, 140);
    const a3 = pulse(dot3, 280);
    a1.start();
    a2.start();
    a3.start();
    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [isUploading, dot1, dot2, dot3]);

  const barWidth = progressAnim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  if (isUploading) {
    return (
      <View
        style={[
          styles.uploadingBox,
          !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
          style,
        ]}
      >
        <View style={styles.uploadingContent}>
          <View style={styles.dotsRow}>
            <Animated.View style={[styles.dot, { backgroundColor: '#EC4899', opacity: dot1 }]} />
            <Animated.View style={[styles.dot, { backgroundColor: '#C084FC', opacity: dot2 }]} />
            <Animated.View style={[styles.dot, { backgroundColor: '#8B5CF6', opacity: dot3 }]} />
          </View>
          <Text style={[styles.uploadingText, { color: colors.text }]}>
            {uploadingLabel} {clampedProgress}%
          </Text>
        </View>
        <View
          style={[
            styles.progressTrack,
            !isDark && { backgroundColor: colors.surfaceLight },
          ]}
        >
          <Animated.View style={[styles.progressFillWrap, { width: barWidth }]}>
            <LinearGradient
              colors={['#EC4899', '#8B5CF6']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
        </View>
      </View>
    );
  }

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || isDone}
      activeOpacity={0.85}
      style={[styles.btnWrap, style]}
    >
      <LinearGradient
        colors={isDone ? ['#10B981', '#059669'] : gradientColors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.gradBtn}
      >
        {isDone ? (
          <>
            <Check size={16} color="#FFFFFF" style={{ marginRight: 8 }} />
            <Text style={styles.btnText}>{doneLabel}</Text>
          </>
        ) : (
          <>
            <Send size={16} color="#FFFFFF" style={{ marginRight: 8 }} />
            <Text style={styles.btnText}>{idleLabel}</Text>
          </>
        )}
      </LinearGradient>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  btnWrap: {
    flex: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  gradBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  btnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  uploadingBox: {
    flex: 1,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#161124',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    justifyContent: 'center',
    minHeight: 48,
  },
  uploadingContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginRight: 10,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  uploadingText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
  },
  progressFillWrap: {
    height: '100%',
    borderRadius: 2,
    overflow: 'hidden',
  },
});
