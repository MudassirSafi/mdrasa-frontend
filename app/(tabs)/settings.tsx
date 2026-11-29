import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Modal,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import Constants from 'expo-constants';
import { colors, spacing, typography, shadows, radius } from '../../src/theme';
import { changeLanguage, useRTL } from '../../src/i18n';
import { useSyncContext } from '../../src/sync/sync.context';
import { useAuth } from '../../src/features/auth/auth.context';
import { madrasaRepository } from '../../src/repositories';
import { Button, Input } from '../../src/components';
import type { AppLanguage, MadrasaModel } from '../../src/database/schema';

function SettingsRow({
  icon,
  title,
  subtitle,
  onPress,
  danger,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle?: string;
  onPress?: () => void;
  danger?: boolean;
}) {
  const { forwardChevron, textAlign, urduTextStyle } = useRTL();
  return (
    <TouchableOpacity style={styles.settingsRow} onPress={onPress} activeOpacity={0.7}>
      <View style={[styles.settingsIcon, danger && { backgroundColor: colors.errorLight }]}>
        <Ionicons name={icon} size={20} color={danger ? colors.error : colors.primary} />
      </View>
      <View style={styles.settingsTextWrap}>
        <Text
          style={[
            styles.settingsTitle,
            { textAlign },
            urduTextStyle,
            danger && { color: colors.error },
          ]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.settingsSubtitle, { textAlign }, urduTextStyle]}>{subtitle}</Text>
        ) : null}
      </View>
      <Ionicons name={forwardChevron} size={18} color={colors.textMuted} />
    </TouchableOpacity>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const { textAlign, urduTextStyle } = useRTL();
  const { stats, conflictCount, triggerSync, restoreFromCloud } = useSyncContext();
  const {
    user,
    madrasaId,
    role,
    isOfflineMode,
    isFirebaseAvailable,
    signOut,
    deleteAccount,
    syncLanguagePreference,
  } = useAuth();

  const activeMadrasaId = madrasaId || 'default_madrasa';
  const currentLang: AppLanguage = i18n.language === 'ur' ? 'ur' : 'en';

  const [madrasa, setMadrasa] = useState<MadrasaModel>({
    id: activeMadrasaId,
    name: 'Madrasa Dar-ul-Uloom',
    address: '',
    phone: '',
    currency: 'Rs',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const [isMadrasaModalVisible, setIsMadrasaModalVisible] = useState(false);
  const [madrasaForm, setMadrasaForm] = useState(madrasa);

  const [isDeleteModalVisible, setIsDeleteModalVisible] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  useEffect(() => {
    async function loadMadrasa() {
      try {
        const data = await madrasaRepository.getCurrentMadrasa(activeMadrasaId);
        if (data) {
          setMadrasa(data);
          setMadrasaForm(data);
        }
      } catch (e) {
        console.warn('Could not load madrasa info:', e);
      }
    }
    loadMadrasa();
  }, [activeMadrasaId]);

  const handleSelectLanguage = async (nextLang: AppLanguage) => {
    if (nextLang === currentLang) return;
    const { requiresRestart } = await changeLanguage(nextLang);
    await syncLanguagePreference(nextLang);

    if (requiresRestart) {
      Alert.alert(t('settings.languageRestartTitle'), t('settings.languageRestartDesc'));
    }
  };

  const handleSaveMadrasa = async () => {
    try {
      const updated: MadrasaModel = {
        ...madrasaForm,
        id: activeMadrasaId,
        updatedBy: user?.uid,
        updatedAt: new Date().toISOString(),
      };
      await madrasaRepository.save(updated);
      setMadrasa(updated);
      setIsMadrasaModalVisible(false);
      Alert.alert(t('common.success'), t('settings.madrasaUpdated'));
    } catch (e) {
      console.error('Failed to save madrasa profile:', e);
      Alert.alert(t('common.error'), t('settings.madrasaUpdateError'));
    }
  };

  const handleRestoreFromCloud = async () => {
    if (!madrasaId || isOfflineMode) return;
    setIsRestoring(true);
    try {
      const res = await restoreFromCloud(madrasaId);
      Alert.alert(t('common.success'), t('settings.restoreSuccess', { count: res.pulledCount }));
    } catch (e) {
      Alert.alert(t('common.error'), t('settings.restoreError'));
    } finally {
      setIsRestoring(false);
    }
  };

  const handleSignOut = async () => {
    const res = await signOut(false);
    if (!res.signedOut && res.hasPendingSync) {
      Alert.alert(
        t('auth.logoutConfirmTitle'),
        t('auth.logoutPendingWarning', { count: res.pendingCount || 0 }),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('auth.logout'),
            style: 'destructive',
            onPress: async () => {
              await signOut(true);
              router.replace('/login');
            },
          },
        ]
      );
      return;
    }

    // Confirm sign-out cleanly even when 0 pending items
    if (res.signedOut) {
      router.replace('/login');
    }
  };

  const handleExecuteAccountDeletion = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      Alert.alert(t('settings.deleteRequiredTitle'), t('settings.deleteRequiredDesc'));
      return;
    }

    setIsDeleting(true);
    try {
      await deleteAccount();
      setIsDeleteModalVisible(false);
      setDeleteConfirmText('');
      Alert.alert(t('settings.accountDeletedTitle'), t('settings.accountDeletedDesc'), [
        { text: t('common.ok') },
      ]);
    } catch (e) {
      console.error('Failed to delete account:', e);
      Alert.alert(t('common.error'), t('settings.accountDeleteError'));
    } finally {
      setIsDeleting(false);
    }
  };

  const syncStatusText =
    stats.failedCount > 0
      ? t('sync.failed', { count: stats.failedCount })
      : stats.pendingCount > 0
      ? t('sync.pending', { count: stats.pendingCount })
      : stats.lastSyncedAt
      ? t('sync.lastSynced', { time: new Date(stats.lastSyncedAt).toLocaleTimeString() })
      : t('sync.synced');

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Language Segmented Control [ EN ] [ اردو ] */}
      <Text style={[styles.sectionLabel, { textAlign }, urduTextStyle]}>
        {t('settings.language')}
      </Text>
      <View style={[styles.card, shadows.sm, styles.langCard]}>
        <View style={styles.langHeaderRow}>
          <View style={styles.settingsIcon}>
            <Ionicons name="language-outline" size={20} color={colors.primary} />
          </View>
          <Text style={[styles.settingsTitle, { flex: 1, textAlign }, urduTextStyle]}>
            {t('settings.language')}
          </Text>
          <View style={styles.langSegmented}>
            <TouchableOpacity
              style={[styles.langSegBtn, currentLang === 'en' && styles.langSegBtnActive]}
              onPress={() => handleSelectLanguage('en')}
              activeOpacity={0.8}
            >
              <Text
                style={[styles.langSegText, currentLang === 'en' && styles.langSegTextActive]}
              >
                EN
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.langSegBtn, currentLang === 'ur' && styles.langSegBtnActive]}
              onPress={() => handleSelectLanguage('ur')}
              activeOpacity={0.8}
            >
              <Text
                style={[styles.langSegText, currentLang === 'ur' && styles.langSegTextActive]}
              >
                اردو
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Account & Cloud Sync */}
      <Text style={[styles.sectionLabel, { textAlign }, urduTextStyle]}>
        {t('settings.accountSection')}
      </Text>
      <View style={[styles.card, shadows.sm]}>
        {isOfflineMode ? (
          isFirebaseAvailable ? (
            <SettingsRow
              icon="cloud-upload-outline"
              title={t('settings.signInToSync')}
              subtitle={t('settings.signInToSyncSubtitle')}
              onPress={() => router.push('/login')}
            />
          ) : (
            <SettingsRow
              icon="phone-portrait-outline"
              title={t('auth.offlineAccount')}
              subtitle={user?.displayName || ''}
            />
          )
        ) : (
          <>
            <SettingsRow
              icon="person-circle-outline"
              title={user?.displayName || user?.email || ''}
              subtitle={`${t('auth.signedInAs', { email: user?.email || '' })} • ${role || 'Admin'}`}
            />
            <View style={styles.divider} />
            <SettingsRow
              icon="cloud-done-outline"
              title={t('settings.syncStatus')}
              subtitle={
                conflictCount > 0
                  ? `${syncStatusText} • ${t('sync.conflictsFound', { count: conflictCount })}`
                  : syncStatusText
              }
              onPress={() => triggerSync(true)}
            />
            <View style={styles.divider} />
            <SettingsRow
              icon="cloud-download-outline"
              title={t('settings.restoreFromCloud')}
              subtitle={isRestoring ? t('common.loading') : t('settings.restoreSubtitle')}
              onPress={handleRestoreFromCloud}
            />
            <View style={styles.divider} />
            <SettingsRow
              icon="log-out-outline"
              title={t('auth.logout')}
              subtitle={t('auth.logoutConfirmDesc')}
              onPress={handleSignOut}
            />
          </>
        )}
      </View>

      {/* Organization & Reports */}
      <Text style={[styles.sectionLabel, { textAlign }, urduTextStyle]}>
        {t('settings.organizationSection')}
      </Text>
      <View style={[styles.card, shadows.sm]}>
        <SettingsRow
          icon="business-outline"
          title={t('settings.madrasaInfo')}
          subtitle={madrasa.name}
          onPress={() => {
            setMadrasaForm(madrasa);
            setIsMadrasaModalVisible(true);
          }}
        />
        <View style={styles.divider} />
        <SettingsRow
          icon="bar-chart-outline"
          title={t('reports.title')}
          subtitle={t('settings.reportsSubtitle')}
          onPress={() => router.push('/reports')}
        />
        <View style={styles.divider} />
        <SettingsRow
          icon="heart-outline"
          title={t('sponsors.title')}
          subtitle={t('settings.sponsorsSubtitle')}
          onPress={() => router.push('/sponsors')}
        />
      </View>

      {/* Legal & Compliance */}
      <Text style={[styles.sectionLabel, { textAlign }, urduTextStyle]}>
        {t('settings.legalSection')}
      </Text>
      <View style={[styles.card, shadows.sm]}>
        <SettingsRow
          icon="shield-checkmark-outline"
          title={t('settings.privacyPolicy')}
          subtitle={t('settings.privacySubtitle')}
          onPress={() => router.push('/privacy')}
        />
        <View style={styles.divider} />
        <SettingsRow
          icon="trash-outline"
          title={t('settings.accountDeletion')}
          subtitle={t('settings.accountDeletionSubtitle')}
          danger
          onPress={() => {
            setDeleteConfirmText('');
            setIsDeleteModalVisible(true);
          }}
        />
      </View>

      {/* App Info */}
      <View style={styles.versionWrap}>
        <Text style={styles.versionText}>
          {t('settings.version')}: {Constants.expoConfig?.version || '1.0.0'} (
          {t('settings.releaseLabel')})
        </Text>
      </View>

      {/* MODAL 1: Edit Madrasa Profile */}
      <Modal visible={isMadrasaModalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, urduTextStyle]}>{t('settings.madrasaInfo')}</Text>
              <TouchableOpacity onPress={() => setIsMadrasaModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
              <Input
                label={t('settings.madrasaName')}
                value={madrasaForm.name}
                onChangeText={(val) => setMadrasaForm((p) => ({ ...p, name: val }))}
              />
              <Input
                label={t('settings.campusAddress')}
                value={madrasaForm.address || ''}
                onChangeText={(val) => setMadrasaForm((p) => ({ ...p, address: val }))}
              />
              <Input
                label={t('settings.officialPhone')}
                value={madrasaForm.phone || ''}
                onChangeText={(val) => setMadrasaForm((p) => ({ ...p, phone: val }))}
                keyboardType="phone-pad"
              />
              <Input
                label={t('settings.currencySymbol')}
                value={madrasaForm.currency}
                onChangeText={(val) => setMadrasaForm((p) => ({ ...p, currency: val }))}
                placeholder="Rs"
                forceLTR
              />

              <View style={styles.modalActions}>
                <Button
                  title={t('common.cancel')}
                  variant="outline"
                  onPress={() => setIsMadrasaModalVisible(false)}
                  style={styles.modalCancelBtn}
                />
                <Button
                  title={t('common.save')}
                  onPress={handleSaveMadrasa}
                  style={styles.modalSaveBtn}
                />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: Account Deletion */}
      <Modal visible={isDeleteModalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.error }, urduTextStyle]}>
                {t('settings.accountDeletion')}
              </Text>
              <TouchableOpacity onPress={() => setIsDeleteModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
              <View style={styles.warningBox}>
                <Ionicons name="warning-outline" size={28} color={colors.error} />
                <Text style={[styles.warningBoxText, { textAlign }, urduTextStyle]}>
                  {t('settings.accountDeletionWarning')}
                </Text>
              </View>

              <Text style={[styles.deleteExplain, { textAlign }, urduTextStyle]}>
                {t('settings.deleteExplain')}
              </Text>
              <Text style={[styles.bulletItem, { textAlign }, urduTextStyle]}>
                • {t('settings.deleteBullet1')}
              </Text>
              <Text style={[styles.bulletItem, { textAlign }, urduTextStyle]}>
                • {t('settings.deleteBullet2')}
              </Text>
              <Text style={[styles.bulletItem, { textAlign }, urduTextStyle]}>
                • {t('settings.deleteBullet3')}
              </Text>

              <Text style={[styles.deleteExplain, { marginTop: spacing.md, textAlign }, urduTextStyle]}>
                {t('settings.deleteTypePrompt')}
              </Text>

              <Input
                value={deleteConfirmText}
                onChangeText={setDeleteConfirmText}
                placeholder="DELETE"
                autoCapitalize="characters"
                forceLTR
              />

              <View style={styles.modalActions}>
                <Button
                  title={t('common.cancel')}
                  variant="outline"
                  onPress={() => setIsDeleteModalVisible(false)}
                  style={styles.modalCancelBtn}
                />
                <Button
                  title={t('common.delete')}
                  variant="danger"
                  onPress={handleExecuteAccountDeletion}
                  loading={isDeleting}
                  disabled={deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                  style={styles.modalSaveBtn}
                />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.huge,
  },
  sectionLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
    marginTop: spacing.xl,
    paddingHorizontal: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  langCard: {
    padding: spacing.md,
  },
  langHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  langSegmented: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.full,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  langSegBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.full,
    minWidth: 52,
    alignItems: 'center',
  },
  langSegBtnActive: {
    backgroundColor: colors.primary,
  },
  langSegText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  langSegTextActive: {
    color: colors.textInverse,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.lg,
    gap: spacing.md,
  },
  settingsIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsTextWrap: {
    flex: 1,
  },
  settingsTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.medium,
    color: colors.text,
  },
  settingsSubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginStart: 64,
  },
  versionWrap: {
    marginTop: spacing.xxxl,
    alignItems: 'center',
  },
  versionText: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  modalScroll: {
    padding: spacing.lg,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  modalCancelBtn: {
    flex: 1,
  },
  modalSaveBtn: {
    flex: 2,
  },
  warningBox: {
    backgroundColor: colors.errorLight,
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  warningBoxText: {
    flex: 1,
    fontSize: typography.sizes.sm,
    color: colors.error,
    fontWeight: typography.weights.medium,
  },
  deleteExplain: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
    lineHeight: 22,
  },
  bulletItem: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    marginStart: spacing.sm,
    lineHeight: 24,
  },
});
