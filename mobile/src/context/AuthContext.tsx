import React, { createContext, useContext, useState, useEffect } from 'react';
import { Platform } from 'react-native';
import api, { API_BASE_URL, setAuthToken } from '../services/api';
import { MOCK_USERS } from '../services/mockData';

export interface User {
  id: string;
  fullName: string;
  username: string;
  email: string;
  profile?: {
    avatarUrl?: string;
    bio?: string;
    locationVisibility?: boolean;
    themePreference?: string;
  };
  voiceBio?: {
    audioUrl?: string;
    duration?: number;
  };
  stats?: {
    videos: number;
    audience: number | string;
    interests: number;
  };
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isGoogleSession: boolean;
  login: (identifier: string, password: string) => Promise<{ success: boolean; message?: string }>;
  loginWithGoogle: () => Promise<{ success: boolean; message?: string }>;
  register: (fullName: string, username: string, email: string, password: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  updateUser: (updatedUser: Partial<User>) => void;
  refreshUser: () => Promise<void>;
}

// Pre-seeded default user so the UI is immediately interactive
const defaultDemoUser: User = {
  id: 'harshitha',
  fullName: 'Harshitha Rao',
  username: 'harshitha',
  email: 'harshitha@besides.app',
  profile: {
    bio: 'Content Creator | Travel | Lifestyle ✨',
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=500',
    locationVisibility: true,
    themePreference: 'dark',
  },
  voiceBio: {
    audioUrl: 'https://actions.google.com/sounds/v1/water/rain_heavy.ogg',
    duration: 7.0,
  },
  stats: {
    videos: 124,
    audience: '18.4K',
    interests: 328,
  },
};

const AuthContext = createContext<AuthContextType>({
  user: defaultDemoUser,
  token: 'demo-token',
  isLoading: false,
  isGoogleSession: false,
  login: async () => ({ success: true }),
  loginWithGoogle: async () => ({ success: true }),
  register: async () => ({ success: true }),
  logout: () => {},
  updateUser: () => {},
  refreshUser: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(defaultDemoUser);
  const [token, setToken] = useState<string | null>('demo-token');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isGoogleSession, setIsGoogleSession] = useState<boolean>(false);

  // Sync with live backend in background if available
  useEffect(() => {
    const syncBackend = async () => {
      try {
        const res = await api.post('/auth/login', {
          identifier: 'harshitha',
          password: 'password123',
        });
        if (res.data?.success) {
          setUser(res.data.user);
          setToken(res.data.tokens.accessToken);
          setAuthToken(res.data.tokens.accessToken);
        }
      } catch (err) {
        // Fallback to pre-seeded demo user
      }
    };
    syncBackend();
  }, []);

  const completeGoogleSignIn = async (accessToken: string): Promise<{ success: boolean; message?: string }> => {
    const isLocalBackendOnRemoteHost =
      typeof window !== 'undefined' &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1' &&
      API_BASE_URL.includes('localhost');

    if (!isLocalBackendOnRemoteHost) {
      try {
        const res = await api.post('/auth/google', { accessToken }, { timeout: 5000 });
        if (res.data?.success) {
          const { user: googleUser, tokens } = res.data;
          setUser(googleUser);
          setToken(tokens.accessToken);
          setAuthToken(tokens.accessToken);
          setIsGoogleSession(true);
          return { success: true };
        }
      } catch {
        // Fall back to direct Google userinfo below
      }
    }

    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!infoRes.ok) {
      return { success: false, message: 'Failed to fetch Google profile.' };
    }
    const info = await infoRes.json();
    const fallbackUser: User = {
      id: info.sub || `google_${Date.now()}`,
      fullName: info.name || 'Google User',
      username: (info.email?.split('@')[0] || 'google_user').replace(/[^a-zA-Z0-9_]/g, '_'),
      email: info.email || 'user@gmail.com',
      profile: {
        bio: 'Joined Besides with Google',
        avatarUrl: info.picture || defaultDemoUser.profile?.avatarUrl,
        locationVisibility: false,
        themePreference: 'dark',
      },
      stats: { videos: 0, audience: 0, interests: 0 },
    };
    setUser(fallbackUser);
    setToken(accessToken);
    setIsGoogleSession(true);
    return { success: true };
  };

  // Preload Google Identity Services on Web & handle OAuth redirect callback (#access_token=...)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    if (!document.querySelector('script[src="https://accounts.google.com/gsi/client"]')) {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    if (window.location.hash && window.location.hash.includes('access_token=')) {
      const params = new URLSearchParams(window.location.hash.substring(1));
      const accessToken = params.get('access_token');
      if (accessToken) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        setIsLoading(true);
        completeGoogleSignIn(accessToken).finally(() => setIsLoading(false));
      }
    }
  }, []);

  const login = async (identifier: string, password: string) => {
    setIsLoading(true);
    try {
      const res = await api.post('/auth/login', { identifier, password });
      if (res.data?.success) {
        const { user: loggedInUser, tokens } = res.data;
        setUser(loggedInUser);
        setToken(tokens.accessToken);
        setAuthToken(tokens.accessToken);
        setIsLoading(false);
        return { success: true };
      }
    } catch (err: any) {
      // Backend offline or running standalone on Vercel
    }

    // Accept ANY credentials for client demo!
    const cleanId = (identifier || 'harshitha').trim().toLowerCase().replace(/[@\.\s]/g, '_');
    const matchedMock = (MOCK_USERS as any)[cleanId];

    const resolvedUser: User = matchedMock
      ? {
          ...matchedMock,
          stats: {
            ...matchedMock.stats,
            videos: typeof matchedMock.stats.videos === 'number' ? matchedMock.stats.videos : 124,
          },
        }
      : {
          id: cleanId,
          fullName: identifier.includes('@')
            ? identifier.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
            : identifier.charAt(0).toUpperCase() + identifier.slice(1),
          username: cleanId,
          email: identifier.includes('@') ? identifier : `${cleanId}@besides.app`,
          profile: {
            bio: 'Besides Creator ✨ | Sharing moments & connecting nearby',
            avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=500',
            locationVisibility: true,
            themePreference: 'dark',
          },
          voiceBio: {
            audioUrl: 'https://actions.google.com/sounds/v1/water/rain_heavy.ogg',
            duration: 7.0,
          },
          stats: {
            videos: 24,
            audience: '4.8K',
            interests: 156,
          },
        };

    setUser(resolvedUser);
    setToken('demo-jwt-token-besides-client');
    setAuthToken('demo-jwt-token-besides-client');
    setIsLoading(false);
    return { success: true };
  };

  const register = async (fullName: string, username: string, email: string, password: string) => {
    setIsLoading(true);
    try {
      const res = await api.post('/auth/register', { fullName, username, email, password });
      if (res.data?.success) {
        const { user: registeredUser, tokens } = res.data;
        setUser(registeredUser);
        setToken(tokens.accessToken);
        setAuthToken(tokens.accessToken);
        setIsLoading(false);
        return { success: true };
      }
    } catch (err: any) {
      // Backend offline or on Vercel
    }

    // Universal registration for demo
    const cleanUsername = (username || 'user').trim().toLowerCase().replace(/[@\.\s]/g, '_');
    const newUser: User = {
      id: cleanUsername,
      fullName: fullName.trim() || 'New User',
      username: cleanUsername,
      email: email.trim() || `${cleanUsername}@besides.app`,
      profile: {
        bio: 'Welcome to my Besides profile! ✨',
        avatarUrl: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=500',
        locationVisibility: true,
        themePreference: 'dark',
      },
      voiceBio: {
        audioUrl: 'https://actions.google.com/sounds/v1/water/rain_heavy.ogg',
        duration: 6.0,
      },
      stats: {
        videos: 0,
        audience: 0,
        interests: 0,
      },
    };

    setUser(newUser);
    setToken('demo-jwt-token-besides-client');
    setAuthToken('demo-jwt-token-besides-client');
    setIsLoading(false);
    return { success: true };
  };

  const loginWithGoogle = async (): Promise<{ success: boolean; message?: string }> => {
    const clientId =
      (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID) || '';

    if (!clientId) {
      return {
        success: false,
        message: 'Google Sign-In is not configured. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID in environment variables.',
      };
    }

    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return { success: false, message: 'Google Sign-In is currently configured for Web.' };
    }

    const startRedirectFlow = () => {
      const redirectUri = encodeURIComponent(window.location.origin);
      const scope = encodeURIComponent('openid email profile');
      window.location.href =
        `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}` +
        `&redirect_uri=${redirectUri}&response_type=token&scope=${scope}&prompt=select_account`;
    };

    setIsLoading(true);
    try {
      // If GSI is already preloaded, trigger popup synchronously inside click gesture
      if ((window as any).google?.accounts?.oauth2) {
        const accessToken = await new Promise<string>((resolve, reject) => {
          const tokenClient = (window as any).google.accounts.oauth2.initTokenClient({
            client_id: clientId,
            scope: 'openid email profile',
            callback: (resp: any) => {
              if (resp?.access_token) {
                resolve(resp.access_token);
              } else {
                reject(new Error(resp?.error_description || resp?.error || 'Google sign-in cancelled'));
              }
            },
            error_callback: (err: any) => {
              if (err?.type === 'popup_failed_to_open') {
                startRedirectFlow();
                return;
              }
              reject(
                new Error(
                  err?.type === 'popup_closed'
                    ? 'Google sign-in window was closed.'
                    : err?.message || 'Google sign-in failed to open.'
                )
              );
            },
          });
          tokenClient.requestAccessToken({ prompt: 'select_account' });
        });

        const result = await completeGoogleSignIn(accessToken);
        setIsLoading(false);
        return result;
      }

      // If GSI script hasn't finished loading yet, use standard OAuth redirect flow
      startRedirectFlow();
      return { success: false, message: 'Redirecting to Google...' };
    } catch (err: any) {
      setIsLoading(false);
      return { success: false, message: err?.message || 'Google sign-in failed' };
    }
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    setAuthToken(null);
    setIsGoogleSession(false);
  };

  const updateUser = (updated: Partial<User>) => {
    setUser((prev) => (prev ? { ...prev, ...updated } : null));
  };

  const refreshUser = async () => {
    try {
      const res = await api.get('/auth/me');
      if (res.data?.success) {
        setUser(res.data.user);
      }
    } catch (err) {
      console.log('Refresh user error:', err);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isGoogleSession,
        login,
        loginWithGoogle,
        register,
        logout,
        updateUser,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
