import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, spacing, radius, typography, shadows } from '../../src/theme';
import { useSyncContext } from '../../src/sync/sync.context';
import { useAuth } from '../../src/features/auth/auth.context';
import {
  transactionRepository,
  studentRepository,
  teacherRepository,
  madrasaRepository,
} from '../../src/repositories';
import type { RecentActivityItem } from '../../src/repositories/transaction.repository';
import { formatCurrency, useRTL } from '../../src/i18n';
import { useAppConfig } from '../../src/services/appConfig.context';

function StatCard({
  title,
  value,
  icon,
  color,
  onPress,
}: {
  title: string;
  value: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
  onPress?: () => void;
}) {
  const { textAlign, urduTextStyle } = useRTL();
  return (
    <TouchableOpacity
      style={[styles.statCard, shadows.sm]}
      onPress={onPress}
      activeOpacity={onPress ? 0.75 : 1}
    >
      <View style={[styles.statIconWrap, { backgroundColor: color + '18' }]}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <Text style={[styles.statValue, { textAlign }]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={[styles.statTitle, { textAlign }, urduTextStyle]} numberOfLines={1}>
        {title}
      </Text>
    </TouchableOpacity>
  );
}

function QuickActionTile({
  label,
  icon,
  color,
  onPress,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
  onPress: () => void;
}) {
  const { urduTextStyle } = useRTL();
  return (
    <TouchableOpacity
      style={[styles.quickTile, shadows.sm]}
      onPress={onPress}
      activeOpacity={0.78}
    >
      <View style={[styles.quickTileIcon, { backgroundColor: color + '16' }]}>
        <Ionicons name={icon} size={22} color={color} />
      </View>
      <Text style={[styles.quickTileLabel, urduTextStyle]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

export default function DashboardScreen() {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const { textAlign, urduTextStyle } = useRTL();
  const { madrasaId, isOfflineMode } = useAuth();
  const { stats, isSyncing, triggerSync } = useSyncContext();
  const { config: appConfig } = useAppConfig();
  const announcementText =
    i18n.language === 'ur'
      ? appConfig.announcementUr || appConfig.announcementEn
      : appConfig.announcementEn || appConfig.announcementUr;

  const [currency, setCurrency] = useState('Rs');
  const [madrasaName, setMadrasaName] = useState('');
  const [balance, setBalance] = useState(0);
  const [monthlyIncome, setMonthlyIncome] = useState(0);
  const [monthlyExpense, setMonthlyExpense] = useState(0);
  const [studentCount, setStudentCount] = useState(0);
  const [teacherCount, setTeacherCount] = useState(0);
  const [recentActivity, setRecentActivity] = useState<RecentActivityItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const activeMadrasaId = madrasaId || 'default_madrasa';

  const loadDashboardData = useCallback(async () => {
    try {
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth() + 1;

      const [madrasa, totals, overall, students, teachers, recent] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        transactionRepository.calculateMonthTotals(activeMadrasaId, year, month),
        transactionRepository.getOverallBalance(activeMadrasaId),
        studentRepository.countActive(activeMadrasaId),
        teacherRepository.countActive(activeMadrasaId),
        transactionRepository.getRecentActivity(activeMadrasaId, 5),
      ]);

      if (madrasa?.currency) setCurrency(madrasa.currency);
      if (madrasa?.name) setMadrasaName(madrasa.name);
      setBalance(overall);
      setMonthlyIncome(totals.totalIncome);
      setMonthlyExpense(totals.totalExpense);
      setStudentCount(students);
      setTeacherCount(teachers);
      setRecentActivity(recent);
    } catch (err) {
      console.warn('Error loading dashboard data:', err);
    }
  }, [activeMadrasaId]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData, stats.pendingCount, stats.lastSyncedAt]);

  const onRefresh = async () => {
    setRefreshing(true);
    await triggerSync(false);
    await loadDashboardData();
    setRefreshing(false);
  };

  const translateCategory = (type: 'INCOME' | 'EXPENSE', category: string) => {
    const key =
      type === 'INCOME'
        ? `finance.incomeCategories.${category}`
        : `finance.expenseCategories.${category}`;
    const translated = t(key);
    return translated === key ? category : translated;
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
      }
    >
      {/* Global Super Admin Announcement Banner */}
      {announcementText ? (
        <View style={styles.infoBanner}>
          <Ionicons name="megaphone-outline" size={16} color={colors.primary} />
          <Text style={[styles.infoBannerText, { color: colors.primaryDark, textAlign }, urduTextStyle]}>
            {announcementText}
          </Text>
        </View>
      ) : null}

      {/* Sync / Offline Banners */}
      {!stats.isOnline && (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
          <Text style={[styles.offlineBannerText, { textAlign }, urduTextStyle]}>
            {t('sync.offlineNotice')}
          </Text>
        </View>
      )}

      {isOfflineMode && stats.isOnline && (
        <TouchableOpacity
          style={styles.infoBanner}
          onPress={() => router.push('/(tabs)/settings')}
          activeOpacity={0.8}
        >
          <Ionicons name="information-circle-outline" size={16} color={colors.info} />
          <Text style={[styles.infoBannerText, { textAlign }, urduTextStyle]}>
            {t('sync.offlineModeBanner')}
          </Text>
        </TouchableOpacity>
      )}

      {/* Hero Balance Card */}
      <View style={[styles.heroCard, balance < 0 && styles.heroCardDeficit, shadows.md]}>
        <View style={styles.heroTopRow}>
          <View style={styles.heroTitleBlock}>
            {madrasaName ? (
              <Text
                style={[styles.madrasaLabel, balance < 0 && styles.madrasaLabelDeficit, { textAlign }]}
                numberOfLines={1}
              >
                {madrasaName}
              </Text>
            ) : null}
            <View style={styles.heroLabelRow}>
              <Text
                style={[styles.heroLabel, balance < 0 && styles.heroLabelDeficit, { textAlign }, urduTextStyle]}
              >
                {balance < 0 ? t('dashboard.balanceInQarza') : t('dashboard.availableBalance')}
              </Text>
              {balance < 0 && (
                <View style={styles.qarzaPill}>
                  <Ionicons name="alert-circle" size={12} color="#FEE2E2" />
                  <Text style={styles.qarzaPillText}>{t('dashboard.qarzaBadge')}</Text>
                </View>
              )}
            </View>
          </View>
          <TouchableOpacity
            style={styles.syncPill}
            disabled={isSyncing}
            onPress={async () => {
              const res = await triggerSync(true);
              if (res.synced > 0 || res.pulled > 0) {
                await loadDashboardData();
              }
              if (res.skippedReason === 'offline') {
                Alert.alert(t('common.status'), t('sync.offlineNotice'));
              } else if (res.skippedReason === 'unauthenticated') {
                Alert.alert(t('common.status'), t('sync.offlineModeBanner'));
              }
            }}
            activeOpacity={0.8}
          >
            {isSyncing ? (
              <ActivityIndicator size="small" color={colors.textInverse} />
            ) : (
              <Ionicons
                name={
                  !stats.isOnline
                    ? 'cloud-offline-outline'
                    : stats.pendingCount > 0 || stats.failedCount > 0
                    ? 'sync-outline'
                    : 'cloud-done-outline'
                }
                size={14}
                color={colors.textInverse}
              />
            )}
            <Text style={styles.syncPillText}>
              {isSyncing
                ? t('sync.statusLabels.SYNCING')
                : stats.pendingCount > 0
                ? `${stats.pendingCount}`
                : stats.failedCount > 0
                ? `!${stats.failedCount}`
                : t('sync.statusLabels.SYNCED')}
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.heroValue, { textAlign }]}>
          {formatCurrency(balance, currency)}
        </Text>

        <View style={styles.heroMetricsRow}>
          <View style={styles.heroMetricItem}>
            <Ionicons name="arrow-down-circle" size={16} color="#86EFAC" />
            <Text style={styles.heroMetricLabel}>{t('finance.income')}:</Text>
            <Text style={styles.heroMetricVal}>
              {formatCurrency(monthlyIncome, currency, '+')}
            </Text>
          </View>
          <View style={styles.heroMetricItem}>
            <Ionicons name="arrow-up-circle" size={16} color="#FCA5A5" />
            <Text style={styles.heroMetricLabel}>{t('finance.expense')}:</Text>
            <Text style={styles.heroMetricVal}>
              {formatCurrency(monthlyExpense, currency, '-')}
            </Text>
          </View>
        </View>
      </View>

      {/* Stats Grid (Students, Teachers, Income, Expense) */}
      <View style={styles.statsGrid}>
        <StatCard
          title={t('dashboard.totalStudents')}
          value={String(studentCount)}
          icon="people-outline"
          color={colors.primary}
          onPress={() => router.push('/(tabs)/students')}
        />
        <StatCard
          title={t('dashboard.totalTeachers')}
          value={String(teacherCount)}
          icon="school-outline"
          color={colors.secondary}
          onPress={() => router.push('/(tabs)/teachers')}
        />
        <StatCard
          title={t('dashboard.monthlyIncome')}
          value={formatCurrency(monthlyIncome, currency, '+')}
          icon="trending-up-outline"
          color={colors.success}
          onPress={() => router.push('/(tabs)/finance')}
        />
        <StatCard
          title={t('dashboard.monthlyExpense')}
          value={formatCurrency(monthlyExpense, currency, '-')}
          icon="trending-down-outline"
          color={colors.error}
          onPress={() => router.push('/(tabs)/finance')}
        />
      </View>

      {/* 6 Visual Quick Action Tiles */}
      <Text style={[styles.sectionTitle, { textAlign }, urduTextStyle]}>
        {t('dashboard.quickActions')}
      </Text>
      <View style={styles.quickGrid}>
        <QuickActionTile
          label={t('dashboard.students')}
          icon="people"
          color={colors.primary}
          onPress={() => router.push('/(tabs)/students')}
        />
        <QuickActionTile
          label={t('dashboard.attendance')}
          icon="checkmark-done-circle"
          color="#0D9488"
          onPress={() => router.push('/attendance')}
        />
        <QuickActionTile
          label={t('fees.title')}
          icon="receipt"
          color="#0369A1"
          onPress={() => router.push('/fees')}
        />
        <QuickActionTile
          label={t('dashboard.teachers')}
          icon="school"
          color={colors.secondary}
          onPress={() => router.push('/(tabs)/teachers')}
        />
        <QuickActionTile
          label={t('dashboard.addIncome')}
          icon="add-circle"
          color={colors.success}
          onPress={() => router.push('/(tabs)/finance')}
        />
        <QuickActionTile
          label={t('dashboard.addExpense')}
          icon="remove-circle"
          color={colors.error}
          onPress={() => router.push('/(tabs)/finance')}
        />
        <QuickActionTile
          label={t('dashboard.sponsors')}
          icon="heart"
          color="#DB2777"
          onPress={() => router.push('/sponsors')}
        />
        <QuickActionTile
          label={t('dashboard.qarza')}
          icon="swap-horizontal"
          color="#B91C1C"
          onPress={() => router.push('/qarza')}
        />
        <QuickActionTile
          label={t('dashboard.reports')}
          icon="bar-chart"
          color={colors.warning}
          onPress={() => router.push('/reports')}
        />
      </View>

      {/* Recent Activity */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { marginBottom: 0 }, urduTextStyle]}>
          {t('dashboard.recentActivity')}
        </Text>
        <TouchableOpacity onPress={() => router.push('/(tabs)/finance')}>
          <Text style={styles.viewAllText}>{t('dashboard.viewAll')}</Text>
        </TouchableOpacity>
      </View>

      {recentActivity.length === 0 ? (
        <View style={[styles.emptyState, shadows.sm]}>
          <Ionicons name="document-text-outline" size={36} color={colors.textMuted} />
          <Text style={[styles.emptyStateText, urduTextStyle]}>
            {t('dashboard.noRecentActivity')}
          </Text>
        </View>
      ) : (
        <View style={[styles.activityCard, shadows.sm]}>
          {recentActivity.map((item, idx) => {
            const isIncome = item.type === 'INCOME';
            return (
              <View key={item.id}>
                {idx > 0 && <View style={styles.activityDivider} />}
                <TouchableOpacity
                  style={styles.activityRow}
                  onPress={() =>
                    router.push({
                      pathname: '/transaction-detail',
                      params: { id: item.id, type: item.type },
                    })
                  }
                  activeOpacity={0.75}
                >
                  <View
                    style={[
                      styles.activityIcon,
                      { backgroundColor: isIncome ? colors.successLight : colors.errorLight },
                    ]}
                  >
                    <Ionicons
                      name={isIncome ? 'arrow-down' : 'arrow-up'}
                      size={16}
                      color={isIncome ? colors.success : colors.error}
                    />
                  </View>
                  <View style={styles.activityInfo}>
                    <Text style={[styles.activityTitle, { textAlign }]} numberOfLines={1}>
                      {translateCategory(item.type, item.category)}
                    </Text>
                    <Text style={[styles.activitySub, { textAlign }]} numberOfLines={1}>
                      {isIncome
                        ? item.receivedFrom || t('finance.directDonation')
                        : item.paidTo || ''}{' '}
                      • {item.date}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.activityAmount,
                      { color: isIncome ? colors.success : colors.error },
                    ]}
                  >
                    {formatCurrency(item.amount, currency, isIncome ? '+' : '-')}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      )}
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
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.warningLight,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    marginBottom: spacing.md,
  },
  offlineBannerText: {
    fontSize: typography.sizes.sm,
    color: colors.warning,
    fontWeight: typography.weights.medium,
    flex: 1,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.infoLight,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    marginBottom: spacing.md,
  },
  infoBannerText: {
    fontSize: typography.sizes.xs,
    color: colors.info,
    fontWeight: typography.weights.medium,
    flex: 1,
  },
  heroCard: {
    backgroundColor: colors.primary,
    borderRadius: radius.xl,
    padding: spacing.xl,
    marginBottom: spacing.lg,
  },
  heroCardDeficit: {
    backgroundColor: '#991B1B',
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  heroTitleBlock: {
    flex: 1,
  },
  heroLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  madrasaLabel: {
    fontSize: typography.sizes.xs,
    color: colors.primaryLight,
    fontWeight: typography.weights.semibold,
    marginBottom: 2,
  },
  madrasaLabelDeficit: {
    color: '#FECACA',
  },
  heroLabel: {
    fontSize: typography.sizes.sm,
    color: colors.primaryLight,
  },
  heroLabelDeficit: {
    color: '#FEE2E2',
  },
  qarzaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  qarzaPillText: {
    fontSize: 10,
    fontWeight: typography.weights.bold,
    color: '#FEE2E2',
    letterSpacing: 0.4,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  syncPillText: {
    fontSize: typography.sizes.xs,
    color: colors.textInverse,
    fontWeight: typography.weights.semibold,
  },
  heroValue: {
    fontSize: 30,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  heroMetricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.18)',
    paddingTop: spacing.md,
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  heroMetricItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  heroMetricLabel: {
    fontSize: typography.sizes.xs,
    color: colors.primaryLight,
  },
  heroMetricVal: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginBottom: spacing.xl,
  },
  statCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    width: '47%',
    flexGrow: 1,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statIconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  statValue: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: 2,
  },
  statTitle: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.semibold,
    color: colors.text,
    marginBottom: spacing.md,
  },
  viewAllText: {
    fontSize: typography.sizes.sm,
    color: colors.primary,
    fontWeight: typography.weights.semibold,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  quickTile: {
    width: '31%',
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  quickTileIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  quickTileLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.text,
    textAlign: 'center',
  },
  emptyState: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.xxl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyStateText: {
    fontSize: typography.sizes.sm,
    color: colors.textMuted,
  },
  activityCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    gap: spacing.md,
  },
  activityDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginStart: 56,
  },
  activityIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityInfo: {
    flex: 1,
  },
  activityTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.text,
  },
  activitySub: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
    marginTop: 2,
  },
  activityAmount: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
  },
});
