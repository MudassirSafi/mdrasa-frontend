import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, spacing, radius, typography, shadows } from '../src/theme';
import { Button, Input } from '../src/components';
import { useAuth } from '../src/features/auth/auth.context';
import { changeLanguage, useRTL } from '../src/i18n';
import type { AppLanguage } from '../src/database/schema';

export default function LoginScreen() {
  const { t, i18n } = useTranslation();
  const { textAlign, urduTextStyle } = useRTL();
  const { signIn, signUp, sendPasswordReset, continueOffline, isFirebaseAvailable } = useAuth();

  const [mode, setMode] = useState<'SIGN_IN' | 'SIGN_UP'>('SIGN_IN');
  const [name, setName] = useState('');
  const [madrasaName, setMadrasaName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const currentLang: AppLanguage = i18n.language === 'ur' ? 'ur' : 'en';

  const handleSelectLanguage = async (lng: AppLanguage) => {
    if (lng === currentLang) return;
    const { requiresRestart } = await changeLanguage(lng);
    if (requiresRestart) {
      Alert.alert(t('settings.languageRestartTitle'), t('settings.languageRestartDesc'));
    }
  };

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (!email.trim() || !email.includes('@')) {
      errs.email = t('validation.emailInvalid');
    }
    if (password.length < 6) {
      errs.password = t('validation.passwordMin');
    }
    if (mode === 'SIGN_UP') {
      if (name.trim().length < 2) errs.name = t('validation.nameMin');
      if (madrasaName.trim().length < 2) errs.madrasaName = t('validation.madrasaNameMin');
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async () => {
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
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : mode === 'SIGN_IN'
          ? t('auth.loginFailed')
          : t('auth.signUpFailed');
      Alert.alert(t('common.error'), msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email.trim() || !email.includes('@')) {
      Alert.alert(t('common.error'), t('auth.enterEmailFirst'));
      return;
    }
    try {
      await sendPasswordReset(email);
      Alert.alert(t('auth.resetSentTitle'), t('auth.resetSentDesc'));
    } catch (err) {
      Alert.alert(
        t('common.error'),
        err instanceof Error ? err.message : t('auth.loginFailed')
      );
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* Language Toggle [ EN ] [ اردو ] */}
        <View style={styles.langBar}>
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
          <View style={styles.logoCircle}>
            <Ionicons name="book" size={34} color={colors.textInverse} />
          </View>
          <Text style={[styles.brandTitle, urduTextStyle]}>{t('auth.welcomeTitle')}</Text>
          <Text style={[styles.brandSubtitle, urduTextStyle]}>{t('auth.welcomeSubtitle')}</Text>
        </View>

        {/* Auth Card */}
        <View style={[styles.card, shadows.md]}>
          <Text style={[styles.cardTitle, { textAlign }, urduTextStyle]}>
            {mode === 'SIGN_IN' ? t('auth.login') : t('auth.createAccount')}
          </Text>

          {mode === 'SIGN_UP' && (
            <>
              <Input
                label={t('auth.fullName')}
                value={name}
                onChangeText={setName}
                placeholder={t('auth.fullNamePlaceholder')}
                error={errors.name}
              />
              <Input
                label={t('auth.madrasaName')}
                value={madrasaName}
                onChangeText={setMadrasaName}
                placeholder={t('auth.madrasaNamePlaceholder')}
                error={errors.madrasaName}
              />
            </>
          )}

          <Input
            label={t('auth.email')}
            value={email}
            onChangeText={setEmail}
            placeholder={t('auth.emailPlaceholder')}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            error={errors.email}
          />

          <Input
            label={t('auth.password')}
            value={password}
            onChangeText={setPassword}
            placeholder={t('auth.passwordPlaceholder')}
            secureTextEntry
            forceLTR
            error={errors.password}
          />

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

          {isFirebaseAvailable && (
            <TouchableOpacity
              onPress={() => {
                setErrors({});
                setMode(mode === 'SIGN_IN' ? 'SIGN_UP' : 'SIGN_IN');
              }}
              style={styles.switchBtn}
            >
              <Text style={styles.switchText}>
                {mode === 'SIGN_IN' ? t('auth.switchToSignUp') : t('auth.switchToSignIn')}
              </Text>
            </TouchableOpacity>
          )}

          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
          </View>

          <Button
            title={t('auth.continueOffline')}
            variant="outline"
            icon="cloud-offline-outline"
            onPress={continueOffline}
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
    padding: spacing.xl,
    justifyContent: 'center',
  },
  langBar: {
    alignItems: 'flex-end',
    marginBottom: spacing.xl,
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
    marginBottom: spacing.xxl,
  },
  logoCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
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
  cardTitle: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: spacing.lg,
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
  switchBtn: {
    marginTop: spacing.md,
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  switchText: {
    fontSize: typography.sizes.sm,
    color: colors.primary,
    fontWeight: typography.weights.semibold,
  },
  dividerRow: {
    marginVertical: spacing.lg,
  },
  dividerLine: {
    height: 1,
    backgroundColor: colors.border,
  },
});
