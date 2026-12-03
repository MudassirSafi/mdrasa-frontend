import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, spacing, typography, radius, shadows } from '../src/theme';
import { Badge, Button, Card, FormModal, Input } from '../src/components';
import { madrasaRepository, transactionRepository } from '../src/repositories';
import { useAuth } from '../src/features/auth/auth.context';
import { useSyncContext } from '../src/sync/sync.context';
import { formatCurrency, useRTL } from '../src/i18n';
import { exportTransactionReceiptPdf } from '../src/services/pdfReports';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  PAYMENT_METHODS,
} from '../src/features/finance/transaction.schema';
import type { ExpenseModel, IncomeModel, MadrasaModel } from '../src/database/schema';

function DetailRow({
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
    <View style={styles.detailRow}>
      <View style={styles.detailIconWrap}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <View style={styles.detailTextWrap}>
        <Text style={[styles.detailLabel, { textAlign }, urduTextStyle]}>{label}</Text>
        <Text
          style={[
            styles.detailValue,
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

export default function TransactionDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id, type } = useLocalSearchParams<{ id: string; type: 'INCOME' | 'EXPENSE' }>();
  const { t } = useTranslation();
  const { backIcon, textAlign, urduTextStyle } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [madrasa, setMadrasa] = useState<MadrasaModel | null>(null);
  const [item, setItem] = useState<IncomeModel | ExpenseModel | null>(null);

  // Edit Modal State
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editParty, setEditParty] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editMethod, setEditMethod] = useState<(typeof PAYMENT_METHODS)[number]>('CASH');
  const [editNote, setEditNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const txType: 'INCOME' | 'EXPENSE' = type === 'EXPENSE' ? 'EXPENSE' : 'INCOME';
  const isIncome = txType === 'INCOME';

  const loadData = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      const [m, record] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        isIncome
          ? transactionRepository.findIncomeById(id)
          : transactionRepository.findExpenseById(id),
      ]);
      setMadrasa(m);
      setItem(record);
    } catch (err) {
      console.error('Failed to load transaction detail:', err);
    } finally {
      setLoading(false);
    }
  }, [id, isIncome, activeMadrasaId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const currency = madrasa?.currency || 'Rs';

  const translateCategory = (cat: string) => {
    const key = isIncome
      ? `finance.incomeCategories.${cat}`
      : `finance.expenseCategories.${cat}`;
    const res = t(key);
    return res === key ? cat : res;
  };

  const translateMethod = (method?: string) => {
    const m = method || 'CASH';
    const key = `finance.methods.${m}`;
    const res = t(key);
    return res === key ? m : res;
  };

  const handleDownloadReceipt = async () => {
    if (!item) return;
    setExporting(true);
    try {
      await exportTransactionReceiptPdf({ madrasa, type: txType, item });
    } catch (err) {
      console.error('Receipt PDF error:', err);
      Alert.alert(t('common.error'), t('reports.pdfError'));
    } finally {
      setExporting(false);
    }
  };

  const handleOpenEdit = () => {
    if (!item || !canEdit) return;
    setEditAmount(String(item.amount));
    setEditCategory(item.category);
    setEditParty(
      isIncome ? (item as IncomeModel).receivedFrom || '' : (item as ExpenseModel).paidTo || ''
    );
    setEditDate(item.date);
    setEditMethod((item.paymentMethod as (typeof PAYMENT_METHODS)[number]) || 'CASH');
    setEditNote(item.note || '');
    setIsEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!item) return;
    const numAmt = Number(editAmount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      Alert.alert(t('common.error'), t('validation.amountPositive'));
      return;
    }
    if (!editCategory.trim()) {
      Alert.alert(t('common.error'), t('validation.categoryRequired'));
      return;
    }
    setSavingEdit(true);
    try {
      const actorId = user?.uid || 'admin';
      if (isIncome) {
        await transactionRepository.updateIncome(
          {
            ...(item as IncomeModel),
            amount: numAmt,
            category: editCategory,
            receivedFrom: editParty.trim() || undefined,
            date: editDate.trim() || item.date,
            paymentMethod: editMethod,
            note: editNote.trim() || undefined,
          },
          actorId
        );
      } else {
        await transactionRepository.updateExpense(
          {
            ...(item as ExpenseModel),
            amount: numAmt,
            category: editCategory,
            paidTo: editParty.trim() || undefined,
            date: editDate.trim() || item.date,
            paymentMethod: editMethod,
            note: editNote.trim() || undefined,
          },
          actorId
        );
      }
      setIsEditOpen(false);
      await loadData();
      await refreshStats();
      Alert.alert(t('common.success'), t('finance.updateSuccess'));
    } catch (err) {
      console.error('Update transaction error:', err);
      Alert.alert(t('common.error'), t('finance.saveExpenseError'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = () => {
    if (!item || !canEdit) return;
    Alert.alert(
      t('finance.deleteTransactionTitle'),
      t('finance.deleteTransactionDesc', { amount: formatCurrency(item.amount, currency) }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            try {
              const actorId = user?.uid || 'admin';
              if (isIncome) {
                await transactionRepository.softDeleteIncome(item.id, actorId);
              } else {
                await transactionRepository.softDeleteExpense(item.id, actorId);
              }
              await refreshStats();
              router.back();
            } catch {
              Alert.alert(t('common.error'), t('finance.saveExpenseError'));
            }
          },
        },
      ]
    );
  };

  const handleReverse = () => {
    if (!item || !canEdit || item.isReversal) return;
    Alert.alert(
      t('finance.reverseTitle'),
      t('finance.reverseDesc', { amount: formatCurrency(item.amount, currency) }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('finance.reverseAction'),
          style: 'destructive',
          onPress: async () => {
            try {
              const actorId = user?.uid || 'admin';
              if (isIncome) {
                await transactionRepository.reverseIncome(
                  item as IncomeModel,
                  actorId,
                  'User reversal'
                );
              } else {
                await transactionRepository.reverseExpense(
                  item as ExpenseModel,
                  actorId,
                  'User reversal'
                );
              }
              await refreshStats();
              Alert.alert(t('common.success'), t('finance.reverseSuccess'));
              router.back();
            } catch {
              Alert.alert(t('common.error'), t('finance.saveExpenseError'));
            }
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name={backIcon} size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { textAlign }, urduTextStyle]}>
          {t('finance.transactionDetail')}
        </Text>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : !item ? (
        <View style={styles.centerBox}>
          <Ionicons name="receipt-outline" size={48} color={colors.textMuted} />
          <Text style={styles.notFoundText}>{t('finance.notFound')}</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom + 24, 32) },
          ]}
        >
          {/* Visual Receipt Hero */}
          <View
            style={[
              styles.heroCard,
              shadows.md,
              { backgroundColor: isIncome ? colors.primary : '#991B1B' },
            ]}
          >
            <View style={styles.heroIconCircle}>
              <Ionicons
                name={isIncome ? 'arrow-down' : 'arrow-up'}
                size={28}
                color={colors.textInverse}
              />
            </View>
            <Text style={styles.heroBadgeText}>
              {isIncome ? t('finance.incomeReceipt') : t('finance.expenseVoucher')}
            </Text>
            <Text style={styles.heroAmount}>
              {formatCurrency(item.amount, currency, isIncome ? '+' : '-')}
            </Text>
            <View style={styles.heroPillsRow}>
              <Badge
                label={t(`sync.statusLabels.${item.syncStatus}` as const)}
                variant={
                  item.syncStatus === 'SYNCED'
                    ? 'success'
                    : item.syncStatus === 'FAILED'
                    ? 'error'
                    : 'warning'
                }
                size="sm"
              />
              {item.isReversal ? (
                <Badge label={t('finance.reversalBadge')} variant="neutral" size="sm" />
              ) : null}
            </View>
          </View>

          {/* Clean Detail Card */}
          <Card style={styles.detailsCard} elevation="sm">
            <DetailRow
              icon="pricetag-outline"
              label={t('finance.category')}
              value={translateCategory(item.category)}
            />
            <View style={styles.divider} />
            <DetailRow
              icon="person-outline"
              label={isIncome ? t('finance.receivedFrom') : t('finance.paidTo')}
              value={
                isIncome
                  ? (item as IncomeModel).receivedFrom || t('finance.directDonation')
                  : (item as ExpenseModel).paidTo || '-'
              }
            />
            <View style={styles.divider} />
            <DetailRow
              icon="calendar-outline"
              label={t('finance.date')}
              value={item.date}
              ltrValue
            />
            <View style={styles.divider} />
            <DetailRow
              icon="card-outline"
              label={t('finance.paymentMethod')}
              value={translateMethod(item.paymentMethod)}
            />
            {!isIncome && (item as ExpenseModel).salaryMonth ? (
              <>
                <View style={styles.divider} />
                <DetailRow
                  icon="time-outline"
                  label={t('finance.salaryMonth')}
                  value={(item as ExpenseModel).salaryMonth || ''}
                  ltrValue
                />
              </>
            ) : null}
            {item.note ? (
              <>
                <View style={styles.divider} />
                <DetailRow
                  icon="document-text-outline"
                  label={t('finance.note')}
                  value={item.note}
                />
              </>
            ) : null}
            <View style={styles.divider} />
            <DetailRow
              icon="finger-print-outline"
              label={t('finance.referenceId')}
              value={item.id.slice(0, 8).toUpperCase()}
              ltrValue
            />
          </Card>

          {/* Actions */}
          <View style={styles.actionsWrap}>
            <Button
              title={exporting ? t('reports.pdfGenerating') : t('finance.downloadReceiptPdf')}
              icon="document-text-outline"
              onPress={handleDownloadReceipt}
              loading={exporting}
            />
            {canEdit && (
              <View style={styles.editDeleteRow}>
                <Button
                  title={t('common.edit')}
                  variant="outline"
                  icon="create-outline"
                  onPress={handleOpenEdit}
                  style={{ flex: 1 }}
                />
                <Button
                  title={t('common.delete')}
                  variant="danger"
                  icon="trash-outline"
                  onPress={handleDelete}
                  style={{ flex: 1 }}
                />
              </View>
            )}
            {canEdit && !item.isReversal && (
              <Button
                title={t('finance.reverseAction')}
                variant="outline"
                icon="swap-horizontal-outline"
                onPress={handleReverse}
              />
            )}
          </View>
        </ScrollView>
      )}

      {/* Edit Transaction Modal */}
      <FormModal
        visible={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title={t('finance.editTransaction')}
      >
        <Input
          label={`${t('finance.amount')} (${currency})`}
          value={editAmount}
          onChangeText={setEditAmount}
          keyboardType="numeric"
          placeholder="0"
        />

        <Text style={[styles.modalLabel, { textAlign }, urduTextStyle]}>
          {t('finance.category')}
        </Text>
        <View style={styles.chipWrap}>
          {(isIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((cat) => {
            const active = editCategory === cat;
            return (
              <TouchableOpacity
                key={cat}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setEditCategory(cat)}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {translateCategory(cat)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Input
          label={isIncome ? t('finance.receivedFrom') : t('finance.paidTo')}
          value={editParty}
          onChangeText={setEditParty}
          placeholder={
            isIncome ? t('finance.receivedFromPlaceholder') : t('finance.paidToPlaceholder')
          }
        />

        <Input
          label={t('finance.date')}
          value={editDate}
          onChangeText={setEditDate}
          placeholder="YYYY-MM-DD"
          forceLTR
        />

        <Text style={[styles.modalLabel, { textAlign }, urduTextStyle]}>
          {t('finance.paymentMethod')}
        </Text>
        <View style={styles.chipWrap}>
          {PAYMENT_METHODS.map((m) => {
            const active = editMethod === m;
            return (
              <TouchableOpacity
                key={m}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setEditMethod(m)}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {translateMethod(m)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Input
          label={t('finance.note')}
          value={editNote}
          onChangeText={setEditNote}
          placeholder={
            isIncome ? t('finance.incomeNotePlaceholder') : t('finance.expenseNotePlaceholder')
          }
          multiline
          numberOfLines={2}
        />

        <Button
          title={t('common.save')}
          onPress={handleSaveEdit}
          loading={savingEdit}
          style={{ marginTop: spacing.md, width: '100%' }}
        />
      </FormModal>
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
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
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
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  notFoundText: {
    fontSize: typography.sizes.md,
    color: colors.textMuted,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
  },
  heroCard: {
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  heroIconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  heroBadgeText: {
    fontSize: typography.sizes.xs,
    color: 'rgba(255,255,255,0.85)',
    fontWeight: typography.weights.semibold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  heroAmount: {
    fontSize: 32,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    marginVertical: spacing.xs,
  },
  heroPillsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  detailsCard: {
    padding: spacing.md,
    marginBottom: spacing.xl,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    gap: spacing.md,
  },
  detailIconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailTextWrap: {
    flex: 1,
  },
  detailLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
  },
  detailValue: {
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
  actionsWrap: {
    gap: spacing.md,
  },
  editDeleteRow: {
    flexDirection: 'row',
    gap: spacing.sm,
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
