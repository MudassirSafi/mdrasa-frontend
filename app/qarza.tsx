import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  RefreshControl,
  Linking,
  Switch,
  ActivityIndicator,
  Platform,
} from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { colors, spacing, typography, radius, shadows } from '../src/theme';
import { Button, Input, SearchBar, EmptyState, FormModal, SelectDropdown } from '../src/components';
import {
  qarzaRepository,
  madrasaRepository,
  transactionRepository,
  type QarzaTotals,
} from '../src/repositories';
import { useAuth } from '../src/features/auth/auth.context';
import { useSyncContext } from '../src/sync/sync.context';
import { formatCurrency, useRTL } from '../src/i18n';
import { exportQarzaPdf } from '../src/services/pdfReports';
import { cancelQarzaReminder, scheduleQarzaReminder } from '../src/services/notifications';
import { PAYMENT_METHODS } from '../src/features/finance/transaction.schema';
import type {
  MadrasaModel,
  QarzaModel,
  QarzaRepaymentModel,
} from '../src/database/schema';

const PURPOSE_PRESETS = [
  'Bills & Utilities',
  'Teacher Salaries',
  'Construction',
  'Food & Ration',
  'Emergency',
  'Other',
] as const;

export default function QarzaScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { backIcon, textAlign, urduTextStyle } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const [madrasa, setMadrasa] = useState<MadrasaModel | null>(null);
  const [items, setItems] = useState<QarzaModel[]>([]);
  const [totals, setTotals] = useState<QarzaTotals>({
    totalBorrowed: 0,
    totalReturned: 0,
    totalRemaining: 0,
    openCount: 0,
    settledCount: 0,
  });
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'SETTLED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Add / Edit Qarza Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<QarzaModel | null>(null);
  const [lenderName, setLenderName] = useState('');
  const [lenderPhone, setLenderPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState<string>('Bills & Utilities');
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [dueDate, setDueDate] = useState('');
  const [showDueDatePicker, setShowDueDatePicker] = useState(false);
  const [note, setNote] = useState('');
  const [syncToCashIncome, setSyncToCashIncome] = useState(true);
  const [saving, setSaving] = useState(false);

  // Return Qarza Modal
  const [returningItem, setReturningItem] = useState<QarzaModel | null>(null);
  const [returnAmount, setReturnAmount] = useState('');
  const [returnDate, setReturnDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [returnMethod, setReturnMethod] = useState<(typeof PAYMENT_METHODS)[number]>('CASH');
  const [returnNote, setReturnNote] = useState('');
  const [syncToCashExpense, setSyncToCashExpense] = useState(true);

  // Detail & Repayment History Modal
  const [detailItem, setDetailItem] = useState<QarzaModel | null>(null);
  const [repayments, setRepayments] = useState<QarzaRepaymentModel[]>([]);
  const [loadingRepayments, setLoadingRepayments] = useState(false);

  const currency = madrasa?.currency || 'Rs';

  const loadData = useCallback(async () => {
    try {
      const [m, list, sum] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        qarzaRepository.getQarzaList(activeMadrasaId, filter),
        qarzaRepository.getQarzaTotals(activeMadrasaId),
      ]);
      setMadrasa(m);
      setItems(list);
      setTotals(sum);
    } catch (e) {
      console.error('Failed to load Qarza data:', e);
    }
  }, [activeMadrasaId, filter]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return items;
    const q = searchQuery.toLowerCase();
    return items.filter(
      (it) =>
        it.lenderName.toLowerCase().includes(q) ||
        it.purpose.toLowerCase().includes(q) ||
        (it.lenderPhone && it.lenderPhone.includes(q)) ||
        (it.note && it.note.toLowerCase().includes(q))
    );
  }, [items, searchQuery]);

  const translatePurpose = (p: string) => {
    const key = `qarza.purposes.${p}`;
    const res = t(key);
    return res === key ? p : res;
  };

  const openAddModal = () => {
    setEditingItem(null);
    setLenderName('');
    setLenderPhone('');
    setAmount('');
    setPurpose('Bills & Utilities');
    setDate(new Date().toISOString().split('T')[0]);
    setDueDate('');
    setNote('');
    setSyncToCashIncome(true);
    setIsFormOpen(true);
  };

  const openEditModal = (item: QarzaModel) => {
    setDetailItem(null);
    setEditingItem(item);
    setLenderName(item.lenderName);
    setLenderPhone(item.lenderPhone || '');
    setAmount(String(item.amount));
    setPurpose(item.purpose);
    setDate(item.date);
    setDueDate(item.dueDate || '');
    setNote(item.note || '');
    setSyncToCashIncome(false);
    setIsFormOpen(true);
  };

  const openReturnModal = (item: QarzaModel) => {
    setDetailItem(null);
    const rem = Math.max(0, item.amount - item.paidAmount);
    setReturningItem(item);
    setReturnAmount(String(rem));
    setReturnDate(new Date().toISOString().split('T')[0]);
    setReturnMethod('CASH');
    setReturnNote('');
    setSyncToCashExpense(true);
  };

  const openDetailModal = async (item: QarzaModel) => {
    setDetailItem(item);
    setLoadingRepayments(true);
    try {
      const list = await qarzaRepository.getRepaymentsForQarza(activeMadrasaId, item.id);
      setRepayments(list);
    } finally {
      setLoadingRepayments(false);
    }
  };

  const handleSaveQarza = async () => {
    const numAmount = Number(amount);
    if (!lenderName.trim()) {
      Alert.alert(t('common.error'), t('qarza.lenderName'));
      return;
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      Alert.alert(t('common.error'), t('validation.amountPositive'));
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      if (editingItem) {
        const cleanDue = dueDate.trim() || undefined;
        await qarzaRepository.updateQarza({
          ...editingItem,
          lenderName: lenderName.trim(),
          lenderPhone: lenderPhone.trim() || undefined,
          amount: numAmount,
          purpose,
          date: date.trim() || now.split('T')[0],
          dueDate: cleanDue,
          note: note.trim() || undefined,
          updatedBy: user?.uid || 'admin',
        });
        const remaining = Math.max(0, numAmount - editingItem.paidAmount);
        if (cleanDue && remaining > 0) {
          await scheduleQarzaReminder({
            qarzaId: editingItem.id,
            lenderName: lenderName.trim(),
            remainingAmount: remaining,
            currency,
            dueDate: cleanDue,
          });
        } else {
          await cancelQarzaReminder(editingItem.id);
        }
      } else {
        const qarzaId = Crypto.randomUUID();
        const borrowDate = date.trim() || now.split('T')[0];
        const cleanDue = dueDate.trim() || undefined;
        await qarzaRepository.createQarza({
          id: qarzaId,
          madrasaId: activeMadrasaId,
          lenderName: lenderName.trim(),
          lenderPhone: lenderPhone.trim() || undefined,
          amount: numAmount,
          paidAmount: 0,
          purpose,
          date: borrowDate,
          dueDate: cleanDue,
          status: 'OPEN',
          note: note.trim() || undefined,
          updatedBy: user?.uid || 'admin',
          syncStatus: 'PENDING',
          createdAt: now,
          updatedAt: now,
        });

        if (cleanDue) {
          await scheduleQarzaReminder({
            qarzaId,
            lenderName: lenderName.trim(),
            remainingAmount: numAmount,
            currency,
            dueDate: cleanDue,
          });
        }

        if (syncToCashIncome) {
          await transactionRepository.createIncome({
            id: Crypto.randomUUID(),
            madrasaId: activeMadrasaId,
            amount: numAmount,
            category: 'Qarza / Loan',
            receivedFrom: lenderName.trim(),
            date: borrowDate,
            paymentMethod: 'CASH',
            note: `[QARZA] ${purpose}${note.trim() ? ` - ${note.trim()}` : ''}`,
            createdBy: user?.uid || 'admin',
            syncStatus: 'PENDING',
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      setIsFormOpen(false);
      await loadData();
      await refreshStats();
    } catch (e) {
      console.error('Failed to save Qarza:', e);
      Alert.alert(t('common.error'), t('common.genericError'));
    } finally {
      setSaving(false);
    }
  };

  const handleRecordReturn = async () => {
    if (!returningItem) return;
    const numAmt = Number(returnAmount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      Alert.alert(t('common.error'), t('validation.amountPositive'));
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const payDate = returnDate.trim() || now.split('T')[0];
      const { repayment } = await qarzaRepository.recordRepayment({
        qarzaId: returningItem.id,
        madrasaId: activeMadrasaId,
        amount: numAmt,
        date: payDate,
        paymentMethod: returnMethod,
        note: returnNote.trim() || undefined,
        createdBy: user?.uid || 'admin',
      });

      if (syncToCashExpense) {
        await transactionRepository.createExpense({
          id: Crypto.randomUUID(),
          madrasaId: activeMadrasaId,
          amount: repayment.amount,
          category: 'Qarza Repayment',
          paidTo: returningItem.lenderName,
          date: payDate,
          paymentMethod: returnMethod,
          note: `[QARZA RETURN] ${returningItem.purpose}${returnNote.trim() ? ` - ${returnNote.trim()}` : ''}`,
          createdBy: user?.uid || 'admin',
          syncStatus: 'PENDING',
          createdAt: now,
          updatedAt: now,
        });
      }

      const nextRemaining = Math.max(0, returningItem.amount - (returningItem.paidAmount + repayment.amount));
      if (nextRemaining <= 0) {
        await cancelQarzaReminder(returningItem.id);
      } else if (returningItem.dueDate) {
        await scheduleQarzaReminder({
          qarzaId: returningItem.id,
          lenderName: returningItem.lenderName,
          remainingAmount: nextRemaining,
          currency,
          dueDate: returningItem.dueDate,
        });
      }

      setReturningItem(null);
      await loadData();
      await refreshStats();
    } catch (e) {
      console.error('Failed to return Qarza:', e);
      Alert.alert(t('common.error'), t('common.genericError'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item: QarzaModel) => {
    Alert.alert(
      t('qarza.deleteConfirmTitle'),
      t('qarza.deleteConfirmDesc', { name: item.lenderName }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            await qarzaRepository.softDeleteQarza(item.id, user?.uid);
            await cancelQarzaReminder(item.id);
            setDetailItem(null);
            await loadData();
            await refreshStats();
          },
        },
      ]
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const all = await qarzaRepository.getQarzaList(activeMadrasaId, 'ALL');
      await exportQarzaPdf({ madrasa, items: all });
    } catch (e) {
      console.error('Failed to export Qarza PDF:', e);
      Alert.alert(t('common.error'), t('reports.pdfError'));
    } finally {
      setExportingPdf(false);
    }
  };

  const overallPct =
    totals.totalBorrowed > 0
      ? Math.min(100, Math.round((totals.totalReturned / totals.totalBorrowed) * 100))
      : 0;
  const hasOutstanding = totals.totalRemaining > 0;

  const renderCard = ({ item, index }: { item: QarzaModel; index: number }) => {
    const remaining = Math.max(0, item.amount - item.paidAmount);
    const pct = item.amount > 0 ? Math.min(100, Math.round((item.paidAmount / item.amount) * 100)) : 0;
    const isSettled = item.status === 'SETTLED';
    const isPartial = item.status === 'PARTIAL';

    const statusBg = isSettled ? colors.successLight : isPartial ? colors.infoLight : colors.warningLight;
    const statusColor = isSettled ? '#15803D' : isPartial ? colors.info : '#B45309';
    const statusLabel = isSettled
      ? t('qarza.statusSettled')
      : isPartial
      ? t('qarza.statusPartial')
      : t('qarza.statusOpen');

    return (
      <TouchableOpacity
        style={[styles.card, shadows.sm, isSettled && styles.cardSettled]}
        onPress={() => openDetailModal(item)}
        activeOpacity={0.82}
      >
        <View style={styles.cardTop}>
          <View style={[styles.serialBadge, isSettled && styles.serialBadgeSettled]}>
            <Text style={[styles.serialText, isSettled && { color: '#15803D' }]}>{index + 1}</Text>
          </View>
          <View style={styles.cardTitleWrap}>
            <Text style={[styles.lenderTitle, { textAlign }, urduTextStyle]} numberOfLines={1}>
              {item.lenderName}
            </Text>
            <View style={styles.metaRow}>
              <View style={styles.purposePill}>
                <Text style={[styles.purposePillText, urduTextStyle]} numberOfLines={1}>
                  {translatePurpose(item.purpose)}
                </Text>
              </View>
              <View style={[styles.statusBadge, { backgroundColor: statusBg }]}>
                <Text style={[styles.statusBadgeText, { color: statusColor }]}>{statusLabel}</Text>
              </View>
            </View>
          </View>
          {item.lenderPhone ? (
            <TouchableOpacity
              style={styles.callCircle}
              onPress={() => Linking.openURL(`tel:${item.lenderPhone}`)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="call" size={16} color={colors.primary} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Visual Progress Bar */}
        <View style={styles.progressSection}>
          <View style={styles.progressLabels}>
            <Text style={styles.progressReturned}>
              {t('qarza.returned')}: {formatCurrency(item.paidAmount, currency)} ({pct}%)
            </Text>
            <Text style={[styles.progressRemaining, isSettled && { color: colors.success }]}>
              {t('qarza.remaining')}: {formatCurrency(remaining, currency)}
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${pct}%`,
                  backgroundColor: isSettled ? colors.success : colors.primary,
                },
              ]}
            />
          </View>
        </View>

        {/* Bottom Footer: Total Borrowed + Date + Return Button */}
        <View style={styles.cardFooter}>
          <View style={styles.dateRow}>
            <Ionicons name="calendar-outline" size={13} color={colors.textMuted} />
            <Text style={styles.dateText}>{item.date}</Text>
            <Text style={styles.totalDot}>•</Text>
            <Text style={styles.totalSmallText}>{formatCurrency(item.amount, currency)}</Text>
          </View>

          {!isSettled && canEdit && (
            <TouchableOpacity
              style={styles.returnBtn}
              onPress={() => openReturnModal(item)}
              activeOpacity={0.85}
            >
              <Ionicons name="arrow-undo-outline" size={14} color={colors.textInverse} />
              <Text style={[styles.returnBtnText, urduTextStyle]}>{t('qarza.returnQarza')}</Text>
            </TouchableOpacity>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      {/* Dynamic Hero Header (Crimson when Qarza Pending, Emerald when All Settled) */}
      <View
        style={[
          styles.heroHeader,
          {
            paddingTop: Math.max(insets.top + 8, 16),
            backgroundColor: hasOutstanding ? '#991B1B' : colors.primary,
          },
        ]}
      >
        <View style={styles.headerTopRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name={backIcon} size={22} color={colors.textInverse} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, urduTextStyle]}>{t('qarza.title')}</Text>
          <View style={styles.headerRightActions}>
            <TouchableOpacity
              onPress={handleExportPdf}
              style={styles.iconBtn}
              disabled={exportingPdf}
            >
              {exportingPdf ? (
                <ActivityIndicator size="small" color={colors.textInverse} />
              ) : (
                <Ionicons name="document-text-outline" size={20} color={colors.textInverse} />
              )}
            </TouchableOpacity>
            {canEdit && (
              <TouchableOpacity onPress={openAddModal} style={styles.addHeaderBtn}>
                <Ionicons name="add" size={20} color={hasOutstanding ? '#991B1B' : colors.primary} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        <View style={styles.heroBody}>
          <Text style={[styles.heroLabel, urduTextStyle]}>
            {hasOutstanding ? t('qarza.remainingQarza') : t('qarza.allSettledTitle')}
          </Text>
          <Text style={styles.heroAmount}>
            {formatCurrency(totals.totalRemaining, currency)}
          </Text>

          {totals.totalBorrowed > 0 && (
            <View style={styles.heroProgressWrap}>
              <View style={styles.heroTrack}>
                <View style={[styles.heroFill, { width: `${overallPct}%` }]} />
              </View>
              <Text style={styles.heroPctText}>{overallPct}%</Text>
            </View>
          )}

          <View style={styles.heroStatsRow}>
            <View style={styles.heroStatCol}>
              <Text style={[styles.heroStatLabel, urduTextStyle]}>{t('qarza.totalBorrowed')}</Text>
              <Text style={styles.heroStatVal}>
                {formatCurrency(totals.totalBorrowed, currency)}
              </Text>
            </View>
            <View style={styles.heroStatDivider} />
            <View style={styles.heroStatCol}>
              <Text style={[styles.heroStatLabel, urduTextStyle]}>{t('qarza.totalReturned')}</Text>
              <Text style={[styles.heroStatVal, { color: '#86EFAC' }]}>
                {formatCurrency(totals.totalReturned, currency)}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* Search + Filter Chips */}
      <View style={styles.controlsBar}>
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t('common.search')}
        />
        <View style={styles.filterRow}>
          {(['ALL', 'ACTIVE', 'SETTLED'] as const).map((f) => {
            const active = filter === f;
            const label =
              f === 'ALL'
                ? `${t('qarza.filterAll')} (${totals.openCount + totals.settledCount})`
                : f === 'ACTIVE'
                ? `${t('qarza.filterActive')} (${totals.openCount})`
                : `${t('qarza.filterSettled')} (${totals.settledCount})`;
            return (
              <TouchableOpacity
                key={f}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilter(f)}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive, urduTextStyle]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Qarza Cards List */}
      <FlatList
        data={filteredItems}
        keyExtractor={(item) => item.id}
        renderItem={renderCard}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom + 90, 100) },
        ]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        ListEmptyComponent={
          <EmptyState
            icon="wallet-outline"
            title={t('qarza.emptyTitle')}
            description={t('qarza.emptyDesc')}
            actionTitle={canEdit ? t('qarza.addQarza') : undefined}
            onAction={canEdit ? openAddModal : undefined}
          />
        }
      />

      {/* MODAL 1: Add / Edit Qarza */}
      <FormModal
        visible={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={editingItem ? t('qarza.editQarza') : t('qarza.addQarza')}
      >
        <Input
          label={t('qarza.lenderName')}
          value={lenderName}
          onChangeText={setLenderName}
          placeholder={t('qarza.lenderPlaceholder')}
        />
        <Input
          label={t('qarza.lenderPhone')}
          value={lenderPhone}
          onChangeText={setLenderPhone}
          placeholder={t('qarza.lenderPhonePlaceholder')}
          keyboardType="phone-pad"
          forceLTR
        />
        <Input
          label={`${t('qarza.amount')} (${currency})`}
          value={amount}
          onChangeText={setAmount}
          placeholder="0"
          keyboardType="numeric"
        />

        <SelectDropdown
          label={t('qarza.purpose')}
          icon="pricetag-outline"
          value={purpose}
          options={PURPOSE_PRESETS.map((p) => ({
            value: p,
            label: translatePurpose(p),
          }))}
          onSelect={setPurpose}
        />

        <Input
          label={t('qarza.date')}
          value={date}
          onChangeText={setDate}
          placeholder="YYYY-MM-DD"
          forceLTR
        />

        {/* Professional Expected Return Date Picker + Device Notification */}
        <View style={{ marginBottom: spacing.md }}>
          <Text style={[styles.fieldLabel, { textAlign }, urduTextStyle]}>
            {t('qarza.dueDate')}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <TouchableOpacity
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.sm,
                backgroundColor: colors.surfaceSubtle,
                borderWidth: 1,
                borderColor: dueDate ? colors.primary : colors.border,
                borderRadius: radius.md,
                paddingHorizontal: spacing.md,
                paddingVertical: 12,
              }}
              onPress={() => setShowDueDatePicker(true)}
              activeOpacity={0.8}
            >
              <Ionicons
                name="calendar-outline"
                size={18}
                color={dueDate ? colors.primary : colors.textSecondary}
              />
              <Text
                style={{
                  flex: 1,
                  fontSize: typography.sizes.md,
                  fontWeight: dueDate ? typography.weights.semibold : typography.weights.regular,
                  color: dueDate ? colors.text : colors.textMuted,
                }}
              >
                {dueDate
                  ? (() => {
                      const [yy, mm, dd] = dueDate.split('-').map(Number);
                      if (!yy || !mm || !dd) return dueDate;
                      return `${String(dd).padStart(2, '0')} ${t(`common.monthsShort.${mm}` as const)} ${yy}`;
                    })()
                  : 'Select Return Date'}
              </Text>
              {dueDate ? (
                <Ionicons name="notifications-outline" size={16} color={colors.secondary} />
              ) : null}
            </TouchableOpacity>
            {dueDate ? (
              <TouchableOpacity
                onPress={() => setDueDate('')}
                style={{
                  padding: 12,
                  borderRadius: radius.md,
                  backgroundColor: colors.errorLight,
                }}
                activeOpacity={0.8}
              >
                <Ionicons name="close" size={18} color={colors.error} />
              </TouchableOpacity>
            ) : null}
          </View>
          {showDueDatePicker && (
            <DateTimePicker
              value={
                dueDate && /^\d{4}-\d{2}-\d{2}$/.test(dueDate)
                  ? new Date(`${dueDate}T09:00:00`)
                  : new Date()
              }
              mode="date"
              display={Platform.OS === 'ios' ? 'inline' : 'default'}
              minimumDate={new Date()}
              onChange={(event: DateTimePickerEvent, selected?: Date) => {
                if (Platform.OS !== 'ios') setShowDueDatePicker(false);
                if (event.type === 'set' && selected) {
                  const y = selected.getFullYear();
                  const m = String(selected.getMonth() + 1).padStart(2, '0');
                  const d = String(selected.getDate()).padStart(2, '0');
                  setDueDate(`${y}-${m}-${d}`);
                }
              }}
            />
          )}
        </View>
        <Input
          label={t('qarza.note')}
          value={note}
          onChangeText={setNote}
          placeholder={t('qarza.notePlaceholder')}
          multiline
          numberOfLines={2}
        />

        {!editingItem && (
          <View style={styles.toggleBox}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.toggleTitle, { textAlign }, urduTextStyle]}>
                {t('qarza.syncIncomeToggle')}
              </Text>
              <Text style={[styles.toggleHint, { textAlign }, urduTextStyle]}>
                {t('qarza.syncIncomeHint')}
              </Text>
            </View>
            <Switch
              value={syncToCashIncome}
              onValueChange={setSyncToCashIncome}
              trackColor={{ false: colors.border, true: colors.primaryLight }}
              thumbColor={syncToCashIncome ? colors.primary : colors.textMuted}
            />
          </View>
        )}

        <Button
          title={t('common.save')}
          onPress={handleSaveQarza}
          loading={saving}
          style={{ marginTop: spacing.md, width: '100%' }}
        />
      </FormModal>

      {/* MODAL 2: Return Qarza (Partial or Full) */}
      <FormModal
        visible={Boolean(returningItem)}
        onClose={() => setReturningItem(null)}
        title={t('qarza.returnQarza')}
      >
        {returningItem && (
          <>
            <View style={styles.returnBanner}>
              <Text style={[styles.returnLender, { textAlign }, urduTextStyle]}>
                {returningItem.lenderName}
              </Text>
              <Text style={styles.returnRemText}>
                {t('qarza.remaining')}:{' '}
                {formatCurrency(Math.max(0, returningItem.amount - returningItem.paidAmount), currency)}
              </Text>
            </View>

            <Input
              label={`${t('qarza.returnAmount')} (${currency})`}
              value={returnAmount}
              onChangeText={setReturnAmount}
              keyboardType="numeric"
              placeholder="0"
            />
            <Input
              label={t('qarza.returnDate')}
              value={returnDate}
              onChangeText={setReturnDate}
              placeholder="YYYY-MM-DD"
              forceLTR
            />

            <Text style={[styles.fieldLabel, { textAlign }, urduTextStyle]}>
              {t('finance.paymentMethod')}
            </Text>
            <View style={styles.chipGrid}>
              {PAYMENT_METHODS.map((m) => (
                <TouchableOpacity
                  key={m}
                  style={[styles.presetChip, returnMethod === m && styles.presetChipActive]}
                  onPress={() => setReturnMethod(m)}
                >
                  <Text
                    style={[
                      styles.presetChipText,
                      returnMethod === m && styles.presetChipTextActive,
                    ]}
                  >
                    {t(`finance.methods.${m}` as const)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Input
              label={t('qarza.note')}
              value={returnNote}
              onChangeText={setReturnNote}
              placeholder={t('qarza.notePlaceholder')}
            />

            <View style={styles.toggleBox}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.toggleTitle, { textAlign }, urduTextStyle]}>
                  {t('qarza.syncExpenseToggle')}
                </Text>
                <Text style={[styles.toggleHint, { textAlign }, urduTextStyle]}>
                  {t('qarza.syncExpenseHint')}
                </Text>
              </View>
              <Switch
                value={syncToCashExpense}
                onValueChange={setSyncToCashExpense}
                trackColor={{ false: colors.border, true: colors.primaryLight }}
                thumbColor={syncToCashExpense ? colors.primary : colors.textMuted}
              />
            </View>

            <Button
              title={t('qarza.returnQarza')}
              onPress={handleRecordReturn}
              loading={saving}
              style={{ marginTop: spacing.md, width: '100%' }}
            />
          </>
        )}
      </FormModal>

      {/* MODAL 3: Qarza Detail & Repayment History Timeline */}
      <FormModal
        visible={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title={detailItem?.lenderName || t('qarza.title')}
      >
        {detailItem && (
          <>
            <View style={styles.detailSummary}>
              <View style={styles.detailStat}>
                <Text style={styles.detailStatLabel}>{t('qarza.amount')}</Text>
                <Text style={styles.detailStatVal}>
                  {formatCurrency(detailItem.amount, currency)}
                </Text>
              </View>
              <View style={styles.detailStat}>
                <Text style={styles.detailStatLabel}>{t('qarza.returned')}</Text>
                <Text style={[styles.detailStatVal, { color: colors.success }]}>
                  {formatCurrency(detailItem.paidAmount, currency)}
                </Text>
              </View>
              <View style={styles.detailStat}>
                <Text style={styles.detailStatLabel}>{t('qarza.remaining')}</Text>
                <Text style={[styles.detailStatVal, { color: colors.error }]}>
                  {formatCurrency(Math.max(0, detailItem.amount - detailItem.paidAmount), currency)}
                </Text>
              </View>
            </View>

            <View style={styles.detailInfoBlock}>
              <Text style={[styles.detailMetaLine, { textAlign }, urduTextStyle]}>
                {t('qarza.purpose')}: {translatePurpose(detailItem.purpose)}
              </Text>
              <Text style={[styles.detailMetaLine, { textAlign }]}>
                {t('qarza.date')}: {detailItem.date}
                {detailItem.dueDate ? `  •  ${t('qarza.dueDate')}: ${detailItem.dueDate}` : ''}
              </Text>
              {detailItem.note ? (
                <Text style={[styles.detailNote, { textAlign }, urduTextStyle]}>
                  {detailItem.note}
                </Text>
              ) : null}
            </View>

            <Text style={[styles.historyHeading, { textAlign }, urduTextStyle]}>
              {t('qarza.repaymentHistory')}
            </Text>
            {loadingRepayments ? (
              <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 12 }} />
            ) : repayments.length === 0 ? (
              <Text style={[styles.noHistoryText, { textAlign }, urduTextStyle]}>
                {t('qarza.noRepaymentsYet')}
              </Text>
            ) : (
              <View style={styles.historyList}>
                {repayments.map((rep) => (
                  <View key={rep.id} style={styles.historyRow}>
                    <View style={styles.historyDot} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.historyAmount}>
                        {formatCurrency(rep.amount, currency)}
                      </Text>
                      <Text style={styles.historySub}>
                        {rep.date} • {t(`finance.methods.${rep.paymentMethod || 'CASH'}` as const)}
                        {rep.note ? ` • ${rep.note}` : ''}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {canEdit && (
              <View style={styles.detailActions}>
                {detailItem.status !== 'SETTLED' && (
                  <Button
                    title={t('qarza.returnQarza')}
                    icon="arrow-undo-outline"
                    onPress={() => openReturnModal(detailItem)}
                    style={{ flex: 1 }}
                  />
                )}
                <TouchableOpacity
                  style={styles.detailOutlineBtn}
                  onPress={() => openEditModal(detailItem)}
                >
                  <Ionicons name="create-outline" size={18} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.detailOutlineBtn, { borderColor: colors.errorLight, backgroundColor: colors.errorLight }]}
                  onPress={() => handleDelete(detailItem)}
                >
                  <Ionicons name="trash-outline" size={18} color={colors.error} />
                </TouchableOpacity>
              </View>
            )}
          </>
        )}
      </FormModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  heroHeader: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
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
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  headerTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  heroBody: {
    alignItems: 'center',
  },
  heroLabel: {
    fontSize: typography.sizes.sm,
    color: 'rgba(255,255,255,0.85)',
    fontWeight: typography.weights.medium,
  },
  heroAmount: {
    fontSize: 32,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    marginTop: 2,
  },
  heroProgressWrap: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  heroTrack: {
    flex: 1,
    height: 7,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
  },
  heroFill: {
    height: '100%',
    backgroundColor: '#86EFAC',
    borderRadius: 4,
  },
  heroPctText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  heroStatsRow: {
    width: '100%',
    flexDirection: 'row',
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.18)',
  },
  heroStatCol: {
    flex: 1,
    alignItems: 'center',
  },
  heroStatDivider: {
    width: 1,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  heroStatLabel: {
    fontSize: typography.sizes.xs,
    color: 'rgba(255,255,255,0.78)',
  },
  heroStatVal: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    marginTop: 2,
  },
  controlsBar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  filterRow: {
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
    padding: spacing.lg,
    gap: spacing.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardSettled: {
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  serialBadge: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    backgroundColor: colors.errorLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serialBadgeSettled: {
    backgroundColor: colors.successLight,
  },
  serialText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: '#B91C1C',
  },
  cardTitleWrap: {
    flex: 1,
  },
  lenderTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
    flexWrap: 'wrap',
  },
  purposePill: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  purposePillText: {
    fontSize: 11,
    fontWeight: typography.weights.medium,
    color: colors.textSecondary,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: typography.weights.bold,
  },
  callCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressSection: {
    marginTop: spacing.md,
  },
  progressLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  progressReturned: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.success,
  },
  progressRemaining: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.error,
  },
  progressTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dateText: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
  },
  totalDot: {
    color: colors.textMuted,
    fontSize: typography.sizes.xs,
  },
  totalSmallText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
  },
  returnBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  returnBtnText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  fieldLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.text,
    marginBottom: spacing.xs,
    marginTop: spacing.xs,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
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
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  presetChipTextActive: {
    color: colors.textInverse,
  },
  toggleBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.md,
    borderRadius: radius.md,
    marginTop: spacing.xs,
  },
  toggleTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  toggleHint: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  returnBanner: {
    backgroundColor: colors.errorLight,
    padding: spacing.md,
    borderRadius: radius.md,
    marginBottom: spacing.md,
  },
  returnLender: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: '#7F1D1D',
  },
  returnRemText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: '#B91C1C',
    marginTop: 2,
  },
  detailSummary: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  detailStat: {
    flex: 1,
    alignItems: 'center',
  },
  detailStatLabel: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  detailStatVal: {
    fontSize: typography.sizes.sm + 1,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginTop: 2,
  },
  detailInfoBlock: {
    marginBottom: spacing.md,
    gap: 4,
  },
  detailMetaLine: {
    fontSize: typography.sizes.xs + 1,
    color: colors.textSecondary,
  },
  detailNote: {
    fontSize: typography.sizes.sm,
    color: colors.text,
    marginTop: 4,
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: radius.sm,
  },
  historyHeading: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  noHistoryText: {
    fontSize: typography.sizes.xs + 1,
    color: colors.textMuted,
    marginBottom: spacing.md,
  },
  historyList: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: '#F0FDF4',
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  historyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.success,
  },
  historyAmount: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: '#15803D',
  },
  historySub: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  detailActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  detailOutlineBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
