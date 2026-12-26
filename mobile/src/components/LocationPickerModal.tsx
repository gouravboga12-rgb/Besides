import React, { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, MapPin, Navigation, X } from 'lucide-react-native';
import { MobileModal } from './MobileModal';
import { LocationAutocompleteField, SelectedLocationValue } from './LocationAutocompleteField';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';

interface LocationPickerModalProps {
  visible: boolean;
  onClose: () => void;
  onLocationSaved?: (loc: SelectedLocationValue) => void;
  title?: string;
  subtitle?: string;
}

export const LocationPickerModal: React.FC<LocationPickerModalProps> = ({
  visible,
  onClose,
  onLocationSaved,
  title = 'Set Your Location',
  subtitle = 'Used for Nearby Radar & local creator discovery. Your exact GPS stays private.',
}) => {
  const { colors, isDark } = useTheme();
  const { user, updateUser } = useAuth();

  const [selectedLoc, setSelectedLoc] = useState<SelectedLocationValue | null>(() =>
    user?.userLocation
      ? {
          latitude: user.userLocation.latitude,
          longitude: user.userLocation.longitude,
          address: user.userLocation.address || null,
          city: user.userLocation.city || null,
          state: user.userLocation.state || null,
          country: user.userLocation.country || null,
        }
      : null
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSave = async () => {
    setErrorMsg('');
    if (!selectedLoc) {
      setErrorMsg('Please select a place from suggestions or tap GPS first.');
      return;
    }
    setSaving(true);
    try {
      await Promise.all([
        api.put('/users/profile', { location: selectedLoc }),
        api.post('/maps/visibility', { enabled: true }).catch(() => {}),
      ]);
      updateUser({ userLocation: selectedLoc });
      onLocationSaved?.(selectedLoc);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Failed to save location. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <MobileModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            !isDark && { backgroundColor: colors.card, borderColor: colors.cardBorder },
          ]}
        >
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <MapPin size={18} color={colors.primary} style={{ marginRight: 8 }} />
              <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeBtn, !isDark && { backgroundColor: colors.surface }]}
            >
              <X size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="always">
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text>

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            <LocationAutocompleteField
              value={selectedLoc}
              onChange={(loc) => {
                setErrorMsg('');
                setSelectedLoc(loc);
              }}
              placeholder="Search city / area or tap GPS..."
            />

            <View
              style={[
                styles.infoNote,
                !isDark && { backgroundColor: colors.surface, borderColor: colors.cardBorder, borderWidth: 1 },
              ]}
            >
              <Navigation size={13} color={isDark ? '#00F2FE' : colors.primary} style={{ marginRight: 6, marginTop: 1 }} />
              <Text style={[styles.infoText, { color: colors.textSecondary }]}>
                You can update your location anytime from the header location pill, Explore, or Edit Profile.
              </Text>
            </View>

            <TouchableOpacity
              onPress={handleSave}
              disabled={saving}
              style={[styles.saveBtn, saving && { opacity: 0.7 }]}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={[colors.gradientStart, colors.gradientEnd]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.saveGradient}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Check size={16} color="#FFFFFF" strokeWidth={2.6} style={{ marginRight: 6 }} />
                    <Text style={styles.saveText}>Apply Location</Text>
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </MobileModal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.76)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  card: {
    width: '100%',
    maxWidth: 350,
    maxHeight: '85%',
    backgroundColor: '#161129',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(224, 40, 125, 0.35)',
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 16.5,
    fontWeight: '800',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 14,
  },
  errorBox: {
    backgroundColor: 'rgba(239, 68, 68, 0.16)',
    borderRadius: 10,
    padding: 9,
    marginBottom: 10,
  },
  errorText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  infoNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: 'rgba(0, 242, 254, 0.08)',
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
  },
  infoText: {
    flex: 1,
    color: '#CBD5E1',
    fontSize: 11,
    lineHeight: 15,
  },
  saveBtn: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  saveGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  saveText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
