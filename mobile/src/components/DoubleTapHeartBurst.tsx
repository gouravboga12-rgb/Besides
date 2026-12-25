import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from 'react-native-svg';

export interface DoubleTapHeartBurstItem {
  id: string;
  videoId: string;
  x: number;
  y: number;
}

interface DoubleTapHeartBurstProps {
  x: number;
  y: number;
  onComplete: () => void;
}

const HEART_PATH =
  'M50 86 C48 84.5 12 58.5 12 33.5 C12 20 22.5 10 35.5 10 C43.2 10 47.9 14.2 50 18.6 C52.1 14.2 56.8 10 64.5 10 C77.5 10 88 20 88 33.5 C88 58.5 52 84.5 50 86 Z';

const MINI_HEARTS = [
  { key: 'tl', dx: -44, dy: -66, size: 22, rot: '-16deg', c1: '#38BDF8', c2: '#0EA5E9' },
  { key: 'tr', dx: 48, dy: -56, size: 24, rot: '14deg', c1: '#F472B6', c2: '#EC4899' },
  { key: 'bl', dx: -52, dy: 40, size: 24, rot: '-18deg', c1: '#F472B6', c2: '#DB2777' },
  { key: 'br', dx: 48, dy: 46, size: 18, rot: '18deg', c1: '#F8FAFC', c2: '#BAE6FD' },
];

const SPARKLES = [
  { key: 's1', dx: -26, dy: -46, r: 4, color: '#38BDF8' },
  { key: 's2', dx: 26, dy: -62, r: 2.5, color: '#F472B6' },
  { key: 's3', dx: -58, dy: 2, r: 3, color: '#38BDF8' },
  { key: 's4', dx: 62, dy: 4, r: 3, color: '#EC4899' },
  { key: 's5', dx: -28, dy: 64, r: 2.5, color: '#F472B6' },
  { key: 's6', dx: 24, dy: 62, r: 2.5, color: '#BAE6FD' },
];

export const DoubleTapHeartBurst: React.FC<DoubleTapHeartBurstProps> = ({
  x,
  y,
  onComplete,
}) => {
  const mainScale = useRef(new Animated.Value(0.2)).current;
  const mainOpacity = useRef(new Animated.Value(0)).current;
  const mainRotate = useRef(new Animated.Value(-8)).current;
  const burstProgress = useRef(new Animated.Value(0)).current;
  const burstOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const tiltTarget = (Math.random() - 0.5) * 14;
    mainRotate.setValue(tiltTarget);

    Animated.sequence([
      Animated.parallel([
        Animated.spring(mainScale, {
          toValue: 1.12,
          friction: 5,
          tension: 160,
          useNativeDriver: true,
        }),
        Animated.timing(mainOpacity, {
          toValue: 1,
          duration: 110,
          useNativeDriver: true,
        }),
        Animated.timing(burstProgress, {
          toValue: 1,
          duration: 720,
          useNativeDriver: true,
        }),
      ]),
      Animated.parallel([
        Animated.timing(mainScale, {
          toValue: 1.24,
          duration: 280,
          useNativeDriver: true,
        }),
        Animated.timing(mainOpacity, {
          toValue: 0,
          duration: 280,
          useNativeDriver: true,
        }),
        Animated.timing(burstOpacity, {
          toValue: 0,
          duration: 240,
          useNativeDriver: true,
        }),
      ]),
    ]).start(() => {
      onComplete();
    });
  }, []);

  const containerSize = 200;
  const half = containerSize / 2;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.container,
        {
          left: x - half,
          top: y - half,
          width: containerSize,
          height: containerSize,
        },
      ]}
    >
      {/* Floating mini hearts */}
      {MINI_HEARTS.map((mh) => {
        const tx = burstProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [mh.dx * 0.35, mh.dx * 1.15],
        });
        const ty = burstProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [mh.dy * 0.35, mh.dy * 1.15 - 16],
        });
        const sc = burstProgress.interpolate({
          inputRange: [0, 0.25, 0.85, 1],
          outputRange: [0.3, 1.08, 1, 0.7],
        });
        return (
          <Animated.View
            key={mh.key}
            style={[
              styles.miniWrap,
              {
                opacity: burstOpacity,
                transform: [
                  { translateX: tx },
                  { translateY: ty },
                  { scale: sc },
                  { rotate: mh.rot },
                ],
              },
            ]}
          >
            <Svg width={mh.size} height={mh.size} viewBox="0 0 100 100">
              <Defs>
                <LinearGradient id={`mh-${mh.key}`} x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0%" stopColor={mh.c1} />
                  <Stop offset="100%" stopColor={mh.c2} />
                </LinearGradient>
              </Defs>
              <Path d={HEART_PATH} fill={`url(#mh-${mh.key})`} />
            </Svg>
          </Animated.View>
        );
      })}

      {/* Sparkle dots */}
      {SPARKLES.map((sp) => {
        const tx = burstProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [sp.dx * 0.4, sp.dx * 1.25],
        });
        const ty = burstProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [sp.dy * 0.4, sp.dy * 1.25 - 10],
        });
        return (
          <Animated.View
            key={sp.key}
            style={[
              styles.sparkleDot,
              {
                width: sp.r * 2,
                height: sp.r * 2,
                borderRadius: sp.r,
                backgroundColor: sp.color,
                opacity: burstOpacity,
                transform: [{ translateX: tx }, { translateY: ty }],
              },
            ]}
          />
        );
      })}

      {/* Main Cyan-to-Pink Glowing Heart + Radial Burst Lines */}
      <Animated.View
        style={{
          opacity: mainOpacity,
          transform: [
            { scale: mainScale },
            {
              rotate: mainRotate.interpolate({
                inputRange: [-15, 15],
                outputRange: ['-15deg', '15deg'],
              }),
            },
          ],
        }}
      >
        <Svg width={132} height={132} viewBox="0 0 120 120">
          <Defs>
            <RadialGradient id="heartGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor="#EC4899" stopOpacity="0.45" />
              <Stop offset="55%" stopColor="#38BDF8" stopOpacity="0.22" />
              <Stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
            </RadialGradient>
            <LinearGradient id="mainHeartGrad" x1="0.1" y1="0.15" x2="0.9" y2="0.85">
              <Stop offset="0%" stopColor="#5CE1E6" />
              <Stop offset="45%" stopColor="#7C83FD" />
              <Stop offset="100%" stopColor="#EC4899" />
            </LinearGradient>
          </Defs>

          {/* Soft glow aura */}
          <Circle cx="60" cy="60" r="56" fill="url(#heartGlow)" />

          {/* Radial burst lines */}
          <Line x1="18" y1="22" x2="26" y2="30" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" />
          <Line x1="13" y1="31" x2="22" y2="35" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
          <Line x1="102" y1="24" x2="94" y2="32" stroke="#F472B6" strokeWidth="2.4" strokeLinecap="round" />
          <Line x1="106" y1="33" x2="97" y2="37" stroke="#F472B6" strokeWidth="2" strokeLinecap="round" />

          {/* Main heart translated to center of 120x120 */}
          <Path
            d={HEART_PATH}
            transform="translate(10, 12)"
            fill="url(#mainHeartGrad)"
          />
          {/* Subtle top-left specular highlight */}
          <Path
            d="M32 30 C27 32 25 38 26 42"
            stroke="#FFFFFF"
            strokeOpacity="0.55"
            strokeWidth="3.2"
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 60,
  },
  miniWrap: {
    position: 'absolute',
  },
  sparkleDot: {
    position: 'absolute',
  },
});
