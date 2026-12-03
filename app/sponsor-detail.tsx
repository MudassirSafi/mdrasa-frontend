import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { colors, spacing, typography, radius, shadows } from '../src/theme';
import { Badge, Button, Card, FormModal, Input } from '../src/components';
import {
  madrasaRepository,
  sponsorRepository,
  transactionRepository,
} from '../src/repositories';
import { useAuth } from '../src/features/auth/auth.context';
import { useSyncContext } from '../src/sync/sync.context';
import { formatCurrency, translateValidationMessage, useRTL } from '../src/i18n';
import { sponsorSchema, type SponsorFormData } from '../src/features/sponsors/sponsor.schema';
import { PAYMENT_METHODS } from '../src/features/finance/transaction.schema';
import type { IncomeModel, SponsorModel } from '../src/database/schema';

function InfoRow({
  icon,
  label,
  value,
  ltrValue,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: string;
  ltrValue?: boolean;
}) {
  const { textAlign, urduTextStyle } = useRTL();
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIconWrap}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <View style={styles.infoTextWrap}>
        <Text style={[styles.infoLabel, { textAlign }, urduTextStyle]}>{label}</Text>
        <Text
          style={[
            styles.infoValue,
            { textAlign },
            ltrValue ? { writingDirection: 'ltr' } : urduTextStyle,
          ]}
        >
          {value}
        </Text>
      </View>
    </View>
  );
}

export default function SponsorDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { backIcon, forwardChevron, textAlign, urduTextStyle } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const today = new Date().toISOString().split('T')[0];
  const currentMonth = today.slice(0, 7);
  const currentYear = today.slice(0, 4);

  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState('Rs');
  const [sponsor, setSponsor] = useState<SponsorModel | null>(null);
  const [paymentHistory, setPaymentHistory] = useState<IncomeModel[]>([]);
  const [historyFilter, setHistoryFilter] = useState<'MONTH' | 'YEAR' | 'ALL'>('YEAR');

  // Edit Modal
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [formData, setFormData] = useState<SponsorFormData>({
    name: '',
    phone: '',
    monthlyCommitment: 5000,
    startDate: today,
    status: 'ACTIVE',
    notes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Record Payment Modal
  const [isPayOpen, setIsPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMonth, setPayMonth] = useState(currentMonth);
  const [payMethod, setPayMethod] = useState<(typeof PAYMENT_METHODS)[number]>('CASH');
  const [payNote, setPayNote] = useState('');

  const loadSponsor = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      const [m, rec, history] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        sponsorRepository.findById(id),
        transactionRepository.getSponsorPaymentHistory(activeMadrasaId, id),
      ]);
      if (m?.currency) setCurrency(m.currency);
      setSponsor(rec);
      setPaymentHistory(history);
    } catch (err) {
      console.error('Failed to load sponsor detail:', err);
    } finally {
      setLoading(false);
    }
  }, [id, activeMadrasaId]);

  useFocusEffect(
    useCallback(() => {
      loadSponsor();
    }, [loadSponsor])
  );

  const handleOpenEdit = () => {
    if (!sponsor) return;
    setFormData({
      name: sponsor.name,
      phone: sponsor.phone || '',
      monthlyCommitment: sponsor.monthlyCommitment || 0,
      startDate: sponsor.startDate || today,
      status: sponsor.status,
      notes: sponsor.notes || '',
    });
    setErrors({});
    setIsEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!sponsor) return;
    const res = sponsorSchema.safeParse(formData);
    if (!res.success) {
      const fieldErrs: Record<string, string> = {};
      for (const issue of res.error.issues) {
        if (issue.path[0]) {
          fieldErrs[issue.path[0] as string] = translateValidationMessage(issue.message);
        }
      }
      setErrors(fieldErrs);
      return;
    }
    setSubmitting(true);
    try {
      await sponsorRepository.updateSponsor({
        ...sponsor,
        name: formData.name.trim(),
        phone: formData.phone?.trim() || undefined,
        monthlyCommitment: Number(formData.monthlyCommitment) || 0,
        startDate: formData.startDate || today,
        status: formData.status,
        notes: formData.notes?.trim() || undefined,
        updatedBy: user?.uid,
        updatedAt: new Date().toISOString(),
      });
      setIsEditOpen(false);
      await loadSponsor();
      await refreshStats();
    } catch {
      Alert.alert(t('common.error'), t('sponsors.saveError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenPay = () => {
    if (!sponsor) return;
    setPayAmount(sponsor.monthlyCommitment ? String(sponsor.monthlyCommitment) : '');
    setPayMonth(currentMonth);
    setPayMethod('CASH');
    setPayNote('');
    setIsPayOpen(true);
  };

  const handleRecordPayment = async () => {
    if (!sponsor) return;
    const numAmt = Number(payAmount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      Alert.alert(t('common.error'), t('validation.amountPositive'));
      return;
    }
    setSubmitting(true);
    try {
      const now = new Date().toISOString();
      await transactionRepository.createIncome({
        id: Crypto.randomUUID(),
        madrasaId: activeMadrasaId,
        amount: numAmt,
        category: 'Sponsor Payment',
        receivedFrom: sponsor.name,
        sponsorId: sponsor.id,
        date: today,
        paymentMethod: payMethod,
        note:
          payNote.trim() ||
          t('sponsors.pledgeNoteDefault', { month: payMonth.trim() || currentMonth }),
        createdBy: user?.uid || 'admin',
        syncStatus: 'PENDING',
        createdAt: now,
        updatedAt: now,
      });
      setIsPayOpen(false);
      await loadSponsor();
      await refreshStats();
      Alert.alert(t('common.success'), t('sponsors.paymentSuccess'));
    } catch {
      Alert.alert(t('common.error'), t('sponsors.paymentError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = () => {
    if (!sponsor) return;
    Alert.alert(t('sponsors.deleteConfirm'), sponsor.name, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await sponsorRepository.softDelete(sponsor.id, user?.uid);
          await refreshStats();
          router.back();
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
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name={backIcon} size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { textAlign }, urduTextStyle]}>
          {t('sponsors.sponsorDetail')}
        </Text>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : !sponsor ? (
        <View style={styles.centerBox}>
          <Ionicons name="heart-outline" size={48} color={colors.textMuted} />
          <Text style={styles.notFoundText}>{t('sponsors.notFound')}</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom + 28, 36) },
          ]}
        >
          {/* Hero Profile Card */}
          <View style={[styles.heroCard, shadows.md]}>
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarText}>{getInitials(sponsor.name)}</Text>
            </View>
            <Text style={[styles.heroName, urduTextStyle]}>{sponsor.name}</Text>
            <View style={styles.heroMetaRow}>
              <Badge
                label={sponsor.status === 'ACTIVE' ? t('sponsors.active') : t('sponsors.inactive')}
                variant={sponsor.status === 'ACTIVE' ? 'success' : 'neutral'}
                size="sm"
              />
            </View>
            <View style={styles.pledgeStrip}>
              <View style={styles.pledgeCol}>
                <Text style={styles.pledgeStripLabel}>{t('sponsors.monthlyCommitment')}</Text>
                <Text style={styles.pledgeStripVal}>
                  {formatCurrency(sponsor.monthlyCommitment || 0, currency)}
                </Text>
              </View>
              <View style={styles.pledgeDivider} />
              <View style={styles.pledgeCol}>
                <Text style={styles.pledgeStripLabel}>{t('sponsors.yearlyCommitment')}</Text>
                <Text style={styles.pledgeStripVal}>
                  {formatCurrency((sponsor.monthlyCommitment || 0) * 12, currency)}
                </Text>
              </View>
            </View>
            {(() => {
              const yearPaid = paymentHistory
                .filter((tx) => tx.date.startsWith(currentYear))
                .reduce((s, tx) => s + tx.amount, 0);
              const yearTarget = (sponsor.monthlyCommitment || 0) * 12;
              const pct =
                yearTarget > 0 ? Math.min(100, Math.round((yearPaid / yearTarget) * 100)) : 0;
              return (
                <View style={styles.yearProgressWrap}>
                  <View style={styles.yearProgressLabels}>
                    <Text style={styles.yearProgressText}>
                      {t('sponsors.collected')} ({currentYear}): {formatCurrency(yearPaid, currency)}
                    </Text>
                    <Text style={styles.yearProgressText}>{pct}%</Text>
                  </View>
                  <View style={styles.yearTrack}>
                    <View style={[styles.yearFill, { width: `${pct}%` }]} />
                  </View>
                </View>
              );
            })()}
          </View>

          {/* 4-Button Visual Action Bar */}
          <View style={styles.quickActionsRow}>
            {sponsor.phone ? (
              <TouchableOpacity
                style={[styles.quickBtn, { backgroundColor: '#DCFCE7' }]}
                onPress={() => Linking.openURL(`tel:${sponsor.phone}`)}
              >
                <Ionicons name="call" size={18} color="#15803D" />
                <Text style={[styles.quickBtnText, { color: '#15803D' }]}>
                  {t('sponsors.callSponsor')}
                </Text>
              </TouchableOpacity>
            ) : null}
            {canEdit && (
              <>
                <TouchableOpacity
                  style={[styles.quickBtn, { backgroundColor: colors.primaryLight }]}
                  onPress={handleOpenPay}
                >
                  <Ionicons name="cash-outline" size={18} color={colors.primaryDark} />
                  <Text style={[styles.quickBtnText, { color: colors.primaryDark }]}>
                    {t('sponsors.recordPayment')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.quickBtn, { backgroundColor: colors.secondaryLight }]}
                  onPress={handleOpenEdit}
                >
                  <Ionicons name="create-outline" size={18} color={colors.secondary} />
                  <Text style={[styles.quickBtnText, { color: colors.secondary }]}>
                    {t('common.edit')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.quickBtn, { backgroundColor: colors.errorLight }]}
                  onPress={handleDelete}
                >
                  <Ionicons name="trash-outline" size={18} color={colors.error} />
                  <Text style={[styles.quickBtnText, { color: colors.error }]}>
                    {t('common.delete')}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>

          {/* Profile Info Card */}
          <Card style={styles.detailsCard} elevation="sm">
            <InfoRow
              icon="call-outline"
              label={t('sponsors.phone')}
              value={sponsor.phone || '-'}
              ltrValue
            />
            <View style={styles.divider} />
            <InfoRow
              icon="cash-outline"
              label={t('sponsors.monthlyCommitment')}
              value={formatCurrency(sponsor.monthlyCommitment || 0, currency)}
              ltrValue
            />
            <View style={styles.divider} />
            <InfoRow
              icon="calendar-outline"
              label={t('sponsors.startDate')}
              value={sponsor.startDate || '-'}
              ltrValue
            />
            {sponsor.notes ? (
              <>
                <View style={styles.divider} />
                <InfoRow
                  icon="document-text-outline"
                  label={t('sponsors.notes')}
                  value={sponsor.notes}
                />
              </>
            ) : null}
          </Card>

          {/* Payment History with Monthly / Yearly / All Filter */}
          <View style={styles.historyHeaderRow}>
            <Text style={[styles.sectionTitle, { textAlign }, urduTextStyle]}>
              {t('sponsors.paymentHistory')}
            </Text>
            <View style={styles.historyFilterRow}>
              {(['MONTH', 'YEAR', 'ALL'] as const).map((f) => {
                const active = historyFilter === f;
                const label =
                  f === 'MONTH'
                    ? t('sponsors.thisMonth')
                    : f === 'YEAR'
                    ? t('sponsors.thisYear')
                    : t('sponsors.all');
                return (
                  <TouchableOpacity
                    key={f}
                    style={[styles.hFilterPill, active && styles.hFilterPillActive]}
                    onPress={() => setHistoryFilter(f)}
                  >
                    <Text style={[styles.hFilterText, active && styles.hFilterTextActive]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <Card style={styles.historyCard} elevation="sm">
            {(() => {
              const visible = paymentHistory.filter((tx) => {
                if (historyFilter === 'MONTH') return tx.date.startsWith(currentMonth);
                if (historyFilter === 'YEAR') return tx.date.startsWith(currentYear);
                return true;
              });
              if (visible.length === 0) {
                return (
                  <Text style={[styles.emptyHistoryText, { textAlign }, urduTextStyle]}>
                    {t('sponsors.noPaymentHistory')}
                  </Text>
                );
              }
              return visible.map((tx, idx) => (
                <TouchableOpacity
                  key={tx.id}
                  style={[styles.historyRow, idx > 0 && styles.historyRowBorder]}
                  onPress={() =>
                    router.push({
                      pathname: '/transaction-detail',
                      params: { id: tx.id, type: 'INCOME' },
                    })
                  }
                  activeOpacity={0.75}
                >
                  <View style={styles.historyIcon}>
                    <Ionicons name="receipt-outline" size={16} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.historyTitle} numberOfLines={1}>
                      {tx.note || tx.date}
                    </Text>
                    <Text style={styles.historySub}>{tx.date}</Text>
                  </View>
                  <Text style={styles.historyAmount}>
                    {formatCurrency(tx.amount, currency, '+')}
                  </Text>
                  <Ionicons name={forwardChevron} size={16} color={colors.textMuted} />
                </TouchableOpacity>
              ));
            })()}
          </Card>
        </ScrollView>
      )}

      {/* Edit Sponsor Modal */}
      <FormModal
        visible={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title={t('sponsors.editSponsor')}
      >
        <Input
          label={t('sponsors.name')}
          value={formData.name}
          onChangeText={(val) => setFormData((p) => ({ ...p, name: val }))}
          error={errors.name}
          placeholder={t('sponsors.namePlaceholder')}
        />
        <Input
          label={t('sponsors.phone')}
          value={formData.phone}
          onChangeText={(val) => setFormData((p) => ({ ...p, phone: val }))}
          keyboardType="phone-pad"
          placeholder={t('sponsors.phonePlaceholder')}
          forceLTR
        />
        <Input
          label={`${t('sponsors.monthlyCommitment')} (${currency})`}
          value={formData.monthlyCommitment ? String(formData.monthlyCommitment) : ''}
          onChangeText={(val) =>
            setFormData((p) => ({ ...p, monthlyCommitment: Number(val) || 0 }))
          }
          keyboardType="numeric"
          error={errors.monthlyCommitment}
        />
        <Input
          label={t('sponsors.startDate')}
          value={formData.startDate}
          onChangeText={(val) => setFormData((p) => ({ ...p, startDate: val }))}
          placeholder="YYYY-MM-DD"
          forceLTR
        />
        <Text style={[styles.modalLabel, { textAlign }, urduTextStyle]}>
          {t('sponsors.status')}
        </Text>
        <View style={styles.chipWrap}>
          {(['ACTIVE', 'INACTIVE'] as const).map((st) => (
            <TouchableOpacity
              key={st}
              style={[styles.chip, formData.status === st && styles.chipActive]}
              onPress={() => setFormData((p) => ({ ...p, status: st }))}
            >
              <Text style={[styles.chipText, formData.status === st && styles.chipTextActive]}>
                {st === 'ACTIVE' ? t('sponsors.active') : t('sponsors.inactive')}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Input
          label={t('sponsors.notes')}
          value={formData.notes}
          onChangeText={(val) => setFormData((p) => ({ ...p, notes: val }))}
          placeholder={t('sponsors.notesPlaceholder')}
          multiline
          numberOfLines={2}
        />
        <Button
          title={t('common.save')}
          onPress={handleSaveEdit}
          loading={submitting}
          style={{ marginTop: spacing.md, width: '100%' }}
        />
      </FormModal>

      {/* Record Payment Modal */}
      <FormModal
        visible={isPayOpen}
        onClose={() => setIsPayOpen(false)}
        title={t('sponsors.recordPayment')}
      >
        <Input
          label={`${t('sponsors.paymentAmount')} (${currency})`}
          value={payAmount}
          onChangeText={setPayAmount}
          keyboardType="numeric"
          placeholder="0"
        />
        <Input
          label={t('sponsors.targetMonth')}
          value={payMonth}
          onChangeText={setPayMonth}
          placeholder="YYYY-MM"
          forceLTR
        />
        <Text style={[styles.modalLabel, { textAlign }, urduTextStyle]}>
          {t('finance.paymentMethod')}
        </Text>
        <View style={styles.chipWrap}>
          {PAYMENT_METHODS.map((m) => (
            <TouchableOpacity
              key={m}
              style={[styles.chip, payMethod === m && styles.chipActive]}
              onPress={() => setPayMethod(m)}
            >
              <Text style={[styles.chipText, payMethod === m && styles.chipTextActive]}>
                {t(`finance.methods.${m}` as const)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Input
          label={t('finance.note')}
          value={payNote}
          onChangeText={setPayNote}
          placeholder={t('sponsors.paymentNotePlaceholder')}
        />
        <Button
          title={t('sponsors.recordPayment')}
          onPress={handleRecordPayment}
          loading={submitting}
          style={{ marginTop: spacing.md, width: '100%' }}
        />
      </FormModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  screenTitle: {
    flex: 1,
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  notFoundText: {
    fontSize: typography.sizes.md,
    color: colors.textMuted,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  heroCard: {
    backgroundColor: colors.primary,
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: 'center',
  },
  avatarCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  avatarText: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  heroName: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    textAlign: 'center',
  },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  pledgeStrip: {
    width: '100%',
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
    flexDirection: 'row',
    alignItems: 'center',
  },
  pledgeCol: {
    flex: 1,
    alignItems: 'center',
  },
  pledgeDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  pledgeStripLabel: {
    fontSize: typography.sizes.xs,
    color: colors.primaryLight,
  },
  pledgeStripVal: {
    fontSize: typography.sizes.md + 1,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    marginTop: 2,
  },
  yearProgressWrap: {
    width: '100%',
    marginTop: spacing.md,
    gap: 5,
  },
  yearProgressLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  yearProgressText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.primaryLight,
  },
  yearTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
  },
  yearFill: {
    height: '100%',
    backgroundColor: '#86EFAC',
    borderRadius: 3,
  },
  historyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  historyFilterRow: {
    flexDirection: 'row',
    gap: 4,
  },
  hFilterPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  hFilterPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  hFilterText: {
    fontSize: 11,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  hFilterTextActive: {
    color: colors.textInverse,
  },
  quickActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  quickBtn: {
    flex: 1,
    minWidth: '22%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: radius.md,
  },
  quickBtnText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
  },
  detailsCard: {
    paddingVertical: spacing.xs,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  infoIconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoTextWrap: {
    flex: 1,
  },
  infoLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
  },
  infoValue: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.semibold,
    color: colors.text,
    marginTop: 2,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginStart: 52,
  },
  sectionTitle: {
    fontSize: typography.sizes.sm + 1,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginTop: spacing.xs,
  },
  historyCard: {
    paddingVertical: spacing.xs,
  },
  emptyHistoryText: {
    fontSize: typography.sizes.sm,
    color: colors.textMuted,
    paddingVertical: spacing.md,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm + 2,
  },
  historyRowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  historyIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.md,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  historySub: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
  },
  historyAmount: {
    fontSize: typography.sizes.sm + 1,
    fontWeight: typography.weights.bold,
    color: colors.success,
  },
  modalLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.textInverse,
  },
});
