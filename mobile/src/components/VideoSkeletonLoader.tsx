import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

interface VideoSkeletonLoaderProps {
  variant?: 'reel' | 'card';
}

/**
 * Shimmering skeleton loader for Home Reels and Video Reply Deck cards
 * while the first video frame is buffering. Uses pointerEvents="none"
 * so it never blocks taps or swipes.
 */
export const VideoSkeletonLoader: React.FC<VideoSkeletonLoaderProps> = ({
  variant = 'reel',
}) => {
  const shimmerAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const shimmerLoop = Animated.loop(
      Animated.timing(shimmerAnim, {
        toValue: 1,
        duration: 1200,
        useNativeDriver: true,
      })
    );
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 0.85,
          duration: 650,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0.45,
          duration: 650,
          useNativeDriver: true,
        }),
      ])
    );
    shimmerLoop.start();
    pulseLoop.start();
    return () => {
      shimmerLoop.stop();
      pulseLoop.stop();
    };
  }, [shimmerAnim, pulseAnim]);

  const translateX = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-220, 220],
  });

  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFillObject,
        styles.root,
        variant === 'card' && styles.cardRoot,
      ]}
    >
      {/* Animated diagonal shimmer sweep */}
      <Animated.View
        style={[
          styles.shimmerSweep,
          { transform: [{ translateX }] },
        ]}
      >
        <LinearGradient
          colors={[
            'rgba(255, 255, 255, 0)',
            'rgba(236, 72, 153, 0.08)',
            'rgba(139, 92, 246, 0.14)',
            'rgba(56, 189, 248, 0.08)',
            'rgba(255, 255, 255, 0)',
          ]}
          start={{ x: 0, y: 0.2 }}
          end={{ x: 1, y: 0.8 }}
          style={StyleSheet.absoluteFillObject}
        />
      </Animated.View>

      {/* Center subtle pulsing media badge */}
      <Animated.View style={[styles.centerBadge, { opacity: pulseAnim }]}>
        <LinearGradient
          colors={['rgba(236, 72, 153, 0.28)', 'rgba(139, 92, 246, 0.28)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.centerCircle}
        >
          <View style={styles.centerInnerDot} />
        </LinearGradient>
      </Animated.View>

      {/* Bottom skeleton metadata bars (mimics avatar + caption lines) */}
      <Animated.View
        style={[
          styles.bottomPlaceholder,
          variant === 'card' ? styles.bottomCard : styles.bottomReel,
          { opacity: pulseAnim },
        ]}
      >
        <View style={styles.row}>
          <View style={styles.avatarSkeleton} />
          <View style={styles.textCol}>
            <View style={[styles.barSkeleton, { width: 110, height: 11 }]} />
            <View style={[styles.barSkeleton, { width: 170, height: 9, marginTop: 7 }]} />
          </View>
        </View>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    backgroundColor: '#120E1E',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 5,
  },
  cardRoot: {
    borderRadius: 24,
  },
  shimmerSweep: {
    ...StyleSheet.absoluteFillObject,
    width: '140%',
  },
  centerBadge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerInnerDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  bottomPlaceholder: {
    position: 'absolute',
    left: 16,
    right: 76,
  },
  bottomReel: {
    bottom: 92,
  },
  bottomCard: {
    bottom: 20,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarSkeleton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.11)',
    marginRight: 10,
  },
  textCol: {
    flex: 1,
  },
  barSkeleton: {
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.11)',
  },
});
