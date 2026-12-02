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
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { colors, spacing, typography, radius } from '../../src/theme';
import { Card, Badge, Button, Input, EmptyState, FormModal } from '../../src/components';
import { madrasaRepository, transactionRepository, teacherRepository } from '../../src/repositories';
import { useAuth } from '../../src/features/auth/auth.context';
import { useSyncContext } from '../../src/sync/sync.context';
import { formatCurrency, translateValidationMessage, useRTL } from '../../src/i18n';
import type { IncomeModel, ExpenseModel, TeacherModel } from '../../src/database/schema';
import {
  INCOME_CATEGORIES,
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  incomeSchema,
  expenseSchema,
  teacherSalaryPayoutSchema,
  IncomeFormData,
  ExpenseFormData,
  TeacherSalaryPayoutFormData,
} from '../../src/features/finance/transaction.schema';

type LedgerItem =
  | (IncomeModel & { type: 'INCOME' })
  | (ExpenseModel & { type: 'EXPENSE' });

export default function FinanceScreen() {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const { prevChevron, nextChevron, textAlign, urduTextStyle } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const [periodMode, setPeriodMode] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth() + 1;

  const [currency, setCurrency] = useState('Rs');
  const [incomes, setIncomes] = useState<IncomeModel[]>([]);
  const [expenses, setExpenses] = useState<ExpenseModel[]>([]);
  const [activeTab, setActiveTab] = useState<'ALL' | 'INCOME' | 'EXPENSE'>('ALL');
  const [overallBalance, setOverallBalance] = useState(0);
  const [monthTotals, setMonthTotals] = useState({
    openingBalance: 0,
    totalIncome: 0,
    totalExpense: 0,
    closingBalance: 0,
  });
  const [refreshing, setRefreshing] = useState(false);

  const [activeTeachers, setActiveTeachers] = useState<TeacherModel[]>([]);
  const [activeModal, setActiveModal] = useState<'NONE' | 'INCOME' | 'EXPENSE' | 'SALARY'>('NONE');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [incomeForm, setIncomeForm] = useState<IncomeFormData>({
    amount: 0,
    category: 'General Donation',
    receivedFrom: '',
    date: new Date().toISOString().split('T')[0],
    paymentMethod: 'CASH',
    note: '',
  });

  const [expenseForm, setExpenseForm] = useState<ExpenseFormData>({
    amount: 0,
    category: 'Utilities & Bills',
    paidTo: '',
    date: new Date().toISOString().split('T')[0],
    paymentMethod: 'CASH',
    note: '',
  });

  const [salaryForm, setSalaryForm] = useState<TeacherSalaryPayoutFormData>({
    teacherId: '',
    salaryMonth: `${year}-${String(month).padStart(2, '0')}`,
    amount: 0,
    date: new Date().toISOString().split('T')[0],
    paymentMethod: 'CASH',
    note: '',
  });

  const loadFinanceData = useCallback(async () => {
    try {
      const periodPrefix =
        periodMode === 'YEARLY'
          ? `${year}-`
          : `${year}-${String(month).padStart(2, '0')}`;

      const [madrasa, inc, exp, totals, balance, teachers] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        transactionRepository.getIncomesByPeriod(activeMadrasaId, periodPrefix),
        transactionRepository.getExpensesByPeriod(activeMadrasaId, periodPrefix),
        periodMode === 'YEARLY'
          ? transactionRepository.calculateYearTotals(activeMadrasaId, year)
          : transactionRepository.calculateMonthTotals(activeMadrasaId, year, month),
        transactionRepository.getOverallBalance(activeMadrasaId),
        teacherRepository.getActiveTeachersWithSalaries(activeMadrasaId),
      ]);

      if (madrasa?.currency) setCurrency(madrasa.currency);
      setIncomes(inc);
      setExpenses(exp);
      setMonthTotals(totals);
      setOverallBalance(balance);
      setActiveTeachers(teachers);
    } catch (e) {
      console.error('Failed to load finance data:', e);
    }
  }, [activeMadrasaId, year, month, periodMode]);

  useEffect(() => {
    loadFinanceData();
  }, [loadFinanceData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadFinanceData();
    setRefreshing(false);
  };

  const handlePrevPeriod = () => {
    setSelectedDate((prev) =>
      periodMode === 'YEARLY'
        ? new Date(prev.getFullYear() - 1, prev.getMonth(), 1)
        : new Date(prev.getFullYear(), prev.getMonth() - 1, 1)
    );
  };

  const handleNextPeriod = () => {
    setSelectedDate((prev) =>
      periodMode === 'YEARLY'
        ? new Date(prev.getFullYear() + 1, prev.getMonth(), 1)
        : new Date(prev.getFullYear(), prev.getMonth() + 1, 1)
    );
  };

  const periodLabel = useMemo(() => {
    if (periodMode === 'YEARLY') return String(year);
    const locale = i18n.language === 'ur' ? 'ur-PK' : 'en-US';
    return selectedDate.toLocaleString(locale, { month: 'long', year: 'numeric' });
  }, [selectedDate, i18n.language, periodMode, year]);

  const translateCategory = (type: 'INCOME' | 'EXPENSE', category: string) => {
    const key =
      type === 'INCOME'
        ? `finance.incomeCategories.${category}`
        : `finance.expenseCategories.${category}`;
    const res = t(key);
    return res === key ? category : res;
  };

  const translateMethod = (method?: string) => {
    const m = method || 'CASH';
    const key = `finance.methods.${m}`;
    const res = t(key);
    return res === key ? m : res;
  };

  const ledgerItems = useMemo<LedgerItem[]>(() => {
    const mappedIncomes: LedgerItem[] = incomes.map((i) => ({ ...i, type: 'INCOME' }));
    const mappedExpenses: LedgerItem[] = expenses.map((e) => ({ ...e, type: 'EXPENSE' }));

    let combined = [...mappedIncomes, ...mappedExpenses];
    if (activeTab === 'INCOME') {
      combined = mappedIncomes;
    } else if (activeTab === 'EXPENSE') {
      combined = mappedExpenses;
    }

    return combined.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.createdAt < b.createdAt ? 1 : -1;
    });
  }, [incomes, expenses, activeTab]);

  const handleSaveIncome = async () => {
    const res = incomeSchema.safeParse(incomeForm);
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
      const now = new Date().toISOString();
      const newIncome: IncomeModel = {
        id: Crypto.randomUUID(),
        madrasaId: activeMadrasaId,
        amount: Number(incomeForm.amount),
        category: incomeForm.category,
        receivedFrom: incomeForm.receivedFrom?.trim() || undefined,
        sponsorId: incomeForm.sponsorId || undefined,
        date: incomeForm.date,
        paymentMethod: incomeForm.paymentMethod,
        note: incomeForm.note?.trim() || undefined,
        createdBy: user?.uid || 'admin',
        syncStatus: 'PENDING',
        createdAt: now,
        updatedAt: now,
      };

      await transactionRepository.createIncome(newIncome);
      setActiveModal('NONE');
      await loadFinanceData();
      await refreshStats();
    } catch (e) {
      console.error('Failed to create income:', e);
      Alert.alert(t('common.error'), t('finance.saveIncomeError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveExpense = async () => {
    const res = expenseSchema.safeParse(expenseForm);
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
      const now = new Date().toISOString();
      const newExpense: ExpenseModel = {
        id: Crypto.randomUUID(),
        madrasaId: activeMadrasaId,
        amount: Number(expenseForm.amount),
        category: expenseForm.category,
        paidTo: expenseForm.paidTo.trim(),
        date: expenseForm.date,
        paymentMethod: expenseForm.paymentMethod,
        note: expenseForm.note?.trim() || undefined,
        createdBy: user?.uid || 'admin',
        syncStatus: 'PENDING',
        createdAt: now,
        updatedAt: now,
      };

      await transactionRepository.createExpense(newExpense);
      setActiveModal('NONE');
      await loadFinanceData();
      await refreshStats();
    } catch (e) {
      console.error('Failed to create expense:', e);
      Alert.alert(t('common.error'), t('finance.saveExpenseError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveSalary = async () => {
    const res = teacherSalaryPayoutSchema.safeParse(salaryForm);
    if (!res.success) {
      const errs: Record<string, string> = {};
      res.error.issues.forEach((iss) => {
        if (iss.path[0]) errs[iss.path[0] as string] = translateValidationMessage(iss.message);
      });
      setErrors(errs);
      return;
    }

    const teacher = activeTeachers.find((tch) => tch.id === salaryForm.teacherId);
    if (!teacher) return;

    setIsSubmitting(true);
    try {
      const now = new Date().toISOString();
      const newExpense: ExpenseModel = {
        id: Crypto.randomUUID(),
        madrasaId: activeMadrasaId,
        amount: Number(salaryForm.amount),
        category: 'Teacher Salary',
        teacherId: teacher.id,
        salaryMonth: salaryForm.salaryMonth,
        paidTo: teacher.name,
        date: salaryForm.date,
        paymentMethod: salaryForm.paymentMethod,
        note:
          salaryForm.note?.trim() ||
          t('finance.salaryNoteDefault', { month: salaryForm.salaryMonth }),
        createdBy: user?.uid || 'admin',
        syncStatus: 'PENDING',
        createdAt: now,
        updatedAt: now,
      };

      await transactionRepository.createExpense(newExpense);
      setActiveModal('NONE');
      await loadFinanceData();
      await refreshStats();
    } catch (e) {
      console.error('Failed to record salary payout:', e);
      Alert.alert(t('common.error'), t('finance.saveSalaryError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReverseTransaction = (item: LedgerItem) => {
    if (!canEdit || item.isReversal) return;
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
              if (item.type === 'INCOME') {
                await transactionRepository.reverseIncome(item, actorId, 'User reversal');
              } else {
                await transactionRepository.reverseExpense(item, actorId, 'User reversal');
              }
              await loadFinanceData();
              await refreshStats();
              Alert.alert(t('common.success'), t('finance.reverseSuccess'));
            } catch (err) {
              Alert.alert(t('common.error'), t('finance.saveExpenseError'));
            }
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={styles.topBar}>
        <Text style={[styles.screenTitle, urduTextStyle]}>{t('finance.title')}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          <TouchableOpacity
            style={[styles.reportsIconBtn, { backgroundColor: colors.errorLight }]}
            onPress={() => router.push('/qarza')}
            activeOpacity={0.7}
          >
            <Ionicons name="swap-horizontal" size={16} color={colors.error} />
            <Text style={[styles.reportsIconBtnText, { color: colors.error }]}>
              {t('dashboard.qarza')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.reportsIconBtn}
            onPress={() => router.push('/reports')}
            activeOpacity={0.7}
          >
            <Ionicons name="bar-chart-outline" size={18} color={colors.primary} />
            <Text style={styles.reportsIconBtnText}>{t('reports.monthlySummary')}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Period Switcher [ Monthly ] [ Yearly ] + Navigator */}
      <View style={styles.periodBar}>
        <View style={styles.periodSegmented}>
          {(['MONTHLY', 'YEARLY'] as const).map((m) => (
            <TouchableOpacity
              key={m}
              style={[styles.periodBtn, periodMode === m && styles.periodBtnActive]}
              onPress={() => setPeriodMode(m)}
            >
              <Text style={[styles.periodBtnText, periodMode === m && styles.periodBtnTextActive]}>
                {m === 'MONTHLY' ? t('reports.monthly') : t('reports.yearly')}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.monthNavigator}>
          <TouchableOpacity onPress={handlePrevPeriod} style={styles.navArrowBtn}>
            <Ionicons name={prevChevron} size={18} color={colors.primary} />
          </TouchableOpacity>
          <Text style={styles.monthLabelText}>{periodLabel}</Text>
          <TouchableOpacity onPress={handleNextPeriod} style={styles.navArrowBtn}>
            <Ionicons name={nextChevron} size={18} color={colors.primary} />
          </TouchableOpacity>
        </View>
      </View>

      {/* High-Integrity Balance Card */}
      <View style={styles.summaryContainer}>
        <Card
          style={[
            styles.balanceCard,
            monthTotals.closingBalance < 0 && styles.balanceCardDeficit,
          ]}
          elevation="md"
        >
          <View style={styles.balanceHeader}>
            <View style={{ flex: 1 }}>
              <View style={styles.balanceLabelRow}>
                <Text
                  style={[
                    styles.balanceLabel,
                    monthTotals.closingBalance < 0 && styles.balanceLabelDeficit,
                    { textAlign },
                    urduTextStyle,
                  ]}
                >
                  {monthTotals.closingBalance < 0
                    ? t('finance.balanceInQarza')
                    : t('finance.closingBalance')}
                </Text>
                {monthTotals.closingBalance < 0 && (
                  <View style={styles.qarzaPill}>
                    <Ionicons name="alert-circle" size={12} color="#FEE2E2" />
                    <Text style={styles.qarzaPillText}>{t('finance.qarzaBadge')}</Text>
                  </View>
                )}
              </View>
              <Text style={[styles.balanceValue, { textAlign }]}>
                {formatCurrency(monthTotals.closingBalance, currency)}
              </Text>
            </View>
            <View style={styles.shieldWrap}>
              <Ionicons
                name={monthTotals.closingBalance < 0 ? 'warning' : 'shield-checkmark'}
                size={24}
                color={monthTotals.closingBalance < 0 ? '#FEE2E2' : colors.primaryLight}
              />
            </View>
          </View>

          <View style={styles.breakdownRow}>
            <View style={styles.breakdownCol}>
              <Text style={[styles.breakdownLabel, { textAlign }]}>
                {t('finance.openingBalance')}
              </Text>
              <Text
                style={[
                  styles.breakdownVal,
                  monthTotals.openingBalance < 0 && { color: '#FCA5A5' },
                  { textAlign },
                ]}
              >
                {formatCurrency(monthTotals.openingBalance, currency)}
              </Text>
            </View>
            <View style={styles.breakdownCol}>
              <Text style={[styles.breakdownLabel, { textAlign }]}>{t('finance.income')}</Text>
              <Text style={[styles.breakdownVal, { color: '#86EFAC', textAlign }]}>
                {formatCurrency(monthTotals.totalIncome, currency, '+')}
              </Text>
            </View>
            <View style={styles.breakdownCol}>
              <Text style={[styles.breakdownLabel, { textAlign }]}>{t('finance.expense')}</Text>
              <Text style={[styles.breakdownVal, { color: '#FCA5A5', textAlign }]}>
                {formatCurrency(monthTotals.totalExpense, currency, '-')}
              </Text>
            </View>
          </View>
        </Card>
      </View>

      {/* Quick Action Buttons */}
      {canEdit && (
        <View style={styles.actionButtons}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.success }]}
            onPress={() => {
              setIncomeForm({
                amount: 0,
                category: 'General Donation',
                receivedFrom: '',
                date: new Date().toISOString().split('T')[0],
                paymentMethod: 'CASH',
                note: '',
              });
              setErrors({});
              setActiveModal('INCOME');
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="add-circle" size={18} color={colors.textInverse} />
            <Text style={styles.actionBtnText} numberOfLines={1}>
              {t('finance.addIncome')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.error }]}
            onPress={() => {
              setExpenseForm({
                amount: 0,
                category: 'Utilities & Bills',
                paidTo: '',
                date: new Date().toISOString().split('T')[0],
                paymentMethod: 'CASH',
                note: '',
              });
              setErrors({});
              setActiveModal('EXPENSE');
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="remove-circle" size={18} color={colors.textInverse} />
            <Text style={styles.actionBtnText} numberOfLines={1}>
              {t('finance.addExpense')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.secondary }]}
            onPress={() => {
              const firstTeacher = activeTeachers[0];
              setSalaryForm({
                teacherId: firstTeacher?.id || '',
                salaryMonth: `${year}-${String(month).padStart(2, '0')}`,
                amount: firstTeacher?.salary || 0,
                date: new Date().toISOString().split('T')[0],
                paymentMethod: 'CASH',
                note: '',
              });
              setErrors({});
              setActiveModal('SALARY');
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="school" size={18} color={colors.textInverse} />
            <Text style={styles.actionBtnText} numberOfLines={1}>
              {t('finance.paySalary')}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Filter Tabs */}
      <View style={styles.filterTabs}>
        {(['ALL', 'INCOME', 'EXPENSE'] as const).map((tab) => (
          <TouchableOpacity
            key={tab}
            style={[styles.filterTab, activeTab === tab && styles.filterTabActive]}
            onPress={() => setActiveTab(tab)}
          >
            <Text
              style={[styles.filterTabText, activeTab === tab && styles.filterTabTextActive]}
            >
              {tab === 'ALL'
                ? t('finance.allTransactions')
                : tab === 'INCOME'
                ? t('finance.income')
                : t('finance.expense')}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Ledger Entries List */}
      <FlatList
        data={ledgerItems}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
        }
        ListEmptyComponent={
          <EmptyState
            icon="wallet-outline"
            title={t('finance.noTransactions')}
            description={t('finance.noTransactionsDesc')}
            actionTitle={canEdit ? t('finance.addIncome') : undefined}
            onAction={canEdit ? () => setActiveModal('INCOME') : undefined}
          />
        }
        renderItem={({ item }) => {
          const isIncome = item.type === 'INCOME';
          const syncLabel = t(`sync.statusLabels.${item.syncStatus}` as const);
          return (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() =>
                router.push({
                  pathname: '/transaction-detail',
                  params: { id: item.id, type: item.type },
                })
              }
              onLongPress={() => handleReverseTransaction(item)}
            >
              <Card style={styles.ledgerCard} elevation="sm">
                <View style={styles.cardRow}>
                  <View
                    style={[
                      styles.txIconWrap,
                      { backgroundColor: isIncome ? colors.successLight : colors.errorLight },
                    ]}
                  >
                    <Ionicons
                      name={isIncome ? 'arrow-down' : 'arrow-up'}
                      size={20}
                      color={isIncome ? colors.success : colors.error}
                    />
                  </View>

                  <View style={styles.txInfo}>
                    <View style={styles.txTitleRow}>
                      <Text style={[styles.txCategory, { textAlign }]} numberOfLines={1}>
                        {translateCategory(item.type, item.category)}
                      </Text>
                      {item.isReversal ? (
                        <Badge label={t('finance.reversalBadge')} variant="neutral" size="sm" />
                      ) : null}
                    </View>
                    <Text style={[styles.txParty, { textAlign }]} numberOfLines={1}>
                      {isIncome
                        ? item.receivedFrom
                          ? `${t('finance.receivedFrom')}: ${item.receivedFrom}`
                          : t('finance.directDonation')
                        : `${t('finance.paidTo')}: ${item.paidTo || ''}`}
                    </Text>
                    <View style={styles.txMetaRow}>
                      <Text style={styles.txDate}>{item.date}</Text>
                      <Text style={styles.txDot}>•</Text>
                      <Text style={styles.txMethod}>{translateMethod(item.paymentMethod)}</Text>
                    </View>
                  </View>

                  <View style={styles.txAmountWrap}>
                    <Text
                      style={[
                        styles.txAmount,
                        { color: isIncome ? colors.success : colors.error },
                      ]}
                    >
                      {formatCurrency(item.amount, currency, isIncome ? '+' : '-')}
                    </Text>
                    <Badge
                      label={syncLabel}
                      variant={
                        item.syncStatus === 'SYNCED'
                          ? 'success'
                          : item.syncStatus === 'FAILED'
                          ? 'error'
                          : 'warning'
                      }
                      size="sm"
                    />
                  </View>
                </View>
              </Card>
            </TouchableOpacity>
          );
        }}
      />

      {/* MODAL 1: Add Income */}
      <FormModal
        visible={activeModal === 'INCOME'}
        title={t('finance.addIncome')}
        onClose={() => setActiveModal('NONE')}
      >
              <Input
                label={`${t('finance.amount')} (${currency})`}
                value={incomeForm.amount ? String(incomeForm.amount) : ''}
                onChangeText={(val) => setIncomeForm((p) => ({ ...p, amount: Number(val) || 0 }))}
                keyboardType="numeric"
                error={errors.amount}
                placeholder="0"
              />

              <Text style={[styles.inputLabel, { textAlign }, urduTextStyle]}>
                {t('finance.category')}
              </Text>
              <View style={styles.presetChips}>
                {INCOME_CATEGORIES.map((cat) => (
                  <TouchableOpacity
                    key={cat}
                    style={[
                      styles.presetChip,
                      incomeForm.category === cat && styles.presetChipActive,
                    ]}
                    onPress={() => setIncomeForm((p) => ({ ...p, category: cat }))}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        incomeForm.category === cat && styles.presetChipTextActive,
                      ]}
                    >
                      {translateCategory('INCOME', cat)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Input
                label={t('finance.receivedFrom')}
                value={incomeForm.receivedFrom}
                onChangeText={(val) => setIncomeForm((p) => ({ ...p, receivedFrom: val }))}
                placeholder={t('finance.receivedFromPlaceholder')}
              />

              <Input
                label={t('finance.date')}
                value={incomeForm.date}
                onChangeText={(val) => setIncomeForm((p) => ({ ...p, date: val }))}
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
                      incomeForm.paymentMethod === m && styles.presetChipActive,
                    ]}
                    onPress={() => setIncomeForm((p) => ({ ...p, paymentMethod: m }))}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        incomeForm.paymentMethod === m && styles.presetChipTextActive,
                      ]}
                    >
                      {t(`finance.methods.${m}` as const)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Input
                label={t('finance.note')}
                value={incomeForm.note}
                onChangeText={(val) => setIncomeForm((p) => ({ ...p, note: val }))}
                placeholder={t('finance.incomeNotePlaceholder')}
                multiline
                numberOfLines={2}
                style={styles.multilineInput}
              />

              <View style={styles.modalActions}>
                <Button
                  title={t('common.cancel')}
                  variant="outline"
                  onPress={() => setActiveModal('NONE')}
                  style={styles.modalCancelBtn}
                />
                <Button
                  title={t('common.save')}
                  onPress={handleSaveIncome}
                  loading={isSubmitting}
                  style={styles.modalSaveBtn}
                />
              </View>
      </FormModal>

      {/* MODAL 2: Add Expense */}
      <FormModal
        visible={activeModal === 'EXPENSE'}
        title={t('finance.addExpense')}
        onClose={() => setActiveModal('NONE')}
      >
              <Input
                label={`${t('finance.amount')} (${currency})`}
                value={expenseForm.amount ? String(expenseForm.amount) : ''}
                onChangeText={(val) => setExpenseForm((p) => ({ ...p, amount: Number(val) || 0 }))}
                keyboardType="numeric"
                error={errors.amount}
                placeholder="0"
              />

              {expenseForm.amount > 0 && overallBalance - expenseForm.amount < 0 && (
                <View style={styles.deficitNotice}>
                  <Ionicons name="alert-circle" size={18} color="#B91C1C" />
                  <Text style={[styles.deficitNoticeText, { textAlign }, urduTextStyle]}>
                    {overallBalance < 0
                      ? t('finance.alreadyDeficitWarning', {
                          current: formatCurrency(overallBalance, currency),
                          projected: formatCurrency(overallBalance - expenseForm.amount, currency),
                        })
                      : t('finance.deficitWarning', {
                          current: formatCurrency(overallBalance, currency),
                          projected: formatCurrency(overallBalance - expenseForm.amount, currency),
                        })}
                  </Text>
                </View>
              )}

              <Text style={[styles.inputLabel, { textAlign }, urduTextStyle]}>
                {t('finance.category')}
              </Text>
              <View style={styles.presetChips}>
                {EXPENSE_CATEGORIES.map((cat) => (
                  <TouchableOpacity
                    key={cat}
                    style={[
                      styles.presetChip,
                      expenseForm.category === cat && styles.presetChipActive,
                    ]}
                    onPress={() => setExpenseForm((p) => ({ ...p, category: cat }))}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        expenseForm.category === cat && styles.presetChipTextActive,
                      ]}
                    >
                      {translateCategory('EXPENSE', cat)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Input
                label={t('finance.paidTo')}
                value={expenseForm.paidTo}
                onChangeText={(val) => setExpenseForm((p) => ({ ...p, paidTo: val }))}
                error={errors.paidTo}
                placeholder={t('finance.paidToPlaceholder')}
              />

              <Input
                label={t('finance.date')}
                value={expenseForm.date}
                onChangeText={(val) => setExpenseForm((p) => ({ ...p, date: val }))}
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
                      expenseForm.paymentMethod === m && styles.presetChipActive,
                    ]}
                    onPress={() => setExpenseForm((p) => ({ ...p, paymentMethod: m }))}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        expenseForm.paymentMethod === m && styles.presetChipTextActive,
                      ]}
                    >
                      {t(`finance.methods.${m}` as const)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Input
                label={t('finance.note')}
                value={expenseForm.note}
                onChangeText={(val) => setExpenseForm((p) => ({ ...p, note: val }))}
                placeholder={t('finance.expenseNotePlaceholder')}
                multiline
                numberOfLines={2}
                style={styles.multilineInput}
              />

              <View style={styles.modalActions}>
                <Button
                  title={t('common.cancel')}
                  variant="outline"
                  onPress={() => setActiveModal('NONE')}
                  style={styles.modalCancelBtn}
                />
                <Button
                  title={t('common.save')}
                  variant="danger"
                  onPress={handleSaveExpense}
                  loading={isSubmitting}
                  style={styles.modalSaveBtn}
                />
              </View>
      </FormModal>

      {/* MODAL 3: Pay Teacher Salary */}
      <FormModal
        visible={activeModal === 'SALARY'}
        title={t('finance.paySalary')}
        onClose={() => setActiveModal('NONE')}
      >
              <Text style={[styles.inputLabel, { textAlign }, urduTextStyle]}>
                {t('finance.selectTeacher')}
              </Text>
              {activeTeachers.length === 0 ? (
                <Text style={[styles.noTeachersAlert, { textAlign }, urduTextStyle]}>
                  {t('finance.noActiveTeachers')}
                </Text>
              ) : (
                <View style={styles.presetChips}>
                  {activeTeachers.map((tch) => (
                    <TouchableOpacity
                      key={tch.id}
                      style={[
                        styles.presetChip,
                        salaryForm.teacherId === tch.id && styles.presetChipActive,
                      ]}
                      onPress={() =>
                        setSalaryForm((p) => ({
                          ...p,
                          teacherId: tch.id,
                          amount: tch.salary || 0,
                        }))
                      }
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          salaryForm.teacherId === tch.id && styles.presetChipTextActive,
                        ]}
                      >
                        {tch.name} ({formatCurrency(tch.salary || 0, currency)})
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              {errors.teacherId ? <Text style={styles.errorText}>{errors.teacherId}</Text> : null}

              <Input
                label={t('finance.salaryMonth')}
                value={salaryForm.salaryMonth}
                onChangeText={(val) => setSalaryForm((p) => ({ ...p, salaryMonth: val }))}
                placeholder="YYYY-MM"
                error={errors.salaryMonth}
                forceLTR
              />

              <Input
                label={`${t('finance.amount')} (${currency})`}
                value={salaryForm.amount ? String(salaryForm.amount) : ''}
                onChangeText={(val) => setSalaryForm((p) => ({ ...p, amount: Number(val) || 0 }))}
                keyboardType="numeric"
                error={errors.amount}
              />

              {salaryForm.amount > 0 && overallBalance - salaryForm.amount < 0 && (
                <View style={styles.deficitNotice}>
                  <Ionicons name="alert-circle" size={18} color="#B91C1C" />
                  <Text style={[styles.deficitNoticeText, { textAlign }, urduTextStyle]}>
                    {overallBalance < 0
                      ? t('finance.alreadyDeficitWarning', {
                          current: formatCurrency(overallBalance, currency),
                          projected: formatCurrency(overallBalance - salaryForm.amount, currency),
                        })
                      : t('finance.deficitWarning', {
                          current: formatCurrency(overallBalance, currency),
                          projected: formatCurrency(overallBalance - salaryForm.amount, currency),
                        })}
                  </Text>
                </View>
              )}

              <Input
                label={t('finance.date')}
                value={salaryForm.date}
                onChangeText={(val) => setSalaryForm((p) => ({ ...p, date: val }))}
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
                      salaryForm.paymentMethod === m && styles.presetChipActive,
                    ]}
                    onPress={() => setSalaryForm((p) => ({ ...p, paymentMethod: m }))}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        salaryForm.paymentMethod === m && styles.presetChipTextActive,
                      ]}
                    >
                      {t(`finance.methods.${m}` as const)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Input
                label={t('finance.note')}
                value={salaryForm.note}
                onChangeText={(val) => setSalaryForm((p) => ({ ...p, note: val }))}
                placeholder={t('finance.expenseNotePlaceholder')}
              />

              <View style={styles.modalActions}>
                <Button
                  title={t('common.cancel')}
                  variant="outline"
                  onPress={() => setActiveModal('NONE')}
                  style={styles.modalCancelBtn}
                />
                <Button
                  title={t('common.save')}
                  onPress={handleSaveSalary}
                  loading={isSubmitting}
                  style={styles.modalSaveBtn}
                />
              </View>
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
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  screenTitle: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.primary,
  },
  reportsIconBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  reportsIconBtnText: {
    fontSize: typography.sizes.xs,
    color: colors.primaryDark,
    fontWeight: typography.weights.semibold,
  },
  periodBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
    gap: spacing.sm,
  },
  periodSegmented: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.full,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  periodBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  periodBtnActive: {
    backgroundColor: colors.primary,
  },
  periodBtnText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  periodBtnTextActive: {
    color: colors.textInverse,
  },
  monthNavigator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  navArrowBtn: {
    padding: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  monthLabelText: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.semibold,
    color: colors.text,
  },
  summaryContainer: {
    paddingHorizontal: spacing.lg,
    marginVertical: spacing.sm,
  },
  balanceCard: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  balanceCardDeficit: {
    backgroundColor: '#991B1B',
    borderColor: '#7F1D1D',
  },
  balanceHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  balanceLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  balanceLabel: {
    fontSize: typography.sizes.sm,
    color: colors.primaryLight,
  },
  balanceLabelDeficit: {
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
  },
  deficitNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.md,
  },
  deficitNoticeText: {
    flex: 1,
    fontSize: typography.sizes.xs + 1,
    fontWeight: typography.weights.semibold,
    color: '#991B1B',
  },
  balanceValue: {
    fontSize: 28,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    marginTop: 2,
  },
  shieldWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.18)',
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  breakdownCol: {
    flex: 1,
  },
  breakdownLabel: {
    fontSize: typography.sizes.xs,
    color: colors.primaryLight,
  },
  breakdownVal: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    marginTop: 2,
  },
  actionButtons: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
  },
  actionBtnText: {
    color: colors.textInverse,
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
  },
  filterTabs: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  filterTab: {
    flex: 1,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  filterTabActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterTabText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  filterTabTextActive: {
    color: colors.textInverse,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  ledgerCard: {
    marginBottom: spacing.sm,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  txIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginEnd: spacing.md,
  },
  txInfo: {
    flex: 1,
  },
  txTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  txCategory: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.semibold,
    color: colors.text,
  },
  txParty: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  txMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  txDate: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
    writingDirection: 'ltr',
  },
  txDot: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
  },
  txMethod: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
  },
  txAmountWrap: {
    alignItems: 'flex-end',
    gap: 4,
    marginStart: spacing.sm,
  },
  txAmount: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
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
  noTeachersAlert: {
    fontSize: typography.sizes.sm,
    color: colors.warning,
    backgroundColor: colors.warningLight,
    padding: spacing.md,
    borderRadius: radius.md,
    marginBottom: spacing.md,
  },
  errorText: {
    fontSize: typography.sizes.xs,
    color: colors.error,
    marginBottom: spacing.sm,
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
