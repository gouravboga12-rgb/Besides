import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Home, Compass, Plus, MessageCircle } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';

export type TabName = 'home' | 'explore' | 'create' | 'chat' | 'me';

interface BottomNavBarProps {
  currentTab: TabName;
  onSelectTab: (tab: TabName) => void;
  userAvatarUrl?: string;
  unreadCount?: number;
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  currentTab,
  onSelectTab,
  userAvatarUrl = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
  unreadCount = 2,
}) => {
  const { colors, isDark } = useTheme();
  const inactiveColor = isDark ? '#94A3B8' : '#475569';

  const isDockedHome = currentTab === 'home';
  const isLightHomeNav = !isDark && currentTab === 'home';

  return (
    <View
      style={[
        isDockedHome ? styles.dockedWrapper : styles.floatingWrapper,
        isDockedHome && { backgroundColor: isDark ? '#000000' : isLightHomeNav ? '#FFFFFF' : colors.tabBar },
      ]}
      pointerEvents="box-none"
    >
      <View
        style={[
          isDockedHome ? styles.dockedContainer : styles.container,
          isDockedHome
            ? {
                backgroundColor: isDark ? '#000000' : isLightHomeNav ? '#FFFFFF' : colors.tabBar,
                borderTopColor: isDark ? 'rgba(255, 255, 255, 0.1)' : isLightHomeNav ? '#EBEBEB' : colors.tabBarBorder,
                ...(isLightHomeNav ? { height: 58, paddingBottom: 0 } : {}),
              }
            : {
                backgroundColor: isDark ? 'rgba(20, 16, 32, 0.72)' : 'rgba(255, 255, 255, 0.92)',
                borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : colors.tabBarBorder,
              },
        ]}
      >
        {/* 1. Home Tab */}
        <TouchableOpacity
          style={styles.tabButton}
          onPress={() => onSelectTab('home')}
          activeOpacity={0.8}
        >
          {isLightHomeNav ? (
            <Home size={25} color="#000000" fill="#000000" strokeWidth={2.0} />
          ) : (
            <>
              <Home
                size={22}
                color={currentTab === 'home' ? colors.primary : inactiveColor}
                strokeWidth={currentTab === 'home' ? 2.6 : 2}
              />
              <Text
                style={[
                  styles.tabLabel,
                  { color: currentTab === 'home' ? colors.primary : inactiveColor, fontWeight: currentTab === 'home' ? '800' : '600' },
                ]}
              >
                Home
              </Text>
              {currentTab === 'home' && <View style={[styles.activeUnderline, { backgroundColor: colors.primary }]} />}
            </>
          )}
        </TouchableOpacity>

        {/* 2. Explore Tab (Compass) */}
        <TouchableOpacity
          style={styles.tabButton}
          onPress={() => onSelectTab('explore')}
          activeOpacity={0.8}
        >
          {isLightHomeNav ? (
            <Compass size={25} color="#9CA3AF" strokeWidth={1.9} />
          ) : (
            <>
              <Compass
                size={22}
                color={currentTab === 'explore' ? colors.primary : inactiveColor}
                strokeWidth={currentTab === 'explore' ? 2.6 : 2}
              />
              <Text
                style={[
                  styles.tabLabel,
                  { color: currentTab === 'explore' ? colors.primary : inactiveColor, fontWeight: currentTab === 'explore' ? '800' : '600' },
                ]}
              >
                Explore
              </Text>
              {currentTab === 'explore' && <View style={[styles.activeUnderline, { backgroundColor: colors.primary }]} />}
            </>
          )}
        </TouchableOpacity>

        {/* 3. Center Elevated Create (+) Button */}
        <TouchableOpacity
          style={styles.createButtonWrapper}
          onPress={() => onSelectTab('create')}
          activeOpacity={0.85}
        >
          {isLightHomeNav ? (
            <View style={styles.createLightHomePill}>
              <Plus size={24} color="#737373" strokeWidth={2.2} />
            </View>
          ) : (
            <LinearGradient
              colors={[colors.gradientStart, colors.gradientEnd]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.createGradientPill}
            >
              <Plus size={24} color="#FFFFFF" strokeWidth={3} />
            </LinearGradient>
          )}
        </TouchableOpacity>

        {/* 4. Chats Tab (Message Bubble) */}
        <TouchableOpacity
          style={styles.tabButton}
          onPress={() => onSelectTab('chat')}
          activeOpacity={0.8}
        >
          <View style={styles.iconBadgeWrapper}>
            <MessageCircle
              size={isLightHomeNav ? 25 : 22}
              color={isLightHomeNav ? '#9CA3AF' : currentTab === 'chat' ? colors.primary : inactiveColor}
              strokeWidth={isLightHomeNav ? 1.9 : currentTab === 'chat' ? 2.6 : 2}
            />
            {unreadCount > 0 && (
              <View
                style={[
                  styles.unreadDot,
                  isLightHomeNav && { borderColor: '#FFFFFF' },
                ]}
              />
            )}
          </View>
          {!isLightHomeNav && (
            <>
              <Text
                style={[
                  styles.tabLabel,
                  { color: currentTab === 'chat' ? colors.primary : inactiveColor, fontWeight: currentTab === 'chat' ? '800' : '600' },
                ]}
              >
                Chats
              </Text>
              {currentTab === 'chat' && <View style={[styles.activeUnderline, { backgroundColor: colors.primary }]} />}
            </>
          )}
        </TouchableOpacity>

        {/* 5. Me Tab (Avatar) */}
        <TouchableOpacity
          style={styles.tabButton}
          onPress={() => onSelectTab('me')}
          activeOpacity={0.8}
        >
          <View
            style={[
              styles.avatarRing,
              isLightHomeNav
                ? { width: 25, height: 25, borderRadius: 12.5, borderColor: '#D1D5DB', borderWidth: 1.25 }
                : currentTab === 'me'
                  ? { borderColor: colors.primary, borderWidth: 2 }
                  : { borderColor: '#64748B', borderWidth: 1 },
            ]}
          >
            <Image source={{ uri: userAvatarUrl }} style={styles.avatarImage} />
          </View>
          {!isLightHomeNav && (
            <>
              <Text
                style={[
                  styles.tabLabel,
                  { color: currentTab === 'me' ? colors.primary : inactiveColor, fontWeight: currentTab === 'me' ? '800' : '600' },
                ]}
              >
                Me
              </Text>
              {currentTab === 'me' && <View style={[styles.activeUnderline, { backgroundColor: colors.primary }]} />}
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  floatingWrapper: {
    position: 'absolute',
    bottom: 12,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 999,
  },
  dockedWrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#000000',
    zIndex: 999,
  },
  dockedContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
    height: 60,
    paddingHorizontal: 10,
    paddingBottom: 4,
    backgroundColor: '#000000',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '92%',
    maxWidth: 380,
    height: 56,
    borderRadius: 28,
    paddingHorizontal: 8,
    backgroundColor: 'rgba(20, 16, 32, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 12,
    ...(Platform.OS === 'web' ? ({ backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } as any) : {}),
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  tabLabel: {
    fontSize: 10,
    marginTop: 2,
    letterSpacing: -0.1,
  },
  activeUnderline: {
    width: 14,
    height: 2.5,
    borderRadius: 1.5,
    marginTop: 2,
  },
  createButtonWrapper: {
    marginHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createGradientPill: {
    width: 48,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 6,
  },
  createLightHomePill: {
    width: 50,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#F2F2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBadgeWrapper: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: -2,
    right: -4,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#0B0814',
  },
  avatarRing: {
    width: 23,
    height: 23,
    borderRadius: 11.5,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
});
