import React, { useState, useEffect, useRef } from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Linking,
  StatusBar,
  ToastAndroid,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import { Bell, X } from 'lucide-react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from './src/theme/ThemeContext';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { MobileFrame } from './src/components/MobileFrame';
import { BottomNavBar, TabName } from './src/components/BottomNavBar';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { LocationPickerModal } from './src/components/LocationPickerModal';
import { AdminApp } from './src/admin/AdminApp';
import { chatApi } from './src/services/chatApi';
import api, { fetchAppConfig, fetchNotifications, getSyncSocket } from './src/services/api';
import { reverseGeocodeCoords } from './src/utils/location';
import { playInAppNotificationFeedback } from './src/utils/notificationSound';
import {
  registerForDevicePushNotifications,
  subscribeToNotificationTap,
} from './src/utils/pushNotifications';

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

type NavSnapshot = {
  screen: AppScreen;
  tab: TabName;
  profileId: string | null;
  conversation: any | null;
};

const isVersionOlder = (current: string, min: string) => {
  const c = String(current || '1.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const m = String(min || '1.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(c.length, m.length); i++) {
    if ((c[i] || 0) < (m[i] || 0)) return true;
    if ((c[i] || 0) > (m[i] || 0)) return false;
  }
  return false;
};

const LAST_ALERTED_NOTIF_PREFIX = 'besides_last_alerted_notif_';

const getLastAlertedNotifMs = async (userId: string): Promise<number> => {
  const key = `${LAST_ALERTED_NOTIF_PREFIX}${userId}`;
  const fallback = Date.now() - 24 * 60 * 60 * 1000;
  try {
    const raw =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.localStorage.getItem(key)
        : await AsyncStorage.getItem(key);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
};

const setLastAlertedNotifMs = async (userId: string, ts: number): Promise<void> => {
  const key = `${LAST_ALERTED_NOTIF_PREFIX}${userId}`;
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.localStorage.setItem(key, String(ts));
    } else {
      await AsyncStorage.setItem(key, String(ts));
    }
  } catch {}
};

const MainNavigator: React.FC = () => {
  const { user, logout, isGoogleSession, pendingGoogleProfile, updateUser, setSessionToken, refreshUser } = useAuth();
  // Starts on 'splash' screen so user sees the glowing Beside logo first like Instagram!
  const [currentScreen, setCurrentScreen] = useState<AppScreen>('splash');
  const [maintenanceState, setMaintenanceState] = useState<{ active: boolean; message: string }>({
    active: false,
    message: '',
  });
  const [updateRequired, setUpdateRequired] = useState<string | null>(null);
  const [inAppToast, setInAppToast] = useState<{ title: string; body: string } | null>(null);
  const [hasUnreadNotif, setHasUnreadNotif] = useState(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [activeTab, setActiveTab] = useState<TabName>('home');
  const [selectedConversation, setSelectedConversation] = useState<any | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [focusedReelId, setFocusedReelId] = useState<string | null>(null);
  const [focusedReplyId, setFocusedReplyId] = useState<string | null>(null);
  const [createInitialMusic, setCreateInitialMusic] = useState<any | null>(null);
  const [profileRefreshKey, setProfileRefreshKey] = useState(0);
  const [followRefreshKey, setFollowRefreshKey] = useState(0);

  // Silent startup OTA check matching Sri Ram Engineering pattern
  useEffect(() => {
    if (Platform.OS === 'web') return;
    (async () => {
      try {
        if (!Updates.isEnabled) return;
        const res = await Updates.checkForUpdateAsync();
        if (res.isAvailable) {
          await Updates.fetchUpdateAsync();
          Alert.alert(
            'App Update Ready',
            'A new Over-The-Air update has been downloaded. Reload now to apply the latest fixes?',
            [
              { text: 'Later', style: 'cancel' },
              { text: 'Reload Now', onPress: () => void Updates.reloadAsync() },
            ]
          );
        }
      } catch {
        // Ignore offline/dev check errors silently on startup
      }
    })();
  }, []);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const hasAutoCheckedLocRef = useRef(false);
  const isDirectProfileUrlRef = useRef(
    Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      /^\/@([A-Za-z0-9._-]+)$/.test(window.location.pathname)
  );
  const [lastMessageEvent, setLastMessageEvent] = useState<{
    conversationId: string;
    text: string;
    timestamp: number;
  } | null>(null);

  const navHistoryRef = useRef<NavSnapshot[]>([]);
  const lastBackExitPressRef = useRef<number>(0);
  const navStateRef = useRef({
    screen: currentScreen,
    tab: activeTab,
    profileId: selectedProfileId,
    conversation: selectedConversation,
    showLocationPicker,
  });
  navStateRef.current = {
    screen: currentScreen,
    tab: activeTab,
    profileId: selectedProfileId,
    conversation: selectedConversation,
    showLocationPicker,
  };

  const navigateTo = (
    next: Partial<NavSnapshot>,
    options?: { replace?: boolean }
  ) => {
    const cur = navStateRef.current;
    const nextScreen = next.screen ?? cur.screen;
    const nextTab = next.tab ?? cur.tab;
    const nextProfileId = next.profileId !== undefined ? next.profileId : cur.profileId;
    const nextConv = next.conversation !== undefined ? next.conversation : cur.conversation;

    const sameState =
      nextScreen === cur.screen &&
      nextTab === cur.tab &&
      nextProfileId === cur.profileId &&
      (nextConv?.id ?? null) === (cur.conversation?.id ?? null);

    if (!options?.replace && !sameState && cur.screen !== 'splash') {
      navHistoryRef.current = [
        ...navHistoryRef.current.slice(-29),
        {
          screen: cur.screen,
          tab: cur.tab,
          profileId: cur.profileId,
          conversation: cur.conversation,
        },
      ];
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        try {
          window.history.pushState({ besidesNav: true }, '');
        } catch {}
      }
    }

    if (next.profileId !== undefined) setSelectedProfileId(next.profileId);
    if (next.conversation !== undefined) setSelectedConversation(next.conversation);
    if (next.tab !== undefined) setActiveTab(next.tab);
    if (next.screen !== undefined) setCurrentScreen(next.screen);
  };

  const applyPostLeaveEffects = (leavingScreen: AppScreen) => {
    if (leavingScreen === 'view_profile') {
      setFollowRefreshKey((k) => k + 1);
    } else if (leavingScreen === 'create_video') {
      setCreateInitialMusic(null);
    } else if (leavingScreen === 'notifications') {
      fetchNotifications()
        .then((list) => {
          setHasUnreadNotif(Array.isArray(list) && list.some((n: any) => !n.isRead));
        })
        .catch(() => {});
    }
  };

  const goBack = (fromWebPopstate = false): boolean => {
    const cur = navStateRef.current;
    if (cur.showLocationPicker) {
      setShowLocationPicker(false);
      return true;
    }

    if (navHistoryRef.current.length > 0) {
      const prev = navHistoryRef.current.pop()!;
      applyPostLeaveEffects(cur.screen);
      setSelectedProfileId(prev.profileId);
      setSelectedConversation(prev.conversation);
      setActiveTab(prev.tab);
      setCurrentScreen(prev.screen);
      return true;
    }

    if (cur.screen === 'register' || cur.screen === 'forgot_password') {
      setCurrentScreen('login');
      return true;
    }

    if (cur.screen !== 'main' && cur.screen !== 'login' && cur.screen !== 'splash') {
      applyPostLeaveEffects(cur.screen);
      setCurrentScreen('main');
      return true;
    }

    if (cur.screen === 'main' && cur.tab !== 'home') {
      setActiveTab('home');
      return true;
    }

    if (cur.screen === 'main' && cur.tab === 'home') {
      if (Platform.OS === 'android' && !fromWebPopstate) {
        const now = Date.now();
        if (now - lastBackExitPressRef.current < 2000) {
          return false;
        }
        lastBackExitPressRef.current = now;
        ToastAndroid.show('Press back again to exit', ToastAndroid.SHORT);
        return true;
      }
      return false;
    }

    return false;
  };

  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') return;
      const onPopState = () => {
        goBack(true);
      };
      window.addEventListener('popstate', onPopState);
      return () => window.removeEventListener('popstate', onPopState);
    }

    const sub = BackHandler.addEventListener('hardwareBackPress', () => goBack(false));
    return () => sub.remove();
  }, []);

  const handleOpenDirectChat = async (targetUserId: string) => {
    try {
      const conv = await chatApi.openDirect(targetUserId);
      if (conv) {
        navigateTo({ conversation: conv, screen: 'chat_detail' });
        return;
      }
    } catch {}
    navigateTo({ tab: 'chat', screen: 'main' });
  };

  const wasAuthenticatedRef = useRef(false);

  // Live platform controls: maintenance mode & minimum native app version
  useEffect(() => {
    fetchAppConfig()
      .then((cfg) => {
        const p = cfg?.platform;
        if (!p) return;
        if (p.maintenanceMode) {
          setMaintenanceState({
            active: true,
            message: p.maintenanceMessage || 'Besides is undergoing scheduled maintenance. Please check back shortly.',
          });
        }
        if (Platform.OS === 'android' && p.minAppVersionAndroid && isVersionOlder('1.0.0', p.minAppVersionAndroid)) {
          setUpdateRequired(p.minAppVersionAndroid);
        } else if (Platform.OS === 'ios' && p.minAppVersionIos && isVersionOlder('1.0.0', p.minAppVersionIos)) {
          setUpdateRequired(p.minAppVersionIos);
        }
      })
      .catch(() => {});
  }, []);

  // Web deep links: ?impersonateToken=<jwt> and /@<username> profile links
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const impToken = params.get('impersonateToken');
      if (impToken) {
        setSessionToken(impToken);
        void refreshUser().catch(() => {});
        params.delete('impersonateToken');
        const nextUrl = window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
        window.history.replaceState({}, '', nextUrl);
        setCurrentScreen('main');
        return;
      }

      const pathMatch = window.location.pathname.match(/^\/@([A-Za-z0-9._-]+)$/);
      if (pathMatch && pathMatch[1]) {
        const handle = pathMatch[1];
        api
          .get(`/users/${encodeURIComponent(handle)}`)
          .then((res) => {
            const targetId = res.data?.user?.id || res.data?.profile?.id;
            if (targetId) {
              setSelectedProfileId(targetId);
              setCurrentScreen('view_profile');
            }
          })
          .catch(() => {});
      }
    } catch {}
  }, []);

  const showNotificationBanner = (title: string, body: string, playSound = true) => {
    setInAppToast({ title, body });
    if (playSound) {
      void playInAppNotificationFeedback();
    }
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setInAppToast(null), 5000);
  };

  // Real-time Socket.IO notification toast with chime & vibration on Android APK, iOS & Web
  useEffect(() => {
    if (!user?.id) return;
    void registerForDevicePushNotifications();
    const unsubTap = subscribeToNotificationTap((data) => {
      if (data?.type === 'message') {
        navigateTo({ tab: 'chat', screen: 'main' });
      } else {
        setHasUnreadNotif(false);
        navigateTo({ screen: 'notifications' });
      }
    });
    const sock = getSyncSocket();
    if (!sock) return () => { unsubTap(); };
    const joinUserRoom = () => {
      sock.emit('user_connected', user.id);
    };
    const handleNotif = (payload: any) => {
      if (!payload?.title) return;
      setHasUnreadNotif(true);
      showNotificationBanner(
        String(payload.title),
        String(payload.body || ''),
        payload.playSound !== false
      );
      void setLastAlertedNotifMs(user.id, Date.now());
    };
    joinUserRoom();
    sock.on('connect', joinUserRoom);
    sock.on('notification:new', handleNotif);
    return () => {
      unsubTap();
      sock.off('connect', joinUserRoom);
      sock.off('notification:new', handleNotif);
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, [user?.id]);

  // Deliver missed unread notifications on app open & whenever returning to foreground
  useEffect(() => {
    if (!user?.id) return;
    const userId = user.id;
    let isMounted = true;
    let checking = false;

    const checkMissedNotifications = async () => {
      if (checking) return;
      checking = true;
      try {
        const list = await fetchNotifications();
        if (!isMounted || !Array.isArray(list)) return;
        setHasUnreadNotif(list.some((n: any) => !n.isRead));
        if (list.length === 0) return;
        const lastMs = await getLastAlertedNotifMs(userId);
        const unseen = list.filter(
          (n: any) =>
            !n.isRead &&
            n.createdAt &&
            new Date(n.createdAt).getTime() > lastMs
        );
        if (unseen.length > 0) {
          const newest = unseen[0];
          const newestMs = Math.max(
            ...unseen.map((n: any) => new Date(n.createdAt).getTime())
          );
          await setLastAlertedNotifMs(userId, newestMs);
          if (!isMounted) return;
          const title =
            unseen.length > 1
              ? `${newest.title || 'New Notification'} (+${unseen.length - 1} more)`
              : String(newest.title || 'New Notification');
          showNotificationBanner(title, String(newest.body || ''), true);
        }
      } catch {
        // Ignore transient network errors
      } finally {
        checking = false;
      }
    };

    const initTimer = setTimeout(() => {
      void checkMissedNotifications();
    }, 600);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void checkMissedNotifications();
      }
    });

    const onWebFocus = () => {
      void checkMissedNotifications();
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('focus', onWebFocus);
    }

    return () => {
      isMounted = false;
      clearTimeout(initTimer);
      appStateSub.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('focus', onWebFocus);
      }
    };
  }, [user?.id]);

  // If user is authenticated (including Google OAuth redirect), enter main feed automatically
  useEffect(() => {
    if (user || isGoogleSession) {
      wasAuthenticatedRef.current = true;
      if (
        !isDirectProfileUrlRef.current &&
        (currentScreen === 'splash' ||
          currentScreen === 'login' ||
          currentScreen === 'register' ||
          currentScreen === 'forgot_password')
      ) {
        navHistoryRef.current = [];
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
      navHistoryRef.current = [];
      setCurrentScreen('login');
    }
  }, [user, isGoogleSession, currentScreen]);

  // Location is requested lazily when the user opens Explore -> Nearby, not on the Home screen.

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

  const renderActiveScreen = () => {
  // 0. Maintenance Mode / Update Required Gate (never blocks /admin)
  if (maintenanceState.active) {
    return (
      <MobileFrame>
        <View style={{ flex: 1, backgroundColor: '#0B0616', alignItems: 'center', justifyContent: 'center', padding: 28 }}>
          <Text style={{ color: '#FF2E93', fontSize: 13, fontWeight: '800', letterSpacing: 1.5, marginBottom: 10 }}>
            SCHEDULED MAINTENANCE
          </Text>
          <Text style={{ color: '#FFFFFF', fontSize: 22, fontWeight: '900', textAlign: 'center', marginBottom: 12 }}>
            We'll be right back
          </Text>
          <Text style={{ color: '#94A3B8', fontSize: 14, lineHeight: 21, textAlign: 'center' }}>
            {maintenanceState.message}
          </Text>
        </View>
      </MobileFrame>
    );
  }

  if (updateRequired) {
    return (
      <MobileFrame>
        <View style={{ flex: 1, backgroundColor: '#0B0616', alignItems: 'center', justifyContent: 'center', padding: 28 }}>
          <Text style={{ color: '#00F0FF', fontSize: 13, fontWeight: '800', letterSpacing: 1.5, marginBottom: 10 }}>
            UPDATE REQUIRED
          </Text>
          <Text style={{ color: '#FFFFFF', fontSize: 22, fontWeight: '900', textAlign: 'center', marginBottom: 12 }}>
            New version available
          </Text>
          <Text style={{ color: '#94A3B8', fontSize: 14, lineHeight: 21, textAlign: 'center', marginBottom: 20 }}>
            Please update Besides to version {updateRequired} or newer to continue.
          </Text>
          <TouchableOpacity
            onPress={() => Linking.openURL('https://besides.co.in')}
            style={{ backgroundColor: '#FF2E93', paddingHorizontal: 22, paddingVertical: 12, borderRadius: 12 }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 14 }}>Get Latest Update</Text>
          </TouchableOpacity>
        </View>
      </MobileFrame>
    );
  }

  // 1. Splash Screen (Initial Instagram-like entry)
  if (currentScreen === 'splash') {
    return (
      <MobileFrame>
        <SplashScreen
          onGetStarted={() => setCurrentScreen('register')}
          onLogin={() => setCurrentScreen('login')}
          autoTransition={!isDirectProfileUrlRef.current}
        />
      </MobileFrame>
    );
  }

  // 2. Login Screen ("Welcome Back" with Sign Up button)
  if (currentScreen === 'login') {
    return (
      <MobileFrame>
        <LoginScreen
          onNavigateRegister={() => navigateTo({ screen: 'register' })}
          onNavigateForgotPassword={() => navigateTo({ screen: 'forgot_password' })}
          onLoginSuccess={() => {
            navHistoryRef.current = [];
            setCurrentScreen('main');
          }}
        />
      </MobileFrame>
    );
  }

  // 3. Register Screen ("Create Account" with Log In link)
  if (currentScreen === 'register') {
    return (
      <MobileFrame>
        <RegisterScreen
          onNavigateLogin={() => {
            goBack(false);
          }}
          onRegisterSuccess={() => {
            navHistoryRef.current = [];
            setCurrentScreen('main');
          }}
        />
      </MobileFrame>
    );
  }

  // 4. Forgot Password Screen
  if (currentScreen === 'forgot_password') {
    return (
      <MobileFrame>
        <ForgotPasswordScreen
          onBackToLogin={() => {
            goBack(false);
          }}
        />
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
            goBack(false);
          }}
          onPublishSuccess={(newVideoId, isDraft) => {
            setCreateInitialMusic(null);
            setProfileRefreshKey((k) => k + 1);
            setFollowRefreshKey((k) => k + 1);
            navHistoryRef.current = [];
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
          onBack={() => {
            goBack(false);
          }}
          onMessageSent={(conversationId, text) =>
            setLastMessageEvent({ conversationId, text, timestamp: Date.now() })
          }
          onOpenProfile={(id) => {
            navigateTo({ profileId: id, screen: 'view_profile' });
          }}
          onOpenReel={(videoId) => {
            setFocusedReelId(videoId);
            navigateTo({ tab: 'home', screen: 'main' });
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
          onBack={() => {
            goBack(false);
          }}
          onOpenProfile={(id) => {
            navigateTo({ profileId: id, screen: 'view_profile' });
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
          onBack={() => {
            goBack(false);
          }}
          onLogout={() => {
            navHistoryRef.current = [];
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
          key={selectedProfileId}
          userId={selectedProfileId}
          refreshKey={profileRefreshKey}
          isVisible={currentScreen === 'view_profile' && Boolean(selectedProfileId)}
          onBack={() => {
            goBack(false);
          }}
          onOpenSettings={() => navigateTo({ screen: 'settings' })}
          onMessageUser={handleOpenDirectChat}
          onOpenProfile={(id) => {
            navigateTo({ profileId: id, screen: 'view_profile' });
          }}
          onSelectVideo={(item) => {
            setFocusedReelId(item.id);
            setFocusedReplyId(item.replyId || null);
            navigateTo({ tab: 'home', screen: 'main' });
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
              onBack={() => {
                goBack(false);
              }}
              onOpenProfile={(id) => {
                navigateTo({ profileId: id, screen: 'view_profile' });
              }}
              onOpenChat={() => {
                navigateTo({ tab: 'chat', screen: 'main' });
              }}
            />
          </View>
          <BottomNavBar
            currentTab={activeTab}
            onSelectTab={(tab) => {
              if (tab === 'create') {
                navigateTo({ screen: 'create_video' });
              } else {
                navigateTo({ tab, screen: 'main' });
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
              onBack={() => {
                goBack(false);
              }}
              onSelectMoment={(moment) => {
                setFocusedReelId(moment.id);
                navigateTo({ tab: 'home', screen: 'main' });
              }}
              onOpenProfile={(id) => {
                navigateTo({ profileId: id, screen: 'view_profile' });
              }}
            />
          </View>
          <BottomNavBar
            currentTab={activeTab}
            onSelectTab={(tab) => {
              if (tab === 'create') {
                navigateTo({ screen: 'create_video' });
              } else {
                navigateTo({ tab, screen: 'main' });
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
              onOpenSearch={() => navigateTo({ screen: 'search' })}
              onOpenNotifications={() => {
                setHasUnreadNotif(false);
                navigateTo({ screen: 'notifications' });
              }}
              onOpenChat={() => navigateTo({ tab: 'chat', screen: 'main' })}
              onOpenProfile={(id) => {
                navigateTo({ profileId: id, screen: 'view_profile' });
              }}
              onOpenLocationPicker={() => setShowLocationPicker(true)}
              onFollowChanged={() => setFollowRefreshKey((k) => k + 1)}
              onUseSound={(track) => {
                setCreateInitialMusic(track);
                navigateTo({ screen: 'create_video' });
              }}
            />
          </View>

          {/* Dedicated Reels Screen (if activated) */}
          {(activeTab as string) === 'reels' && (
            <View style={styles.tabContentPane}>
              <ReelsScreen
                onOpenChat={() => navigateTo({ tab: 'chat', screen: 'main' })}
                onOpenProfile={(id) => {
                  navigateTo({ profileId: id, screen: 'view_profile' });
                }}
              />
            </View>
          )}

          {/* Tab 3: Instagram Direct Messages / Friend Chat */}
          {activeTab === 'chat' && (
            <View style={styles.tabContentPane}>
              <ChatScreen
                onOpenConversation={(conv) => {
                  navigateTo({ conversation: conv, screen: 'chat_detail' });
                }}
                onOpenMap={() => {
                  navigateTo({ tab: 'explore', screen: 'main' });
                }}
                onOpenProfile={(id) => {
                  navigateTo({ profileId: id, screen: 'view_profile' });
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
                navigateTo({ profileId: id, screen: 'view_profile' });
              }}
              onOpenChat={() => navigateTo({ tab: 'chat', screen: 'main' })}
              onMessageUser={handleOpenDirectChat}
              onOpenNotifications={() => {
                setHasUnreadNotif(false);
                navigateTo({ screen: 'notifications' });
              }}
              onOpenSearch={() => navigateTo({ screen: 'search' })}
              onOpenLocationPicker={() => setShowLocationPicker(true)}
              onFollowChanged={() => setFollowRefreshKey((k) => k + 1)}
              onSelectVideo={(item) => {
                setFocusedReelId(item.id);
                setFocusedReplyId(item.replyId || null);
                navigateTo({ tab: 'home', screen: 'main' });
              }}
            />
          </View>

          {/* Tab 5: User Profile */}
          {activeTab === 'me' && (
            <View style={styles.tabContentPane}>
              <ProfileScreen
                userId={user?.id}
                refreshKey={profileRefreshKey}
                isVisible={currentScreen === 'main' && activeTab === 'me'}
                hasUnreadNotif={hasUnreadNotif}
                onOpenNotifications={() => {
                  setHasUnreadNotif(false);
                  navigateTo({ screen: 'notifications' });
                }}
                onOpenSettings={() => navigateTo({ screen: 'settings' })}
                onMessageUser={handleOpenDirectChat}
                onOpenProfile={(id) => {
                  navigateTo({ profileId: id, screen: 'view_profile' });
                }}
                onSelectVideo={(item) => {
                  setFocusedReelId(item.id);
                  setFocusedReplyId(item.replyId || null);
                  navigateTo({ tab: 'home', screen: 'main' });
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
              navigateTo({ screen: 'create_video' });
            } else {
              setFollowRefreshKey((k) => k + 1);
              navigateTo({ tab, screen: 'main' });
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

  return (
    <View style={{ flex: 1 }}>
      {renderActiveScreen()}
      {inAppToast && (
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => {
            if (toastTimerRef.current) {
              clearTimeout(toastTimerRef.current);
              toastTimerRef.current = null;
            }
            setInAppToast(null);
            setHasUnreadNotif(false);
            navigateTo({ screen: 'notifications' });
          }}
          style={{
            position: 'absolute',
            top: Platform.OS === 'ios' ? 56 : (StatusBar.currentHeight || 28) + 12,
            left: 16,
            right: 16,
            maxWidth: 440,
            alignSelf: 'center',
            zIndex: 9999,
            elevation: 20,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            backgroundColor: 'rgba(18, 13, 32, 0.96)',
            paddingHorizontal: 14,
            paddingVertical: 11,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: 'rgba(224, 40, 125, 0.55)',
            shadowColor: '#000',
            shadowOpacity: 0.45,
            shadowRadius: 12,
          }}
        >
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: 'rgba(224, 40, 125, 0.2)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Bell size={16} color="#F472B6" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }} numberOfLines={1}>
              {inAppToast.title}
            </Text>
            {inAppToast.body ? (
              <Text style={{ color: '#CBD5E1', fontSize: 12, marginTop: 1 }} numberOfLines={2}>
                {inAppToast.body}
              </Text>
            ) : null}
          </View>
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation?.();
              if (toastTimerRef.current) {
                clearTimeout(toastTimerRef.current);
                toastTimerRef.current = null;
              }
              setInAppToast(null);
            }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <X size={16} color="#94A3B8" />
          </TouchableOpacity>
        </TouchableOpacity>
      )}
    </View>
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
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const styleId = 'besides-no-focus-outline';
      if (!document.getElementById(styleId)) {
        const styleEl = document.createElement('style');
        styleEl.id = styleId;
        styleEl.textContent = `
          input, textarea, select, input:focus, input:focus-visible, textarea:focus, textarea:focus-visible, select:focus, select:focus-visible {
            outline: none !important;
            outline-width: 0 !important;
            box-shadow: none !important;
          }
        `;
        document.head?.appendChild(styleEl);
      }
    }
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
