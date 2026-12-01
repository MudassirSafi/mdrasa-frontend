import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, spacing, typography, radius, shadows } from '../src/theme';
import { Card, Badge, EmptyState } from '../src/components';
import {
  attendanceRepository,
  madrasaRepository,
  studentRepository,
  transactionRepository,
} from '../src/repositories';
import type { MonthlyBreakdownRow } from '../src/repositories/transaction.repository';
import { useAuth } from '../src/features/auth/auth.context';
import { formatCurrency, useRTL } from '../src/i18n';
import {
  exportMonthlyFinancePdf,
  exportYearlyFinancePdf,
  exportOverallStudentsPdf,
  exportStudentAttendanceFeesPdf,
  exportAttendanceSummaryPdf,
} from '../src/services/pdfReports';
import type { IncomeModel, ExpenseModel, MadrasaModel } from '../src/database/schema';

interface CategoryBreakdown {
  category: string;
  amount: number;
  percentage: number;
}

export default function ReportsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { backIcon, prevChevron, nextChevron, textAlign, urduTextStyle } = useRTL();
  const { madrasaId } = useAuth();

  const [periodMode, setPeriodMode] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth() + 1;

  const [madrasa, setMadrasa] = useState<MadrasaModel | null>(null);
  const [incomes, setIncomes] = useState<IncomeModel[]>([]);
  const [expenses, setExpenses] = useState<ExpenseModel[]>([]);
  const [openingBalance, setOpeningBalance] = useState(0);
  const [yearlyMonths, setYearlyMonths] = useState<MonthlyBreakdownRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [exportingType, setExportingType] = useState<string | null>(null);

  const activeMadrasaId = madrasaId || 'default_madrasa';
  const currency = madrasa?.currency || 'Rs';

  const loadReportData = useCallback(async () => {
    try {
      const prefix =
        periodMode === 'YEARLY'
          ? `${year}-`
          : `${year}-${String(month).padStart(2, '0')}`;

      const [m, inc, exp, totals, breakdown] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        transactionRepository.getIncomesByPeriod(activeMadrasaId, prefix),
        transactionRepository.getExpensesByPeriod(activeMadrasaId, prefix),
        periodMode === 'YEARLY'
          ? transactionRepository.calculateYearTotals(activeMadrasaId, year)
          : transactionRepository.calculateMonthTotals(activeMadrasaId, year, month),
        periodMode === 'YEARLY'
          ? transactionRepository.getYearlyMonthlyBreakdown(activeMadrasaId, year)
          : Promise.resolve([]),
      ]);
      setMadrasa(m);
      setIncomes(inc);
      setExpenses(exp);
      setOpeningBalance(totals.openingBalance);
      setYearlyMonths(breakdown);
    } catch (e) {
      console.error('Failed to load reports data:', e);
    }
  }, [activeMadrasaId, year, month, periodMode]);

  useEffect(() => {
    loadReportData();
  }, [loadReportData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadReportData();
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

  const locale = i18n.language === 'ur' ? 'ur-PK' : 'en-US';

  const periodLabel = useMemo(() => {
    if (periodMode === 'YEARLY') return String(year);
    return selectedDate.toLocaleString(locale, { month: 'long', year: 'numeric' });
  }, [selectedDate, locale, periodMode, year]);

  const totalIncome = useMemo(
    () => incomes.reduce((sum, i) => sum + (i.amount || 0), 0),
    [incomes]
  );

  const totalExpense = useMemo(
    () => expenses.reduce((sum, e) => sum + (e.amount || 0), 0),
    [expenses]
  );

  const netCashflow = totalIncome - totalExpense;
  const isSurplus = netCashflow >= 0;

  const maxYearlyBar = useMemo(() => {
    let max = 1;
    for (const r of yearlyMonths) {
      if (r.income > max) max = r.income;
      if (r.expense > max) max = r.expense;
    }
    return max;
  }, [yearlyMonths]);

  const translateCategory = (type: 'INCOME' | 'EXPENSE', category: string) => {
    const key =
      type === 'INCOME'
        ? `finance.incomeCategories.${category}`
        : `finance.expenseCategories.${category}`;
    const res = t(key);
    return res === key ? category : res;
  };

  const incomeCategories = useMemo<CategoryBreakdown[]>(() => {
    const map = new Map<string, number>();
    incomes.forEach((i) => {
      map.set(i.category, (map.get(i.category) || 0) + i.amount);
    });
    const list: CategoryBreakdown[] = [];
    map.forEach((amount, category) => {
      list.push({
        category,
        amount,
        percentage: totalIncome > 0 ? Math.round((amount / totalIncome) * 100) : 0,
      });
    });
    return list.sort((a, b) => b.amount - a.amount);
  }, [incomes, totalIncome]);

  const expenseCategories = useMemo<CategoryBreakdown[]>(() => {
    const map = new Map<string, number>();
    expenses.forEach((e) => {
      map.set(e.category, (map.get(e.category) || 0) + e.amount);
    });
    const list: CategoryBreakdown[] = [];
    map.forEach((amount, category) => {
      list.push({
        category,
        amount,
        percentage: totalExpense > 0 ? Math.round((amount / totalExpense) * 100) : 0,
      });
    });
    return list.sort((a, b) => b.amount - a.amount);
  }, [expenses, totalExpense]);

  const handleExportFinancePdf = async () => {
    setExportingType('FINANCE');
    try {
      if (periodMode === 'YEARLY') {
        await exportYearlyFinancePdf({
          madrasa,
          year,
          openingBalance,
          totalIncome,
          totalExpense,
          monthlyRows: yearlyMonths,
        });
      } else {
        await exportMonthlyFinancePdf({
          madrasa,
          monthLabel: periodLabel,
          openingBalance,
          totalIncome,
          totalExpense,
          incomes,
          expenses,
        });
      }
    } catch (err) {
      console.error('Finance PDF export failed:', err);
      Alert.alert(t('common.error'), t('reports.pdfError'));
    } finally {
      setExportingType(null);
    }
  };

  const handleExportStudentsAll = async () => {
    setExportingType('STUDENTS');
    try {
      const students = await studentRepository.getStudentsByMadrasa(activeMadrasaId);
      await exportOverallStudentsPdf({ madrasa, students });
    } catch (err) {
      console.error('Students PDF export failed:', err);
      Alert.alert(t('common.error'), t('reports.pdfError'));
    } finally {
      setExportingType(null);
    }
  };

  const handleExportAttendanceFees = async () => {
    setExportingType('ATTENDANCE');
    try {
      const students = await studentRepository.getStudentsByMadrasa(activeMadrasaId, 'ACTIVE');
      if (periodMode === 'YEARLY') {
        const summaryMap = await attendanceRepository.getYearlySummary(activeMadrasaId, year, 'ALL');
        await exportAttendanceSummaryPdf({
          madrasa,
          periodLabel: String(year),
          sessionLabel: t('attendance.sessions.ALL'),
          students,
          summaryMap,
        });
      } else {
        const [attendanceMap, feesMap] = await Promise.all([
          attendanceRepository.getMonthlySummary(activeMadrasaId, year, month, 'ALL'),
          transactionRepository.getStudentFeesByMonth(activeMadrasaId, year, month),
        ]);
        await exportStudentAttendanceFeesPdf({
          madrasa,
          monthLabel: periodLabel,
          students,
          attendanceMap,
          feesMap,
        });
      }
    } catch (err) {
      console.error('Attendance & Fees PDF export failed:', err);
      Alert.alert(t('common.error'), t('reports.pdfError'));
    } finally {
      setExportingType(null);
    }
  };

  const hasData = incomes.length > 0 || expenses.length > 0;

  return (
    <ScrollView
      style={[styles.container, { paddingTop: insets.top }]}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: Math.max(insets.bottom + 32, 40) },
      ]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
      }
    >
      {/* Top Header */}
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name={backIcon} size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { textAlign }, urduTextStyle]}>
          {t('reports.title')}
        </Text>
      </View>

      {/* Period Toggle [ Monthly ] [ Yearly ] + Navigator */}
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

      {/* Minimal Visual PDF Download Strip */}
      <Text style={[styles.sectionHeading, { textAlign }, urduTextStyle]}>
        {t('reports.downloadPdfTitle')}
      </Text>
      <View style={styles.pdfStrip}>
        <TouchableOpacity
          style={[styles.pdfTile, shadows.sm]}
          onPress={handleExportFinancePdf}
          disabled={exportingType !== null}
          activeOpacity={0.78}
        >
          <View style={[styles.pdfIconCircle, { backgroundColor: colors.primaryLight }]}>
            {exportingType === 'FINANCE' ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Ionicons name="wallet-outline" size={22} color={colors.primary} />
            )}
          </View>
          <Text style={[styles.pdfTileLabel, urduTextStyle]} numberOfLines={2}>
            {periodMode === 'YEARLY'
              ? t('reports.pdfYearlyFinance')
              : t('reports.pdfMonthlyFinance')}
          </Text>
          <View style={styles.pdfBadge}>
            <Text style={styles.pdfBadgeText}>PDF</Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.pdfTile, shadows.sm]}
          onPress={handleExportStudentsAll}
          disabled={exportingType !== null}
          activeOpacity={0.78}
        >
          <View style={[styles.pdfIconCircle, { backgroundColor: colors.secondaryLight }]}>
            {exportingType === 'STUDENTS' ? (
              <ActivityIndicator size="small" color={colors.secondary} />
            ) : (
              <Ionicons name="people-outline" size={22} color={colors.secondary} />
            )}
          </View>
          <Text style={[styles.pdfTileLabel, urduTextStyle]} numberOfLines={2}>
            {t('reports.pdfStudentsAll')}
          </Text>
          <View style={styles.pdfBadge}>
            <Text style={styles.pdfBadgeText}>PDF</Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.pdfTile, shadows.sm]}
          onPress={handleExportAttendanceFees}
          disabled={exportingType !== null}
          activeOpacity={0.78}
        >
          <View style={[styles.pdfIconCircle, { backgroundColor: colors.warningLight }]}>
            {exportingType === 'ATTENDANCE' ? (
              <ActivityIndicator size="small" color={colors.warning} />
            ) : (
              <Ionicons name="checkbox-outline" size={22} color={colors.warning} />
            )}
          </View>
          <Text style={[styles.pdfTileLabel, urduTextStyle]} numberOfLines={2}>
            {t('reports.pdfAttendanceFees')}
          </Text>
          <View style={styles.pdfBadge}>
            <Text style={styles.pdfBadgeText}>PDF</Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Executive Summary Card */}
      <Card style={styles.executiveCard} elevation="md">
        <Text style={[styles.cardHeaderTitle, { textAlign }, urduTextStyle]}>
          {periodMode === 'YEARLY' ? t('reports.yearlySummary') : t('reports.monthlySummary')} (
          {periodLabel})
        </Text>

        <View style={styles.summaryGrid}>
          <View style={styles.summaryBox}>
            <Text style={[styles.summaryBoxLabel, { textAlign }, urduTextStyle]}>
              {t('reports.totalIncome')}
            </Text>
            <Text style={[styles.summaryBoxVal, { color: colors.success, textAlign }]}>
              {formatCurrency(totalIncome, currency, '+')}
            </Text>
          </View>
          <View style={styles.summaryBox}>
            <Text style={[styles.summaryBoxLabel, { textAlign }, urduTextStyle]}>
              {t('reports.totalExpenses')}
            </Text>
            <Text style={[styles.summaryBoxVal, { color: colors.error, textAlign }]}>
              {formatCurrency(totalExpense, currency, '-')}
            </Text>
          </View>
        </View>

        <View style={styles.netCashflowRow}>
          <View>
            <Text style={[styles.netLabel, { textAlign }, urduTextStyle]}>
              {t('reports.netCashflow')}
            </Text>
            <Text
              style={[
                styles.netValue,
                { color: isSurplus ? colors.success : colors.error, textAlign },
              ]}
            >
              {formatCurrency(netCashflow, currency, isSurplus ? '+' : '-')}
            </Text>
          </View>
          <Badge
            label={isSurplus ? t('reports.surplus') : t('reports.deficit')}
            variant={isSurplus ? 'success' : 'error'}
            size="md"
          />
        </View>

        <View
          style={[
            styles.netCashflowRow,
            {
              marginTop: spacing.sm,
              paddingTop: spacing.sm,
              borderTopWidth: 1,
              borderTopColor: colors.border,
            },
          ]}
        >
          <View>
            <Text style={[styles.netLabel, { textAlign }, urduTextStyle]}>
              {openingBalance + netCashflow < 0
                ? t('finance.balanceInQarza')
                : t('finance.closingBalance')}
            </Text>
            <Text
              style={[
                styles.netValue,
                {
                  color: openingBalance + netCashflow < 0 ? colors.error : colors.primary,
                  textAlign,
                },
              ]}
            >
              {formatCurrency(openingBalance + netCashflow, currency)}
            </Text>
          </View>
          {openingBalance + netCashflow < 0 && (
            <Badge label={t('finance.qarzaBadge')} variant="error" size="md" />
          )}
        </View>
      </Card>

      {/* 12-Month Breakdown (Yearly Mode Only — tap any month to drill down) */}
      {periodMode === 'YEARLY' && yearlyMonths.length > 0 && (
        <>
          <Text style={[styles.sectionHeading, { textAlign }, urduTextStyle]}>
            {t('reports.monthlyBreakdown')} ({year})
          </Text>
          <Card style={styles.breakdownCard} elevation="sm">
            {yearlyMonths.map((row) => {
              const shortMonth = new Date(year, row.month - 1, 1).toLocaleString(locale, {
                month: 'short',
              });
              const incW = Math.round((row.income / maxYearlyBar) * 100);
              const expW = Math.round((row.expense / maxYearlyBar) * 100);
              return (
                <TouchableOpacity
                  key={row.month}
                  style={styles.yearMonthRow}
                  activeOpacity={0.75}
                  onPress={() => {
                    setSelectedDate(new Date(year, row.month - 1, 1));
                    setPeriodMode('MONTHLY');
                  }}
                >
                  <Text style={styles.yearMonthLabel}>{shortMonth}</Text>
                  <View style={styles.yearBarsCol}>
                    <View style={styles.miniBarTrack}>
                      <View
                        style={[
                          styles.miniBarFill,
                          { width: `${Math.max(incW, row.income > 0 ? 4 : 0)}%`, backgroundColor: colors.success },
                        ]}
                      />
                    </View>
                    <View style={styles.miniBarTrack}>
                      <View
                        style={[
                          styles.miniBarFill,
                          { width: `${Math.max(expW, row.expense > 0 ? 4 : 0)}%`, backgroundColor: colors.error },
                        ]}
                      />
                    </View>
                  </View>
                  <Text
                    style={[
                      styles.yearMonthNet,
                      { color: row.net >= 0 ? colors.success : colors.error },
                    ]}
                  >
                    {formatCurrency(row.net, currency, row.net >= 0 ? '+' : '-')}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </Card>
        </>
      )}

      {!hasData ? (
        <EmptyState
          icon="bar-chart-outline"
          title={t('reports.noReportData')}
          description={t('reports.noReportDataDesc')}
        />
      ) : (
        <>
          {/* Income By Category */}
          <Text style={[styles.sectionHeading, { textAlign }, urduTextStyle]}>
            {t('reports.incomeByCategory')}
          </Text>
          <Card style={styles.breakdownCard} elevation="sm">
            {incomeCategories.length === 0 ? (
              <Text style={styles.emptyNotice}>{t('reports.noIncomeMonth')}</Text>
            ) : (
              incomeCategories.map((item) => (
                <View key={item.category} style={styles.breakdownItem}>
                  <View style={styles.itemHeader}>
                    <Text style={[styles.itemCategory, urduTextStyle]}>
                      {translateCategory('INCOME', item.category)}
                    </Text>
                    <Text style={[styles.itemAmount, { color: colors.success }]}>
                      {formatCurrency(item.amount, currency)} ({item.percentage}%)
                    </Text>
                  </View>
                  <View style={styles.progressBarTrack}>
                    <View
                      style={[
                        styles.progressBarFill,
                        {
                          width: `${Math.max(item.percentage, 4)}%`,
                          backgroundColor: colors.success,
                        },
                      ]}
                    />
                  </View>
                </View>
              ))
            )}
          </Card>

          {/* Expense By Category */}
          <Text style={[styles.sectionHeading, { textAlign }, urduTextStyle]}>
            {t('reports.expenseByCategory')}
          </Text>
          <Card style={styles.breakdownCard} elevation="sm">
            {expenseCategories.length === 0 ? (
              <Text style={styles.emptyNotice}>{t('reports.noExpenseMonth')}</Text>
            ) : (
              expenseCategories.map((item) => (
                <View key={item.category} style={styles.breakdownItem}>
                  <View style={styles.itemHeader}>
                    <Text style={[styles.itemCategory, urduTextStyle]}>
                      {translateCategory('EXPENSE', item.category)}
                    </Text>
                    <Text style={[styles.itemAmount, { color: colors.error }]}>
                      {formatCurrency(item.amount, currency)} ({item.percentage}%)
                    </Text>
                  </View>
                  <View style={styles.progressBarTrack}>
                    <View
                      style={[
                        styles.progressBarFill,
                        {
                          width: `${Math.max(item.percentage, 4)}%`,
                          backgroundColor: colors.error,
                        },
                      ]}
                    />
                  </View>
                </View>
              ))
            )}
          </Card>
        </>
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
    paddingBottom: spacing.xxxl,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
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
    padding: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  monthLabelText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.text,
  },
  pdfStrip: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  pdfTile: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  pdfIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfTileLabel: {
    fontSize: 11,
    fontWeight: typography.weights.semibold,
    color: colors.text,
    textAlign: 'center',
  },
  pdfBadge: {
    backgroundColor: colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  pdfBadgeText: {
    fontSize: 9,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    letterSpacing: 0.5,
  },
  executiveCard: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  cardHeaderTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  summaryGrid: {
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  summaryBox: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  summaryBoxLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
  },
  summaryBoxVal: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    marginTop: 4,
  },
  netCashflowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
  },
  netLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
  },
  netValue: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    marginTop: 2,
  },
  sectionHeading: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    marginTop: spacing.md,
  },
  breakdownCard: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
  },
  yearMonthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  yearMonthLabel: {
    width: 42,
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
  },
  yearBarsCol: {
    flex: 1,
    gap: 4,
  },
  miniBarTrack: {
    height: 6,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  miniBarFill: {
    height: '100%',
    borderRadius: radius.full,
  },
  yearMonthNet: {
    minWidth: 78,
    textAlign: 'right',
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
  },
  breakdownItem: {
    marginBottom: spacing.md,
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  itemCategory: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.medium,
    color: colors.text,
  },
  itemAmount: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
  },
  progressBarTrack: {
    height: 8,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: radius.full,
  },
  emptyNotice: {
    fontSize: typography.sizes.sm,
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: spacing.md,
  },
});
