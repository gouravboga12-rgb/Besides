import React, { useState, useEffect, useRef } from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from './src/theme/ThemeContext';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { MobileFrame } from './src/components/MobileFrame';
import { BottomNavBar, TabName } from './src/components/BottomNavBar';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { LocationPickerModal } from './src/components/LocationPickerModal';
import { AdminApp } from './src/admin/AdminApp';
import { chatApi } from './src/services/chatApi';
import api from './src/services/api';
import { reverseGeocodeCoords } from './src/utils/location';

// Screens
import { SplashScreen } from './src/screens/SplashScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { RegisterScreen } from './src/screens/RegisterScreen';
import { ForgotPasswordScreen } from './src/screens/ForgotPasswordScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { FeedHomeScreen } from './src/screens/FeedHomeScreen';
import { ReelsScreen } from './src/screens/ReelsScreen';
import { ChatScreen } from './src/screens/ChatScreen';
import { ChatDetailScreen } from './src/screens/ChatDetailScreen';
import { ExploreScreen } from './src/screens/ExploreScreen';
import { MapsScreen } from './src/screens/MapsScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { CreateVideoScreen } from './src/screens/CreateVideoScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { SearchExploreScreen } from './src/screens/SearchExploreScreen';

type AppScreen =
  | 'splash'
  | 'login'
  | 'register'
  | 'forgot_password'
  | 'main'
  | 'chat_detail'
  | 'settings'
  | 'view_profile'
  | 'create_video'
  | 'maps'
  | 'notifications'
  | 'search';

const MainNavigator: React.FC = () => {
  const { user, logout, isGoogleSession, pendingGoogleProfile, updateUser } = useAuth();
  // Starts on 'splash' screen so user sees the glowing Beside logo first like Instagram!
  const [currentScreen, setCurrentScreen] = useState<AppScreen>('splash');
  const [activeTab, setActiveTab] = useState<TabName>('home');
  const [selectedConversation, setSelectedConversation] = useState<any | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [focusedReelId, setFocusedReelId] = useState<string | null>(null);
  const [focusedReplyId, setFocusedReplyId] = useState<string | null>(null);
  const [createInitialMusic, setCreateInitialMusic] = useState<any | null>(null);
  const [profileRefreshKey, setProfileRefreshKey] = useState(0);
  const [followRefreshKey, setFollowRefreshKey] = useState(0);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const hasAutoCheckedLocRef = useRef(false);
  const [lastMessageEvent, setLastMessageEvent] = useState<{
    conversationId: string;
    text: string;
    timestamp: number;
  } | null>(null);

  const handleOpenDirectChat = async (targetUserId: string) => {
    try {
      const conv = await chatApi.openDirect(targetUserId);
      if (conv) {
        setSelectedConversation(conv);
        setCurrentScreen('chat_detail');
        return;
      }
    } catch {}
    setActiveTab('chat');
    setCurrentScreen('main');
  };

  const wasAuthenticatedRef = useRef(false);

  // If user is authenticated (including Google OAuth redirect), enter main feed automatically
  useEffect(() => {
    if (user || isGoogleSession) {
      wasAuthenticatedRef.current = true;
      if (
        currentScreen === 'splash' ||
        currentScreen === 'login' ||
        currentScreen === 'register' ||
        currentScreen === 'forgot_password'
      ) {
        setCurrentScreen('main');
      }
    } else if (
      wasAuthenticatedRef.current &&
      currentScreen !== 'splash' &&
      currentScreen !== 'login' &&
      currentScreen !== 'register' &&
      currentScreen !== 'forgot_password'
    ) {
      wasAuthenticatedRef.current = false;
      setCurrentScreen('login');
    }
  }, [user, isGoogleSession, currentScreen]);

  // On entering main app with no saved location, auto-detect browser GPS or ask once
  useEffect(() => {
    if (currentScreen !== 'main' || !user?.id || hasAutoCheckedLocRef.current) return;
    if (user.userLocation?.latitude && user.userLocation?.longitude) {
      hasAutoCheckedLocRef.current = true;
      return;
    }
    hasAutoCheckedLocRef.current = true;
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const resolved = await reverseGeocodeCoords(pos.coords.latitude, pos.coords.longitude);
          try {
            await Promise.all([
              api.put('/users/profile', { location: resolved }),
              api.post('/maps/visibility', { enabled: true }).catch(() => {}),
            ]);
          } catch {}
          updateUser({ userLocation: resolved });
          setFollowRefreshKey((k) => k + 1);
        },
        () => {
          setShowLocationPicker(true);
        },
        { enableHighAccuracy: false, timeout: 7000, maximumAge: 60000 }
      );
    } else {
      setShowLocationPicker(true);
    }
  }, [currentScreen, user?.id]);

  // If Google OAuth returned a verified profile for a new user, navigate straight to Sign Up
  useEffect(() => {
    if (
      pendingGoogleProfile &&
      !user &&
      (currentScreen === 'splash' || currentScreen === 'login')
    ) {
      setCurrentScreen('register');
    }
  }, [pendingGoogleProfile, user, currentScreen]);

  // 1. Splash Screen (Initial Instagram-like entry)
  if (currentScreen === 'splash') {
    return (
      <MobileFrame>
        <SplashScreen
          onGetStarted={() => setCurrentScreen('register')}
          onLogin={() => setCurrentScreen('login')}
          autoTransition={true}
        />
      </MobileFrame>
    );
  }

  // 2. Login Screen ("Welcome Back" with Sign Up button)
  if (currentScreen === 'login') {
    return (
      <MobileFrame>
        <LoginScreen
          onNavigateRegister={() => setCurrentScreen('register')}
          onNavigateForgotPassword={() => setCurrentScreen('forgot_password')}
          onLoginSuccess={() => setCurrentScreen('main')}
        />
      </MobileFrame>
    );
  }

  // 3. Register Screen ("Create Account" with Log In link)
  if (currentScreen === 'register') {
    return (
      <MobileFrame>
        <RegisterScreen
          onNavigateLogin={() => setCurrentScreen('login')}
          onRegisterSuccess={() => setCurrentScreen('main')}
        />
      </MobileFrame>
    );
  }

  // 4. Forgot Password Screen
  if (currentScreen === 'forgot_password') {
    return (
      <MobileFrame>
        <ForgotPasswordScreen onBackToLogin={() => setCurrentScreen('login')} />
      </MobileFrame>
    );
  }

  // 5. Create Video / Post Screen
  if (currentScreen === 'create_video') {
    return (
      <MobileFrame>
        <CreateVideoScreen
          initialMusicTrack={createInitialMusic}
          onClose={() => {
            setCreateInitialMusic(null);
            setCurrentScreen('main');
          }}
          onPublishSuccess={(newVideoId, isDraft) => {
            setCreateInitialMusic(null);
            setProfileRefreshKey((k) => k + 1);
            setFollowRefreshKey((k) => k + 1);
            if (isDraft) {
              setActiveTab('me');
            } else {
              if (newVideoId) setFocusedReelId(newVideoId);
              setActiveTab('home');
            }
            setCurrentScreen('main');
          }}
        />
      </MobileFrame>
    );
  }

  // 6. 1-on-1 or Group Chat Detail Screen
  if (currentScreen === 'chat_detail' && selectedConversation) {
    return (
      <MobileFrame>
        <ChatDetailScreen
          conversation={selectedConversation}
          onBack={() => setCurrentScreen('main')}
          onMessageSent={(conversationId, text) =>
            setLastMessageEvent({ conversationId, text, timestamp: Date.now() })
          }
          onOpenProfile={(id) => {
            setSelectedProfileId(id);
            setCurrentScreen('view_profile');
          }}
          onOpenReel={(videoId) => {
            setFocusedReelId(videoId);
            setActiveTab('home');
            setCurrentScreen('main');
          }}
        />
      </MobileFrame>
    );
  }

  // 7. Maps Screen (300m Nearby Discovery)
  if (currentScreen === 'maps') {
    return (
      <MobileFrame>
        <MapsScreen
          onBack={() => setCurrentScreen('main')}
          onOpenProfile={(id) => {
            setSelectedProfileId(id);
            setCurrentScreen('view_profile');
          }}
        />
      </MobileFrame>
    );
  }

  // 8. Settings Screen
  if (currentScreen === 'settings') {
    return (
      <MobileFrame>
        <SettingsScreen
          onBack={() => setCurrentScreen('main')}
          onLogout={() => {
            logout();
            setCurrentScreen('login');
          }}
        />
      </MobileFrame>
    );
  }

  // 9. View Other Profile Screen
  if (currentScreen === 'view_profile' && selectedProfileId) {
    return (
      <MobileFrame>
        <ProfileScreen
          userId={selectedProfileId}
          refreshKey={profileRefreshKey}
          onBack={() => {
            setFollowRefreshKey((k) => k + 1);
            setCurrentScreen('main');
          }}
          onOpenSettings={() => setCurrentScreen('settings')}
          onMessageUser={handleOpenDirectChat}
          onOpenProfile={(id) => {
            setSelectedProfileId(id);
            setCurrentScreen('view_profile');
          }}
          onSelectVideo={(item) => {
            setFocusedReelId(item.id);
            setFocusedReplyId(item.replyId || null);
            setActiveTab('home');
            setCurrentScreen('main');
          }}
        />
      </MobileFrame>
    );
  }

  // 10. Notifications Screen ("You're all caught up" in Beside Brand Colors)
  if (currentScreen === 'notifications') {
    return (
      <MobileFrame>
        <View style={styles.appContainer}>
          <View style={styles.contentArea}>
            <NotificationsScreen
              onBack={() => setCurrentScreen('main')}
              onOpenProfile={(id) => {
                setSelectedProfileId(id);
                setCurrentScreen('view_profile');
              }}
              onOpenChat={() => {
                setActiveTab('chat');
                setCurrentScreen('main');
              }}
            />
          </View>
          <BottomNavBar
            currentTab={activeTab}
            onSelectTab={(tab) => {
              if (tab === 'create') {
                setCurrentScreen('create_video');
              } else {
                setActiveTab(tab);
                setCurrentScreen('main');
              }
            }}
            userAvatarUrl={user?.profile?.avatarUrl}
          />
        </View>
      </MobileFrame>
    );
  }

  // 11. Search / Explore Moments Screen ("People, moments, interests")
  if (currentScreen === 'search') {
    return (
      <MobileFrame>
        <View style={styles.appContainer}>
          <View style={styles.contentArea}>
            <SearchExploreScreen
              onBack={() => setCurrentScreen('main')}
              onSelectMoment={(moment) => {
                setFocusedReelId(moment.id);
                setActiveTab('home');
                setCurrentScreen('main');
              }}
              onOpenProfile={(id) => {
                setSelectedProfileId(id);
                setCurrentScreen('view_profile');
              }}
            />
          </View>
          <BottomNavBar
            currentTab={activeTab}
            onSelectTab={(tab) => {
              if (tab === 'create') {
                setCurrentScreen('create_video');
              } else {
                setActiveTab(tab);
                setCurrentScreen('main');
              }
            }}
            userAvatarUrl={user?.profile?.avatarUrl}
          />
        </View>
      </MobileFrame>
    );
  }

  // 12. Main 5-Tab Application Container (Home, Reels, Chat, Explore, Profile)
  return (
    <MobileFrame>
      <View style={styles.appContainer}>
        {/* Tab Screen Content */}
        <View style={styles.contentArea}>
          {/* Tab 1: Immersive Video Feed Home Page */}
          <View style={[styles.tabContentPane, activeTab !== 'home' && styles.hiddenPane]}>
            <HomeScreen
              focusedVideoId={focusedReelId}
              focusedReplyId={focusedReplyId}
              onClearFocus={() => {
                setFocusedReelId(null);
                setFocusedReplyId(null);
              }}
              isVisible={activeTab === 'home' && currentScreen === 'main'}
              refreshKey={followRefreshKey}
              onOpenSearch={() => setCurrentScreen('search')}
              onOpenNotifications={() => setCurrentScreen('notifications')}
              onOpenChat={() => setActiveTab('chat')}
              onOpenProfile={(id) => {
                setSelectedProfileId(id);
                setCurrentScreen('view_profile');
              }}
              onOpenLocationPicker={() => setShowLocationPicker(true)}
              onFollowChanged={() => setFollowRefreshKey((k) => k + 1)}
              onUseSound={(track) => {
                setCreateInitialMusic(track);
                setCurrentScreen('create_video');
              }}
            />
          </View>

          {/* Dedicated Reels Screen (if activated) */}
          {(activeTab as string) === 'reels' && (
            <View style={styles.tabContentPane}>
              <ReelsScreen
                onOpenChat={() => setActiveTab('chat')}
                onOpenProfile={(id) => {
                  setSelectedProfileId(id);
                  setCurrentScreen('view_profile');
                }}
              />
            </View>
          )}

          {/* Tab 3: Instagram Direct Messages / Friend Chat */}
          {activeTab === 'chat' && (
            <View style={styles.tabContentPane}>
              <ChatScreen
                onOpenConversation={(conv) => {
                  setSelectedConversation(conv);
                  setCurrentScreen('chat_detail');
                }}
                onOpenMap={() => {
                  setActiveTab('explore');
                  setCurrentScreen('main');
                }}
                onOpenProfile={(id) => {
                  setSelectedProfileId(id);
                  setCurrentScreen('view_profile');
                }}
                lastMessageEvent={lastMessageEvent}
              />
            </View>
          )}

          {/* Tab 4: Explore / Nearby / Map / People */}
          <View style={[styles.tabContentPane, activeTab !== 'explore' && styles.hiddenPane]}>
            <ExploreScreen
              isVisible={activeTab === 'explore' && currentScreen === 'main'}
              refreshKey={followRefreshKey}
              onOpenProfile={(id) => {
                setSelectedProfileId(id);
                setCurrentScreen('view_profile');
              }}
              onOpenChat={() => setActiveTab('chat')}
              onMessageUser={handleOpenDirectChat}
              onOpenNotifications={() => setCurrentScreen('notifications')}
              onOpenSearch={() => setCurrentScreen('search')}
              onOpenLocationPicker={() => setShowLocationPicker(true)}
              onFollowChanged={() => setFollowRefreshKey((k) => k + 1)}
              onSelectVideo={(item) => {
                setFocusedReelId(item.id);
                setFocusedReplyId(item.replyId || null);
                setActiveTab('home');
                setCurrentScreen('main');
              }}
            />
          </View>

          {/* Tab 5: User Profile */}
          {activeTab === 'me' && (
            <View style={styles.tabContentPane}>
              <ProfileScreen
                userId={user?.id}
                refreshKey={profileRefreshKey}
                onOpenSettings={() => setCurrentScreen('settings')}
                onMessageUser={handleOpenDirectChat}
                onOpenProfile={(id) => {
                  setSelectedProfileId(id);
                  setCurrentScreen('view_profile');
                }}
                onSelectVideo={(item) => {
                  setFocusedReelId(item.id);
                  setFocusedReplyId(item.replyId || null);
                  setActiveTab('home');
                  setCurrentScreen('main');
                }}
              />
            </View>
          )}
        </View>

        {/* Floating Instagram-Style Rounded Pill Navigation Bar */}
        <BottomNavBar
          currentTab={activeTab}
          onSelectTab={(tab) => {
            if (tab === 'create') {
              setCurrentScreen('create_video');
            } else {
              setFollowRefreshKey((k) => k + 1);
              setActiveTab(tab);
            }
          }}
          userAvatarUrl={user?.profile?.avatarUrl}
        />

        <LocationPickerModal
          visible={showLocationPicker}
          onClose={() => setShowLocationPicker(false)}
          onLocationSaved={() => setFollowRefreshKey((k) => k + 1)}
        />
      </View>
    </MobileFrame>
  );
};

const initialMetrics = {
  frame: { x: 0, y: 0, width: 0, height: 0 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const checkIsAdminPath = (): boolean => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    const search = window.location.search.toLowerCase();
    return (
      path === '/admin' ||
      path.startsWith('/admin/') ||
      hash.startsWith('#/admin') ||
      hash === '#admin' ||
      search.includes('admin=1')
    );
  }
  return false;
};

export default function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(checkIsAdminPath);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const handlePopState = () => {
        setIsAdminRoute(checkIsAdminPath());
      };
      window.addEventListener('popstate', handlePopState);
      return () => window.removeEventListener('popstate', handlePopState);
    }
  }, []);

  const handleExitAdmin = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
    }
    setIsAdminRoute(false);
  };

  return (
    <ErrorBoundary>
      <SafeAreaProvider
        initialMetrics={initialMetrics}
        style={{ flex: 1, width: '100%', height: '100%', backgroundColor: '#06040B' }}
      >
        <ThemeProvider>
          <AuthProvider>
            {isAdminRoute ? (
              <AdminApp onExitToApp={handleExitAdmin} />
            ) : (
              <MainNavigator />
            )}
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  appContainer: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    position: 'relative',
    height: '100%',
    width: '100%',
  },
  contentArea: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
    height: '100%',
  },
  tabContentPane: {
    ...StyleSheet.absoluteFillObject,
  },
  hiddenPane: {
    display: 'none',
  },
});
