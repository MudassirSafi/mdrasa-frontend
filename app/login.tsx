import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  TextInput,
  Linking,
  Image,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, spacing, radius, typography, shadows } from '../src/theme';
import { Button, Input } from '../src/components';
import { useAuth } from '../src/features/auth/auth.context';
import {
  signInSchema,
  signUpSchema,
  getPasswordStrength,
  mapFirebaseAuthError,
} from '../src/features/auth/auth.schema';
import { changeLanguage, translateValidationMessage, useRTL } from '../src/i18n';
import {
  useAppConfig,
  formatWhatsAppUrl,
  SECONDARY_SUPPORT_WHATSAPP,
} from '../src/services/appConfig.context';
import type { AppLanguage } from '../src/database/schema';

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { textAlign, urduTextStyle, backIcon } = useRTL();
  const {
    isAuthenticated,
    isOfflineMode,
    signIn,
    signUp,
    sendPasswordReset,
    continueOffline,
    isFirebaseAvailable,
  } = useAuth();
  const { config: appConfig } = useAppConfig();
  const supportPhone = appConfig.supportWhatsApp || '03319613655';
  const secondaryPhone = SECONDARY_SUPPORT_WHATSAPP;

  const [mode, setMode] = useState<'SIGN_IN' | 'SIGN_UP'>('SIGN_IN');
  const signupsClosed = mode === 'SIGN_UP' && !appConfig.allowNewSignups;
  const [name, setName] = useState('');
  const [madrasaName, setMadrasaName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [authErrorBanner, setAuthErrorBanner] = useState<string | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s = Keyboard.addListener(showEv, (e) => setKeyboardHeight(e.endCoordinates?.height ?? 0));
    const h = Keyboard.addListener(hideEv, () => setKeyboardHeight(0));
    return () => {
      s.remove();
      h.remove();
    };
  }, []);

  const scrollToBottomSoon = () => {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 150);
  };

  const currentLang: AppLanguage = i18n.language === 'ur' ? 'ur' : 'en';

  const passwordStrength = useMemo(() => getPasswordStrength(password), [password]);

  const handleSelectLanguage = async (lng: AppLanguage) => {
    if (lng === currentLang) return;
    const { requiresRestart } = await changeLanguage(lng);
    if (requiresRestart) {
      Alert.alert(t('settings.languageRestartTitle'), t('settings.languageRestartDesc'));
    }
  };

  const clearFieldError = (field: string) => {
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (authErrorBanner) setAuthErrorBanner(null);
  };

  const validate = (): boolean => {
    const schema = mode === 'SIGN_IN' ? signInSchema : signUpSchema;
    const payload =
      mode === 'SIGN_IN'
        ? { email, password }
        : { name, madrasaName, email, password, confirmPassword };

    const result = schema.safeParse(payload);
    if (!result.success) {
      const errs: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const key = String(issue.path[0] || '');
        if (key && !errs[key]) {
          errs[key] = translateValidationMessage(issue.message);
        }
      }
      setErrors(errs);
      return false;
    }
    setErrors({});
    return true;
  };

  const handleSubmit = async () => {
    setAuthErrorBanner(null);
    if (!validate()) return;

    setSubmitting(true);
    try {
      if (mode === 'SIGN_IN') {
        await signIn(email, password);
      } else {
        await signUp({
          name,
          email,
          password,
          madrasaName,
          language: currentLang,
        });
      }
      router.replace('/(tabs)');
    } catch (err) {
      const key = mapFirebaseAuthError(
        err,
        mode === 'SIGN_IN' ? 'auth.loginFailed' : 'auth.signUpFailed'
      );
      setAuthErrorBanner(t(key));
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setAuthErrorBanner(null);
    const emailCheck = signInSchema.shape.email.safeParse(email);
    if (!emailCheck.success) {
      setErrors((prev) => ({ ...prev, email: t('validation.emailInvalid') }));
      Alert.alert(t('common.error'), t('auth.enterEmailFirst'));
      return;
    }
    try {
      await sendPasswordReset(email);
      Alert.alert(t('auth.resetSentTitle'), t('auth.resetSentDesc'));
    } catch (err) {
      const key = mapFirebaseAuthError(err, 'auth.loginFailed');
      setAuthErrorBanner(t(key));
    }
  };

  const handleContinueOffline = async () => {
    if (isAuthenticated && isOfflineMode) {
      router.replace('/(tabs)');
      return;
    }
    await continueOffline();
    router.replace('/(tabs)');
  };

  const strengthColor =
    passwordStrength === 'strong'
      ? colors.success
      : passwordStrength === 'medium'
      ? colors.warning
      : colors.error;

  const strengthLabel =
    passwordStrength === 'strong'
      ? t('auth.passwordStrengthStrong')
      : passwordStrength === 'medium'
      ? t('auth.passwordStrengthMedium')
      : t('auth.passwordStrengthWeak');

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: Math.max(insets.top + 16, 32),
            paddingBottom:
              keyboardHeight > 0
                ? keyboardHeight + spacing.xxl
                : Math.max(insets.bottom + 32, 40),
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets
      >
        {/* Top Bar: Back button (if opened from Offline Mode) + Language Toggle */}
        <View style={styles.topRow}>
          {isAuthenticated && isOfflineMode ? (
            <TouchableOpacity
              style={styles.backPill}
              onPress={() => router.replace('/(tabs)')}
              activeOpacity={0.75}
            >
              <Ionicons name={backIcon} size={18} color={colors.primary} />
              <Text style={styles.backPillText}>{t('auth.backToApp')}</Text>
            </TouchableOpacity>
          ) : (
            <View />
          )}

          <View style={styles.langToggle}>
            <TouchableOpacity
              style={[styles.langBtn, currentLang === 'en' && styles.langBtnActive]}
              onPress={() => handleSelectLanguage('en')}
              activeOpacity={0.8}
            >
              <Text style={[styles.langBtnText, currentLang === 'en' && styles.langBtnTextActive]}>
                EN
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.langBtn, currentLang === 'ur' && styles.langBtnActive]}
              onPress={() => handleSelectLanguage('ur')}
              activeOpacity={0.8}
            >
              <Text style={[styles.langBtnText, currentLang === 'ur' && styles.langBtnTextActive]}>
                اردو
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Brand Header */}
        <View style={styles.brandBox}>
          <View style={[styles.logoCircle, shadows.md, { backgroundColor: '#013E45', padding: 8 }]}>
            <Image
              source={require('../assets/medvonizam-welcome.png')}
              style={{ width: 52, height: 52 }}
              resizeMode="contain"
            />
          </View>
          <Text style={[styles.brandTitle, urduTextStyle]}>{t('auth.welcomeTitle')}</Text>
          <Text style={[styles.brandSubtitle, urduTextStyle]}>{t('auth.welcomeSubtitle')}</Text>
        </View>

        {/* Auth Card */}
        <View style={[styles.card, shadows.md]}>
          {/* Mode Switcher Tabs */}
          {isFirebaseAvailable && (
            <View style={styles.modeTabs}>
              <TouchableOpacity
                style={[styles.modeTab, mode === 'SIGN_IN' && styles.modeTabActive]}
                onPress={() => {
                  setMode('SIGN_IN');
                  setErrors({});
                  setAuthErrorBanner(null);
                }}
                activeOpacity={0.85}
              >
                <Text
                  style={[styles.modeTabText, mode === 'SIGN_IN' && styles.modeTabTextActive]}
                >
                  {t('auth.login')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeTab, mode === 'SIGN_UP' && styles.modeTabActive]}
                onPress={() => {
                  setMode('SIGN_UP');
                  setErrors({});
                  setAuthErrorBanner(null);
                }}
                activeOpacity={0.85}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  {!appConfig.allowNewSignups && (
                    <Ionicons
                      name="lock-closed"
                      size={12}
                      color={mode === 'SIGN_UP' ? colors.primary : colors.textMuted}
                    />
                  )}
                  <Text
                    style={[styles.modeTabText, mode === 'SIGN_UP' && styles.modeTabTextActive]}
                  >
                    {t('auth.createAccount')}
                  </Text>
                </View>
              </TouchableOpacity>
            </View>
          )}

          {/* Registrations Closed Card (Admin-only registration) */}
          {signupsClosed ? (
            <View style={styles.closedBox}>
              <View style={styles.closedIconWrap}>
                <Ionicons name="logo-whatsapp" size={30} color="#16A34A" />
              </View>
              <Text style={[styles.closedTitle, urduTextStyle]}>
                {t('auth.registrationsClosedTitle')}
              </Text>
              <Text style={[styles.closedDesc, urduTextStyle]}>
                {t('auth.registrationsClosedDesc')}
              </Text>

              <TouchableOpacity
                style={styles.whatsappCta}
                onPress={() =>
                  Linking.openURL(
                    formatWhatsAppUrl(
                      supportPhone,
                      'Assalam-o-Alaikum, I want to register my Madrasa in MedvoNizam App.'
                    )
                  )
                }
                activeOpacity={0.85}
              >
                <Ionicons name="logo-whatsapp" size={18} color={colors.textInverse} />
                <Text style={[styles.whatsappCtaText, urduTextStyle]}>
                  {t('auth.contactWhatsApp', { phone: supportPhone })}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.whatsappCta}
                onPress={() =>
                  Linking.openURL(
                    formatWhatsAppUrl(
                      secondaryPhone,
                      'Assalam-o-Alaikum, I want to register my Madrasa in MedvoNizam App.'
                    )
                  )
                }
                activeOpacity={0.85}
              >
                <Ionicons name="logo-whatsapp" size={18} color={colors.textInverse} />
                <Text style={[styles.whatsappCtaText, urduTextStyle]}>
                  {t('auth.contactWhatsApp', { phone: secondaryPhone })}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.callCta, { opacity: 0.48, marginTop: 4 }]}
                disabled
              >
                <Ionicons name="lock-closed-outline" size={15} color={colors.textMuted} />
                <Text style={[styles.callCtaText, { color: colors.textMuted }, urduTextStyle]}>
                  {t('auth.createAccount')}
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
          {/* Friendly Inline Auth Error Banner */}
          {authErrorBanner && (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={18} color={colors.error} />
              <Text style={[styles.errorBannerText, { textAlign }, urduTextStyle]}>
                {authErrorBanner}
              </Text>
            </View>
          )}

          {mode === 'SIGN_UP' && (
            <>
              <Input
                label={t('auth.fullName')}
                value={name}
                onChangeText={(val) => {
                  setName(val);
                  clearFieldError('name');
                }}
                placeholder={t('auth.fullNamePlaceholder')}
                error={errors.name}
              />
              <Input
                label={t('auth.madrasaName')}
                value={madrasaName}
                onChangeText={(val) => {
                  setMadrasaName(val);
                  clearFieldError('madrasaName');
                }}
                placeholder={t('auth.madrasaNamePlaceholder')}
                error={errors.madrasaName}
              />
            </>
          )}

          <Input
            label={t('auth.email')}
            value={email}
            onChangeText={(val) => {
              setEmail(val);
              clearFieldError('email');
            }}
            placeholder={t('auth.emailPlaceholder')}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            error={errors.email}
          />

          {/* Password Input with Show/Hide Eye Toggle */}
          <View style={styles.fieldWrap}>
            <Text style={[styles.fieldLabel, { textAlign }, urduTextStyle]}>
              {t('auth.password')}
            </Text>
            <View
              style={[
                styles.passwordRow,
                errors.password ? styles.passwordRowError : null,
              ]}
            >
              <TextInput
                style={styles.passwordInput}
                value={password}
                onChangeText={(val) => {
                  setPassword(val);
                  clearFieldError('password');
                }}
                onFocus={scrollToBottomSoon}
                placeholder={t('auth.passwordPlaceholder')}
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((prev) => !prev)}
                style={styles.eyeBtn}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={colors.textMuted}
                />
              </TouchableOpacity>
            </View>
            {errors.password ? (
              <Text style={[styles.fieldError, { textAlign }, urduTextStyle]}>
                {errors.password}
              </Text>
            ) : null}

            {/* Password Strength Meter during Sign Up */}
            {mode === 'SIGN_UP' && password.length > 0 && (
              <View style={styles.strengthWrap}>
                <View style={styles.strengthBars}>
                  <View style={[styles.strengthBar, { backgroundColor: strengthColor }]} />
                  <View
                    style={[
                      styles.strengthBar,
                      {
                        backgroundColor:
                          passwordStrength === 'medium' || passwordStrength === 'strong'
                            ? strengthColor
                            : colors.border,
                      },
                    ]}
                  />
                  <View
                    style={[
                      styles.strengthBar,
                      {
                        backgroundColor:
                          passwordStrength === 'strong' ? strengthColor : colors.border,
                      },
                    ]}
                  />
                </View>
                <Text style={[styles.strengthLabel, { color: strengthColor }]}>
                  {strengthLabel}
                </Text>
              </View>
            )}
          </View>

          {/* Confirm Password during Sign Up */}
          {mode === 'SIGN_UP' && (
            <View style={styles.fieldWrap}>
              <Text style={[styles.fieldLabel, { textAlign }, urduTextStyle]}>
                {t('auth.confirmPassword')}
              </Text>
              <View
                style={[
                  styles.passwordRow,
                  errors.confirmPassword ? styles.passwordRowError : null,
                ]}
              >
                <TextInput
                  style={styles.passwordInput}
                  value={confirmPassword}
                  onChangeText={(val) => {
                    setConfirmPassword(val);
                    clearFieldError('confirmPassword');
                  }}
                  onFocus={scrollToBottomSoon}
                  placeholder={t('auth.confirmPasswordPlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showConfirmPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <TouchableOpacity
                  onPress={() => setShowConfirmPassword((prev) => !prev)}
                  style={styles.eyeBtn}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons
                    name={showConfirmPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={colors.textMuted}
                  />
                </TouchableOpacity>
              </View>
              {errors.confirmPassword ? (
                <Text style={[styles.fieldError, { textAlign }, urduTextStyle]}>
                  {errors.confirmPassword}
                </Text>
              ) : null}
            </View>
          )}

          {mode === 'SIGN_IN' && isFirebaseAvailable && (
            <TouchableOpacity onPress={handleForgotPassword} style={styles.forgotWrap}>
              <Text style={styles.forgotText}>{t('auth.forgotPassword')}</Text>
            </TouchableOpacity>
          )}

          {isFirebaseAvailable && (
            <Button
              title={mode === 'SIGN_IN' ? t('auth.login') : t('auth.createAccount')}
              onPress={handleSubmit}
              loading={submitting}
              icon={mode === 'SIGN_IN' ? 'log-in-outline' : 'person-add-outline'}
              style={styles.submitBtn}
            />
          )}
            </>
          )}

          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
          </View>

          <Button
            title={
              isAuthenticated && isOfflineMode
                ? t('auth.backToApp')
                : t('auth.continueOffline')
            }
            variant="outline"
            icon="cloud-offline-outline"
            onPress={handleContinueOffline}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.xl,
    justifyContent: 'center',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xl,
  },
  backPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radius.full,
  },
  backPillText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.primaryDark,
  },
  langToggle: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.full,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  langBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  },
  langBtnActive: {
    backgroundColor: colors.primary,
  },
  langBtnText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  langBtnTextActive: {
    color: colors.textInverse,
  },
  brandBox: {
    alignItems: 'center',
    marginBottom: spacing.xl,
  },
  logoCircle: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  brandTitle: {
    fontSize: typography.sizes.xxl,
    fontWeight: typography.weights.bold,
    color: colors.primary,
    textAlign: 'center',
  },
  brandSubtitle: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.md,
    padding: 4,
    marginBottom: spacing.lg,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  modeTabActive: {
    backgroundColor: colors.primary,
  },
  modeTabText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  modeTabTextActive: {
    color: colors.textInverse,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.errorLight,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorBannerText: {
    flex: 1,
    fontSize: typography.sizes.xs,
    color: colors.error,
    fontWeight: typography.weights.medium,
  },
  closedBox: {
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  closedIconWrap: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  closedTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  closedDesc: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: spacing.lg,
  },
  whatsappCta: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#16A34A',
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  whatsappCtaText: {
    fontSize: typography.sizes.sm + 1,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  callCta: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: spacing.sm,
    paddingVertical: 11,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  callCtaText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.primaryDark,
  },
  fieldWrap: {
    marginBottom: spacing.md,
  },
  fieldLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.medium,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingStart: spacing.md,
    paddingEnd: spacing.sm,
  },
  passwordRowError: {
    borderColor: colors.error,
  },
  passwordInput: {
    flex: 1,
    fontSize: typography.sizes.md,
    color: colors.text,
    paddingVertical: spacing.sm,
    writingDirection: 'ltr',
    textAlign: 'left',
  },
  eyeBtn: {
    padding: spacing.xs,
  },
  fieldError: {
    fontSize: typography.sizes.xs,
    color: colors.error,
    marginTop: spacing.xs,
  },
  strengthWrap: {
    marginTop: spacing.xs,
  },
  strengthBars: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 4,
  },
  strengthBar: {
    flex: 1,
    height: 4,
    borderRadius: radius.full,
  },
  strengthLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.medium,
  },
  forgotWrap: {
    alignSelf: 'flex-end',
    marginBottom: spacing.md,
  },
  forgotText: {
    fontSize: typography.sizes.sm,
    color: colors.primary,
    fontWeight: typography.weights.medium,
  },
  submitBtn: {
    marginTop: spacing.xs,
  },
  dividerRow: {
    marginVertical: spacing.lg,
  },
  dividerLine: {
    height: 1,
    backgroundColor: colors.border,
  },
});
