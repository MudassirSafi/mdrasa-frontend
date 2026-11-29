import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  ScrollView,
  Alert,
  Linking,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { colors, spacing, typography, radius } from '../src/theme';
import { Card, Badge, Button, Input, SearchBar, EmptyState } from '../src/components';
import { madrasaRepository, sponsorRepository, transactionRepository } from '../src/repositories';
import { useAuth } from '../src/features/auth/auth.context';
import { useSyncContext } from '../src/sync/sync.context';
import { formatCurrency, translateValidationMessage, useRTL } from '../src/i18n';
import type { SponsorModel, IncomeModel } from '../src/database/schema';
import {
  sponsorSchema,
  recordSponsorPaymentSchema,
  SponsorFormData,
  RecordSponsorPaymentFormData,
} from '../src/features/sponsors/sponsor.schema';
import { PAYMENT_METHODS } from '../src/features/finance/transaction.schema';

export default function SponsorsScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const { backIcon, textAlign, urduTextStyle } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const [currency, setCurrency] = useState('Rs');
  const [sponsors, setSponsors] = useState<SponsorModel[]>([]);
  const [filteredSponsors, setFilteredSponsors] = useState<SponsorModel[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [refreshing, setRefreshing] = useState(false);

  const [isSponsorModalVisible, setIsSponsorModalVisible] = useState(false);
  const [isPaymentModalVisible, setIsPaymentModalVisible] = useState(false);
  const [editingSponsor, setEditingSponsor] = useState<SponsorModel | null>(null);
  const [selectedSponsorForPayment, setSelectedSponsorForPayment] = useState<SponsorModel | null>(
    null
  );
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

  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const [paymentForm, setPaymentForm] = useState<RecordSponsorPaymentFormData>({
    sponsorId: '',
    amount: 5000,
    month: currentMonth,
    paymentMethod: 'CASH',
    date: new Date().toISOString().split('T')[0],
    note: '',
  });

  const loadSponsors = useCallback(async () => {
    try {
      const [madrasa, data] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        statusFilter === 'ALL'
          ? sponsorRepository.getSponsorsByMadrasa(activeMadrasaId)
          : sponsorRepository.getSponsorsByMadrasa(activeMadrasaId, statusFilter),
      ]);
      if (madrasa?.currency) setCurrency(madrasa.currency);
      setSponsors(data);
    } catch (e) {
      console.error('Failed to load sponsors:', e);
    }
  }, [statusFilter, activeMadrasaId]);

  useEffect(() => {
    loadSponsors();
  }, [loadSponsors]);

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
          (s) => s.name.toLowerCase().includes(q) || (s.phone && s.phone.includes(q))
        )
      );
    }
  }, [searchQuery, sponsors]);

  const totalMonthlyPledges = useMemo(
    () =>
      sponsors
        .filter((s) => s.status === 'ACTIVE')
        .reduce((sum, s) => sum + (s.monthlyCommitment || 0), 0),
    [sponsors]
  );

  const activeSponsorsCount = useMemo(
    () => sponsors.filter((s) => s.status === 'ACTIVE').length,
    [sponsors]
  );

  const handleOpenAddSponsor = () => {
    setEditingSponsor(null);
    setSponsorForm({
      name: '',
      phone: '',
      monthlyCommitment: 5000,
      startDate: new Date().toISOString().split('T')[0],
      status: 'ACTIVE',
      notes: '',
    });
    setErrors({});
    setIsSponsorModalVisible(true);
  };

  const handleOpenEditSponsor = (sponsor: SponsorModel) => {
    setEditingSponsor(sponsor);
    setSponsorForm({
      name: sponsor.name,
      phone: sponsor.phone || '',
      monthlyCommitment: sponsor.monthlyCommitment,
      startDate: sponsor.startDate,
      status: sponsor.status,
      notes: sponsor.notes || '',
    });
    setErrors({});
    setIsSponsorModalVisible(true);
  };

  const handleSaveSponsor = async () => {
    const res = sponsorSchema.safeParse(sponsorForm);
    if (!res.success) {
      const errs: Record<string, string> = {};
      res.error.issues.forEach((iss) => {
        if (iss.path[0]) errs[iss.path[0] as string] = translateValidationMessage(iss.message);
      });
      setErrors(errs);
      return;
    }

    setIsSubmitting(true);
    try {
      const nowDate = new Date().toISOString();
      if (editingSponsor) {
        const updated: SponsorModel = {
          ...editingSponsor,
          name: sponsorForm.name.trim(),
          phone: sponsorForm.phone?.trim() || undefined,
          monthlyCommitment: Number(sponsorForm.monthlyCommitment),
          startDate: sponsorForm.startDate,
          status: sponsorForm.status,
          notes: sponsorForm.notes?.trim() || undefined,
          updatedBy: user?.uid,
          updatedAt: nowDate,
        };
        await sponsorRepository.updateSponsor(updated);
      } else {
        const newSponsor: SponsorModel = {
          id: Crypto.randomUUID(),
          madrasaId: activeMadrasaId,
          name: sponsorForm.name.trim(),
          phone: sponsorForm.phone?.trim() || undefined,
          monthlyCommitment: Number(sponsorForm.monthlyCommitment),
          startDate: sponsorForm.startDate,
          status: sponsorForm.status,
          notes: sponsorForm.notes?.trim() || undefined,
          updatedBy: user?.uid,
          syncStatus: 'PENDING',
          createdAt: nowDate,
          updatedAt: nowDate,
        };
        await sponsorRepository.createSponsor(newSponsor);
      }

      setIsSponsorModalVisible(false);
      await loadSponsors();
      await refreshStats();
    } catch (e) {
      console.error('Failed to save sponsor:', e);
      Alert.alert(t('common.error'), t('sponsors.saveError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenPaymentModal = (sponsor: SponsorModel) => {
    setSelectedSponsorForPayment(sponsor);
    setPaymentForm({
      sponsorId: sponsor.id,
      amount: sponsor.monthlyCommitment,
      month: currentMonth,
      paymentMethod: 'CASH',
      date: new Date().toISOString().split('T')[0],
      note: t('sponsors.pledgeNoteDefault', { month: currentMonth }),
    });
    setErrors({});
    setIsPaymentModalVisible(true);
  };

  const handleRecordPayment = async () => {
    const res = recordSponsorPaymentSchema.safeParse(paymentForm);
    if (!res.success) {
      const errs: Record<string, string> = {};
      res.error.issues.forEach((iss) => {
        if (iss.path[0]) errs[iss.path[0] as string] = translateValidationMessage(iss.message);
      });
      setErrors(errs);
      return;
    }

    if (!selectedSponsorForPayment) return;

    setIsSubmitting(true);
    try {
      const nowDate = new Date().toISOString();
      const incomeTx: IncomeModel = {
        id: Crypto.randomUUID(),
        madrasaId: activeMadrasaId,
        amount: Number(paymentForm.amount),
        category: 'Sponsor Payment',
        sponsorId: selectedSponsorForPayment.id,
        receivedFrom: selectedSponsorForPayment.name,
        date: paymentForm.date,
        paymentMethod: paymentForm.paymentMethod,
        note:
          paymentForm.note?.trim() ||
          t('sponsors.pledgeNoteDefault', { month: paymentForm.month }),
        createdBy: user?.uid || 'admin',
        syncStatus: 'PENDING',
        createdAt: nowDate,
        updatedAt: nowDate,
      };

      await transactionRepository.createIncome(incomeTx);
      await refreshStats();

      setIsPaymentModalVisible(false);
      Alert.alert(t('common.success'), t('sponsors.paymentSuccess'));
    } catch (e) {
      console.error('Failed to record sponsor payment:', e);
      Alert.alert(t('common.error'), t('sponsors.paymentError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteSponsor = async (sponsor: SponsorModel) => {
    Alert.alert(t('sponsors.deleteConfirm'), sponsor.name, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await sponsorRepository.softDelete(sponsor.id, user?.uid);
          await loadSponsors();
          await refreshStats();
        },
      },
    ]);
  };

  const getInitials = (name: string) =>
    name
      .split(' ')
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join('');

  return (
    <View style={styles.container}>
      {/* Header Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name={backIcon} size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { textAlign }, urduTextStyle]}>
          {t('sponsors.title')}
        </Text>
        {canEdit && (
          <Button
            title={t('sponsors.addSponsor')}
            icon="add"
            onPress={handleOpenAddSponsor}
            style={styles.addBtn}
          />
        )}
      </View>

      {/* Aggregate Overview Card */}
      <View style={styles.summaryContainer}>
        <Card style={styles.summaryCard} elevation="md">
          <View style={styles.summaryRow}>
            <View>
              <Text style={[styles.summaryLabel, { textAlign }, urduTextStyle]}>
                {t('sponsors.totalPledges')}
              </Text>
              <Text style={[styles.summaryValue, { textAlign }]}>
                {formatCurrency(totalMonthlyPledges, currency)} {t('common.perMonth')}
              </Text>
            </View>
            <View style={styles.sponsorBadgeWrap}>
              <Ionicons name="heart" size={24} color="#FCA5A5" />
              <Text style={styles.sponsorCountText}>
                {activeSponsorsCount} {t('sponsors.active')}
              </Text>
            </View>
          </View>
        </Card>
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t('common.search')}
        />
      </View>

      {/* Filter Chips */}
      <View style={styles.filterChips}>
        {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((filter) => (
          <TouchableOpacity
            key={filter}
            style={[styles.filterChip, statusFilter === filter && styles.filterChipActive]}
            onPress={() => setStatusFilter(filter)}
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

      {/* Sponsors List */}
      <FlatList
        data={filteredSponsors}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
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
        renderItem={({ item }) => (
          <Card style={styles.sponsorCard} elevation="sm">
            <View style={styles.cardHeader}>
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarText}>{getInitials(item.name)}</Text>
              </View>

              <View style={styles.sponsorInfo}>
                <View style={styles.nameRow}>
                  <Text style={[styles.sponsorName, { textAlign }]} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Badge
                    label={item.status === 'ACTIVE' ? t('sponsors.active') : t('sponsors.inactive')}
                    variant={item.status === 'ACTIVE' ? 'success' : 'neutral'}
                  />
                </View>

                <View style={styles.metaRow}>
                  <View style={styles.pledgeTag}>
                    <Ionicons name="calendar-outline" size={13} color={colors.primary} />
                    <Text style={styles.pledgeText}>
                      {formatCurrency(item.monthlyCommitment, currency)} {t('common.perMonth')}
                    </Text>
                  </View>
                  <Text style={styles.dateText}>
                    {t('common.since')}: {item.startDate}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.cardActions}>
              {canEdit && (
                <TouchableOpacity
                  style={styles.recordPaymentBtn}
                  onPress={() => handleOpenPaymentModal(item)}
                >
                  <Ionicons name="cash-outline" size={16} color={colors.textInverse} />
                  <Text style={styles.recordPaymentBtnText}>{t('sponsors.recordPayment')}</Text>
                </TouchableOpacity>
              )}

              <View style={styles.iconActions}>
                {item.phone ? (
                  <TouchableOpacity
                    style={styles.actionIconBtn}
                    onPress={() => Linking.openURL(`tel:${item.phone}`)}
                  >
                    <Ionicons name="call-outline" size={18} color={colors.primary} />
                  </TouchableOpacity>
                ) : null}

                {canEdit && (
                  <>
                    <TouchableOpacity
                      style={styles.actionIconBtn}
                      onPress={() => handleOpenEditSponsor(item)}
                    >
                      <Ionicons name="create-outline" size={18} color={colors.secondary} />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.actionIconBtn}
                      onPress={() => handleDeleteSponsor(item)}
                    >
                      <Ionicons name="trash-outline" size={18} color={colors.error} />
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>
          </Card>
        )}
      />

      {/* MODAL 1: Add / Edit Sponsor */}
      <Modal visible={isSponsorModalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, urduTextStyle]}>
                {editingSponsor ? t('sponsors.editSponsor') : t('sponsors.addSponsor')}
              </Text>
              <TouchableOpacity onPress={() => setIsSponsorModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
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
              />

              <Input
                label={`${t('sponsors.monthlyCommitment')} (${currency})`}
                value={String(sponsorForm.monthlyCommitment || '')}
                onChangeText={(val) =>
                  setSponsorForm((p) => ({ ...p, monthlyCommitment: Number(val) || 0 }))
                }
                keyboardType="numeric"
                error={errors.monthlyCommitment}
                placeholder="5000"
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
                style={styles.multilineInput}
              />

              <View style={styles.modalActions}>
                <Button
                  title={t('common.cancel')}
                  variant="outline"
                  onPress={() => setIsSponsorModalVisible(false)}
                  style={styles.modalCancelBtn}
                />
                <Button
                  title={t('common.save')}
                  onPress={handleSaveSponsor}
                  loading={isSubmitting}
                  style={styles.modalSaveBtn}
                />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: Record Payment */}
      <Modal visible={isPaymentModalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, urduTextStyle]}>
                {t('sponsors.recordPayment')}: {selectedSponsorForPayment?.name}
              </Text>
              <TouchableOpacity onPress={() => setIsPaymentModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
              <Input
                label={`${t('sponsors.paymentAmount')} (${currency})`}
                value={String(paymentForm.amount || '')}
                onChangeText={(val) => setPaymentForm((p) => ({ ...p, amount: Number(val) || 0 }))}
                keyboardType="numeric"
                error={errors.amount}
              />

              <Input
                label={t('sponsors.targetMonth')}
                value={paymentForm.month}
                onChangeText={(val) => setPaymentForm((p) => ({ ...p, month: val }))}
                placeholder="YYYY-MM"
                error={errors.month}
                forceLTR
              />

              <Input
                label={t('finance.date')}
                value={paymentForm.date}
                onChangeText={(val) => setPaymentForm((p) => ({ ...p, date: val }))}
                placeholder="YYYY-MM-DD"
                forceLTR
              />

              <Text style={[styles.inputLabel, { textAlign }, urduTextStyle]}>
                {t('finance.paymentMethod')}
              </Text>
              <View style={styles.presetChips}>
                {PAYMENT_METHODS.map((m) => (
                  <TouchableOpacity
                    key={m}
                    style={[
                      styles.presetChip,
                      paymentForm.paymentMethod === m && styles.presetChipActive,
                    ]}
                    onPress={() => setPaymentForm((p) => ({ ...p, paymentMethod: m }))}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        paymentForm.paymentMethod === m && styles.presetChipTextActive,
                      ]}
                    >
                      {t(`finance.methods.${m}` as const)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Input
                label={t('finance.note')}
                value={paymentForm.note}
                onChangeText={(val) => setPaymentForm((p) => ({ ...p, note: val }))}
                placeholder={t('sponsors.paymentNotePlaceholder')}
              />

              <View style={styles.modalActions}>
                <Button
                  title={t('common.cancel')}
                  variant="outline"
                  onPress={() => setIsPaymentModalVisible(false)}
                  style={styles.modalCancelBtn}
                />
                <Button
                  title={t('common.save')}
                  onPress={handleRecordPayment}
                  loading={isSubmitting}
                  style={styles.modalSaveBtn}
                />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  backBtn: {
    padding: spacing.xs,
    marginEnd: spacing.sm,
  },
  screenTitle: {
    flex: 1,
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.primary,
  },
  addBtn: {
    minHeight: 38,
    paddingHorizontal: spacing.md,
  },
  summaryContainer: {
    paddingHorizontal: spacing.lg,
    marginVertical: spacing.sm,
  },
  summaryCard: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: typography.sizes.sm,
    color: colors.primaryLight,
  },
  summaryValue: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    marginTop: 2,
  },
  sponsorBadgeWrap: {
    alignItems: 'center',
  },
  sponsorCountText: {
    fontSize: typography.sizes.xs,
    color: colors.textInverse,
    fontWeight: typography.weights.semibold,
    marginTop: 2,
  },
  searchContainer: {
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  filterChips: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  filterChipTextActive: {
    color: colors.textInverse,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  sponsorCard: {
    marginBottom: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginEnd: spacing.md,
  },
  avatarText: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  sponsorInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sponsorName: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
    flex: 1,
    marginEnd: spacing.sm,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs,
    gap: spacing.md,
  },
  pledgeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryLight + '50',
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  pledgeText: {
    fontSize: typography.sizes.xs,
    color: colors.primaryDark,
    fontWeight: typography.weights.semibold,
  },
  dateText: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
  },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: spacing.md,
    paddingTop: spacing.sm,
  },
  recordPaymentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.success,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  recordPaymentBtnText: {
    color: colors.textInverse,
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
  },
  iconActions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  actionIconBtn: {
    padding: spacing.xs,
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
    flex: 1,
  },
  modalScroll: {
    padding: spacing.lg,
  },
  inputLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.medium,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  presetChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  presetChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  presetChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  presetChipText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
  },
  presetChipTextActive: {
    color: colors.textInverse,
  },
  multilineInput: {
    height: 72,
    textAlignVertical: 'top',
    paddingTop: spacing.sm,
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
});
