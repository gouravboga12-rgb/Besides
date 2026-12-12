import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MapPin, Navigation, CheckCircle2, X } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';

export interface SelectedLocationValue {
  latitude: number;
  longitude: number;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
}

interface SuggestionItem {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  city?: string | null;
  state?: string | null;
  country?: string | null;
}

interface LocationAutocompleteFieldProps {
  value?: SelectedLocationValue | null;
  onChange: (loc: SelectedLocationValue | null) => void;
  placeholder?: string;
}

const getMapboxToken = () => process.env.EXPO_PUBLIC_MAPBOX_TOKEN || '';

export const LocationAutocompleteField: React.FC<LocationAutocompleteFieldProps> = ({
  value,
  onChange,
  placeholder = 'Search city or address...',
}) => {
  const { colors } = useTheme();
  const [query, setQuery] = useState(value?.address || value?.city || '');
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const skipSearchRef = useRef(false);

  useEffect(() => {
    if (value?.address || value?.city) {
      skipSearchRef.current = true;
      setQuery(value.address || [value.city, value.state, value.country].filter(Boolean).join(', '));
    }
  }, [value?.address, value?.city, value?.state, value?.country]);

  useEffect(() => {
    if (skipSearchRef.current) {
      skipSearchRef.current = false;
      return;
    }
    const clean = query.trim();
    if (clean.length < 2) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const token = getMapboxToken();
        if (token) {
          const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(
            clean
          )}.json?access_token=${encodeURIComponent(token)}&autocomplete=true&limit=5`;
          const res = await fetch(url);
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data?.features) && data.features.length > 0) {
              setSuggestions(
                data.features.map((f: any) => {
                  const ctx = Array.isArray(f.context) ? f.context : [];
                  const findCtx = (prefix: string) =>
                    ctx.find((c: any) => String(c.id || '').startsWith(prefix))?.text || null;
                  return {
                    id: String(f.id),
                    label: f.place_name || f.text,
                    longitude: Number(f.center?.[0] || 0),
                    latitude: Number(f.center?.[1] || 0),
                    city: findCtx('place') || findCtx('locality') || f.text || null,
                    state: findCtx('region'),
                    country: findCtx('country'),
                  };
                })
              );
              setSearching(false);
              return;
            }
          }
        }

        // OpenStreetMap Nominatim geocoding fallback
        const osmRes = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&q=${encodeURIComponent(
            clean
          )}`
        );
        const osmData = await osmRes.json();
        if (Array.isArray(osmData) && osmData.length > 0) {
          setSuggestions(
            osmData.map((item: any) => ({
              id: String(item.place_id),
              label: item.display_name,
              latitude: parseFloat(item.lat),
              longitude: parseFloat(item.lon),
              city:
                item.address?.city ||
                item.address?.town ||
                item.address?.village ||
                item.address?.suburb ||
                null,
              state: item.address?.state || null,
              country: item.address?.country || null,
            }))
          );
        } else {
          setSuggestions([]);
          setSearchError('No matching locations found. Try a broader city or area name.');
        }
      } catch {
        setSuggestions([]);
        setSearchError('Could not fetch places. Try tapping GPS or another city name.');
      } finally {
        setSearching(false);
      }
    }, 380);

    return () => clearTimeout(timer);
  }, [query]);

  const handleSelectSuggestion = (item: SuggestionItem) => {
    skipSearchRef.current = true;
    setQuery(item.label);
    setSuggestions([]);
    setSearchError(null);
    setGpsNotice(null);
    onChange({
      latitude: item.latitude,
      longitude: item.longitude,
      address: item.label,
      city: item.city || null,
      state: item.state || null,
      country: item.country || null,
    });
  };

  const handleDetectGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsNotice('Location services not available in this browser');
      return;
    }
    setDetectingGps(true);
    setGpsNotice(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        let label = 'Current GPS Location';
        let city: string | null = null;
        let state: string | null = null;
        let country: string | null = null;

        try {
          const token = getMapboxToken();
          if (token) {
            const res = await fetch(
              `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?access_token=${encodeURIComponent(
                token
              )}&limit=1`
            );
            const data = await res.json();
            const f = data?.features?.[0];
            if (f) {
              label = f.place_name || label;
              const ctx = Array.isArray(f.context) ? f.context : [];
              const findCtx = (prefix: string) =>
                ctx.find((c: any) => String(c.id || '').startsWith(prefix))?.text || null;
              city = findCtx('place') || findCtx('locality') || null;
              state = findCtx('region');
              country = findCtx('country');
            }
          } else {
            const osmRes = await fetch(
              `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`
            );
            const osm = await osmRes.json();
            if (osm?.display_name) label = osm.display_name;
            city =
              osm?.address?.city ||
              osm?.address?.town ||
              osm?.address?.village ||
              osm?.address?.suburb ||
              null;
            state = osm?.address?.state || null;
            country = osm?.address?.country || null;
          }
        } catch {}

        skipSearchRef.current = true;
        setQuery(label);
        setSuggestions([]);
        setDetectingGps(false);
        onChange({ latitude: lat, longitude: lng, address: label, city, state, country });
      },
      () => {
        setDetectingGps(false);
        setGpsNotice('GPS permission denied — type your city/address above.');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  };

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.inputRow,
          { backgroundColor: colors.inputBg, borderColor: colors.inputBorder },
        ]}
      >
        <MapPin size={17} color={colors.textSecondary} style={{ marginRight: 8 }} />
        <TextInput
          style={[styles.input, { color: colors.text }]}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          value={query}
          onChangeText={(txt) => {
            setQuery(txt);
            if (!txt.trim()) onChange(null);
          }}
        />
        {searching ? (
          <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 6 }} />
        ) : query ? (
          <TouchableOpacity
            onPress={() => {
              skipSearchRef.current = false;
              setQuery('');
              setSuggestions([]);
              onChange(null);
            }}
            style={{ padding: 4, marginRight: 4 }}
          >
            <X size={15} color={colors.textMuted} />
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          onPress={handleDetectGps}
          style={[styles.gpsBtn, { backgroundColor: 'rgba(224, 40, 125, 0.16)' }]}
          disabled={detectingGps}
        >
          {detectingGps ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <>
              <Navigation size={13} color={colors.primary} />
              <Text style={[styles.gpsText, { color: colors.primary }]}>GPS</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {value ? (
        <View style={styles.verifiedRow}>
          <CheckCircle2 size={13} color="#10B981" style={{ marginRight: 5 }} />
          <Text style={styles.verifiedText} numberOfLines={1}>
            Location captured{value.city ? ` (${value.city})` : ''} — coordinates stored privately
          </Text>
        </View>
      ) : gpsNotice || searchError ? (
        <Text style={styles.noticeText}>{gpsNotice || searchError}</Text>
      ) : null}

      {suggestions.length > 0 && (
        <ScrollView
          nestedScrollEnabled
          keyboardShouldPersistTaps="always"
          style={[
            styles.dropdown,
            { backgroundColor: colors.card, borderColor: colors.cardBorder, maxHeight: 190 },
          ]}
        >
          {suggestions.map((s) => (
            <Pressable
              key={s.id}
              onPress={() => handleSelectSuggestion(s)}
              {...(Platform.OS === 'web'
                ? {
                    onMouseDown: (e: any) => {
                      e.preventDefault?.();
                      handleSelectSuggestion(s);
                    },
                  }
                : {})}
              style={({ pressed }) => [
                styles.suggestionRow,
                {
                  borderBottomColor: colors.cardBorder,
                  backgroundColor: pressed ? 'rgba(224, 40, 125, 0.14)' : 'transparent',
                },
              ]}
            >
              <MapPin size={14} color={colors.primary} style={{ marginRight: 8, marginTop: 2 }} />
              <Text style={[styles.suggestionText, { color: colors.text }]} numberOfLines={2}>
                {s.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { marginBottom: 14 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 50,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
  },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 9,
  },
  gpsText: { fontSize: 11.5, fontWeight: '800' },
  verifiedRow: { flexDirection: 'row', alignItems: 'center', marginTop: 5, paddingHorizontal: 4 },
  verifiedText: { color: '#10B981', fontSize: 11, fontWeight: '600', flex: 1 },
  noticeText: { color: '#F59E0B', fontSize: 11, marginTop: 5, paddingHorizontal: 4 },
  dropdown: {
    marginTop: 4,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 0.5,
  },
  suggestionText: { fontSize: 12.5, flex: 1, lineHeight: 17 },
});
