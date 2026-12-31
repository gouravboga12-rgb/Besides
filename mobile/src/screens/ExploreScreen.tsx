import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  TextInput,
  ScrollView,
  Dimensions,
  Platform,
  Animated,
  PanResponder,
  Switch,
  Pressable,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Location from 'expo-location';
import { WebView } from 'react-native-webview';
import {
  Radio,
  Map as MapIcon,
  Users,
  Compass,
  Search,
  Bell,
  MapPin,
  Shield,
  Plus,
  Minus,
  Crosshair,
  Navigation,
  SlidersHorizontal,
  MessageCircle,
  UserCheck,
  Check,
  CheckCircle,
  X,
  BadgeCheck,
  UserPlus,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import api, { cancelFollowRequestApi, followUser, getSyncSocket, unfollowUser } from '../services/api';
import {
  LocationAutocompleteField,
  SelectedLocationValue,
} from '../components/LocationAutocompleteField';
import { reverseGeocodeCoords } from '../utils/location';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface ExploreScreenProps {
  isVisible?: boolean;
  refreshKey?: number;
  onOpenProfile?: (userId: string) => void;
  onOpenChat?: () => void;
  onMessageUser?: (userId: string) => void;
  onOpenNotifications?: () => void;
  onOpenSearch?: () => void;
  onSelectVideo?: (video: any) => void;
  onOpenLocationPicker?: () => void;
  onFollowChanged?: () => void;
}

export const ExploreScreen: React.FC<ExploreScreenProps> = ({
  isVisible = true,
  refreshKey = 0,
  onOpenProfile,
  onOpenChat,
  onMessageUser,
  onOpenNotifications,
  onOpenSearch,
  onSelectVideo,
  onOpenLocationPicker,
  onFollowChanged,
}) => {
  const { colors, isDark } = useTheme();
  const { user: authUser, updateUser } = useAuth();

  // Top header toggle: 'following' | 'for_you'
  const [headerFeedTab, setHeaderFeedTab] = useState<'following' | 'for_you'>('for_you');

  // Main 3-segment switcher: 'nearby' | 'map' | 'people'
  const [segmentTab, setSegmentTab] = useState<'nearby' | 'map' | 'people'>('nearby');

  // Location discovery permission state (ask permission first before showing map/nearby people)
  const [isLocationEnabled, setIsLocationEnabled] = useState(false);

  // Filter distance (synced dynamically from admin Maps Management config)
  const [distanceFilter, setDistanceFilter] = useState('Within 100 m');
  const userPickedRadiusRef = useRef(false);
  const distanceFilterRef = useRef(distanceFilter);
  distanceFilterRef.current = distanceFilter;
  const [mapsGloballyEnabled, setMapsGloballyEnabled] = useState(true);
  const [radiusOptions, setRadiusOptions] = useState<
    Array<{ id: string; label: string; radiusMeters: number; mapboxZoom: number }>
  >([
    { id: 'def-100', label: 'Within 100 m', radiusMeters: 100, mapboxZoom: 16.2 },
    { id: 'def-200', label: 'Within 200 m', radiusMeters: 200, mapboxZoom: 15.6 },
    { id: 'def-1k', label: 'Within 1 km', radiusMeters: 1000, mapboxZoom: 14.3 },
    { id: 'def-2k', label: 'Within 2 km', radiusMeters: 2000, mapboxZoom: 13.5 },
  ]);
  const [isDiscoverable, setIsDiscoverable] = useState(true);
  const [showDiscoverySettings, setShowDiscoverySettings] = useState(false);
  const [mapLayer, setMapLayer] = useState<'satellite' | 'streets'>('streets');
  const [selectedLocationMeta, setSelectedLocationMeta] = useState<SelectedLocationValue | null>(() =>
    authUser?.userLocation
      ? {
        latitude: authUser.userLocation.latitude,
        longitude: authUser.userLocation.longitude,
        address: authUser.userLocation.address || null,
        city: authUser.userLocation.city || null,
        state: authUser.userLocation.state || null,
        country: authUser.userLocation.country || null,
      }
      : null
  );
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number }>(() => ({
    lat: authUser?.userLocation?.latitude ?? 17.4435,
    lng: authUser?.userLocation?.longitude ?? 78.3772,
  }));
  const [nearbyPeople, setNearbyPeople] = useState<any[]>([]);
  const [nearbyVideos, setNearbyVideos] = useState<any[]>([]);
  const [allCreators, setAllCreators] = useState<any[]>([]);
  const [showLocationSearchBox, setShowLocationSearchBox] = useState(false);
  const [exploreToast, setExploreToast] = useState<string | null>(null);
  const exploreToastTimerRef = useRef<any>(null);
  const mapIframeRef = useRef<any>(null);
  const nativeWebViewRef = useRef<any>(null);
  const lastLiveCoordsRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastProfileSyncAtRef = useRef<number>(0);
  const manualOverrideRef = useRef<boolean>(false);
  const initialMapConfigRef = useRef({
    lat: authUser?.userLocation?.latitude ?? 17.4435,
    lng: authUser?.userLocation?.longitude ?? 78.3772,
    zoom: 16.2,
    radiusMeters: 100,
  });
  // Session-stable randomized offsets & approximate distances so exact user locations are never shown
  const randomOffsetsRef = useRef<Record<string, { angleRad: number; ratio: number }>>({});
  const randomDistancesRef = useRef<Record<string, number>>({});

  const showExploreToast = (msg: string) => {
    setExploreToast(msg);
    if (exploreToastTimerRef.current) clearTimeout(exploreToastTimerRef.current);
    exploreToastTimerRef.current = setTimeout(() => setExploreToast(null), 2400);
  };

  useEffect(() => {
    if (authUser?.userLocation?.latitude && authUser?.userLocation?.longitude) {
      setUserCoords({
        lat: authUser.userLocation.latitude,
        lng: authUser.userLocation.longitude,
      });
      setSelectedLocationMeta({
        latitude: authUser.userLocation.latitude,
        longitude: authUser.userLocation.longitude,
        address: authUser.userLocation.address || null,
        city: authUser.userLocation.city || null,
        state: authUser.userLocation.state || null,
        country: authUser.userLocation.country || null,
      });
    }
  }, [
    authUser?.userLocation?.latitude,
    authUser?.userLocation?.longitude,
    authUser?.userLocation?.city,
    authUser?.userLocation?.address,
  ]);

  const parseRadiusMeters = (label: string) => {
    const matched = radiusOptions.find((o) => o.label === label);
    if (matched) return matched.radiusMeters;
    const kmMatch = label.match(/(\d+(?:\.\d+)?)\s*km/i);
    if (kmMatch) return Math.round(parseFloat(kmMatch[1]) * 1000);
    const mMatch = label.match(/(\d+)\s*m/i);
    if (mMatch) return parseInt(mMatch[1], 10);
    return 100;
  };

  const radiusToMapboxZoom = (label: string) => {
    const matched = radiusOptions.find((o) => o.label === label);
    if (matched?.mapboxZoom) return matched.mapboxZoom;
    const meters = parseRadiusMeters(label);
    if (meters <= 150) return 16.2;
    if (meters <= 350) return 15.6;
    if (meters <= 1200) return 14.3;
    if (meters <= 3000) return 13.5;
    if (meters <= 6000) return 12.2;
    return 11.0;
  };

  useEffect(() => {
    let mounted = true;
    const syncMapsConfig = () => {
      api
        .get('/app/config', { params: { _t: Date.now() } })
        .then((res) => {
          if (!mounted) return;
          const mapsCfg = res.data?.maps;
          if (!mapsCfg) return;
          if (typeof mapsCfg.isEnabled === 'boolean') {
            setMapsGloballyEnabled(mapsCfg.isEnabled);
          }
          if (Array.isArray(mapsCfg.radiusOptions) && mapsCfg.radiusOptions.length > 0) {
            const sorted = [...mapsCfg.radiusOptions].sort(
              (a: any, b: any) => Number(a.radiusMeters) - Number(b.radiusMeters)
            );
            setRadiusOptions(sorted);
            const defMatch =
              sorted.find((o: any) => Number(o.radiusMeters) === Number(mapsCfg.defaultRadiusMeters)) ||
              sorted[0];
            const currentStillValid = sorted.some((o: any) => o.label === distanceFilterRef.current);
            if (defMatch && (!userPickedRadiusRef.current || !currentStillValid)) {
              setDistanceFilter(defMatch.label);
              initialMapConfigRef.current.radiusMeters = defMatch.radiusMeters;
              if (defMatch.mapboxZoom) {
                initialMapConfigRef.current.zoom = defMatch.mapboxZoom;
              }
            }
          }
        })
        .catch(() => { });
    };

    syncMapsConfig();
    let sock: any;
    try {
      sock = getSyncSocket();
      sock.on('admin:maps_updated', syncMapsConfig);
    } catch { }
    return () => {
      mounted = false;
      try {
        sock?.off('admin:maps_updated', syncMapsConfig);
      } catch { }
    };
  }, [isVisible]);

  const postToMapboxIframe = (payload: any) => {
    try {
      if (Platform.OS === 'web') {
        mapIframeRef.current?.contentWindow?.postMessage(payload, '*');
      } else {
        nativeWebViewRef.current?.postMessage(JSON.stringify(payload));
      }
    } catch { }
  };

  const applyLocationSelection = (loc: SelectedLocationValue | null) => {
    if (!loc) return;
    manualOverrideRef.current = true;
    setSelectedLocationMeta(loc);
    setUserCoords({ lat: loc.latitude, lng: loc.longitude });
    setShowLocationSearchBox(false);
    postToMapboxIframe({
      type: 'flyTo',
      lat: loc.latitude,
      lng: loc.longitude,
      zoom: radiusToMapboxZoom(distanceFilter),
      label: loc.city || loc.address || 'Selected Location',
    });
    api.put('/users/profile', { location: loc }).catch(() => { });
    if (updateUser) {
      updateUser({ userLocation: loc });
    }
    showExploreToast(`Location: ${loc.city || loc.address || 'Updated'}`);
  };

  const distanceMetersBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
    const R = 6371000;
    const dLat = ((b.lat - a.lat) * Math.PI) / 180;
    const dLng = ((b.lng - a.lng) * Math.PI) / 180;
    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);
    const h =
      sinLat * sinLat +
      Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * sinLng * sinLng;
    return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  };

  const applyLiveGpsCoords = async (lat: number, lng: number, forceFly = false) => {
    if (!forceFly && manualOverrideRef.current) return;
    const prev = lastLiveCoordsRef.current;
    const movedMeters = prev ? distanceMetersBetween(prev, { lat, lng }) : Infinity;
    if (!forceFly && movedMeters < 8) return;

    lastLiveCoordsRef.current = { lat, lng };
    setUserCoords({ lat, lng });
    postToMapboxIframe({
      type: 'flyTo',
      lat,
      lng,
      zoom: radiusToMapboxZoom(distanceFilter),
      radiusMeters: parseRadiusMeters(distanceFilter),
      label: 'Current Location',
    });

    const now = Date.now();
    if (forceFly || movedMeters >= 40 || now - lastProfileSyncAtRef.current > 15000) {
      lastProfileSyncAtRef.current = now;
      const resolved = await reverseGeocodeCoords(lat, lng);
      setSelectedLocationMeta(resolved);
      api.put('/users/profile', { location: resolved }).catch(() => { });
      if (updateUser) {
        updateUser({ userLocation: resolved });
      }
    }
  };

  const requestLiveLocation = async () => {
    manualOverrideRef.current = false;
    if (Platform.OS !== 'web') {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== 'granted') return;
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        await applyLiveGpsCoords(pos.coords.latitude, pos.coords.longitude, true);
      } catch { }
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void applyLiveGpsCoords(pos.coords.latitude, pos.coords.longitude, true);
        },
        () => { },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    }
  };

  useEffect(() => {
    if (!isVisible) return;
    void requestLiveLocation();

    if (!isLocationEnabled) return;

    let watchId: number | null = null;
    let nativeSub: Location.LocationSubscription | null = null;
    let cancelled = false;

    if (Platform.OS !== 'web') {
      (async () => {
        try {
          const perm = await Location.requestForegroundPermissionsAsync();
          if (perm.status !== 'granted' || cancelled) return;
          nativeSub = await Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.High,
              distanceInterval: 5,
              timeInterval: 4000,
            },
            (pos) => {
              void applyLiveGpsCoords(pos.coords.latitude, pos.coords.longitude, false);
            }
          );
        } catch { }
      })();
    } else if (typeof navigator !== 'undefined' && navigator.geolocation) {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          void applyLiveGpsCoords(pos.coords.latitude, pos.coords.longitude, false);
        },
        () => { },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 2000 }
      );
    }

    return () => {
      cancelled = true;
      if (watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId);
      }
      if (nativeSub) {
        nativeSub.remove();
      }
    };
  }, [isVisible, isLocationEnabled]);

  useEffect(() => {
    if (!isVisible) return;
    api
      .get('/explore', { params: { tab: 'users', _t: Date.now() } })
      .then((res) => {
        const list = Array.isArray(res.data?.users) ? res.data.users : [];
        setAllCreators(
          list
            .filter((u: any) => u.id !== authUser?.id)
            .map((u: any) => ({
              id: u.id,
              username: u.username,
              fullName: u.fullName || u.username,
              avatarUrl: u.avatarUrl || '',
              isInitialAvatar: !u.avatarUrl,
              initial: (u.fullName || u.username || 'U').charAt(0).toUpperCase(),
              bio: u.bio || '',
              accountType: u.accountType || 'public',
              followerCount: u.followerCount ?? 0,
              followingCount: u.followingCount ?? 0,
              momentsCount: u._count?.videos ?? 0,
              relationshipStatus: u.relationshipStatus || (u.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING'),
              requestId: u.requestId || null,
              isFollowing: Boolean(u.isFollowing),
              distanceLabel: 'Across Besides',
              shortDistance: 'Creator',
            }))
        );
      })
      .catch(() => { });
  }, [authUser?.id, isVisible, refreshKey]);

  useEffect(() => {
    if (!isVisible) return;
    if (!isLocationEnabled || !isDiscoverable) {
      setNearbyPeople([]);
      return;
    }
    const radiusMeters = parseRadiusMeters(distanceFilter);
    api
      .post('/maps/nearby', {
        latitude: userCoords.lat,
        longitude: userCoords.lng,
        radiusMeters,
        ...(selectedLocationMeta?.city ? { city: selectedLocationMeta.city } : {}),
        ...(selectedLocationMeta?.address ? { address: selectedLocationMeta.address } : {}),
        ...(selectedLocationMeta?.state ? { state: selectedLocationMeta.state } : {}),
        ...(selectedLocationMeta?.country ? { country: selectedLocationMeta.country } : {}),
      })
      .then((res) => {
        const rawList = Array.isArray(res.data?.nearbyUsers) ? res.data.nearbyUsers : [];
        const vList = Array.isArray(res.data?.nearbyVideos) ? res.data.nearbyVideos : [];
        setNearbyVideos(vList);
        const seenIds = new Set<string>();
        const list = rawList.filter((u: any) => {
          if (!u?.id || seenIds.has(u.id)) return false;
          seenIds.add(u.id);
          return true;
        });
        setNearbyPeople(
          list.map((u: any) => {
            if (!randomDistancesRef.current[u.id]) {
              const bucket = [15, 25, 40, 55, 70, 85];
              randomDistancesRef.current[u.id] = bucket[Math.floor(Math.random() * bucket.length)];
            }
            const approxMeters = randomDistancesRef.current[u.id];
            return {
              id: u.id,
              username: u.username,
              fullName: u.fullName || u.username,
              avatarUrl: u.avatarUrl || '',
              isInitialAvatar: !u.avatarUrl,
              initial: (u.fullName || u.username || 'U').charAt(0).toUpperCase(),
              bio: u.bio || '',
              accountType: u.accountType || 'public',
              followerCount: u.followerCount ?? 0,
              followingCount: u.followingCount ?? 0,
              momentsCount: u.momentsCount ?? 0,
              city: u.city || null,
              distanceMeters: approxMeters,
              angleDegrees: u.angleDegrees ?? 0,
              relationshipStatus: u.relationshipStatus || (u.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING'),
              requestId: u.requestId || null,
              isFollowing: Boolean(u.isFollowing),
              distanceLabel: `~${approxMeters} m away`,
              shortDistance: `~${approxMeters} m`,
            };
          })
        );
      })
      .catch(() => { });
  }, [userCoords.lat, userCoords.lng, selectedLocationMeta?.city, distanceFilter, isLocationEnabled, isDiscoverable, isVisible, refreshKey]);

  const handleFollowTogglePerson = async (person: any) => {
    if (!person?.id) return;
    const curStatus = person.relationshipStatus || (person.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING');
    const patchPerson = (p: any, next: Partial<any>) => (p.id === person.id ? { ...p, ...next } : p);

    try {
      if (curStatus === 'FOLLOWING' || curStatus === 'MUTUAL') {
        const r = await unfollowUser(person.id);
        const upd = {
          isFollowing: false,
          relationshipStatus: r.relationshipStatus || 'NOT_FOLLOWING',
          requestId: null,
          followerCount: r.followerCount ?? person.followerCount,
        };
        setNearbyPeople((prev) => prev.map((p) => patchPerson(p, upd)));
        setAllCreators((prev) => prev.map((p) => patchPerson(p, upd)));
        setSelectedUser((prev: any) => (prev && prev.id === person.id ? { ...prev, ...upd } : prev));
        onFollowChanged?.();
        showExploreToast(`Unfollowed @${person.username}`);
      } else if (curStatus === 'REQUESTED' && person.requestId) {
        await cancelFollowRequestApi(person.requestId);
        const upd = { isFollowing: false, relationshipStatus: 'NOT_FOLLOWING', requestId: null };
        setNearbyPeople((prev) => prev.map((p) => patchPerson(p, upd)));
        setAllCreators((prev) => prev.map((p) => patchPerson(p, upd)));
        setSelectedUser((prev: any) => (prev && prev.id === person.id ? { ...prev, ...upd } : prev));
        onFollowChanged?.();
        showExploreToast(`Cancelled request to @${person.username}`);
      } else {
        const r = await followUser(person.id);
        const upd = {
          isFollowing: Boolean(r.isFollowing),
          relationshipStatus: r.relationshipStatus || (r.isFollowing ? 'FOLLOWING' : 'REQUESTED'),
          requestId: r.requestId || null,
          followerCount: r.followerCount ?? person.followerCount,
        };
        setNearbyPeople((prev) => prev.map((p) => patchPerson(p, upd)));
        setAllCreators((prev) => prev.map((p) => patchPerson(p, upd)));
        setSelectedUser((prev: any) => (prev && prev.id === person.id ? { ...prev, ...upd } : prev));
        onFollowChanged?.();
        showExploreToast(r.isFollowing ? `✓ Following @${person.username}` : `Requested @${person.username}`);
      }
    } catch { }
  };

  // Dynamic radar radius and avatar spacing according to selected distance
  const getDistanceMetrics = () => {
    const meters = parseRadiusMeters(distanceFilter);
    if (meters <= 250) return { radarSize: 170, waveSize: 260, baseRadius: 85 };
    if (meters <= 750) return { radarSize: 220, waveSize: 330, baseRadius: 110 };
    if (meters <= 3000) return { radarSize: 270, waveSize: 400, baseRadius: 135 };
    return { radarSize: 320, waveSize: 470, baseRadius: 160 };
  };

  const { radarSize, waveSize, baseRadius } = getDistanceMetrics();

  // Selected user for map pin highlight & profile preview bottom sheet
  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const selectedUserRef = useRef<any | null>(null);
  selectedUserRef.current = selectedUser;

  // Search mode toggle
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Interactive Map State & Pan/Zoom Animations
  const [mapZoom, setMapZoom] = useState(1.0);
  const currentZoomRef = useRef(1.0);
  currentZoomRef.current = mapZoom;

  const initialPinchDist = useRef<number | null>(null);
  const initialPinchZoom = useRef<number>(1.0);

  const zoomAnim = useRef(new Animated.Value(1.0)).current;
  const panAnim = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const panOffset = useRef({ x: 0, y: 0 });

  // Map PanResponder for smooth dragging/panning and 2-finger hand pinch-to-zoom
  const mapPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: (evt) => {
        // Immediate grab for multi-touch (pinch)
        return (evt.nativeEvent.touches?.length || 0) >= 2;
      },
      onMoveShouldSetPanResponder: (evt, gestureState) => {
        const touches = evt.nativeEvent.touches?.length || 0;
        return touches >= 2 || Math.abs(gestureState.dx) > 3 || Math.abs(gestureState.dy) > 3;
      },
      onPanResponderGrant: (evt) => {
        // Dismiss selected user preview card when interacting with the map
        if (selectedUserRef.current) {
          setSelectedUser(null);
        }
        const touches = evt.nativeEvent.touches;
        if (touches && touches.length >= 2) {
          const dist = Math.hypot(
            touches[0].pageX - touches[1].pageX,
            touches[0].pageY - touches[1].pageY
          );
          initialPinchDist.current = dist;
          initialPinchZoom.current = currentZoomRef.current;
        } else {
          panAnim.setOffset({
            x: panOffset.current.x,
            y: panOffset.current.y,
          });
          panAnim.setValue({ x: 0, y: 0 });
        }
      },
      onPanResponderMove: (evt, gestureState) => {
        const touches = evt.nativeEvent.touches;
        if (touches && touches.length >= 2) {
          // Hand pinch zoom gesture (2 fingers)
          const dist = Math.hypot(
            touches[0].pageX - touches[1].pageX,
            touches[0].pageY - touches[1].pageY
          );
          if (initialPinchDist.current === null) {
            initialPinchDist.current = dist;
            initialPinchZoom.current = currentZoomRef.current;
          } else if (initialPinchDist.current > 0) {
            const scaleFactor = dist / initialPinchDist.current;
            const newZoom = Math.min(Math.max(initialPinchZoom.current * scaleFactor, 0.5), 3.0);
            zoomAnim.setValue(newZoom);
            setMapZoom(newZoom);
          }
        } else if (!touches || touches.length === 1) {
          initialPinchDist.current = null;
          panAnim.setValue({ x: gestureState.dx, y: gestureState.dy });
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        initialPinchDist.current = null;
        panAnim.flattenOffset();
        panOffset.current = {
          x: panOffset.current.x + gestureState.dx,
          y: panOffset.current.y + gestureState.dy,
        };
        // If it was a quick tap on the map (minimal movement) and selectedUser was open, dismiss
        if (selectedUserRef.current && Math.hypot(gestureState.dx, gestureState.dy) < 6) {
          setSelectedUser(null);
        }
      },
      onPanResponderTerminate: () => {
        initialPinchDist.current = null;
      },
    })
  ).current;

  const hasPromptedLocationInExploreRef = useRef(false);

  // Ask for location only when user opens Explore -> Nearby and has no saved location
  useEffect(() => {
    if (!isVisible || segmentTab !== 'nearby' || hasPromptedLocationInExploreRef.current) return;
    if (authUser?.userLocation?.latitude && authUser?.userLocation?.longitude) {
      hasPromptedLocationInExploreRef.current = true;
      return;
    }
    hasPromptedLocationInExploreRef.current = true;
    onOpenLocationPicker?.();
  }, [isVisible, segmentTab, authUser?.userLocation?.latitude, authUser?.userLocation?.longitude]);

  // Sync Mapbox center/zoom & creator pins dynamically whenever location or nearby list changes
  useEffect(() => {
    postToMapboxIframe({
      type: 'flyTo',
      lat: userCoords.lat,
      lng: userCoords.lng,
      zoom: radiusToMapboxZoom(distanceFilter),
      radiusMeters: parseRadiusMeters(distanceFilter),
      label: selectedLocationMeta?.city || selectedLocationMeta?.address || 'Active Area',
    });
  }, [userCoords.lat, userCoords.lng, distanceFilter]);

  const syncMapboxUsers = () => {
    const activeRadius = parseRadiusMeters(distanceFilter);
    const markersPayload = isLocationEnabled && isDiscoverable
      ? nearbyPeople.slice(0, 25).map((u) => {
        if (!randomOffsetsRef.current[u.id]) {
          randomOffsetsRef.current[u.id] = {
            angleRad: Math.random() * Math.PI * 2,
            ratio: 0.28 + Math.random() * 0.58,
          };
        }
        const { angleRad, ratio } = randomOffsetsRef.current[u.id];
        const baseDist = Math.min(activeRadius * 0.88, Math.max(25, Number(u.distanceMeters) || activeRadius * 0.5));
        const dist = Math.max(20, Math.min(activeRadius * 0.88, baseDist * ratio + activeRadius * 0.12));
        const latOffset = (dist * Math.cos(angleRad)) / 111320;
        const cosLat = Math.max(0.2, Math.cos((userCoords.lat * Math.PI) / 180));
        const lngOffset = (dist * Math.sin(angleRad)) / (111320 * cosLat);
        return {
          id: u.id,
          username: u.username,
          fullName: u.fullName,
          initial: u.initial,
          avatarUrl: u.avatarUrl || '',
          lat: userCoords.lat + latOffset,
          lng: userCoords.lng + lngOffset,
          distanceLabel: u.shortDistance || 'Nearby',
        };
      })
      : [];
    postToMapboxIframe({
      type: 'setUsers',
      users: markersPayload,
      radiusMeters: activeRadius,
      center: {
        lat: userCoords.lat,
        lng: userCoords.lng,
        label: selectedLocationMeta?.city || selectedLocationMeta?.address || 'You',
        avatarUrl: authUser?.profile?.avatarUrl || '',
        initial: (authUser?.fullName || authUser?.username || 'Y').charAt(0).toUpperCase(),
      },
    });
  };

  useEffect(() => {
    syncMapboxUsers();
  }, [nearbyPeople, isLocationEnabled, isDiscoverable, userCoords.lat, userCoords.lng, distanceFilter, authUser?.profile?.avatarUrl]);

  const handleMapboxPayload = (data: any) => {
    if (data?.type === 'BESIDES_SELECT_USER' && data?.userId) {
      const match = nearbyPeople.find((p) => p.id === data.userId);
      if (match) setSelectedUser(match);
    } else if (data?.type === 'BESIDES_MAP_READY') {
      postToMapboxIframe({
        type: 'flyTo',
        lat: userCoords.lat,
        lng: userCoords.lng,
        zoom: radiusToMapboxZoom(distanceFilter),
        radiusMeters: parseRadiusMeters(distanceFilter),
        label: selectedLocationMeta?.city || 'Selected Location',
        avatarUrl: authUser?.profile?.avatarUrl || '',
        initial: (authUser?.fullName || authUser?.username || 'Y').charAt(0).toUpperCase(),
      });
      syncMapboxUsers();
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onMsg = (ev: MessageEvent) => handleMapboxPayload(ev.data);
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [nearbyPeople, userCoords.lat, userCoords.lng, distanceFilter, selectedLocationMeta?.city]);

  // Zoom In (+)
  const handleZoomIn = () => {
    postToMapboxIframe({ type: 'zoomIn' });
  };

  // Zoom Out (-)
  const handleZoomOut = () => {
    postToMapboxIframe({ type: 'zoomOut' });
  };

  // Recenter (⌖)
  const handleRecenter = () => {
    postToMapboxIframe({
      type: 'flyTo',
      lat: userCoords.lat,
      lng: userCoords.lng,
      zoom: radiusToMapboxZoom(distanceFilter),
      radiusMeters: parseRadiusMeters(distanceFilter),
      label: selectedLocationMeta?.city || 'Current Location',
    });
  };

  // Cycle distance filter across admin-configured radius options (sorted ascending)
  const cycleDistance = () => {
    if (radiusOptions.length === 0) return;
    userPickedRadiusRef.current = true;
    const idx = radiusOptions.findIndex((o) => o.label === distanceFilter);
    const nextIdx = idx >= 0 ? (idx + 1) % radiusOptions.length : 0;
    setDistanceFilter(radiusOptions[nextIdx].label);
  };

  const handleEnableLocation = () => {
    setIsLocationEnabled(true);
    setIsDiscoverable(true);
    requestLiveLocation();
    onOpenLocationPicker?.();
    api.post('/maps/visibility', { enabled: true }).catch(() => { });
  };

  // Only reveal nearby people if location discovery is enabled and discoverable!
  const isLocationActive = isLocationEnabled && isDiscoverable;

  const filterByHeaderAndSearch = (list: any[]) =>
    list.filter((p) => {
      if (headerFeedTab === 'following' && !p.isFollowing) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        p.fullName.toLowerCase().includes(q) ||
        p.username.toLowerCase().includes(q)
      );
    });

  const filteredPeople = isLocationActive ? filterByHeaderAndSearch(nearbyPeople) : [];
  const filteredDirectory = filterByHeaderAndSearch(
    allCreators.filter((c) => !nearbyPeople.some((n) => n.id === c.id))
  );

  const isMapVisible = isLocationEnabled && (segmentTab === 'nearby' || segmentTab === 'map');

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Floating Top Chrome (Transparent over Map on Nearby & Map tabs) */}
      <View
        style={
          isMapVisible
            ? {
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              zIndex: 90,
              backgroundColor: 'transparent',
            }
            : undefined
        }
        pointerEvents="box-none"
      >
        {isMapVisible && (
          <LinearGradient
            colors={['rgba(11, 8, 20, 0.72)', 'rgba(11, 8, 20, 0.25)', 'transparent']}
            style={StyleSheet.absoluteFillObject}
            pointerEvents="none"
          />
        )}
        {/* Top header removed on Explore/Maps page per UI update */}

        {/* Optional Search Bar Input */}
        {showSearchBar && (
          <View style={styles.searchBarContainer}>
            <Search size={16} color="#94A3B8" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search nearby users, hashtags, places..."
              placeholderTextColor="#64748B"
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus
            />
          </View>
        )}

        {/* 2. THREE-SEGMENT SWITCHER PILL (Nearby | Map | People) */}
        <View style={styles.switcherContainer}>
          <View
            style={[
              styles.switcherTrack,
              !isDark && { backgroundColor: 'rgba(255, 255, 255, 0.94)', borderColor: colors.cardBorder },
            ]}
          >
            {/* A. Nearby Tab */}
            <TouchableOpacity
              style={styles.segmentButton}
              onPress={() => setSegmentTab('nearby')}
              activeOpacity={0.85}
            >
              {segmentTab === 'nearby' ? (
                <LinearGradient
                  colors={[colors.gradientStart, colors.gradientEnd]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.segmentActiveGradient}
                >
                  <Compass size={17} color="#FFFFFF" strokeWidth={2.4} style={{ marginRight: 6 }} />
                  <Text style={styles.segmentActiveText}>Nearby</Text>
                </LinearGradient>
              ) : (
                <View style={styles.segmentInactiveWrapper}>
                  <Compass size={17} color="#94A3B8" strokeWidth={2} style={{ marginRight: 6 }} />
                  <Text style={styles.segmentInactiveText}>Nearby</Text>
                </View>
              )}
            </TouchableOpacity>

            {/* B. Map Tab */}
            <TouchableOpacity
              style={styles.segmentButton}
              onPress={() => setSegmentTab('map')}
              activeOpacity={0.85}
            >
              {segmentTab === 'map' ? (
                <LinearGradient
                  colors={[colors.gradientStart, colors.gradientEnd]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.segmentActiveGradient}
                >
                  <MapIcon size={17} color="#FFFFFF" strokeWidth={2.4} style={{ marginRight: 6 }} />
                  <Text style={styles.segmentActiveText}>Map</Text>
                </LinearGradient>
              ) : (
                <View style={styles.segmentInactiveWrapper}>
                  <MapIcon size={17} color="#94A3B8" strokeWidth={2} style={{ marginRight: 6 }} />
                  <Text style={styles.segmentInactiveText}>Map</Text>
                </View>
              )}
            </TouchableOpacity>

            {/* C. People Tab */}
            <TouchableOpacity
              style={styles.segmentButton}
              onPress={() => setSegmentTab('people')}
              activeOpacity={0.85}
            >
              {segmentTab === 'people' ? (
                <LinearGradient
                  colors={[colors.gradientStart, colors.gradientEnd]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.segmentActiveGradient}
                >
                  <Users size={17} color="#FFFFFF" strokeWidth={2.4} style={{ marginRight: 6 }} />
                  <Text style={styles.segmentActiveText}>People</Text>
                </LinearGradient>
              ) : (
                <View style={styles.segmentInactiveWrapper}>
                  <Users size={17} color="#94A3B8" strokeWidth={2} style={{ marginRight: 6 }} />
                  <Text style={styles.segmentInactiveText}>People</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* 3. SUB-FILTER BADGES (Within 100m • Discoverable) - Shown on Nearby, Map & People once enabled */}
        {isLocationEnabled && (
          <View style={styles.filtersRow}>
            <TouchableOpacity
              style={styles.filterPill}
              onPress={() => setShowDiscoverySettings(true)}
              activeOpacity={0.8}
            >
              <Compass size={13} color={colors.primary} style={{ marginRight: 5 }} />
              <Text style={styles.filterPillText}>{distanceFilter}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.filterPill, { marginLeft: 8 }]}
              onPress={() => setIsDiscoverable(!isDiscoverable)}
              activeOpacity={0.8}
            >
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: isDiscoverable ? '#00F2FE' : '#64748B' },
                ]}
              />
              <Text style={styles.filterPillText}>
                {isDiscoverable ? 'Discoverable' : 'Hidden'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {exploreToast && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: 92,
            alignSelf: 'center',
            zIndex: 140,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            backgroundColor: 'rgba(15, 11, 26, 0.9)',
            paddingHorizontal: 14,
            paddingVertical: 8,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: 'rgba(224, 40, 125, 0.5)',
            shadowColor: '#E0287D',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.35,
            shadowRadius: 10,
            elevation: 8,
          }}
        >
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: '#00F2FE' }} />
          <Text style={{ color: '#F8FAFC', fontSize: 12, fontWeight: '700', letterSpacing: 0.2 }}>
            {exploreToast}
          </Text>
        </View>
      )}

      {/* 3B. INLINE LOCATION SEARCH & AREA DETAILS BAR */}
      {showLocationSearchBox && (
        <View
          style={{
            marginHorizontal: 16,
            marginBottom: 8,
            padding: 12,
            borderRadius: 16,
            backgroundColor: 'rgba(22, 17, 41, 0.96)',
            borderWidth: 1,
            borderColor: 'rgba(0, 242, 254, 0.35)',
            zIndex: 95,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' }}>
              Search Any Location or City
            </Text>
            <TouchableOpacity onPress={() => setShowLocationSearchBox(false)}>
              <X size={16} color="#94A3B8" />
            </TouchableOpacity>
          </View>
          <LocationAutocompleteField
            value={selectedLocationMeta}
            onChange={(loc) => {
              if (loc) applyLocationSelection(loc);
            }}
            placeholder="Search city, area, state (e.g. Mumbai, Bengaluru)..."
          />
          <Text style={{ color: '#94A3B8', fontSize: 11, marginTop: -4 }}>
            Showing {filteredPeople.length} creators & {nearbyVideos.length} Reels within {distanceFilter.replace('Within ', '')} of{' '}
            <Text style={{ color: '#00F2FE', fontWeight: '700' }}>
              {selectedLocationMeta?.city || selectedLocationMeta?.address || `${userCoords.lat.toFixed(3)}, ${userCoords.lng.toFixed(3)}`}
            </Text>
          </Text>
        </View>
      )}

      {/* Location change banner removed — location is changed from header */}

      {/* 4. MAIN CONTENT AREA DEPENDING ON ACTIVE SEGMENT */}
      <View style={styles.contentContainer}>
        {/* ============================================================== */}
        {/* PERMISSION GATE (Ask location permission first on Explore) */}
        {/* ============================================================== */}
        {!isLocationEnabled && (
          <View style={styles.nearbyPermissionContainer}>
            {/* Glowing Center Radar Pin */}
            <View style={styles.radarGraphicWrapper}>
              <View style={styles.radarOuterGlowRing}>
                <View style={styles.radarInnerGlowRing}>
                  <LinearGradient
                    colors={['rgba(224, 40, 125, 0.35)', 'rgba(138, 43, 226, 0.35)']}
                    style={styles.centerIconPill}
                  >
                    <MapPin size={34} color={colors.primary} strokeWidth={2.4} />
                  </LinearGradient>
                </View>
              </View>
            </View>

            {/* Headline & Subtitle */}
            <Text style={[styles.nearbyHeadline, { color: colors.text }]}>People, closer to you.</Text>
            <Text style={styles.nearbySubtitle}>
              Find your community nearby. Your exact location is never shared.
            </Text>

            {/* Enable Location Discovery CTA Button */}
            <TouchableOpacity
              style={styles.enableButtonWrapper}
              onPress={handleEnableLocation}
              activeOpacity={0.88}
            >
              <LinearGradient
                colors={[colors.gradientStart, colors.gradientEnd]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.enableButtonGradient}
              >
                <Crosshair size={18} color="#FFFFFF" strokeWidth={2.6} style={{ marginRight: 8 }} />
                <Text style={styles.enableButtonText}>Enable location discovery</Text>
              </LinearGradient>
            </TouchableOpacity>

            {/* Security note */}
            <View style={styles.privacyNoteRow}>
              <Shield size={14} color="#64748B" style={{ marginRight: 5 }} />
              <Text style={styles.privacyNoteText}>Only while using Besides</Text>
            </View>
          </View>
        )}

        {/* Legacy Nearby list replaced by Nearby Map + Transparent Bottom Overlay */}
        {false && segmentTab === 'nearby' && isLocationEnabled && (
          <View style={styles.nearbyEnabledContainer}>
            <View style={styles.nearbyEnabledHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#22C55E' }} />
                <Text style={styles.nearbyEnabledTitle}>
                  Nearby Connections ({filteredPeople.length})
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSegmentTab('people')}>
                <Text style={[styles.seeAllLink, { color: colors.primary }]}>View List</Text>
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 110 }}>
              {nearbyVideos.length > 0 && (
                <View style={{ marginBottom: 14 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' }}>
                      Reels Near {selectedLocationMeta?.city || 'This Location'} ({nearbyVideos.length})
                    </Text>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                    {nearbyVideos.map((rv) => (
                      <TouchableOpacity
                        key={rv.id}
                        onPress={() => onSelectVideo?.(rv)}
                        activeOpacity={0.85}
                        style={{
                          width: 112,
                          height: 158,
                          borderRadius: 14,
                          overflow: 'hidden',
                          backgroundColor: '#161028',
                          borderWidth: 1,
                          borderColor: 'rgba(224,40,125,0.28)',
                          position: 'relative',
                        }}
                      >
                        {rv.thumbnailUrl ? (
                          <Image source={{ uri: rv.thumbnailUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                        ) : Platform.OS === 'web' && rv.videoUrl ? (
                          // @ts-ignore web video frame preview
                          <video
                            src={`${rv.videoUrl}#t=0.5`}
                            muted
                            playsInline
                            preload="metadata"
                            style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
                          />
                        ) : null}
                        <LinearGradient
                          colors={['transparent', 'rgba(0,0,0,0.85)']}
                          style={StyleSheet.absoluteFillObject}
                          pointerEvents="none"
                        />
                        <View style={{ position: 'absolute', bottom: 7, left: 7, right: 7 }}>
                          <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }} numberOfLines={1}>
                            @{rv.user?.username || 'creator'}
                          </Text>
                          <Text style={{ color: '#CBD5E1', fontSize: 10 }} numberOfLines={1}>
                            {rv.locationName || rv.caption}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}

              {filteredPeople.map((person) => {
                const isFollowingPerson = Boolean(person.isFollowing);
                const isRequested = person.relationshipStatus === 'REQUESTED';
                return (
                  <TouchableOpacity
                    key={person.id}
                    style={[
                      styles.peopleCard,
                      {
                        backgroundColor: 'rgba(22, 16, 40, 0.86)',
                        borderColor: 'rgba(224, 40, 125, 0.24)',
                        borderWidth: 1,
                        borderRadius: 18,
                      },
                    ]}
                    onPress={() => onOpenProfile && onOpenProfile(person.id)}
                    activeOpacity={0.85}
                  >
                    <View style={styles.peopleCardLeft}>
                      <LinearGradient
                        colors={['#EC4899', '#8B5CF6', '#06B6D4']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={{
                          width: 50,
                          height: 50,
                          borderRadius: 25,
                          padding: 2,
                          marginRight: 12,
                          alignItems: 'center',
                          justifyContent: 'center',
                          position: 'relative',
                        }}
                      >
                        {person.isInitialAvatar ? (
                          <View
                            style={[
                              styles.avatarInitialCircle,
                              {
                                width: 46,
                                height: 46,
                                borderRadius: 23,
                                marginRight: 0,
                                backgroundColor: '#1F1937',
                                borderWidth: 0,
                              },
                            ]}
                          >
                            <Text style={[styles.avatarInitialLetter, { color: '#FFFFFF' }]}>
                              {person.initial}
                            </Text>
                          </View>
                        ) : (
                          <Image
                            source={{ uri: person.avatarUrl }}
                            style={{
                              width: 46,
                              height: 46,
                              borderRadius: 23,
                              backgroundColor: '#1F1937',
                            }}
                          />
                        )}
                        <View
                          style={{
                            position: 'absolute',
                            bottom: 1,
                            right: 1,
                            width: 11,
                            height: 11,
                            borderRadius: 6,
                            backgroundColor: '#22C55E',
                            borderWidth: 2,
                            borderColor: '#161028',
                          }}
                        />
                      </LinearGradient>
                      <View style={styles.peopleMeta}>
                        <View style={styles.nameRow}>
                          <Text style={[styles.fullNameText, { color: colors.text }]}>{person.fullName}</Text>
                        </View>
                        <Text style={[styles.usernameText, { color: colors.textSecondary }]}>@{person.username}</Text>
                        <Text style={{ color: '#22C55E', fontSize: 11, fontWeight: '700', marginTop: 2 }}>
                          {person.distanceLabel || 'Nearby'}
                        </Text>
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <TouchableOpacity
                        onPress={() => handleFollowTogglePerson(person)}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 12,
                          backgroundColor: isFollowingPerson
                            ? 'rgba(34,197,94,0.18)'
                            : isRequested
                              ? 'rgba(245,158,11,0.18)'
                              : 'rgba(224,40,125,0.16)',
                          borderWidth: 1,
                          borderColor: isFollowingPerson ? '#22C55E' : isRequested ? '#F59E0B' : '#EC4899',
                        }}
                      >
                        <Text style={{ color: isDark ? '#FFFFFF' : (isFollowingPerson ? '#15803D' : isRequested ? '#92400E' : '#BE185D'), fontSize: 11, fontWeight: '700' }}>
                          {isFollowingPerson
                            ? 'Following'
                            : isRequested
                              ? 'Requested'
                              : person.relationshipStatus === 'FOLLOWED_BY'
                                ? 'Follow Back'
                                : '+ Follow'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => (onMessageUser ? onMessageUser(person.id) : onOpenChat && onOpenChat())}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 16,
                          backgroundColor: 'rgba(255,255,255,0.08)',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <MessageCircle size={15} color="#FFFFFF" />
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* ============================================================== */}
        {/* TAB 1 & 2: NEARBY (Map + Transparent Strip) & MAP (Map Only)   */}
        {/* ============================================================== */}
        {isLocationEnabled && (segmentTab === 'nearby' || segmentTab === 'map') && (() => {
          const mapboxHtml = `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link href="https://api.mapbox.com/mapbox-gl-js/v3.6.0/mapbox-gl.css" rel="stylesheet" />
  <style>
    html,body,#map{margin:0;padding:0;width:100%;height:100%;background:#0A0718;overflow:hidden;touch-action:none;font-family:-apple-system,BlinkMacSystemFont,sans-serif;}
    .center-pin{position:relative;display:flex;align-items:center;justify-content:center;z-index:20;}
    .center-avatar-ring{width:48px;height:48px;border-radius:50%;background:#161028;border:2.5px solid #E0287D;overflow:hidden;display:flex;align-items:center;justify-content:center;box-shadow:0 0 20px rgba(224,40,125,0.75);}
    .center-avatar-ring img{width:100%;height:100%;object-fit:cover;}
    .center-initial{color:#FFFFFF;font-weight:900;font-size:18px;}
    .center-dot-badge{position:absolute;bottom:-4px;width:11px;height:11px;border-radius:50%;background:#E0287D;border:2px solid #0A0718;box-shadow:0 0 8px rgba(224,40,125,0.9);}
    .user-marker{cursor:pointer;display:flex;flex-direction:column;align-items:center;}
    .user-ring{width:38px;height:38px;border-radius:50%;border:2px solid #E0287D;background:#161028;overflow:hidden;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,0.6);}
    .user-ring img{width:100%;height:100%;object-fit:cover;}
    .user-initial{color:#fff;font-weight:800;font-size:14px;}
    .user-tag{margin-top:3px;background:rgba(15,11,26,0.92);color:#fff;padding:2px 7px;border-radius:10px;font-size:10px;font-weight:700;border:1px solid rgba(255,255,255,0.18);white-space:nowrap;}
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://api.mapbox.com/mapbox-gl-js/v3.6.0/mapbox-gl.js"></script>
  <script>
    function sendToApp(payload) {
      try {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        } else if (window.parent && window.parent !== window) {
          window.parent.postMessage(payload, '*');
        }
      } catch (e) {}
    }
    mapboxgl.accessToken = '${process.env.EXPO_PUBLIC_MAPBOX_TOKEN || ''}';
    var map = new mapboxgl.Map({
      container: 'map',
      style: '${mapLayer}' === 'satellite'
        ? 'mapbox://styles/mapbox/satellite-streets-v12'
        : '${isDark ? 'mapbox://styles/mapbox/dark-v11' : 'mapbox://styles/mapbox/light-v11'}',
      center: [${initialMapConfigRef.current.lng}, ${initialMapConfigRef.current.lat}],
      zoom: ${initialMapConfigRef.current.zoom},
      pitch: 0,
      bearing: 0,
      touchZoomRotate: true,
      touchPitch: false,
      attributionControl: false
    });
    var centerEl = document.createElement('div');
    centerEl.className = 'center-pin';
    function renderCenterPin(avatarUrl, initial) {
      centerEl.innerHTML = '';
      var ring = document.createElement('div');
      ring.className = 'center-avatar-ring';
      if (avatarUrl) {
        var img = document.createElement('img');
        img.src = avatarUrl;
        ring.appendChild(img);
      } else {
        var sp = document.createElement('span');
        sp.className = 'center-initial';
        sp.textContent = initial || 'Y';
        ring.appendChild(sp);
      }
      var dot = document.createElement('div');
      dot.className = 'center-dot-badge';
      centerEl.appendChild(ring);
      centerEl.appendChild(dot);
    }
    renderCenterPin('${(authUser?.profile?.avatarUrl || '').replace(/'/g, '')}', '${(authUser?.fullName || authUser?.username || 'Y').charAt(0).toUpperCase()}');
    var centerMarker = new mapboxgl.Marker({ element: centerEl, anchor: 'center' }).setLngLat([${initialMapConfigRef.current.lng}, ${initialMapConfigRef.current.lat}]).addTo(map);
    var userMarkers = [];
    function renderUsers(list) {
      userMarkers.forEach(function(m) { m.remove(); });
      userMarkers = [];
      (list || []).forEach(function(u) {
        var el = document.createElement('div');
        el.className = 'user-marker';
        var ring = document.createElement('div');
        ring.className = 'user-ring';
        if (u.avatarUrl) {
          var img = document.createElement('img');
          img.src = u.avatarUrl;
          ring.appendChild(img);
        } else {
          var sp = document.createElement('span');
          sp.className = 'user-initial';
          sp.textContent = u.initial || 'U';
          ring.appendChild(sp);
        }
        var tag = document.createElement('div');
        tag.className = 'user-tag';
        tag.textContent = '@' + u.username;
        el.appendChild(ring);
        el.appendChild(tag);
        el.addEventListener('click', function(ev) {
          ev.stopPropagation();
          sendToApp({ type: 'BESIDES_SELECT_USER', userId: u.id });
        });
        var mk = new mapboxgl.Marker({ element: el }).setLngLat([u.lng, u.lat]).addTo(map);
        userMarkers.push(mk);
      });
    }
    var currentRadiusMeters = ${initialMapConfigRef.current.radiusMeters};
    function makeCircleGeoJSON(lng, lat, radiusMeters) {
      var pts = 64;
      var coords = [];
      var cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
      for (var i = 0; i <= pts; i++) {
        var theta = (i / pts) * Math.PI * 2;
        var dLat = (radiusMeters * Math.sin(theta)) / 111320;
        var dLng = (radiusMeters * Math.cos(theta)) / (111320 * cosLat);
        coords.push([lng + dLng, lat + dLat]);
      }
      return { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [coords] } }] };
    }
    function updateCircle(lng, lat, radiusMeters) {
      currentRadiusMeters = radiusMeters || currentRadiusMeters;
      var src = map.getSource('proximity-circle');
      if (src) src.setData(makeCircleGeoJSON(lng, lat, currentRadiusMeters));
    }
    var mapPadding = { top: 96, bottom: 205, left: 0, right: 0 };
    map.on('load', function() {
      map.resize();
      map.setPadding(mapPadding);
      map.addSource('proximity-circle', {
        type: 'geojson',
        data: makeCircleGeoJSON(${initialMapConfigRef.current.lng}, ${initialMapConfigRef.current.lat}, currentRadiusMeters)
      });
      map.addLayer({
        id: 'proximity-circle-fill',
        type: 'fill',
        source: 'proximity-circle',
        paint: { 'fill-color': '#E0287D', 'fill-opacity': 0.14 }
      });
      map.addLayer({
        id: 'proximity-circle-outline',
        type: 'line',
        source: 'proximity-circle',
        paint: { 'line-color': '#E0287D', 'line-width': 2.2, 'line-opacity': 0.9 }
      });
      sendToApp({ type: 'BESIDES_MAP_READY' });
    });
    function onAppMsg(ev) {
      var raw = ev && ev.data;
      var d = {};
      try { d = typeof raw === 'string' ? JSON.parse(raw) : (raw || {}); } catch (e) { d = {}; }
      if (d.type === 'flyTo' && typeof d.lat === 'number' && typeof d.lng === 'number') {
        if (d.avatarUrl !== undefined || d.initial) renderCenterPin(d.avatarUrl, d.initial);
        centerMarker.setLngLat([d.lng, d.lat]);
        updateCircle(d.lng, d.lat, d.radiusMeters);
        map.flyTo({ center: [d.lng, d.lat], zoom: typeof d.zoom === 'number' ? d.zoom : map.getZoom(), padding: mapPadding, essential: true, duration: 650 });
      } else if (d.type === 'zoomIn') {
        map.zoomIn({ duration: 250 });
      } else if (d.type === 'zoomOut') {
        map.zoomOut({ duration: 250 });
      } else if (d.type === 'setUsers') {
        if (d.center && typeof d.center.lat === 'number' && typeof d.center.lng === 'number') {
          if (d.center.avatarUrl !== undefined || d.center.initial) renderCenterPin(d.center.avatarUrl, d.center.initial);
          centerMarker.setLngLat([d.center.lng, d.center.lat]);
          updateCircle(d.center.lng, d.center.lat, d.radiusMeters);
          map.easeTo({ center: [d.center.lng, d.center.lat], padding: mapPadding, duration: 0 });
        }
        renderUsers(d.users || []);
      }
    }
    window.addEventListener('message', onAppMsg);
    document.addEventListener('message', onAppMsg);
  </script>
</body>
</html>`;
          return (
            <View style={styles.mapViewWrapper}>
              <View style={styles.mapCanvas}>
                {Platform.OS === 'web' ? (
                  <iframe
                    ref={mapIframeRef}
                    key={`${mapLayer}-${isDark ? 'dark' : 'light'}`}
                    title="Besides Mapbox Interactive Map"
                    style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
                    srcDoc={mapboxHtml}
                  />
                ) : (
                  <WebView
                    ref={nativeWebViewRef}
                    key={`${mapLayer}-${isDark ? 'dark' : 'light'}`}
                    originWhitelist={['*']}
                    source={{ html: mapboxHtml }}
                    javaScriptEnabled
                    domStorageEnabled
                    onMessage={(e) => {
                      try {
                        handleMapboxPayload(JSON.parse(e.nativeEvent.data));
                      } catch { }
                    }}
                    style={{ flex: 1, backgroundColor: '#0A0718' }}
                  />
                )}
              </View>
              {false && (
                <View
                  style={styles.mapCanvas}
                  {...mapPanResponder.panHandlers}
                >
                  {/* Scalable & Pannable Cartography Surface (Native) */}
                  <Animated.View
                    style={[
                      styles.animatedMapSurface,
                      {
                        transform: [
                          { translateX: panAnim.x },
                          { translateY: panAnim.y },
                          { scale: zoomAnim },
                        ],
                      },
                    ]}
                  >
                    <View style={styles.mapGridStreets}>
                      <View style={[styles.mapRoadLine, { top: '20%', left: -200, right: -200, transform: [{ rotate: '18deg' }] }]} />
                      <View style={[styles.mapRoadLine, { top: '45%', left: -200, right: -200, transform: [{ rotate: '-12deg' }] }]} />
                      <View style={[styles.mapRoadLine, { top: '70%', left: -200, right: -200, transform: [{ rotate: '8deg' }] }]} />
                      <View style={[styles.mapRoadLine, { left: '30%', top: -200, bottom: -200, transform: [{ rotate: '15deg' }] }]} />
                      <View style={[styles.mapRoadLine, { left: '65%', top: -200, bottom: -200, transform: [{ rotate: '-25deg' }] }]} />
                      <View style={styles.mapWaterBody} />
                      <View style={styles.mapParkArea} />
                    </View>

                    {/* Central Glowing Radar Circle & User Indicator */}
                    <View style={styles.centralRadarContainer} pointerEvents="box-none">
                      <View
                        style={[
                          styles.radarOuterWave,
                          {
                            width: waveSize,
                            height: waveSize,
                            borderRadius: waveSize / 2,
                          },
                        ]}
                      />
                      <View
                        style={[
                          styles.centralRadarBoundary,
                          {
                            width: radarSize,
                            height: radarSize,
                            borderRadius: radarSize / 2,
                          },
                        ]}
                      >
                        <View style={styles.userCenterDot}>
                          <View style={styles.userCenterInnerDot} />
                        </View>
                      </View>
                    </View>

                    {/* Clustered User Pins (Only rendered when Location Discovery is active!) */}
                    {isLocationActive && (
                      <View style={styles.pinsClusterContainer} pointerEvents="box-none">
                        {filteredPeople.map((person, idx) => {
                          const isSelected = selectedUser?.id === person.id;
                          const angles = [-65, -15, 50, 130, 210];
                          const radiusRatio = [1.0, 1.15, 0.95, 1.1, 0.9][idx % 5];
                          const radius = baseRadius * radiusRatio;
                          const angle = (angles[idx % angles.length] * Math.PI) / 180;
                          const offsetX = Math.cos(angle) * radius;
                          const offsetY = Math.sin(angle) * radius;

                          return (
                            <TouchableOpacity
                              key={person.id}
                              style={[
                                styles.mapPinItem,
                                {
                                  transform: [{ translateX: offsetX }, { translateY: offsetY }],
                                  zIndex: isSelected ? 30 : 10 + idx,
                                },
                              ]}
                              onPress={() => setSelectedUser(person)}
                              activeOpacity={0.85}
                            >
                              <View
                                style={[
                                  styles.pinAvatarRing,
                                  isSelected && styles.pinAvatarRingActive,
                                ]}
                              >
                                {person.isInitialAvatar ? (
                                  <View style={styles.pinInitialCircle}>
                                    <Text style={styles.pinInitialLetter}>{person.initial}</Text>
                                  </View>
                                ) : (
                                  <Image source={{ uri: person.avatarUrl }} style={styles.pinPhoto} />
                                )}
                              </View>
                              <View style={styles.pinSelectedHandlePill}>
                                <Text style={styles.pinSelectedHandleText}>@{person.username}</Text>
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </Animated.View>
                </View>
              )}

              {/* Privacy Mode: When Location Discovery is OFF */}
              {!isLocationActive && (
                <View
                  style={[
                    styles.mapPrivacyOverlay,
                    !isDark && { backgroundColor: 'rgba(248, 250, 252, 0.72)' },
                  ]}
                >
                  <View
                    style={[
                      styles.mapPrivacyCard,
                      !isDark && {
                        backgroundColor: '#FFFFFF',
                        borderColor: 'rgba(15, 23, 42, 0.1)',
                        shadowColor: '#0F172A',
                        shadowOpacity: 0.12,
                      },
                    ]}
                  >
                    <MapPin size={26} color={colors.primary} style={{ marginBottom: 8 }} />
                    <Text style={[styles.mapPrivacyTitle, !isDark && { color: colors.text }]}>
                      Location Discovery is Off
                    </Text>
                    <Text style={[styles.mapPrivacySubtitle, !isDark && { color: colors.textSecondary }]}>
                      Enable location discovery to see nearby people on the map and allow others to find you.
                    </Text>
                    <TouchableOpacity
                      style={styles.enableButtonSmall}
                      onPress={handleEnableLocation}
                      activeOpacity={0.85}
                    >
                      <LinearGradient
                        colors={[colors.gradientStart, colors.gradientEnd]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 0 }}
                        style={styles.enableButtonSmallGradient}
                      >
                        <Crosshair size={14} color="#FFFFFF" strokeWidth={2.4} style={{ marginRight: 6 }} />
                        <Text style={styles.enableButtonSmallText}>Enable location discovery</Text>
                      </LinearGradient>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* Floating Map Controls on Right Edge */}
              <View style={styles.mapControlsColumn}>
                <TouchableOpacity
                  style={styles.mapControlButton}
                  onPress={handleZoomIn}
                  activeOpacity={0.7}
                >
                  <Plus size={18} color="#FFFFFF" />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.mapControlButton}
                  onPress={handleZoomOut}
                  activeOpacity={0.7}
                >
                  <Minus size={18} color="#FFFFFF" />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.mapControlButton}
                  onPress={() => {
                    requestLiveLocation();
                    handleRecenter();
                  }}
                  activeOpacity={0.7}
                >
                  <Crosshair size={16} color="#FFFFFF" />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.mapControlButton}
                  onPress={() => setShowDiscoverySettings(true)}
                  activeOpacity={0.7}
                >
                  <SlidersHorizontal size={16} color="#FFFFFF" />
                </TouchableOpacity>
              </View>

              {/* Map Dismiss Backdrop: tapping anywhere on the map outside the card closes the Profile Preview Sheet */}
              {selectedUser && (
                <Pressable
                  style={styles.mapDismissBackdrop}
                  onPress={() => setSelectedUser(null)}
                  {...(Platform.OS === 'web'
                    ? {
                      onClick: () => setSelectedUser(null),
                    }
                    : {})}
                />
              )}

              {/* Bottom Sheet Overlay: Shown on Nearby tab (transparent) or when a user pin is tapped */}
              {(segmentTab === 'nearby' || Boolean(selectedUser)) && (
                <View
                  style={[
                    styles.mapBottomSheet,
                    !isDark && Boolean(selectedUser) && {
                      backgroundColor: colors.card,
                      borderTopColor: colors.cardBorder,
                    },
                    !selectedUser && segmentTab === 'nearby' && {
                      backgroundColor: isDark ? 'rgba(10, 7, 24, 0.24)' : 'rgba(255, 255, 255, 0.88)',
                      borderTopColor: isDark ? 'rgba(255, 255, 255, 0.12)' : colors.cardBorder,
                    },
                  ]}
                  onStartShouldSetResponder={() => true}
                  onTouchEnd={(e) => e.stopPropagation?.()}
                  {...(Platform.OS === 'web'
                    ? {
                      onMouseDown: (e: any) => e.stopPropagation?.(),
                      onTouchStart: (e: any) => e.stopPropagation?.(),
                      onWheel: (e: any) => e.stopPropagation?.(),
                    }
                    : {})}
                >
                  {selectedUser ? (
                    /* ======================================================= */
                    /* USER PROFILE PREVIEW CARD (Matching Video Reference)   */
                    /* ======================================================= */
                    <View style={styles.previewCardContainer}>
                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => setSelectedUser(null)}
                        style={styles.settingsDragBarTouchable}
                      >
                        <View style={styles.settingsDragIndicator} />
                      </TouchableOpacity>

                      {/* Top Row: Avatar, Name + Verified Badge, Distance, Close */}
                      <View style={styles.previewHeaderRow}>
                        <TouchableOpacity
                          onPress={() => onOpenProfile && onOpenProfile(selectedUser.id)}
                          activeOpacity={0.85}
                        >
                          <View style={styles.previewAvatarRing}>
                            {selectedUser.isInitialAvatar ? (
                              <View style={styles.previewInitialCircle}>
                                <Text style={styles.previewInitialText}>{selectedUser.initial}</Text>
                              </View>
                            ) : (
                              <Image
                                source={{ uri: selectedUser.avatarUrl }}
                                style={styles.previewAvatarImg}
                              />
                            )}
                          </View>
                        </TouchableOpacity>

                        <View style={styles.previewHeaderTextCol}>
                          <TouchableOpacity
                            onPress={() => onOpenProfile && onOpenProfile(selectedUser.id)}
                            activeOpacity={0.85}
                          >
                            <View style={styles.previewNameRow}>
                              <Text style={[styles.previewNameText, { color: colors.text }]}>{selectedUser.fullName}</Text>
                              <BadgeCheck size={16} color="#00F2FE" style={{ marginLeft: 5 }} />
                            </View>
                            <Text style={[styles.previewHandleText, { color: colors.textSecondary }]}>
                              @{selectedUser.username} • {selectedUser.distanceLabel || 'Nearby'}
                            </Text>
                          </TouchableOpacity>
                        </View>

                        {/* Close button to return to 5 people nearby list */}
                        <TouchableOpacity
                          onPress={() => setSelectedUser(null)}
                          style={styles.previewCloseBtn}
                          activeOpacity={0.7}
                        >
                          <X size={18} color="#94A3B8" />
                        </TouchableOpacity>
                      </View>

                      {/* Stats Row: Audience | Interests | Moments */}
                      <View
                        style={[
                          styles.previewStatsRow,
                          !isDark && { backgroundColor: colors.surface, borderColor: colors.cardBorder },
                        ]}
                      >
                        <View style={styles.previewStatItem}>
                          <Text style={[styles.previewStatValue, { color: colors.text }]}>{selectedUser.followerCount ?? 0}</Text>
                          <Text style={[styles.previewStatLabel, { color: colors.textSecondary }]}>Audience</Text>
                        </View>
                        <View style={[styles.previewStatDivider, !isDark && { backgroundColor: colors.cardBorder }]} />
                        <View style={styles.previewStatItem}>
                          <Text style={[styles.previewStatValue, { color: colors.text }]}>{selectedUser.followingCount ?? 0}</Text>
                          <Text style={[styles.previewStatLabel, { color: colors.textSecondary }]}>Interests</Text>
                        </View>
                        <View style={[styles.previewStatDivider, !isDark && { backgroundColor: colors.cardBorder }]} />
                        <View style={styles.previewStatItem}>
                          <Text style={[styles.previewStatValue, { color: colors.text }]}>{selectedUser.momentsCount ?? 0}</Text>
                          <Text style={[styles.previewStatLabel, { color: colors.textSecondary }]}>Moments</Text>
                        </View>
                      </View>

                      {/* Location Row */}
                      <View style={styles.previewLocationRow}>
                        <MapPin size={13} color={colors.primary} style={{ marginRight: 6 }} />
                        <Text style={[styles.previewLocationText, { color: colors.textSecondary }]}>
                          {selectedUser.city
                            ? `${selectedUser.city} • ${selectedUser.shortDistance || 'Nearby'}`
                            : selectedUser.shortDistance || 'Nearby radar'}
                        </Text>
                      </View>

                      {/* Action Buttons: Follow + Message */}
                      <View style={styles.previewActionsRow}>
                        <TouchableOpacity
                          style={[
                            styles.previewFollowBtn,
                            (selectedUser.isFollowing || selectedUser.relationshipStatus === 'REQUESTED') &&
                            styles.previewFollowBtnActive,
                          ]}
                          onPress={() => handleFollowTogglePerson(selectedUser)}
                          activeOpacity={0.85}
                        >
                          <LinearGradient
                            colors={
                              selectedUser.isFollowing || selectedUser.relationshipStatus === 'REQUESTED'
                                ? ['#332D4D', '#251F3D']
                                : [colors.gradientStart, colors.gradientEnd]
                            }
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 0 }}
                            style={styles.previewFollowGradient}
                          >
                            <UserPlus size={14} color="#FFFFFF" style={{ marginRight: 6 }} />
                            <Text style={styles.previewFollowBtnText}>
                              {selectedUser.isFollowing
                                ? 'Following'
                                : selectedUser.relationshipStatus === 'REQUESTED'
                                  ? 'Requested'
                                  : selectedUser.relationshipStatus === 'FOLLOWED_BY'
                                    ? 'Follow Back'
                                    : '+ Follow'}
                            </Text>
                          </LinearGradient>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[
                            styles.previewMessageBtn,
                            !isDark && { backgroundColor: colors.surface, borderColor: colors.cardBorder },
                          ]}
                          onPress={() => {
                            if (onMessageUser) onMessageUser(selectedUser.id);
                            else if (onOpenChat) onOpenChat();
                          }}
                          activeOpacity={0.85}
                        >
                          <MessageCircle size={15} color={colors.text} style={{ marginRight: 6 }} />
                          <Text style={[styles.previewMessageBtnText, { color: colors.text }]}>Message</Text>
                        </TouchableOpacity>
                      </View>

                      {/* View profile link */}
                      <TouchableOpacity
                        style={styles.viewProfileLinkBtn}
                        onPress={() => onOpenProfile && onOpenProfile(selectedUser.id)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.viewProfileLinkText, { color: colors.primary }]}>View profile</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <>
                      <View style={styles.bottomSheetHeader}>
                        <Text style={[styles.peopleNearbyTitle, { color: colors.text }]} numberOfLines={1}>
                          {isLocationActive
                            ? `${filteredPeople.length} people nearby`
                            : '0 people nearby'}
                        </Text>
                        {isLocationActive ? (
                          <TouchableOpacity
                            onPress={() => setSegmentTab(filteredPeople.length > 0 ? 'people' : 'nearby')}
                            activeOpacity={0.7}
                          >
                            <Text style={styles.seePeopleLink}>
                              {filteredPeople.length > 0 ? 'See people' : 'Details'}
                            </Text>
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity onPress={handleEnableLocation}>
                            <Text style={[styles.seePeopleLink, { color: colors.primary }]}>Enable</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      {/* Horizontal scroll cards */}
                      {isLocationActive ? (
                        filteredPeople.length > 0 || nearbyVideos.length > 0 ? (
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.bottomCardsScroll}
                          >
                            {filteredPeople.map((person) => {
                              return (
                                <TouchableOpacity
                                  key={person.id}
                                  style={styles.mapUserCard}
                                  onPress={() => setSelectedUser(person)}
                                  activeOpacity={0.8}
                                >
                                  {person.isInitialAvatar ? (
                                    <View
                                      style={[
                                        styles.cardInitialCircle,
                                        { backgroundColor: '#1F1937', borderColor: colors.primary },
                                      ]}
                                    >
                                      <Text style={[styles.cardInitialText, { color: colors.primary }]}>
                                        {person.initial}
                                      </Text>
                                    </View>
                                  ) : (
                                    <View
                                      style={[
                                        styles.cardPhotoWrapper,
                                        { borderColor: colors.primary },
                                      ]}
                                    >
                                      <Image
                                        source={{ uri: person.avatarUrl }}
                                        style={styles.cardPhoto}
                                      />
                                    </View>
                                  )}
                                  <View style={styles.cardInfo}>
                                    <View style={styles.nameRow}>
                                      <Text style={styles.cardNameText}>{person.fullName}</Text>
                                    </View>
                                    <Text style={styles.cardDistanceText}>
                                      {person.distanceLabel || 'Nearby'}
                                    </Text>
                                  </View>
                                </TouchableOpacity>
                              );
                            })}
                            {nearbyVideos.map((rv) => (
                              <TouchableOpacity
                                key={`map-reel-${rv.id}`}
                                style={[styles.mapUserCard, { borderColor: 'rgba(0, 242, 254, 0.32)' }]}
                                onPress={() => onSelectVideo?.(rv)}
                                activeOpacity={0.85}
                              >
                                <View style={[styles.cardInitialCircle, { backgroundColor: '#130E26', borderColor: '#00F2FE' }]}>
                                  <Text style={{ color: '#00F2FE', fontSize: 12, fontWeight: '800' }}>▶</Text>
                                </View>
                                <View style={styles.cardInfo}>
                                  <Text style={styles.cardNameText} numberOfLines={1}>
                                    {rv.caption || 'Local Reel'}
                                  </Text>
                                  <Text style={styles.cardDistanceText} numberOfLines={1}>
                                    @{rv.user?.username || 'creator'}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            ))}
                          </ScrollView>
                        ) : (
                          <View style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
                            <Text style={{ color: '#94A3B8', fontSize: 12 }}>
                              No creators or local Reels in this exact radius yet. Tap Change or widen distance.
                            </Text>
                          </View>
                        )
                      ) : (
                        <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
                          <Text style={{ color: '#94A3B8', fontSize: 12 }}>
                            Enable location discovery to see nearby members here.
                          </Text>
                        </View>
                      )}

                      {/* Map attribution notice */}
                      <View style={styles.mapAttribution}>
                        <Text style={styles.mapAttributionText}>
                          Mapbox GL • © Mapbox • © OpenStreetMap contributors
                        </Text>
                      </View>
                    </>
                  )}
                </View>
              )}
            </View>
          );
        })()}

        {/* ============================================================== */}
        {/* TAB 3: PEOPLE VIEW (Clean vertical list matching screenshot)   */}
        {/* ============================================================== */}
        {isLocationEnabled && segmentTab === 'people' && (
          <ScrollView
            style={styles.peopleListScroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 100 }}
          >
            {isLocationActive ? (
              <>
                <View style={styles.peopleHeaderSection}>
                  <Text style={[styles.peopleListTitle, { color: colors.text }]}>
                    People nearby {filteredPeople.length}
                  </Text>
                </View>

                {filteredPeople.map((person) => (
                  <TouchableOpacity
                    key={person.id}
                    style={[
                      styles.peopleCard,
                      !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
                    ]}
                    onPress={() => onOpenProfile && onOpenProfile(person.id)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.peopleCardLeft}>
                      {person.isInitialAvatar ? (
                        <View
                          style={[
                            styles.avatarInitialCircle,
                            { backgroundColor: '#1F1937', borderColor: colors.primary },
                          ]}
                        >
                          <Text
                            style={[
                              styles.avatarInitialLetter,
                              { color: colors.primary },
                            ]}
                          >
                            {person.initial}
                          </Text>
                        </View>
                      ) : (
                        <View
                          style={[
                            styles.avatarImageWrapper,
                            { borderColor: colors.primary },
                          ]}
                        >
                          <Image
                            source={{ uri: person.avatarUrl }}
                            style={styles.avatarPhoto}
                          />
                        </View>
                      )}

                      <View style={styles.peopleMeta}>
                        <View style={styles.nameRow}>
                          <Text style={[styles.fullNameText, { color: colors.text }]}>{person.fullName}</Text>
                        </View>
                        <Text style={[styles.usernameText, { color: colors.textSecondary }]}>@{person.username}</Text>
                      </View>
                    </View>

                    <View style={styles.peopleCardRight}>
                      <Text style={styles.distanceTag}>{person.distanceLabel || 'Nearby'}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
                {filteredDirectory.length > 0 && (
                  <>
                    <View style={[styles.peopleHeaderSection, { marginTop: 14 }]}>
                      <Text style={[styles.peopleListTitle, { color: colors.text }]}>
                        Other Creators on Besides ({filteredDirectory.length})
                      </Text>
                    </View>
                    {filteredDirectory.map((person) => (
                      <TouchableOpacity
                        key={`dir-${person.id}`}
                        style={[
                          styles.peopleCard,
                          !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
                        ]}
                        onPress={() => onOpenProfile && onOpenProfile(person.id)}
                        activeOpacity={0.8}
                      >
                        <View style={styles.peopleCardLeft}>
                          {person.isInitialAvatar ? (
                            <View
                              style={[
                                styles.avatarInitialCircle,
                                { backgroundColor: isDark ? '#1F1937' : colors.surface, borderColor: colors.primary },
                              ]}
                            >
                              <Text style={[styles.avatarInitialLetter, { color: colors.primary }]}>
                                {person.initial}
                              </Text>
                            </View>
                          ) : (
                            <View style={[styles.avatarImageWrapper, { borderColor: colors.primary }]}>
                              <Image source={{ uri: person.avatarUrl }} style={styles.avatarPhoto} />
                            </View>
                          )}
                          <View style={styles.peopleMeta}>
                            <Text style={[styles.fullNameText, { color: colors.text }]}>{person.fullName}</Text>
                            <Text style={[styles.usernameText, { color: colors.textSecondary }]}>@{person.username}</Text>
                          </View>
                        </View>
                        <TouchableOpacity
                          onPress={() => handleFollowTogglePerson(person)}
                          style={{
                            paddingHorizontal: 11,
                            paddingVertical: 6,
                            borderRadius: 12,
                            backgroundColor: person.isFollowing
                              ? 'rgba(34,197,94,0.18)'
                              : person.relationshipStatus === 'REQUESTED'
                                ? 'rgba(245,158,11,0.18)'
                                : 'rgba(224,40,125,0.16)',
                            borderWidth: 1,
                            borderColor: person.isFollowing
                              ? '#22C55E'
                              : person.relationshipStatus === 'REQUESTED'
                                ? '#F59E0B'
                                : '#EC4899',
                          }}
                        >
                          <Text style={{ color: isDark ? '#FFFFFF' : (person.isFollowing ? '#15803D' : person.relationshipStatus === 'REQUESTED' ? '#92400E' : '#BE185D'), fontSize: 11, fontWeight: '700' }}>
                            {person.isFollowing
                              ? 'Following'
                              : person.relationshipStatus === 'REQUESTED'
                                ? 'Requested'
                                : person.relationshipStatus === 'FOLLOWED_BY'
                                  ? 'Follow Back'
                                  : '+ Follow'}
                          </Text>
                        </TouchableOpacity>
                      </TouchableOpacity>
                    ))}
                  </>
                )}
              </>
            ) : (
              <View style={styles.nearbyPermissionContainer}>
                <View style={styles.radarGraphicWrapper}>
                  <View style={styles.radarOuterGlowRing}>
                    <View style={styles.radarInnerGlowRing}>
                      <Users size={32} color={colors.primary} />
                    </View>
                  </View>
                </View>
                <Text style={styles.nearbyHeadline}>Location discovery is off.</Text>
                <Text style={styles.nearbySubtitle}>
                  Enable location discovery to see people around you and allow them to discover you.
                </Text>
                <TouchableOpacity
                  style={styles.enableButtonWrapper}
                  onPress={handleEnableLocation}
                  activeOpacity={0.88}
                >
                  <LinearGradient
                    colors={[colors.gradientStart, colors.gradientEnd]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.enableButtonGradient}
                  >
                    <Crosshair size={18} color="#FFFFFF" strokeWidth={2.6} style={{ marginRight: 8 }} />
                    <Text style={styles.enableButtonText}>Enable location discovery</Text>
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        )}
      </View>

      {/* 5. DISCOVERY SETTINGS BOTTOM SHEET MODAL */}
      {showDiscoverySettings && (
        <View style={styles.settingsModalOverlay}>
          <TouchableOpacity
            style={styles.settingsModalBackdrop}
            activeOpacity={1}
            onPress={() => setShowDiscoverySettings(false)}
          />
          <View
            style={[
              styles.settingsModalCard,
              { maxHeight: '86%' },
              !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
            ]}
          >
            <View style={[styles.settingsDragIndicator, !isDark && { backgroundColor: colors.cardBorder }]} />
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="always">
              <View style={[styles.settingsHeader, { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.settingsTitle, { color: colors.text }]}>Discovery & Location Settings</Text>
                  <Text style={[styles.settingsSubtitle, { color: colors.textSecondary }]}>Choose a location or use GPS to find nearby creators.</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowDiscoverySettings(false)}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.surface,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={18} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <View style={styles.settingsSection}>
                <Text style={[styles.settingsSectionTitle, { color: colors.text }]}>Your Location</Text>
                <LocationAutocompleteField
                  value={selectedLocationMeta}
                  onChange={(loc) => {
                    if (loc) applyLocationSelection(loc);
                  }}
                  placeholder="Type city/area or tap GPS..."
                />
              </View>

              {/* Section 1: Discovery distance */}
              <View style={styles.settingsSection}>
                <Text style={[styles.settingsSectionTitle, { color: colors.text }]}>Discovery distance</Text>
                <View style={[styles.distanceOptionsRow, { flexWrap: 'wrap', gap: 8 }]}>
                  {radiusOptions.map((opt) => {
                    const isActive = distanceFilter === opt.label;
                    const shortLabel = opt.label.replace(/^Within\s+/i, '');
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[
                          styles.distancePillBtn,
                          !isDark && !isActive && { backgroundColor: colors.surface, borderColor: colors.cardBorder },
                          isActive && styles.distancePillBtnActive,
                        ]}
                        onPress={() => {
                          userPickedRadiusRef.current = true;
                          setDistanceFilter(opt.label);
                        }}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.distancePillText,
                            !isDark && !isActive && { color: colors.text },
                            isActive && styles.distancePillTextActive,
                          ]}
                        >
                          {shortLabel}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Section 2: Nearby discovery Switch */}
              <View style={styles.settingsSection}>
                <View style={styles.nearbyDiscoveryRow}>
                  <View style={{ flex: 1, paddingRight: 16 }}>
                    <Text style={[styles.settingsSectionTitle, { color: colors.text }]}>Nearby discovery</Text>
                    <Text style={[styles.nearbyDiscoveryDesc, { color: colors.textSecondary }]}>
                      When off, you cannot see nearby people and they cannot see you.
                    </Text>
                  </View>
                  <Switch
                    value={isDiscoverable}
                    onValueChange={(val) => {
                      setIsDiscoverable(val);
                      api.post('/maps/visibility', { enabled: val }).catch(() => { });
                    }}
                    trackColor={{ false: isDark ? '#2D2548' : colors.surfaceLight, true: colors.primary }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              </View>

              {/* Section 3: Privacy check note */}
              <View
                style={[
                  styles.privacyGuaranteeRow,
                  !isDark && { backgroundColor: colors.surface, borderColor: colors.cardBorder },
                ]}
              >
                <CheckCircle size={18} color={colors.primary} style={{ marginTop: 2, marginRight: 10 }} />
                <Text style={[styles.privacyGuaranteeText, { color: colors.textSecondary }]}>
                  Only an approximate position and distance are shared. Location is requested while this page is open, never continuously tracked in the background.
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => setShowDiscoverySettings(false)}
                style={{
                  marginTop: 16,
                  borderRadius: 14,
                  overflow: 'hidden',
                }}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={[colors.gradientStart, colors.gradientEnd]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={{ paddingVertical: 12, alignItems: 'center' }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' }}>Done</Text>
                </LinearGradient>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B0814',
  },
  // TOP HEADER BAR (Responsive so items never overlap or clip on 360px mobile screens)
  topHeaderBar: {
    paddingTop: Platform.OS === 'ios' ? 14 : 10,
    paddingBottom: 8,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    zIndex: 100,
  },
  logoCircleWrapper: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    flexShrink: 0,
  },
  headerLogoImg: {
    width: 32,
    height: 32,
  },
  segmentedSwitcher: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    borderRadius: 18,
    padding: 2,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    flexShrink: 1,
  },
  switchTab: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 14,
  },
  switchTabActive: {
    backgroundColor: 'transparent',
  },
  activeTabGradient: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 14,
  },
  activeTabText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  inactiveTabText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },
  rightTopButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: 4,
  },
  topCircleIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    flexShrink: 0,
  },

  // SEARCH BAR
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 18,
    paddingHorizontal: 14,
    height: 40,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  searchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13,
  },

  // 3-SEGMENT SWITCHER
  switcherContainer: {
    paddingTop: Platform.OS === 'ios' ? 14 : 12,
    paddingHorizontal: 16,
    marginTop: 2,
    marginBottom: 8,
  },
  switcherTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 11, 26, 0.55)',
    borderRadius: 24,
    padding: 4,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  segmentButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActiveGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    paddingVertical: 8,
    borderRadius: 20,
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.45,
    shadowRadius: 8,
    elevation: 4,
  },
  segmentActiveText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  segmentInactiveWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  segmentInactiveText: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '600',
  },

  // SUB-FILTERS ROW
  filtersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 11, 26, 0.58)',
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.35)',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  filterPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },

  // CONTENT CONTAINER
  contentContainer: {
    flex: 1,
  },

  // TAB 1: NEARBY PERMISSION SCREEN
  nearbyPermissionContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingBottom: 60,
  },
  radarGraphicWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 28,
  },
  radarOuterGlowRing: {
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(224, 40, 125, 0.04)',
  },
  radarInnerGlowRing: {
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 1.5,
    borderColor: 'rgba(138, 43, 226, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(138, 43, 226, 0.08)',
  },
  centerIconPill: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(224, 40, 125, 0.8)',
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.6,
    shadowRadius: 14,
    elevation: 8,
  },
  nearbyHeadline: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 10,
    letterSpacing: -0.4,
  },
  nearbySubtitle: {
    color: '#94A3B8',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 28,
    paddingHorizontal: 12,
  },
  enableButtonWrapper: {
    width: '100%',
    maxWidth: 290,
    borderRadius: 24,
    overflow: 'hidden',
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 16,
    elevation: 8,
    marginBottom: 16,
  },
  enableButtonGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 20,
  },
  enableButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  privacyNoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  privacyNoteText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '500',
  },

  // NEARBY ENABLED PREVIEW
  nearbyEnabledContainer: {
    flex: 1,
    paddingHorizontal: 16,
  },
  nearbyEnabledHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  nearbyEnabledTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  seeAllLink: {
    fontSize: 13,
    fontWeight: '700',
  },

  // TAB 2: MAP VIEW
  mapViewWrapper: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  mapCanvas: {
    flex: 1,
    backgroundColor: '#0F0C1B',
    position: 'relative',
    overflow: 'hidden',
    ...(Platform.OS === 'web' ? ({ touchAction: 'none' } as any) : {}),
  },
  animatedMapSurface: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
    ...(Platform.OS === 'web' ? ({ cursor: 'grab' } as any) : {}),
  },
  mapGridStreets: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  mapRoadLine: {
    position: 'absolute',
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  mapWaterBody: {
    position: 'absolute',
    top: '5%',
    right: '-10%',
    width: 200,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(0, 242, 254, 0.04)',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.1)',
  },
  mapParkArea: {
    position: 'absolute',
    bottom: '25%',
    left: '-5%',
    width: 160,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(138, 43, 226, 0.03)',
  },

  // CENTRAL RADAR & USER PINPOINT
  centralRadarContainer: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarOuterWave: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.22)',
    borderStyle: 'dashed',
  },
  centralRadarBoundary: {
    borderWidth: 2,
    borderColor: '#E0287D',
    backgroundColor: 'rgba(224, 40, 125, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 16,
    elevation: 8,
  },
  userCenterDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(224, 40, 125, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userCenterInnerDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#E0287D',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },

  // DISCOVERY SETTINGS BOTTOM SHEET MODAL
  settingsModalOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 999,
    justifyContent: 'flex-end',
  },
  settingsModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  settingsModalCard: {
    backgroundColor: '#161129',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 110 : 102,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 16,
  },
  settingsDragIndicator: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignSelf: 'center',
    marginBottom: 14,
  },
  settingsHeader: {
    marginBottom: 20,
  },
  settingsTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 4,
  },
  settingsSubtitle: {
    color: '#94A3B8',
    fontSize: 13,
  },
  settingsSection: {
    marginBottom: 22,
  },
  settingsSectionTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 10,
  },
  distanceOptionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  distancePillBtn: {
    flex: 1,
    minWidth: 70,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  distancePillBtnActive: {
    backgroundColor: '#E0287D',
    borderColor: '#E0287D',
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.6,
    shadowRadius: 8,
    elevation: 5,
  },
  distancePillText: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 16,
  },
  distancePillTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  nearbyDiscoveryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  nearbyDiscoveryDesc: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  privacyGuaranteeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: 'rgba(224, 40, 125, 0.08)',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.2)',
  },
  privacyGuaranteeText: {
    flex: 1,
    color: '#CBD5E1',
    fontSize: 12,
    lineHeight: 17,
  },

  // PRIVACY OVERLAY (When Location Discovery is OFF)
  mapPrivacyOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: 130,
    backgroundColor: 'rgba(11, 8, 20, 0.65)',
  },
  mapPrivacyCard: {
    backgroundColor: 'rgba(22, 17, 41, 0.95)',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.35)',
    paddingVertical: 18,
    paddingHorizontal: 18,
    alignItems: 'center',
    maxWidth: 290,
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 8,
  },
  mapPrivacyTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 6,
  },
  mapPrivacySubtitle: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
    marginBottom: 14,
  },
  enableButtonSmall: {
    borderRadius: 16,
    overflow: 'hidden',
    width: '100%',
  },
  enableButtonSmallGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  enableButtonSmallText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },

  // MAP PINS CLUSTER
  pinsClusterContainer: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapPinItem: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinAvatarRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2.5,
    overflow: 'hidden',
    backgroundColor: '#161129',
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.65,
    shadowRadius: 8,
    elevation: 6,
  },
  pinAvatarRingActive: {
    borderColor: '#E0287D',
    borderWidth: 3,
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 10,
    elevation: 10,
    transform: [{ scale: 1.15 }],
  },
  pinSelectedHandlePill: {
    position: 'absolute',
    bottom: -22,
    backgroundColor: 'rgba(15, 11, 30, 0.95)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E0287D',
    shadowColor: '#E0287D',
    shadowOpacity: 0.6,
    shadowRadius: 6,
    elevation: 6,
  },
  pinSelectedHandleText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  pinInitialCircle: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1E1836',
  },
  pinInitialLetter: {
    color: '#00F2FE',
    fontSize: 18,
    fontWeight: '900',
  },
  pinPhoto: {
    width: 40,
    height: 40,
    resizeMode: 'cover',
  },
  pinDemoBadge: {
    marginTop: -4,
    backgroundColor: 'rgba(224, 40, 125, 0.95)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
  pinDemoText: {
    color: '#FFFFFF',
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 0.3,
  },

  // FLOATING MAP CONTROLS
  mapControlsColumn: {
    position: 'absolute',
    right: 12,
    top: Platform.OS === 'ios' ? 204 : 172,
    gap: 6,
    zIndex: 30,
  },
  mapControlButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(22, 17, 41, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.4,
    shadowRadius: 6,
    elevation: 5,
  },

  // MAP DISMISS BACKDROP (Dismisses Profile Preview Sheet on click/tap)
  mapDismissBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 35,
    backgroundColor: 'transparent',
  },
  settingsDragBarTouchable: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 4,
    marginBottom: 4,
  },

  // MAP BOTTOM SHEET
  mapBottomSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 78 : 68,
    backgroundColor: 'rgba(11, 8, 20, 0.96)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    zIndex: 40,
  },
  bottomSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  peopleNearbyTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  seePeopleLink: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  bottomCardsScroll: {
    paddingHorizontal: 16,
    gap: 10,
  },
  mapUserCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 11, 26, 0.28)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minWidth: 160,
  },
  cardInitialCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  cardInitialText: {
    fontSize: 15,
    fontWeight: '800',
  },
  cardPhotoWrapper: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    overflow: 'hidden',
    marginRight: 10,
  },
  cardPhoto: {
    width: 36,
    height: 36,
  },
  cardInfo: {
    justifyContent: 'center',
  },
  cardNameText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    marginRight: 6,
  },
  cardDistanceText: {
    color: '#00F2FE',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  mapAttribution: {
    paddingHorizontal: 16,
    marginTop: 8,
    alignItems: 'center',
  },
  mapAttributionText: {
    color: '#64748B',
    fontSize: 8,
    textAlign: 'center',
  },

  // USER PROFILE PREVIEW CARD IN BOTTOM SHEET
  previewCardContainer: {
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 4,
  },
  previewHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  previewAvatarRing: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: '#E0287D',
    overflow: 'hidden',
    backgroundColor: '#1E1836',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewAvatarImg: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  previewInitialCircle: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1E1836',
  },
  previewInitialText: {
    color: '#00F2FE',
    fontSize: 20,
    fontWeight: '900',
  },
  previewHeaderTextCol: {
    flex: 1,
    marginLeft: 12,
  },
  previewNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  previewNameText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  previewHandleText: {
    color: '#94A3B8',
    fontSize: 12.5,
    marginTop: 2,
  },
  previewCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 14,
    paddingVertical: 10,
    marginBottom: 14,
  },
  previewStatItem: {
    alignItems: 'center',
    flex: 1,
  },
  previewStatValue: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  previewStatLabel: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
    fontWeight: '500',
  },
  previewStatDivider: {
    width: 1,
    height: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  previewLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  previewLocationText: {
    color: '#CBD5E1',
    fontSize: 12.5,
    fontWeight: '600',
  },
  previewActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  previewFollowBtn: {
    flex: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  previewFollowBtnActive: {
    opacity: 0.85,
  },
  previewFollowGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  previewFollowBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  previewMessageBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  previewMessageBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  viewProfileLinkBtn: {
    alignSelf: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  viewProfileLinkText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },

  // TAB 3: PEOPLE VIEW
  peopleListScroll: {
    flex: 1,
    paddingHorizontal: 16,
  },
  peopleHeaderSection: {
    paddingVertical: 10,
  },
  peopleListTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: -0.2,
  },
  peopleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#161129',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
  },
  peopleCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  avatarInitialCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarInitialLetter: {
    fontSize: 17,
    fontWeight: '900',
  },
  avatarImageWrapper: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    overflow: 'hidden',
    marginRight: 12,
  },
  avatarPhoto: {
    width: 44,
    height: 44,
  },
  peopleMeta: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  fullNameText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    marginRight: 6,
  },
  demoBadge: {
    backgroundColor: 'rgba(224, 40, 125, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.6)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
  },
  demoBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
  usernameText: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 2,
  },
  peopleCardRight: {
    paddingLeft: 10,
  },
  distanceTag: {
    color: '#00F2FE',
    fontSize: 12,
    fontWeight: '700',
  },
});
