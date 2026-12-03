import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  RefreshControl,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { colors, spacing, typography, radius, shadows } from '../src/theme';
import { Button, Input, SearchBar, EmptyState, FormModal } from '../src/components';
import {
  madrasaRepository,
  sponsorRepository,
  transactionRepository,
} from '../src/repositories';
import { useAuth } from '../src/features/auth/auth.context';
import { useSyncContext } from '../src/sync/sync.context';
import { formatCurrency, translateValidationMessage, useRTL } from '../src/i18n';
import type { SponsorModel } from '../src/database/schema';
import { sponsorSchema, type SponsorFormData } from '../src/features/sponsors/sponsor.schema';

export default function SponsorsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { backIcon, forwardChevron, textAlign, urduTextStyle } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const now = new Date();
  const currentYearPrefix = `${now.getFullYear()}-`;
  const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const [currency, setCurrency] = useState('Rs');
  const [periodMode, setPeriodMode] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [sponsors, setSponsors] = useState<SponsorModel[]>([]);
  const [filteredSponsors, setFilteredSponsors] = useState<SponsorModel[]>([]);
  const [collectionsMap, setCollectionsMap] = useState<Record<string, number>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [refreshing, setRefreshing] = useState(false);

  // Add Sponsor Modal
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sponsorForm, setSponsorForm] = useState<SponsorFormData>({
    name: '',
    phone: '',
    monthlyCommitment: 5000,
    startDate: new Date().toISOString().split('T')[0],
    status: 'ACTIVE',
    notes: '',
  });

  const loadSponsors = useCallback(async () => {
    try {
      const prefix = periodMode === 'YEARLY' ? currentYearPrefix : currentMonthPrefix;
      const [madrasa, data, collected] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        statusFilter === 'ALL'
          ? sponsorRepository.getSponsorsByMadrasa(activeMadrasaId)
          : sponsorRepository.getSponsorsByMadrasa(activeMadrasaId, statusFilter),
        transactionRepository.getSponsorCollectionsByPeriod(activeMadrasaId, prefix),
      ]);
      if (madrasa?.currency) setCurrency(madrasa.currency);
      setSponsors(data);
      setCollectionsMap(collected);
    } catch (e) {
      console.error('Failed to load sponsors:', e);
    }
  }, [statusFilter, activeMadrasaId, periodMode, currentYearPrefix, currentMonthPrefix]);

  useFocusEffect(
    useCallback(() => {
      loadSponsors();
    }, [loadSponsors])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadSponsors();
    setRefreshing(false);
  };

  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredSponsors(sponsors);
    } else {
      const q = searchQuery.toLowerCase();
      setFilteredSponsors(
        sponsors.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            (s.phone && s.phone.includes(q)) ||
            (s.notes && s.notes.toLowerCase().includes(q))
        )
      );
    }
  }, [searchQuery, sponsors]);

  const multiplier = periodMode === 'YEARLY' ? 12 : 1;

  const totalPledges = useMemo(
    () =>
      sponsors
        .filter((s) => s.status === 'ACTIVE')
        .reduce((sum, s) => sum + (s.monthlyCommitment || 0) * multiplier, 0),
    [sponsors, multiplier]
  );

  const totalCollected = useMemo(
    () => Object.values(collectionsMap).reduce((sum, val) => sum + val, 0),
    [collectionsMap]
  );

  const collectionPct =
    totalPledges > 0 ? Math.min(100, Math.round((totalCollected / totalPledges) * 100)) : 0;

  const handleOpenAddSponsor = () => {
    setSponsorForm({
      name: '',
      phone: '',
      monthlyCommitment: 5000,
      startDate: new Date().toISOString().split('T')[0],
      status: 'ACTIVE',
      notes: '',
    });
    setErrors({});
    setIsModalVisible(true);
  };

  const handleSaveSponsor = async () => {
    const res = sponsorSchema.safeParse(sponsorForm);
    if (!res.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of res.error.issues) {
        if (issue.path[0]) {
          fieldErrors[issue.path[0] as string] = translateValidationMessage(issue.message);
        }
      }
      setErrors(fieldErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const newSponsor: SponsorModel = {
        id: Crypto.randomUUID(),
        madrasaId: activeMadrasaId,
        name: sponsorForm.name.trim(),
        phone: sponsorForm.phone?.trim() || undefined,
        monthlyCommitment: Number(sponsorForm.monthlyCommitment) || 0,
        startDate: sponsorForm.startDate,
        status: sponsorForm.status,
        notes: sponsorForm.notes?.trim() || undefined,
        updatedBy: user?.uid,
        syncStatus: 'PENDING',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await sponsorRepository.createSponsor(newSponsor);
      setIsModalVisible(false);
      await loadSponsors();
      await refreshStats();
    } catch (e) {
      console.error('Failed to save sponsor:', e);
      Alert.alert(t('common.error'), t('sponsors.saveError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Safe-Area Responsive Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 8, 16) }]}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name={backIcon} size={22} color={colors.textInverse} />
          </TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <Text style={[styles.headerTitle, urduTextStyle]} numberOfLines={1}>
              {t('sponsors.title')}
            </Text>
            <View style={styles.countPill}>
              <Text style={styles.countPillText}>{filteredSponsors.length}</Text>
            </View>
          </View>
          {canEdit ? (
            <TouchableOpacity onPress={handleOpenAddSponsor} style={styles.addHeaderBtn}>
              <Ionicons name="add" size={22} color={colors.primary} />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 38 }} />
          )}
        </View>

        {/* Monthly / Yearly Segmented Toggle */}
        <View style={styles.periodBar}>
          {(['MONTHLY', 'YEARLY'] as const).map((m) => {
            const active = periodMode === m;
            return (
              <TouchableOpacity
                key={m}
                style={[styles.periodBtn, active && styles.periodBtnActive]}
                onPress={() => setPeriodMode(m)}
              >
                <Text
                  style={[styles.periodBtnText, active && styles.periodBtnTextActive, urduTextStyle]}
                >
                  {m === 'MONTHLY'
                    ? t('sponsors.monthly')
                    : `${t('sponsors.yearly')} (${now.getFullYear()})`}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Compact Summary Strip + Progress */}
        <View style={styles.summaryStrip}>
          <View style={styles.summaryTopRow}>
            <View style={styles.summaryCol}>
              <Text style={[styles.summaryLabel, urduTextStyle]}>
                {periodMode === 'YEARLY' ? t('sponsors.yearlyPledges') : t('sponsors.totalPledges')}
              </Text>
              <Text style={styles.summaryVal}>{formatCurrency(totalPledges, currency)}</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryCol}>
              <Text style={[styles.summaryLabel, urduTextStyle]}>{t('sponsors.collected')}</Text>
              <Text style={[styles.summaryVal, { color: '#86EFAC' }]}>
                {formatCurrency(totalCollected, currency)}
              </Text>
            </View>
          </View>

          {totalPledges > 0 && (
            <View style={styles.heroProgressWrap}>
              <View style={styles.heroTrack}>
                <View style={[styles.heroFill, { width: `${collectionPct}%` }]} />
              </View>
              <Text style={styles.heroPctText}>{collectionPct}%</Text>
            </View>
          )}
        </View>
      </View>

      {/* Search & Status Filters */}
      <View style={styles.controlsWrap}>
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t('common.search')}
        />
        <View style={styles.statusChips}>
          {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((filter) => (
            <TouchableOpacity
              key={filter}
              style={[styles.filterChip, statusFilter === filter && styles.filterChipActive]}
              onPress={() => setStatusFilter(filter)}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.filterChipText,
                  statusFilter === filter && styles.filterChipTextActive,
                ]}
              >
                {filter === 'ALL'
                  ? t('sponsors.all')
                  : filter === 'ACTIVE'
                  ? t('sponsors.active')
                  : t('sponsors.inactive')}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Minimalistic Serial-Numbered Sponsor List */}
      <FlatList
        data={filteredSponsors}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom + 28, 36) },
        ]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
        }
        ListEmptyComponent={
          <EmptyState
            icon="heart-outline"
            title={t('sponsors.noSponsors')}
            description={t('sponsors.noSponsorsDesc')}
            actionTitle={canEdit ? t('sponsors.addSponsor') : undefined}
            onAction={canEdit ? handleOpenAddSponsor : undefined}
          />
        }
        renderItem={({ item, index }) => {
          const target = (item.monthlyCommitment || 0) * multiplier;
          const paid = collectionsMap[item.id] || 0;
          const pct = target > 0 ? Math.min(100, Math.round((paid / target) * 100)) : 0;

          return (
            <TouchableOpacity
              style={[styles.sponsorRow, shadows.sm]}
              activeOpacity={0.75}
              onPress={() =>
                router.push({ pathname: '/sponsor-detail', params: { id: item.id } })
              }
            >
              <View
                style={[
                  styles.serialBadge,
                  item.status !== 'ACTIVE' && styles.serialBadgeInactive,
                ]}
              >
                <Text
                  style={[
                    styles.serialText,
                    item.status !== 'ACTIVE' && styles.serialTextInactive,
                  ]}
                >
                  {index + 1}
                </Text>
              </View>

              <View style={styles.rowBody}>
                <Text style={[styles.sponsorName, { textAlign }, urduTextStyle]} numberOfLines={1}>
                  {item.name}
                </Text>
                <View style={styles.rowProgressWrap}>
                  <View style={styles.miniTrack}>
                    <View
                      style={[
                        styles.miniFill,
                        {
                          width: `${pct}%`,
                          backgroundColor: pct >= 100 ? colors.success : colors.primary,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.paidMiniText}>
                    {formatCurrency(paid, currency)} / {formatCurrency(target, currency)}
                  </Text>
                </View>
              </View>

              <View style={styles.rowRight}>
                <View
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor:
                        item.status === 'ACTIVE' ? colors.success : colors.textMuted,
                    },
                  ]}
                />
                <Ionicons name={forwardChevron} size={18} color={colors.textMuted} />
              </View>
            </TouchableOpacity>
          );
        }}
      />

      {/* Add Sponsor Modal */}
      <FormModal
        visible={isModalVisible}
        onClose={() => setIsModalVisible(false)}
        title={t('sponsors.addSponsor')}
      >
        <Input
          label={t('sponsors.name')}
          value={sponsorForm.name}
          onChangeText={(val) => setSponsorForm((p) => ({ ...p, name: val }))}
          error={errors.name}
          placeholder={t('sponsors.namePlaceholder')}
        />
        <Input
          label={t('sponsors.phone')}
          value={sponsorForm.phone}
          onChangeText={(val) => setSponsorForm((p) => ({ ...p, phone: val }))}
          keyboardType="phone-pad"
          placeholder={t('sponsors.phonePlaceholder')}
          forceLTR
        />
        <Input
          label={`${t('sponsors.monthlyCommitment')} (${currency})`}
          value={sponsorForm.monthlyCommitment ? String(sponsorForm.monthlyCommitment) : ''}
          onChangeText={(val) =>
            setSponsorForm((p) => ({ ...p, monthlyCommitment: Number(val) || 0 }))
          }
          keyboardType="numeric"
          error={errors.monthlyCommitment}
        />
        <Input
          label={t('sponsors.startDate')}
          value={sponsorForm.startDate}
          onChangeText={(val) => setSponsorForm((p) => ({ ...p, startDate: val }))}
          placeholder="YYYY-MM-DD"
          forceLTR
        />
        <Input
          label={t('sponsors.notes')}
          value={sponsorForm.notes}
          onChangeText={(val) => setSponsorForm((p) => ({ ...p, notes: val }))}
          placeholder={t('sponsors.notesPlaceholder')}
          multiline
          numberOfLines={2}
        />
        <View style={styles.modalActions}>
          <Button
            title={t('common.cancel')}
            variant="outline"
            onPress={() => setIsModalVisible(false)}
            style={{ flex: 1 }}
          />
          <Button
            title={t('common.save')}
            onPress={handleSaveSponsor}
            loading={isSubmitting}
            style={{ flex: 1 }}
          />
        </View>
      </FormModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addHeaderBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  headerTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  countPill: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  countPillText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  periodBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: radius.full,
    padding: 3,
    marginBottom: spacing.sm,
  },
  periodBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: radius.full,
    alignItems: 'center',
  },
  periodBtnActive: {
    backgroundColor: colors.surface,
  },
  periodBtnText: {
    fontSize: typography.sizes.xs + 1,
    fontWeight: typography.weights.semibold,
    color: 'rgba(255,255,255,0.88)',
  },
  periodBtnTextActive: {
    color: colors.primaryDark,
  },
  summaryStrip: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: radius.lg,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
  },
  summaryTopRow: {
    flexDirection: 'row',
  },
  summaryCol: {
    flex: 1,
    alignItems: 'center',
  },
  summaryDivider: {
    width: 1,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  summaryLabel: {
    fontSize: typography.sizes.xs,
    color: colors.primaryLight,
  },
  summaryVal: {
    fontSize: typography.sizes.md + 1,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    marginTop: 2,
  },
  heroProgressWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  heroTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
  },
  heroFill: {
    height: '100%',
    backgroundColor: '#86EFAC',
    borderRadius: 3,
  },
  heroPctText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  controlsWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  statusChips: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  filterChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  filterChipTextActive: {
    color: colors.textInverse,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  sponsorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  serialBadge: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serialBadgeInactive: {
    backgroundColor: colors.surfaceSubtle,
  },
  serialText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  serialTextInactive: {
    color: colors.textMuted,
  },
  rowBody: {
    flex: 1,
  },
  sponsorName: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  rowProgressWrap: {
    marginTop: 5,
    gap: 3,
  },
  miniTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  miniFill: {
    height: '100%',
    borderRadius: 3,
  },
  paidMiniText: {
    fontSize: 11,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
});
