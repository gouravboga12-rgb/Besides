import React from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

interface GradientPlayIconProps {
  size?: number;
  opacity?: number;
}

export const GradientPlayIcon: React.FC<GradientPlayIconProps> = ({
  size = 72,
  opacity = 0.92,
}) => {
  return (
    <View pointerEvents="none" style={{ opacity }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id="besidesPlayGrad" x1="0.08" y1="0.08" x2="0.88" y2="0.92">
            <Stop offset="0%" stopColor="#FF2E93" />
            <Stop offset="52%" stopColor="#8B5CF6" />
            <Stop offset="100%" stopColor="#3B82F6" />
          </LinearGradient>
        </Defs>
        {/* Rounded glossy play triangle matching reference */}
        <Path
          d="M27 17 C27 11.5 33 8.2 37.8 11 L82.5 41.2 C86.8 44.1 86.8 50.9 82.5 53.8 L37.8 84 C33 86.8 27 83.5 27 78 Z"
          fill="url(#besidesPlayGrad)"
        />
        {/* Subtle top-left glossy edge highlight */}
        <Path
          d="M30 22 C30 16 33.5 13 38 15.5 L66 34.5"
          stroke="#FFFFFF"
          strokeOpacity={0.38}
          strokeWidth={2.2}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
    </View>
  );
};
