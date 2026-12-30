import React, { createContext, useContext, useState, useEffect } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import api, { getSyncSocket, setAuthToken, setSessionRevokedHandler } from '../services/api';
import { AccountChoiceItem } from '../components/AccountChooserModal';

if (Platform.OS !== 'web') {
  WebBrowser.maybeCompleteAuthSession();
}

export interface UserLocationPayload {
  latitude: number;
  longitude: number;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
}

export interface User {
  id: string;
  fullName: string;
  username: string;
  email: string;
  phone?: string | null;
  isVerified?: boolean;
  accountType?: 'public' | 'private';
  followerCount?: number;
  followingCount?: number;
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
  userLocation?: UserLocationPayload | null;
  stats?: {
    videos: number;
    audience: number | string;
    interests: number;
  };
}

export interface PendingGoogleProfile {
  email: string;
  name: string;
  avatar: string;
  verificationToken: string;
}

export interface PendingAccountChoice {
  selectionToken: string;
  accounts: AccountChoiceItem[];
}

interface AuthResult {
  success: boolean;
  message?: string;
  noAccount?: boolean;
  googleSignupReady?: boolean;
  requiresAccountChoice?: boolean;
  selectionToken?: string;
  accounts?: AccountChoiceItem[];
  smtpConfigured?: boolean;
  devOtp?: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isGoogleSession: boolean;
  pendingGoogleProfile: PendingGoogleProfile | null;
  googleAuthNotice: string | null;
  pendingAccountChoice: PendingAccountChoice | null;
  login: (identifier: string, password: string) => Promise<AuthResult>;
  selectAccount: (selectionToken: string, userId: string) => Promise<AuthResult>;
  sendSignupOtp: (payload: {
    fullName: string;
    username: string;
    email: string;
    password: string;
  }) => Promise<AuthResult>;
  register: (payload: {
    fullName: string;
    username: string;
    email: string;
    password: string;
    otpCode?: string;
    location?: UserLocationPayload | null;
    interests?: string[];
  }) => Promise<AuthResult>;
  startGoogleAuth: (flow: 'login' | 'signup') => Promise<AuthResult>;
  completeGoogleSignup: (payload: {
    username: string;
    fullName: string;
    password: string;
    location?: UserLocationPayload | null;
  }) => Promise<AuthResult>;
  clearPendingGoogle: () => void;
  clearPendingAccountChoice: () => void;
  logout: () => void;
  updateUser: (updatedUser: Partial<User>) => void;
  setSessionToken: (newToken: string) => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  token: null,
  isLoading: false,
  isGoogleSession: false,
  pendingGoogleProfile: null,
  googleAuthNotice: null,
  pendingAccountChoice: null,
  login: async () => ({ success: false }),
  selectAccount: async () => ({ success: false }),
  sendSignupOtp: async () => ({ success: false }),
  register: async () => ({ success: false }),
  startGoogleAuth: async () => ({ success: false }),
  completeGoogleSignup: async () => ({ success: false }),
  clearPendingGoogle: () => {},
  clearPendingAccountChoice: () => {},
  logout: () => {},
  updateUser: () => {},
  setSessionToken: () => {},
  refreshUser: async () => {},
});

const GOOGLE_FLOW_STORAGE_KEY = 'besides_google_oauth_flow';
const AUTH_TOKEN_STORAGE_KEY = 'besides_auth_token';
const AUTH_USER_STORAGE_KEY = 'besides_auth_user';
const AUTH_GOOGLE_STORAGE_KEY = 'besides_auth_is_google';

const saveStoredSession = (nextUser: User, accessToken: string, googleSession: boolean) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, accessToken);
      window.localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(nextUser));
      window.localStorage.setItem(AUTH_GOOGLE_STORAGE_KEY, googleSession ? '1' : '0');
    } catch {}
    return;
  }
  AsyncStorage.multiSet([
    [AUTH_TOKEN_STORAGE_KEY, accessToken],
    [AUTH_USER_STORAGE_KEY, JSON.stringify(nextUser)],
    [AUTH_GOOGLE_STORAGE_KEY, googleSession ? '1' : '0'],
  ]).catch(() => {});
};

const clearStoredSession = () => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      window.localStorage.removeItem(AUTH_USER_STORAGE_KEY);
      window.localStorage.removeItem(AUTH_GOOGLE_STORAGE_KEY);
    } catch {}
    return;
  }
  AsyncStorage.multiRemove([
    AUTH_TOKEN_STORAGE_KEY,
    AUTH_USER_STORAGE_KEY,
    AUTH_GOOGLE_STORAGE_KEY,
  ]).catch(() => {});
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isGoogleSession, setIsGoogleSession] = useState<boolean>(false);
  const [pendingGoogleProfile, setPendingGoogleProfile] = useState<PendingGoogleProfile | null>(null);
  const [googleAuthNotice, setGoogleAuthNotice] = useState<string | null>(null);
  const [pendingAccountChoice, setPendingAccountChoice] = useState<PendingAccountChoice | null>(null);

  const applySession = (nextUser: User, accessToken: string, googleSession = false) => {
    setUser(nextUser);
    setToken(accessToken);
    setAuthToken(accessToken);
    setIsGoogleSession(googleSession);
    setPendingGoogleProfile(null);
    setGoogleAuthNotice(null);
    setPendingAccountChoice(null);
    saveStoredSession(nextUser, accessToken, googleSession);
  };

  const completeGoogleFlow = async (
    tokens: { accessToken?: string; idToken?: string },
    flow: 'login' | 'signup'
  ): Promise<AuthResult> => {
    try {
      const res = await api.post(
        '/auth/google',
        { accessToken: tokens.accessToken, idToken: tokens.idToken, flow },
        { timeout: 10000 }
      );
      const data = res.data;

      if (flow === 'signup' && data?.verified && data?.googleProfile) {
        setPendingGoogleProfile(data.googleProfile);
        setGoogleAuthNotice(null);
        return { success: true, googleSignupReady: true };
      }

      if (data?.requiresAccountChoice && Array.isArray(data.accounts)) {
        const choice = {
          selectionToken: data.selectionToken,
          accounts: data.accounts,
        };
        setPendingAccountChoice(choice);
        return {
          success: false,
          requiresAccountChoice: true,
          selectionToken: data.selectionToken,
          accounts: data.accounts,
        };
      }

      if (data?.success && data?.user && data?.tokens?.accessToken) {
        applySession(data.user, data.tokens.accessToken, true);
        return { success: true };
      }

      return { success: false, message: data?.message || 'Google authentication failed' };
    } catch (err: any) {
      const errData = err?.response?.data;
      if (errData?.status === 'no_account' && errData?.googleProfile) {
        const notice =
          errData?.message || 'No account found with this Google email. Please Sign Up first!';
        setPendingGoogleProfile(errData.googleProfile);
        setGoogleAuthNotice(notice);
        return {
          success: false,
          noAccount: true,
          message: notice,
        };
      }
      return {
        success: false,
        message: errData?.message || 'Google sign-in failed. Please try again.',
      };
    }
  };

  // Restore saved session on native Android/iOS launch
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let mounted = true;
    AsyncStorage.multiGet([
      AUTH_TOKEN_STORAGE_KEY,
      AUTH_USER_STORAGE_KEY,
      AUTH_GOOGLE_STORAGE_KEY,
    ])
      .then((entries) => {
        if (!mounted) return;
        const map = new Map(entries);
        const savedToken = map.get(AUTH_TOKEN_STORAGE_KEY);
        const savedUserRaw = map.get(AUTH_USER_STORAGE_KEY);
        const savedGoogle = map.get(AUTH_GOOGLE_STORAGE_KEY) === '1';
        if (savedToken && savedUserRaw) {
          const parsedUser = JSON.parse(savedUserRaw) as User;
          if (parsedUser?.id) {
            setUser(parsedUser);
            setToken(savedToken);
            setAuthToken(savedToken);
            setIsGoogleSession(savedGoogle);
            api
              .get('/auth/me')
              .then((res) => {
                if (res.data?.success && res.data?.user) {
                  setUser(res.data.user);
                  saveStoredSession(res.data.user, savedToken, savedGoogle);
                }
              })
              .catch((err: any) => {
                const status = err?.response?.status;
                if (status === 401 || status === 403) {
                  logout();
                }
              });
          }
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Restore saved session on browser refresh & preload Google Identity Services on Web
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    try {
      const savedToken = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
      const savedUserRaw = window.localStorage.getItem(AUTH_USER_STORAGE_KEY);
      const savedGoogle = window.localStorage.getItem(AUTH_GOOGLE_STORAGE_KEY) === '1';
      if (savedToken && savedUserRaw) {
        const parsedUser = JSON.parse(savedUserRaw) as User;
        if (parsedUser?.id) {
          setUser(parsedUser);
          setToken(savedToken);
          setAuthToken(savedToken);
          setIsGoogleSession(savedGoogle);
          api
            .get('/auth/me')
            .then((res) => {
              if (res.data?.success && res.data?.user) {
                setUser(res.data.user);
                saveStoredSession(res.data.user, savedToken, savedGoogle);
              }
            })
            .catch((err: any) => {
              const status = err?.response?.status;
              if (status === 401 || status === 403) {
                logout();
              }
            });
        }
      }
    } catch {}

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
      let flow: 'login' | 'signup' = 'login';
      try {
        const savedFlow = window.sessionStorage.getItem(GOOGLE_FLOW_STORAGE_KEY);
        if (savedFlow === 'signup') flow = 'signup';
        window.sessionStorage.removeItem(GOOGLE_FLOW_STORAGE_KEY);
      } catch {}

      if (accessToken) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        setIsLoading(true);
        completeGoogleFlow({ accessToken }, flow).finally(() => setIsLoading(false));
      }
    }
  }, []);

  const login = async (identifier: string, password: string): Promise<AuthResult> => {
    setIsLoading(true);
    try {
      const res = await api.post('/auth/login', { identifier, password });
      const data = res.data;

      if (data?.requiresAccountChoice && Array.isArray(data.accounts)) {
        const choice = { selectionToken: data.selectionToken, accounts: data.accounts };
        setPendingAccountChoice(choice);
        return {
          success: false,
          requiresAccountChoice: true,
          selectionToken: data.selectionToken,
          accounts: data.accounts,
        };
      }

      if (data?.success && data?.user && data?.tokens?.accessToken) {
        applySession(data.user, data.tokens.accessToken, false);
        return { success: true };
      }

      return { success: false, message: data?.message || 'Login failed' };
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Unable to log in. Please check your credentials.';
      return { success: false, message: msg };
    } finally {
      setIsLoading(false);
    }
  };

  const selectAccount = async (selectionToken: string, userId: string): Promise<AuthResult> => {
    setIsLoading(true);
    try {
      const res = await api.post('/auth/select-account', { selectionToken, userId });
      if (res.data?.success && res.data?.user && res.data?.tokens?.accessToken) {
        applySession(res.data.user, res.data.tokens.accessToken, isGoogleSession);
        return { success: true };
      }
      return { success: false, message: res.data?.message || 'Could not sign into selected account' };
    } catch (err: any) {
      return {
        success: false,
        message: err?.response?.data?.message || 'Account selection expired, please try again.',
      };
    } finally {
      setIsLoading(false);
    }
  };

  const sendSignupOtp = async (payload: {
    fullName: string;
    username: string;
    email: string;
    password: string;
  }): Promise<AuthResult> => {
    setIsLoading(true);
    try {
      const res = await api.post('/auth/send-signup-otp', payload);
      return {
        success: Boolean(res.data?.success),
        message: res.data?.message,
        smtpConfigured: res.data?.smtpConfigured,
        devOtp: res.data?.devOtp,
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.response?.data?.message || 'Failed to send verification code',
      };
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (payload: {
    fullName: string;
    username: string;
    email: string;
    password: string;
    otpCode?: string;
    location?: UserLocationPayload | null;
    interests?: string[];
  }): Promise<AuthResult> => {
    setIsLoading(true);
    try {
      const res = await api.post('/auth/register', payload);
      if (res.data?.success && res.data?.user && res.data?.tokens?.accessToken) {
        applySession(res.data.user, res.data.tokens.accessToken, false);
        return { success: true };
      }
      return { success: false, message: res.data?.message || 'Registration failed' };
    } catch (err: any) {
      return {
        success: false,
        message: err?.response?.data?.message || 'Registration failed. Please check your details.',
      };
    } finally {
      setIsLoading(false);
    }
  };

  const startGoogleAuth = async (flow: 'login' | 'signup'): Promise<AuthResult> => {
    const androidClientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || '';
    const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '';
    const clientId = Platform.OS === 'web' ? webClientId : androidClientId || webClientId;

    if (!clientId) {
      return {
        success: false,
        message: 'Google Sign-In is not configured. Set EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID or EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.',
      };
    }

    if (Platform.OS !== 'web') {
      setIsLoading(true);
      try {
        // Primary path on standalone Android/iOS builds: Native 1-tap in-app Google account picker
        let googleSigninMod: any = null;
        try {
          googleSigninMod = require('@react-native-google-signin/google-signin');
        } catch {
          googleSigninMod = null;
        }

        const GoogleSignin = googleSigninMod?.GoogleSignin;
        const statusCodes = googleSigninMod?.statusCodes;
        if (GoogleSignin?.configure && GoogleSignin?.signIn) {
          const resolvedWebClientId =
            webClientId ||
            '349264938582-gmq2nt6nj9mogd4utgrp790u1u7k811e.apps.googleusercontent.com';
          GoogleSignin.configure({
            webClientId: resolvedWebClientId,
            offlineAccess: false,
          });
          await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
          await GoogleSignin.signOut().catch(() => {});
          const signInResult = await GoogleSignin.signIn();
          if (signInResult?.type === 'cancelled') {
            return { success: false, message: 'Google sign-in was cancelled.' };
          }
          const idToken = signInResult?.data?.idToken || signInResult?.idToken;
          let accessToken: string | undefined;
          try {
            const tok = await GoogleSignin.getTokens();
            accessToken = tok?.accessToken;
          } catch {}
          if (idToken || accessToken) {
            return await completeGoogleFlow({ idToken, accessToken }, flow);
          }
          return { success: false, message: 'Could not retrieve Google credentials.' };
        }

        // Fallback only when native module is unavailable (e.g. Expo Go)
        const redirectUri = AuthSession.makeRedirectUri({ scheme: 'besides' });
        const discovery = {
          authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
          tokenEndpoint: 'https://oauth2.googleapis.com/token',
        };
        const request = new AuthSession.AuthRequest({
          clientId,
          scopes: ['openid', 'email', 'profile'],
          redirectUri,
          responseType: AuthSession.ResponseType.Token,
          usePKCE: false,
          extraParams: { prompt: 'select_account' },
        });
        const result = await request.promptAsync(discovery);
        if (result.type === 'success' && result.params?.access_token) {
          return await completeGoogleFlow({ accessToken: result.params.access_token }, flow);
        }
        return { success: false, message: 'Google sign-in was cancelled.' };
      } catch (err: any) {
        if (
          err?.code === 'SIGN_IN_CANCELLED' ||
          err?.code === '-5' ||
          String(err?.message || '').toLowerCase().includes('cancel')
        ) {
          return { success: false, message: 'Google sign-in was cancelled.' };
        }
        return {
          success: false,
          message: err?.message || 'Google sign-in failed on device.',
        };
      } finally {
        setIsLoading(false);
      }
    }

    if (typeof window === 'undefined') {
      return { success: false, message: 'Google Sign-In unavailable.' };
    }

    try {
      window.sessionStorage.setItem(GOOGLE_FLOW_STORAGE_KEY, flow);
    } catch {}

    const startRedirectFlow = () => {
      const redirectUri = encodeURIComponent(window.location.origin);
      const scope = encodeURIComponent('openid email profile');
      window.location.href =
        `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}` +
        `&redirect_uri=${redirectUri}&response_type=token&scope=${scope}&prompt=select_account`;
    };

    setIsLoading(true);
    try {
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

        const result = await completeGoogleFlow({ accessToken }, flow);
        setIsLoading(false);
        return result;
      }

      startRedirectFlow();
      return { success: false, message: 'Redirecting to Google...' };
    } catch (err: any) {
      setIsLoading(false);
      return { success: false, message: err?.message || 'Google sign-in failed' };
    }
  };

  const completeGoogleSignup = async (payload: {
    username: string;
    fullName: string;
    password: string;
    location?: UserLocationPayload | null;
  }): Promise<AuthResult> => {
    if (!pendingGoogleProfile?.verificationToken) {
      return {
        success: false,
        message: 'Google verification session expired. Please tap Sign up with Google again.',
      };
    }

    setIsLoading(true);
    try {
      const res = await api.post('/auth/google-signup-complete', {
        verificationToken: pendingGoogleProfile.verificationToken,
        username: payload.username,
        fullName: payload.fullName,
        password: payload.password,
        location: payload.location || null,
      });

      if (res.data?.success && res.data?.user && res.data?.tokens?.accessToken) {
        applySession(res.data.user, res.data.tokens.accessToken, true);
        return { success: true };
      }

      return { success: false, message: res.data?.message || 'Failed to complete Google sign-up' };
    } catch (err: any) {
      return {
        success: false,
        message: err?.response?.data?.message || 'Failed to complete Google sign-up',
      };
    } finally {
      setIsLoading(false);
    }
  };

  const clearPendingGoogle = () => {
    setPendingGoogleProfile(null);
    setGoogleAuthNotice(null);
  };

  const clearPendingAccountChoice = () => {
    setPendingAccountChoice(null);
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    setAuthToken(null);
    setIsGoogleSession(false);
    setPendingGoogleProfile(null);
    setGoogleAuthNotice(null);
    setPendingAccountChoice(null);
    clearStoredSession();
  };

  useEffect(() => {
    setSessionRevokedHandler(() => {
      logout();
    });
    return () => setSessionRevokedHandler(null);
  }, []);

  useEffect(() => {
    if (!user?.id || !token) return;
    const socket = getSyncSocket();
    const onRevoked = () => {
      logout();
    };
    socket.on('auth:session_revoked', onRevoked);
    return () => {
      socket.off('auth:session_revoked', onRevoked);
    };
  }, [user?.id, token]);

  const updateUser = (updated: Partial<User>) => {
    setUser((prev) => {
      const next = prev ? { ...prev, ...updated } : null;
      if (next && token) {
        saveStoredSession(next, token, isGoogleSession);
      }
      return next;
    });
  };

  const setSessionToken = (newToken: string) => {
    setToken(newToken);
    setAuthToken(newToken);
    if (user) {
      saveStoredSession(user, newToken, isGoogleSession);
    }
  };

  const refreshUser = async () => {
    try {
      const res = await api.get('/auth/me');
      if (res.data?.success) {
        setUser(res.data.user);
        if (token) {
          saveStoredSession(res.data.user, token, isGoogleSession);
        }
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
        pendingGoogleProfile,
        googleAuthNotice,
        pendingAccountChoice,
        login,
        selectAccount,
        sendSignupOtp,
        register,
        startGoogleAuth,
        completeGoogleSignup,
        clearPendingGoogle,
        clearPendingAccountChoice,
        logout,
        updateUser,
        setSessionToken,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
