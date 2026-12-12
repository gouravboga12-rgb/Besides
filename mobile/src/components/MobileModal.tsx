import React from 'react';
import {
  Modal,
  ModalProps,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';

export interface MobileModalProps extends ModalProps {
  children: React.ReactNode;
}

/**
 * Constrain React Native <Modal> portals to the MobileFrame inner viewport
 * on desktop web (> 500px), while staying native full-screen on mobile.
 */
export const MobileModal: React.FC<MobileModalProps> = ({
  children,
  onRequestClose,
  ...rest
}) => {
  const { width, height } = useWindowDimensions();
  const isDesktopWeb =
    Platform.OS === 'web' &&
    (width > 500 || (typeof window !== 'undefined' && window.innerWidth > 500));

  if (!isDesktopWeb) {
    return (
      <Modal onRequestClose={onRequestClose} {...rest}>
        {children}
      </Modal>
    );
  }

  const frameHeight = Math.min(840, (height || 800) - 40);
  const innerHeight = Math.max(460, frameHeight - 74);

  return (
    <Modal onRequestClose={onRequestClose} {...rest}>
      <View style={styles.desktopOverlay}>
        <Pressable style={StyleSheet.absoluteFillObject} onPress={onRequestClose} />
        <View style={[styles.phoneViewport, { height: innerHeight }]}>{children}</View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  desktopOverlay: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(6, 4, 11, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  phoneViewport: {
    width: 384,
    maxWidth: '94%',
    marginTop: 22,
    borderRadius: 28,
    overflow: 'hidden',
    position: 'relative',
  },
});
