import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Lock, Mail, ArrowLeft, KeyRound, CheckCircle2 } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import api from '../services/api';
import { AccountChooserModal, AccountChoiceItem } from '../components/AccountChooserModal';

interface ForgotPasswordScreenProps {
  onBackToLogin: () => void;
}

export const ForgotPasswordScreen: React.FC<ForgotPasswordScreenProps> = ({ onBackToLogin }) => {
  const { colors } = useTheme();
  const [step, setStep] = useState<'lookup' | 'reset' | 'done'>('lookup');
  const [identifier, setIdentifier] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendNotice, setResendNotice] = useState('');

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const [accountChoices, setAccountChoices] = useState<AccountChoiceItem[]>([]);
  const [targetUser, setTargetUser] = useState<{
    id: string;
    username: string;
    maskedEmail: string;
  } | null>(null);

  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const requestResetFor = async (payload: { identifier?: string; userId?: string }, isResend = false) => {
    setIsSubmitting(true);
    setErrorMsg('');
    setStatusMessage('');
    setDevOtpHint(null);
    if (isResend) setResendNotice('');
    try {
      const res = await api.post('/auth/forgot-password', payload);
      const data = res.data;

      if (data?.requiresAccountChoice && Array.isArray(data.accounts)) {
        setAccountChoices(data.accounts);
        return;
      }

      if (data?.success && data?.targetUser) {
        setAccountChoices([]);
        setTargetUser(data.targetUser);
        setStatusMessage(data.message || 'Verification code sent.');
        setDevOtpHint(data.devOtp || null);
        setResendCooldown(30);
        if (isResend) {
          setResendNotice('A new 6-digit reset code was sent to your email.');
        }
        setStep('reset');
        return;
      }

      setErrorMsg(data?.message || 'Unable to find account');
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'No account found with that User ID, email, or phone');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLookup = () => {
    if (!identifier.trim()) {
      setErrorMsg('Please enter your @username, email, or phone');
      return;
    }
    setResendNotice('');
    requestResetFor({ identifier: identifier.trim() });
  };

  const handleResendResetCode = async () => {
    if (resendCooldown > 0 || isSubmitting || !targetUser?.id) return;
    await requestResetFor({ userId: targetUser.id }, true);
  };

  const handleResetPassword = async () => {
    setErrorMsg('');
    if (!otpCode.trim()) {
      setErrorMsg('Please enter the verification code');
      return;
    }
    if (newPassword.length < 6) {
      setErrorMsg('New password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match');
      return;
    }
    if (!targetUser?.id) return;

    setIsSubmitting(true);
    try {
      const res = await api.post('/auth/reset-password', {
        userId: targetUser.id,
        otpCode: otpCode.trim(),
        newPassword,
      });
      if (res.data?.success) {
        setStatusMessage(res.data.message || 'Password updated! You can now log in.');
        setStep('done');
      } else {
        setErrorMsg(res.data?.message || 'Could not reset password');
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Invalid or expired verification code');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={[styles.container, { backgroundColor: colors.background }]}
      keyboardShouldPersistTaps="handled"
    >
      <TouchableOpacity onPress={onBackToLogin} style={styles.backButton}>
        <ArrowLeft size={22} color={colors.text} />
      </TouchableOpacity>

      <View style={styles.content}>
        <View style={[styles.iconCircle, { backgroundColor: colors.surface, borderColor: colors.primary }]}>
          {step === 'done' ? (
            <CheckCircle2 size={32} color="#10B981" />
          ) : (
            <Lock size={32} color={colors.primary} />
          )}
        </View>

        <Text style={[styles.title, { color: colors.text }]}>
          {step === 'done' ? 'Password Updated' : 'Reset Password'}
        </Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {step === 'lookup'
            ? 'Enter your @username, email, or mobile number.\nWe will verify and reset that specific account.'
            : step === 'reset'
              ? `Resetting password for @${targetUser?.username} (${targetUser?.maskedEmail})\nCheck your inbox or spam folder.`
              : statusMessage}
        </Text>

        {errorMsg ? (
          <View style={[styles.errorBanner, { backgroundColor: 'rgba(239, 68, 68, 0.15)' }]}>
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        {step === 'lookup' && (
          <>
            <View style={[styles.inputContainer, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
              <Mail size={18} color={colors.textSecondary} style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: colors.text }]}
                placeholder="Username (@handle), Email, or Phone"
                placeholderTextColor={colors.textMuted}
                value={identifier}
                onChangeText={setIdentifier}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <TouchableOpacity
              style={styles.button}
              onPress={handleLookup}
              disabled={isSubmitting}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={[colors.gradientStart, colors.gradientEnd]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.buttonGradient}
              >
                {isSubmitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.buttonText}>Find Account & Send Code</Text>
                )}
              </LinearGradient>
            </TouchableOpacity>
          </>
        )}

        {step === 'reset' && (
          <>
            {resendNotice ? (
              <View style={styles.resendNoticeBanner}>
                <Text style={styles.resendNoticeText}>{resendNotice}</Text>
              </View>
            ) : null}

            {devOtpHint ? (
              <View style={[styles.devHintBanner, { backgroundColor: 'rgba(0, 242, 254, 0.1)', borderColor: 'rgba(0, 242, 254, 0.35)' }]}>
                <Text style={styles.devHintText}>
                  SMTP not configured yet — Dev reset code: {devOtpHint}
                </Text>
              </View>
            ) : null}

            <View style={[styles.inputContainer, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
              <KeyRound size={18} color={colors.textSecondary} style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: colors.text }]}
                placeholder="6-digit verification code"
                placeholderTextColor={colors.textMuted}
                value={otpCode}
                onChangeText={setOtpCode}
                keyboardType="number-pad"
                maxLength={6}
              />
            </View>

            <View style={[styles.inputContainer, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
              <Lock size={18} color={colors.textSecondary} style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: colors.text }]}
                placeholder="New password (min 6 chars)"
                placeholderTextColor={colors.textMuted}
                value={newPassword}
                onChangeText={setNewPassword}
                secureTextEntry
              />
            </View>

            <View style={[styles.inputContainer, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
              <Lock size={18} color={colors.textSecondary} style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: colors.text }]}
                placeholder="Confirm new password"
                placeholderTextColor={colors.textMuted}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry
              />
            </View>

            <TouchableOpacity
              style={styles.button}
              onPress={handleResetPassword}
              disabled={isSubmitting}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={[colors.gradientStart, colors.gradientEnd]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.buttonGradient}
              >
                {isSubmitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.buttonText}>Update Password</Text>
                )}
              </LinearGradient>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleResendResetCode}
              disabled={resendCooldown > 0 || isSubmitting}
              style={styles.resendButton}
              activeOpacity={0.75}
            >
              <Text
                style={[
                  styles.resendText,
                  { color: resendCooldown > 0 ? colors.textMuted : colors.primary },
                ]}
              >
                {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend Code'}
              </Text>
            </TouchableOpacity>
          </>
        )}

        {step === 'done' && (
          <TouchableOpacity
            style={styles.button}
            onPress={onBackToLogin}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={[colors.gradientStart, colors.gradientEnd]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.buttonGradient}
            >
              <Text style={styles.buttonText}>Back to Log In</Text>
            </LinearGradient>
          </TouchableOpacity>
        )}
      </View>

      <AccountChooserModal
        visible={accountChoices.length > 0}
        accounts={accountChoices}
        title="Select Account to Reset"
        subtitle="Multiple accounts match that email/phone. Pick the @username whose password you want to reset:"
        loading={isSubmitting}
        onSelect={(acc) => requestResetFor({ userId: acc.id })}
        onClose={() => setAccountChoices([])}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    marginBottom: 16,
  },
  content: {
    alignItems: 'center',
    marginTop: 12,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 24,
  },
  errorBanner: {
    width: '100%',
    padding: 10,
    borderRadius: 8,
    marginBottom: 12,
  },
  errorText: {
    color: '#EF4444',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  devHintBanner: {
    width: '100%',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  devHintText: {
    color: '#00F2FE',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  resendNoticeBanner: {
    width: '100%',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    marginBottom: 12,
  },
  resendNoticeText: {
    color: '#34D399',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  resendButton: {
    marginTop: 14,
    paddingVertical: 8,
    alignItems: 'center',
  },
  resendText: {
    fontSize: 13,
    fontWeight: '700',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 50,
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    marginBottom: 14,
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    fontSize: 14,
  },
  button: {
    width: '100%',
    height: 50,
    borderRadius: 25,
    overflow: 'hidden',
    marginTop: 6,
  },
  buttonGradient: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
