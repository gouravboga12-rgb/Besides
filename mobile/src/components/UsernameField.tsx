import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { CheckCircle2, XCircle } from 'lucide-react-native';
import api from '../services/api';
import { useTheme } from '../theme/ThemeContext';
import {
  normalizeUsername,
  sanitizeUsernameInput,
  validateUsername,
} from '../utils/username';

export type UsernameAvailabilityStatus =
  | 'idle'
  | 'unchanged'
  | 'checking'
  | 'available'
  | 'taken'
  | 'invalid';

interface UsernameFieldProps {
  value: string;
  onChangeUsername: (sanitized: string) => void;
  onStatusChange?: (status: UsernameAvailabilityStatus) => void;
  excludeUserId?: string;
  currentUsername?: string;
  placeholder?: string;
  compact?: boolean;
}

export const UsernameField: React.FC<UsernameFieldProps> = ({
  value,
  onChangeUsername,
  onStatusChange,
  excludeUserId,
  currentUsername,
  placeholder = 'username',
  compact = false,
}) => {
  const { colors } = useTheme();
  const [status, setStatus] = useState<UsernameAvailabilityStatus>('idle');
  const [reason, setReason] = useState<string>('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const latestQueryRef = useRef<string>('');

  const updateStatus = (next: UsernameAvailabilityStatus) => {
    setStatus(next);
    onStatusChange?.(next);
  };

  useEffect(() => {
    const clean = normalizeUsername(value);
    const currentClean = currentUsername ? normalizeUsername(currentUsername) : '';

    if (!clean) {
      setReason('');
      setSuggestions([]);
      updateStatus('idle');
      return;
    }

    if (currentClean && clean === currentClean) {
      setReason('');
      setSuggestions([]);
      updateStatus('unchanged');
      return;
    }

    const localCheck = validateUsername(clean);
    if (!localCheck.valid) {
      setReason(localCheck.reason || 'Invalid User ID');
      setSuggestions([]);
      updateStatus('invalid');
      return;
    }

    setReason('');
    setSuggestions([]);
    updateStatus('checking');
    latestQueryRef.current = clean;

    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/auth/check-username', {
          params: {
            username: clean,
            ...(excludeUserId ? { excludeUserId } : {}),
          },
        });
        if (latestQueryRef.current !== clean) return;

        if (res.data?.available) {
          setReason('');
          setSuggestions([]);
          updateStatus('available');
        } else {
          setReason(res.data?.reason || 'This User ID is already taken');
          setSuggestions(Array.isArray(res.data?.suggestions) ? res.data.suggestions : []);
          updateStatus(
            res.data?.reason === 'This User ID is already taken' ? 'taken' : 'invalid'
          );
        }
      } catch {
        if (latestQueryRef.current !== clean) return;
        setReason('Could not verify availability');
        updateStatus('idle');
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [value, excludeUserId, currentUsername]);

  const handleTextChange = (text: string) => {
    onChangeUsername(sanitizeUsernameInput(text));
  };

  return (
    <View style={styles.wrapper}>
      <View
        style={[
          styles.inputContainer,
          compact && styles.inputContainerCompact,
          {
            backgroundColor: colors.inputBg,
            borderColor:
              status === 'available'
                ? '#10B981'
                : status === 'taken' || status === 'invalid'
                  ? '#EF4444'
                  : colors.inputBorder,
          },
        ]}
      >
        <Text style={[styles.atSymbol, { color: colors.primary }]}>@</Text>
        <TextInput
          style={[styles.input, { color: colors.text }]}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          value={value}
          onChangeText={handleTextChange}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {status === 'checking' && <ActivityIndicator size="small" color={colors.primary} />}
        {status === 'available' && <CheckCircle2 size={18} color="#10B981" />}
        {(status === 'taken' || status === 'invalid') && <XCircle size={18} color="#EF4444" />}
      </View>

      {status === 'checking' && (
        <Text style={[styles.statusText, { color: colors.textSecondary }]}>Checking availability...</Text>
      )}
      {status === 'available' && (
        <Text style={[styles.statusText, { color: '#10B981' }]}>✓ Available (@{value})</Text>
      )}
      {(status === 'taken' || status === 'invalid') && reason ? (
        <Text style={[styles.statusText, { color: '#EF4444' }]}>✕ {reason}</Text>
      ) : null}

      {suggestions.length > 0 && (
        <View style={styles.suggestionsRow}>
          <Text style={[styles.suggestionsLabel, { color: colors.textMuted }]}>Try:</Text>
          {suggestions.map((sug) => (
            <TouchableOpacity
              key={sug}
              onPress={() => onChangeUsername(sug)}
              style={[
                styles.suggestionChip,
                { backgroundColor: colors.surface, borderColor: colors.cardBorder },
              ]}
              activeOpacity={0.75}
            >
              <Text style={[styles.suggestionText, { color: colors.primary }]}>@{sug}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: 12,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  inputContainerCompact: {
    height: 44,
    borderRadius: 12,
  },
  atSymbol: {
    fontSize: 16,
    fontWeight: '800',
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 14,
    height: '100%',
  },
  statusText: {
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 5,
    marginLeft: 4,
  },
  suggestionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    marginLeft: 4,
  },
  suggestionsLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  suggestionChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  suggestionText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
});
