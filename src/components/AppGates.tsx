import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Linking,
  AppState,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, spacing, typography, radius, shadows } from '../theme';
import { useRTL } from '../i18n';
import { useAppConfig, formatWhatsAppUrl } from '../services/appConfig.context';
import {
  getLocationPermissionStatus,
  requestForegroundLocation,
  captureAndSyncLocation,
} from '../services/location.service';

export function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const { config, refreshConfig } = useAppConfig();
  const { t, i18n } = useTranslation();
  const { urduTextStyle } = useRTL();
  const insets = useSafeAreaInsets();
  const [retrying, setRetrying] = useState(false);

  if (!config.maintenanceMode) {
    return <>{children}</>;
  }

  const isUrdu = i18n.language === 'ur';
  const message = isUrdu ? config.maintenanceMessageUr : config.maintenanceMessageEn;
  const phone = config.supportWhatsApp || '03319613655';

  const handleRetry = async () => {
    setRetrying(true);
    await refreshConfig();
    setRetrying(false);
  };

  return (
    <View
      style={[
        styles.gateContainer,
        { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom + 24, 32) },
      ]}
    >
      <View style={[styles.gateCard, shadows.md]}>
        <View style={[styles.iconCircle, { backgroundColor: colors.warningLight }]}>
          <Ionicons name="construct-outline" size={34} color={colors.warning} />
        </View>
        <Text style={[styles.gateTitle, urduTextStyle]}>{t('auth.maintenanceTitle')}</Text>
        <Text style={[styles.gateDesc, urduTextStyle]}>{message}</Text>

        <TouchableOpacity
          style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
          onPress={handleRetry}
          disabled={retrying}
          activeOpacity={0.85}
        >
          {retrying ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <>
              <Ionicons name="refresh" size={18} color={colors.textInverse} />
              <Text style={[styles.primaryBtnText, urduTextStyle]}>{t('auth.retry')}</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.whatsappBtn]}
          onPress={() =>
            Linking.openURL(
              formatWhatsAppUrl(phone, 'Assalam-o-Alaikum, I need help regarding Madrasa Manager App.')
            )
          }
          activeOpacity={0.85}
        >
          <Ionicons name="logo-whatsapp" size={18} color={colors.textInverse} />
          <Text style={[styles.primaryBtnText, urduTextStyle]}>
            {t('auth.contactWhatsApp', { phone })}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export function LocationGate({
  enabled,
  uid,
  madrasaId,
  children,
}: {
  enabled: boolean;
  uid?: string | null;
  madrasaId?: string | null;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const { urduTextStyle } = useRTL();
  const insets = useSafeAreaInsets();

  const [checking, setChecking] = useState(true);
  const [granted, setGranted] = useState(false);
  const [canAskAgain, setCanAskAgain] = useState(true);
  const [requesting, setRequesting] = useState(false);

  const checkPerm = useCallback(async () => {
    if (!enabled) {
      setChecking(false);
      return;
    }
    const status = await getLocationPermissionStatus();
    setGranted(status.granted);
    setCanAskAgain(status.canAskAgain);
    setChecking(false);
    if (status.granted) {
      captureAndSyncLocation({ uid, madrasaId });
    }
  }, [enabled, uid, madrasaId]);

  useEffect(() => {
    checkPerm();
  }, [checkPerm]);

  // Re-check automatically when returning from Android Settings
  useEffect(() => {
    if (!enabled || granted) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        checkPerm();
      }
    });
    return () => sub.remove();
  }, [enabled, granted, checkPerm]);

  if (!enabled || granted) {
    return <>{children}</>;
  }

  if (checking) {
    return (
      <View style={styles.gateContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const handleAllow = async () => {
    if (!canAskAgain) {
      await Linking.openSettings();
      return;
    }
    setRequesting(true);
    try {
      const res = await requestForegroundLocation();
      setGranted(res.granted);
      setCanAskAgain(res.canAskAgain);
      if (res.granted) {
        captureAndSyncLocation({ uid, madrasaId, force: true });
      }
    } finally {
      setRequesting(false);
    }
  };

  return (
    <View
      style={[
        styles.gateContainer,
        { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom + 24, 32) },
      ]}
    >
      <View style={[styles.gateCard, shadows.md]}>
        <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
          <Ionicons name="location" size={34} color={colors.primary} />
        </View>
        <Text style={[styles.gateTitle, urduTextStyle]}>{t('auth.locationTitle')}</Text>
        <Text style={[styles.gateDesc, urduTextStyle]}>
          {canAskAgain ? t('auth.locationDesc') : t('auth.locationDeniedHint')}
        </Text>

        <TouchableOpacity
          style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
          onPress={handleAllow}
          disabled={requesting}
          activeOpacity={0.85}
        >
          {requesting ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <>
              <Ionicons
                name={canAskAgain ? 'navigate-outline' : 'settings-outline'}
                size={18}
                color={colors.textInverse}
              />
              <Text style={[styles.primaryBtnText, urduTextStyle]}>
                {canAskAgain ? t('auth.allowLocation') : t('auth.openSettings')}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gateContainer: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  gateCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.xxl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  gateTitle: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.text,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  gateDesc: {
    fontSize: typography.sizes.sm + 1,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: spacing.xl,
  },
  primaryBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  whatsappBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: radius.md,
    backgroundColor: '#16A34A',
    marginTop: spacing.sm,
  },
  primaryBtnText: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
});
