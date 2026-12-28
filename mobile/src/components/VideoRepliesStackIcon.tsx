import React from 'react';
import Svg, { Path, Rect } from 'react-native-svg';

interface VideoRepliesStackIconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

export const VideoRepliesStackIcon: React.FC<VideoRepliesStackIconProps> = ({
  size = 20,
  color = '#FFFFFF',
  strokeWidth = 2,
}) => {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {/* Back card peeking top-left */}
      <Path
        d="M17.5 7.5V6.2C17.5 5.0 16.5 4 15.3 4H5.2C4.0 4 3 5.0 3 6.2V14.3C3 15.5 4.0 16.5 5.2 16.5H6.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Front card */}
      <Rect
        x={6.5}
        y={7.5}
        width={14.5}
        height={12.5}
        rx={2.5}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      {/* Play triangle inside front card */}
      <Path
        d="M12.2 11.3L16.4 13.75L12.2 16.2V11.3Z"
        fill={color}
        stroke={color}
        strokeWidth={0.8}
        strokeLinejoin="round"
      />
    </Svg>
  );
};
