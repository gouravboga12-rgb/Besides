import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Image,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Eye,
  EyeOff,
  Lock,
  Mail,
  User as UserIcon,
  Check,
  CheckCircle2,
  KeyRound,
  ArrowLeft,
} from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { fetchAppConfig } from '../services/api';
import { UsernameField, UsernameAvailabilityStatus } from '../components/UsernameField';
import { validateUsername } from '../utils/username';

interface RegisterScreenProps {
  onNavigateLogin: () => void;
  onRegisterSuccess: () => void;
}

const SIGNUP_INTERESTS = [
  { id: 'Movies', emoji: '🎬' },
  { id: 'Sports', emoji: '⚽' },
  { id: 'Music', emoji: '🎵' },
  { id: 'Travel', emoji: '✈️' },
  { id: 'Food', emoji: '🍜' },
  { id: 'Comedy', emoji: '😄' },
  { id: 'Fashion', emoji: '✨' },
  { id: 'Fitness', emoji: '💪' },
  { id: 'Gaming', emoji: '🎮' },
  { id: 'Technology', emoji: '💻' },
  { id: 'Art', emoji: '🎨' },
  { id: 'Nature', emoji: '🌿' },
];

export const RegisterScreen: React.FC<RegisterScreenProps> = ({
  onNavigateLogin,
  onRegisterSuccess,
}) => {
  const { colors } = useTheme();
  const {
    pendingGoogleProfile,
    googleAuthNotice,
    sendSignupOtp,
    register,
    startGoogleAuth,
    completeGoogleSignup,
    clearPendingGoogle,
    isLoading,
  } = useAuth();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<UsernameAvailabilityStatus>('idle');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  // Standard 2-step Email OTP state (skipped entirely for Google Verified Sign-Up)
  const [otpStep, setOtpStep] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendNotice, setResendNotice] = useState('');
  // Interests onboarding step ("What's your thing? Choose at least 3 interests.")
  const [interestsStep, setInterestsStep] = useState(false);
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [signupsAllowed, setSignupsAllowed] = useState(true);
  const [googleEnabled, setGoogleEnabled] = useState(true);

  useEffect(() => {
    fetchAppConfig()
      .then((cfg) => {
        if (cfg?.platform) {
          setSignupsAllowed(cfg.platform.allowNewSignups !== false);
          setGoogleEnabled(cfg.platform.googleSignInEnabled !== false);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const isGoogleVerifiedMode = Boolean(pendingGoogleProfile);

  // Sync pre-filled Google profile into form when redirected from Login or Google Sign-Up
  useEffect(() => {
    if (pendingGoogleProfile) {
      setEmail(pendingGoogleProfile.email);
      setFullName((prev) => prev || pendingGoogleProfile.name || '');
      setOtpStep(false);
      setOtpCode('');
      setDevOtpHint(null);
    }
  }, [pendingGoogleProfile]);

  const validateBaseFields = (): boolean => {
    setErrorMessage('');
    if (!fullName.trim() || fullName.trim().length < 2) {
      setErrorMessage('Full name must be at least 2 characters');
      return false;
    }

    const handleCheck = validateUsername(username);
    if (!handleCheck.valid) {
      setErrorMessage(handleCheck.reason || 'Please enter a valid Unique User ID');
      return false;
    }
    if (usernameStatus === 'checking') {
      setErrorMessage('Please wait a moment while we check User ID availability');
      return false;
    }
    if (usernameStatus === 'taken' || usernameStatus === 'invalid') {
      setErrorMessage('Please choose an available Unique User ID');
      return false;
    }

    if (!email.trim() || !email.includes('@')) {
      setErrorMessage('Please enter a valid email address');
      return false;
    }
    if (!password || password.length < 6) {
      setErrorMessage('Password must be at least 6 characters');
      return false;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match');
      return false;
    }
    if (!agreeTerms) {
      setErrorMessage('Please accept the Terms & Privacy Policy');
      return false;
    }
    return true;
  };

  const toggleInterest = (id: string) => {
    setSelectedInterests((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmitForm = async () => {
    if (!signupsAllowed) {
      setErrorMessage('New account registrations are temporarily paused. Please check back later.');
      return;
    }
    if (!validateBaseFields()) return;
    setErrorMessage('');
    setInterestsStep(true);
  };

  const handleContinueFromInterests = async () => {
    setErrorMessage('');
    if (selectedInterests.length < 3) {
      setErrorMessage('Please choose at least 3 interests to continue.');
      return;
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('besides_user_interests', JSON.stringify(selectedInterests));
      }
    } catch {}

    // Google Verified Sign-Up: Skip OTP completely & create account directly
    if (isGoogleVerifiedMode) {
      const res = await completeGoogleSignup({
        username: username.trim(),
        fullName: fullName.trim(),
        password,
      });
      if (res.success) {
        onRegisterSuccess();
      } else {
        setErrorMessage(res.message || 'Could not complete Google Sign-Up');
      }
      return;
    }

    // Standard Sign-Up Step 2: Send Email OTP
    const otpRes = await sendSignupOtp({
      fullName: fullName.trim(),
      username: username.trim(),
      email: email.trim(),
      password,
    });
    if (otpRes.success) {
      setDevOtpHint(otpRes.devOtp || null);
      setResendNotice('');
      setResendCooldown(30);
      setInterestsStep(false);
      setOtpStep(true);
    } else {
      setErrorMessage(otpRes.message || 'Failed to send verification code');
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isLoading) return;
    setErrorMessage('');
    setResendNotice('');
    const otpRes = await sendSignupOtp({
      fullName: fullName.trim(),
      username: username.trim(),
      email: email.trim(),
      password,
    });
    if (otpRes.success) {
      setDevOtpHint(otpRes.devOtp || null);
      setResendCooldown(30);
      setResendNotice('A new 6-digit verification code has been sent to your email.');
    } else {
      setErrorMessage(otpRes.message || 'Failed to resend verification code');
    }
  };

  const handleVerifyOtpAndRegister = async () => {
    setErrorMessage('');
    if (!otpCode.trim() || otpCode.trim().length < 4) {
      setErrorMessage('Please enter the 6-digit verification code');
      return;
    }

    const res = await register({
      fullName: fullName.trim(),
      username: username.trim(),
      email: email.trim(),
      password,
      otpCode: otpCode.trim(),
      interests: selectedInterests,
    });
    if (res.success) {
      onRegisterSuccess();
    } else {
      setErrorMessage(res.message || 'Verification failed');
    }
  };

  const handleGoogleSignUp = async () => {
    if (!googleEnabled) {
      setErrorMessage('Google Sign-In is temporarily disabled.');
      return;
    }
    setErrorMessage('');
    const res = await startGoogleAuth('signup');
    if (res.success && res.googleSignupReady) {
      // pendingGoogleProfile effect pre-fills Email (locked) & Name
      return;
    }
    if (res.message && !res.googleSignupReady) {
      setErrorMessage(res.message);
    }
  };

  if (interestsStep && !otpStep) {
    const canContinue = selectedInterests.length >= 3;
    return (
      <ScrollView
        contentContainerStyle={[styles.container, styles.interestsContainer]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.interestsHeader}>
          <TouchableOpacity
            onPress={() => setInterestsStep(false)}
            style={styles.interestsLogoRow}
            activeOpacity={0.8}
          >
            <Image
              source={require('../../assets/logo.png')}
              style={{ width: 42, height: 42 }}
              resizeMode="contain"
            />
          </TouchableOpacity>
          <Text style={styles.interestsTitle}>What’s your thing?</Text>
          <Text style={styles.interestsSubtitle}>Choose at least 3 interests.</Text>
        </View>

        {errorMessage ? (
          <View style={[styles.errorBanner, { backgroundColor: 'rgba(239, 68, 68, 0.15)', marginBottom: 12 }]}>
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        <View style={styles.interestsGrid}>
          {SIGNUP_INTERESTS.map((item) => {
            const active = selectedInterests.includes(item.id);
            return (
              <TouchableOpacity
                key={item.id}
                style={[styles.interestCard, active && styles.interestCardActive]}
                onPress={() => toggleInterest(item.id)}
                activeOpacity={0.82}
              >
                <Text style={styles.interestEmoji}>{item.emoji}</Text>
                <Text style={[styles.interestLabel, active && styles.interestLabelActive]}>
                  {item.id}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.interestsCountText}>{selectedInterests.length} selected</Text>

        <TouchableOpacity
          style={[
            styles.interestsContinueBtn,
            !canContinue && styles.interestsContinueBtnDisabled,
          ]}
          onPress={handleContinueFromInterests}
          disabled={!canContinue || isLoading}
          activeOpacity={0.85}
        >
          {isLoading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.interestsContinueText}>Continue  →</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={[styles.container, { backgroundColor: colors.background }]}
      keyboardShouldPersistTaps="handled"
    >
      {/* Header */}
      <View style={styles.header}>
        <Image
          source={require('../../assets/logo.png')}
          style={styles.logoImage}
          resizeMode="contain"
        />
        <Text style={[styles.title, { color: colors.text }]}>
          {otpStep ? 'Verify Email' : 'Create Account'}
        </Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {otpStep
            ? `Enter the 6-digit code sent to ${email}\nCheck your inbox or spam folder.`
            : 'Choose your unique @username on Besides'}
        </Text>
      </View>

      {/* Form */}
      <View style={styles.form}>
        {googleAuthNotice ? (
          <View style={[styles.noticeBanner, { backgroundColor: 'rgba(245, 158, 11, 0.14)', borderColor: 'rgba(245, 158, 11, 0.45)' }]}>
            <Text style={styles.noticeText}>{googleAuthNotice}</Text>
          </View>
        ) : null}

        {errorMessage ? (
          <View style={[styles.errorBanner, { backgroundColor: 'rgba(239, 68, 68, 0.15)' }]}>
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        {otpStep ? (
          <View>
            <TouchableOpacity
              onPress={() => {
                setOtpStep(false);
                setOtpCode('');
                setErrorMessage('');
              }}
              style={styles.backRow}
            >
              <ArrowLeft size={16} color={colors.textSecondary} style={{ marginRight: 6 }} />
              <Text style={[styles.backText, { color: colors.textSecondary }]}>
                Edit sign-up details (@{username})
              </Text>
            </TouchableOpacity>

            {resendNotice ? (
              <View style={styles.resendNoticeBanner}>
                <Text style={styles.resendNoticeText}>{resendNotice}</Text>
              </View>
            ) : null}

            {devOtpHint ? (
              <View style={[styles.devHintBanner, { backgroundColor: 'rgba(0, 242, 254, 0.1)', borderColor: 'rgba(0, 242, 254, 0.35)' }]}>
                <Text style={styles.devHintText}>
                  SMTP not configured yet — Dev verification code: {devOtpHint}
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

            <TouchableOpacity
              style={styles.submitButton}
              onPress={handleVerifyOtpAndRegister}
              disabled={isLoading}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={[colors.gradientStart, colors.gradientEnd]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.buttonGradient}
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitButtonText}>Verify & Create Account</Text>
                )}
              </LinearGradient>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleResendOtp}
              disabled={resendCooldown > 0 || isLoading}
              style={styles.resendButton}
              activeOpacity={0.75}
            >
              <Text
                style={[
                  styles.resendText,
                  { color: resendCooldown > 0 ? colors.textMuted : colors.primary },
                ]}
              >
                {resendCooldown > 0
                  ? `Didn't receive the code? Resend in ${resendCooldown}s`
                  : "Didn't receive the code? Resend Code"}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View>
            {/* Full Name */}
            <View style={[styles.inputContainer, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
              <UserIcon size={18} color={colors.textSecondary} style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: colors.text }]}
                placeholder="Full Name"
                placeholderTextColor={colors.textMuted}
                value={fullName}
                onChangeText={setFullName}
              />
            </View>

            {/* Unique User ID (@username) with live debounced check */}
            <UsernameField
              value={username}
              onChangeUsername={setUsername}
              onStatusChange={setUsernameStatus}
              placeholder="Unique User ID (e.g. john_doe)"
            />

            {/* Email (locked + badge when Google Verified) */}
            {isGoogleVerifiedMode && (
              <View style={styles.verifiedBadgeRow}>
                <View style={styles.verifiedPill}>
                  <CheckCircle2 size={14} color="#10B981" style={{ marginRight: 5 }} />
                  <Text style={styles.verifiedPillText}>Google Verified — No OTP Needed</Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    clearPendingGoogle();
                    setEmail('');
                  }}
                >
                  <Text style={[styles.changeEmailText, { color: colors.primary }]}>Change</Text>
                </TouchableOpacity>
              </View>
            )}

            <View
              style={[
                styles.inputContainer,
                {
                  backgroundColor: colors.inputBg,
                  borderColor: isGoogleVerifiedMode ? '#10B981' : colors.inputBorder,
                  opacity: isGoogleVerifiedMode ? 0.85 : 1,
                },
              ]}
            >
              <Mail size={18} color={isGoogleVerifiedMode ? '#10B981' : colors.textSecondary} style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: colors.text }]}
                placeholder="Email address"
                placeholderTextColor={colors.textMuted}
                value={email}
                onChangeText={setEmail}
                editable={!isGoogleVerifiedMode}
                autoCapitalize="none"
                keyboardType="email-address"
              />
            </View>

            {/* Password */}
            <View style={[styles.inputContainer, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
              <Lock size={18} color={colors.textSecondary} style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: colors.text }]}
                placeholder="Password (min 6 characters)"
                placeholderTextColor={colors.textMuted}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
              />
              <TouchableOpacity
                onPress={() => setShowPassword(!showPassword)}
                style={styles.eyeIcon}
              >
                {showPassword ? (
                  <EyeOff size={18} color={colors.textSecondary} />
                ) : (
                  <Eye size={18} color={colors.textSecondary} />
                )}
              </TouchableOpacity>
            </View>

            {/* Confirm Password */}
            <View style={[styles.inputContainer, { backgroundColor: colors.inputBg, borderColor: colors.inputBorder }]}>
              <Lock size={18} color={colors.textSecondary} style={styles.inputIcon} />
              <TextInput
                style={[styles.input, { color: colors.text }]}
                placeholder="Confirm Password"
                placeholderTextColor={colors.textMuted}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry={!showPassword}
              />
            </View>

            {/* Terms Checkbox */}
            <TouchableOpacity
              style={styles.termsRow}
              onPress={() => setAgreeTerms(!agreeTerms)}
              activeOpacity={0.8}
            >
              <View
                style={[
                  styles.checkbox,
                  {
                    borderColor: agreeTerms ? colors.primary : colors.textMuted,
                    backgroundColor: agreeTerms ? colors.primary : 'transparent',
                  },
                ]}
              >
                {agreeTerms && <Check size={12} color="#FFFFFF" strokeWidth={3} />}
              </View>
              <Text style={[styles.termsText, { color: colors.textSecondary }]}>
                I agree to the <Text style={{ color: colors.primary }}>Terms & Privacy Policy</Text>
              </Text>
            </TouchableOpacity>

            {/* Submit Button */}
            <TouchableOpacity
              style={styles.submitButton}
              onPress={handleSubmitForm}
              disabled={isLoading}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={[colors.gradientStart, colors.gradientEnd]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.buttonGradient}
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitButtonText}>
                    {isGoogleVerifiedMode ? 'Create Account' : 'Continue'}
                  </Text>
                )}
              </LinearGradient>
            </TouchableOpacity>

            {/* Google Sign-Up Button (hidden once already Google Verified) */}
            {!isGoogleVerifiedMode && (
              <>
                <View style={styles.separatorRow}>
                  <View style={[styles.divider, { backgroundColor: colors.cardBorder }]} />
                  <Text style={[styles.separatorText, { color: colors.textMuted }]}>
                    or continue with
                  </Text>
                  <View style={[styles.divider, { backgroundColor: colors.cardBorder }]} />
                </View>

                <TouchableOpacity
                  style={[styles.googleSignInButton, { backgroundColor: colors.surface, borderColor: colors.cardBorder }]}
                  onPress={handleGoogleSignUp}
                  disabled={isLoading}
                  activeOpacity={0.8}
                >
                  <Svg width={20} height={20} viewBox="0 0 24 24" style={{ marginRight: 10 }}>
                    <Path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.66v3.04h3.86c2.26-2.09 3.685-5.17 3.685-9.14z"
                    />
                    <Path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3.04c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.26v3.13C3.26 21.36 7.36 24 12 24z"
                    />
                    <Path
                      fill="#FBBC05"
                      d="M5.27 14.25c-.25-.72-.38-1.49-.38-2.25s.13-1.53.38-2.25V6.62H1.26C.46 8.23 0 10.06 0 12s.46 3.77 1.26 5.38l4.01-3.13z"
                    />
                    <Path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.36 0 3.26 2.64 1.26 6.62l4.01 3.13c.95-2.85 3.6-4.96 6.73-4.96z"
                    />
                  </Svg>
                  <Text style={[styles.googleSignInText, { color: colors.text }]}>
                    Sign up with Google
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}
      </View>

      {/* Footer */}
      <View style={styles.footer}>
        <Text style={[styles.footerText, { color: colors.textSecondary }]}>
          Already have an account?{' '}
        </Text>
        <TouchableOpacity
          onPress={() => {
            clearPendingGoogle();
            onNavigateLogin();
          }}
        >
          <Text style={[styles.loginText, { color: colors.primary }]}>Log In</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 24,
    paddingVertical: 20,
    justifyContent: 'space-between',
    minHeight: '100%',
  },
  header: {
    alignItems: 'center',
    marginVertical: 10,
  },
  logoImage: {
    width: 55,
    height: 55,
    marginBottom: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 13,
    textAlign: 'center',
  },
  form: {
    width: '100%',
    marginVertical: 10,
  },
  noticeBanner: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  noticeText: {
    color: '#FBBF24',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  errorBanner: {
    padding: 10,
    borderRadius: 8,
    marginBottom: 10,
  },
  errorText: {
    color: '#EF4444',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  devHintBanner: {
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
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  backText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  verifiedBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    paddingHorizontal: 2,
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  verifiedPillText: {
    color: '#10B981',
    fontSize: 11.5,
    fontWeight: '700',
  },
  changeEmailText: {
    fontSize: 12,
    fontWeight: '700',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    fontSize: 14,
    height: '100%',
  },
  eyeIcon: {
    padding: 6,
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    marginTop: 4,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  termsText: {
    fontSize: 11,
  },
  submitButton: {
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
    shadowColor: '#E0287D',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  buttonGradient: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  separatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 14,
  },
  divider: {
    flex: 1,
    height: 1,
  },
  separatorText: {
    marginHorizontal: 10,
    fontSize: 12,
    fontWeight: '500',
  },
  googleSignInButton: {
    flexDirection: 'row',
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  googleSignInText: {
    fontSize: 14,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 16,
  },
  footerText: {
    fontSize: 13,
  },
  loginText: {
    fontSize: 13,
    fontWeight: '700',
  },
  interestsContainer: {
    backgroundColor: '#050806',
    paddingHorizontal: 20,
    paddingTop: 32,
    paddingBottom: 32,
    justifyContent: 'space-between',
  },
  interestsHeader: {
    marginBottom: 20,
  },
  interestsLogoRow: {
    marginBottom: 16,
    alignSelf: 'flex-start',
  },
  interestsTitle: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  interestsSubtitle: {
    color: '#94A3B8',
    fontSize: 14,
    marginTop: 6,
    fontWeight: '500',
  },
  interestsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  interestCard: {
    width: '31%',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  interestCardActive: {
    backgroundColor: 'rgba(224, 40, 125, 0.18)',
    borderColor: '#E0287D',
  },
  interestEmoji: {
    fontSize: 24,
    marginBottom: 8,
  },
  interestLabel: {
    color: '#E2E8F0',
    fontSize: 12.5,
    fontWeight: '700',
  },
  interestLabelActive: {
    color: '#FF5FA2',
  },
  interestsCountText: {
    color: '#94A3B8',
    fontSize: 12.5,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 18,
    marginBottom: 14,
  },
  interestsContinueBtn: {
    width: '100%',
    height: 52,
    borderRadius: 26,
    backgroundColor: '#E0287D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  interestsContinueBtnDisabled: {
    opacity: 0.45,
  },
  interestsContinueText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
});
