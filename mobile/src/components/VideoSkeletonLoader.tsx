import React from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';

interface VideoSkeletonLoaderProps {
  variant?: 'reel' | 'card';
}

/**
 * Subtle translucent blur + compact spinner shown only while a video
 * is buffering, and removed immediately once playback starts.
 */
export const VideoSkeletonLoader: React.FC<VideoSkeletonLoaderProps> = ({
  variant = 'reel',
}) => {
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFillObject,
        styles.root,
        variant === 'card' && styles.cardRoot,
      ]}
    >
      {Platform.OS === 'web' ? (
        <View
          style={[
            StyleSheet.absoluteFillObject,
            {
              backgroundColor: 'rgba(11, 8, 20, 0.28)',
              // @ts-ignore web-only CSS blur
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
            } as any,
          ]}
        />
      ) : (
        <BlurView
          intensity={24}
          tint="dark"
          style={StyleSheet.absoluteFillObject}
        />
      )}

      <View style={styles.spinnerPill}>
        <ActivityIndicator size="small" color="#FFFFFF" />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 5,
  },
  cardRoot: {
    borderRadius: 24,
  },
  spinnerPill: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(15, 11, 26, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
