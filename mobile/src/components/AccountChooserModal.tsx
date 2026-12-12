import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Image,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { MobileModal } from './MobileModal';
import { X, ChevronRight } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';

export interface AccountChoiceItem {
  id: string;
  username: string;
  fullName: string;
  avatarUrl?: string | null;
}

interface AccountChooserModalProps {
  visible: boolean;
  accounts: AccountChoiceItem[];
  title?: string;
  subtitle?: string;
  loading?: boolean;
  onSelect: (account: AccountChoiceItem) => void;
  onClose: () => void;
}

export const AccountChooserModal: React.FC<AccountChooserModalProps> = ({
  visible,
  accounts,
  title = 'Choose an Account',
  subtitle = 'Multiple accounts are linked to this email. Select which @username you want to continue with:',
  loading = false,
  onSelect,
  onClose,
}) => {
  const { colors } = useTheme();

  return (
    <MobileModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text>

          {loading ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator color={colors.primary} size="small" />
            </View>
          ) : (
            <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
              {accounts.map((acc) => (
                <TouchableOpacity
                  key={acc.id}
                  onPress={() => onSelect(acc)}
                  style={[
                    styles.accountRow,
                    { backgroundColor: colors.surface, borderColor: colors.cardBorder },
                  ]}
                  activeOpacity={0.8}
                >
                  <Image
                    source={{
                      uri:
                        acc.avatarUrl ||
                        'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
                    }}
                    style={styles.avatar}
                  />
                  <View style={styles.info}>
                    <Text style={[styles.handle, { color: colors.text }]}>@{acc.username}</Text>
                    <Text style={[styles.name, { color: colors.textSecondary }]} numberOfLines={1}>
                      {acc.fullName}
                    </Text>
                  </View>
                  <ChevronRight size={18} color={colors.textMuted} />
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </MobileModal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(6, 4, 11, 0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 370,
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    maxHeight: '80%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
  },
  closeBtn: {
    padding: 4,
  },
  subtitle: {
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 14,
  },
  loadingWrap: {
    paddingVertical: 28,
    alignItems: 'center',
  },
  list: {
    maxHeight: 280,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    marginRight: 12,
  },
  info: {
    flex: 1,
  },
  handle: {
    fontSize: 14,
    fontWeight: '700',
  },
  name: {
    fontSize: 12,
    marginTop: 2,
  },
});
