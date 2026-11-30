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
import { useAuth } from '../src/features/auth/auth.context';
import { formatCurrency, useRTL } from '../src/i18n';
import {
  exportMonthlyFinancePdf,
  exportOverallStudentsPdf,
  exportStudentAttendanceFeesPdf,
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

  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth() + 1;

  const [madrasa, setMadrasa] = useState<MadrasaModel | null>(null);
  const [incomes, setIncomes] = useState<IncomeModel[]>([]);
  const [expenses, setExpenses] = useState<ExpenseModel[]>([]);
  const [openingBalance, setOpeningBalance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [exportingType, setExportingType] = useState<string | null>(null);

  const activeMadrasaId = madrasaId || 'default_madrasa';
  const currency = madrasa?.currency || 'Rs';

  const loadReportData = useCallback(async () => {
    try {
      const [m, inc, exp, totals] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        transactionRepository.getRecentIncomes(activeMadrasaId, 500),
        transactionRepository.getRecentExpenses(activeMadrasaId, 500),
        transactionRepository.calculateMonthTotals(activeMadrasaId, year, month),
      ]);
      setMadrasa(m);
      setIncomes(inc);
      setExpenses(exp);
      setOpeningBalance(totals.openingBalance);
    } catch (e) {
      console.error('Failed to load reports data:', e);
    }
  }, [activeMadrasaId, year, month]);

  useEffect(() => {
    loadReportData();
  }, [loadReportData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadReportData();
    setRefreshing(false);
  };

  const handlePrevMonth = () => {
    setSelectedDate((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setSelectedDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const monthLabel = useMemo(() => {
    const locale = i18n.language === 'ur' ? 'ur-PK' : 'en-US';
    return selectedDate.toLocaleString(locale, { month: 'long', year: 'numeric' });
  }, [selectedDate, i18n.language]);

  const monthPattern = `${year}-${String(month).padStart(2, '0')}`;

  const currentMonthIncomes = useMemo(
    () => incomes.filter((i) => i.date.startsWith(monthPattern)),
    [incomes, monthPattern]
  );

  const currentMonthExpenses = useMemo(
    () => expenses.filter((e) => e.date.startsWith(monthPattern)),
    [expenses, monthPattern]
  );

  const totalIncome = useMemo(
    () => currentMonthIncomes.reduce((sum, i) => sum + (i.amount || 0), 0),
    [currentMonthIncomes]
  );

  const totalExpense = useMemo(
    () => currentMonthExpenses.reduce((sum, e) => sum + (e.amount || 0), 0),
    [currentMonthExpenses]
  );

  const netCashflow = totalIncome - totalExpense;
  const isSurplus = netCashflow >= 0;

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
    currentMonthIncomes.forEach((i) => {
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
  }, [currentMonthIncomes, totalIncome]);

  const expenseCategories = useMemo<CategoryBreakdown[]>(() => {
    const map = new Map<string, number>();
    currentMonthExpenses.forEach((e) => {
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
  }, [currentMonthExpenses, totalExpense]);

  const handleExportMonthlyFinance = async () => {
    setExportingType('FINANCE');
    try {
      await exportMonthlyFinancePdf({
        madrasa,
        monthLabel,
        openingBalance,
        totalIncome,
        totalExpense,
        incomes: currentMonthIncomes,
        expenses: currentMonthExpenses,
      });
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
      const [students, attendanceMap, feesMap] = await Promise.all([
        studentRepository.getStudentsByMadrasa(activeMadrasaId, 'ACTIVE'),
        attendanceRepository.getMonthlySummary(activeMadrasaId, year, month),
        transactionRepository.getStudentFeesByMonth(activeMadrasaId, year, month),
      ]);
      await exportStudentAttendanceFeesPdf({
        madrasa,
        monthLabel,
        students,
        attendanceMap,
        feesMap,
      });
    } catch (err) {
      console.error('Attendance & Fees PDF export failed:', err);
      Alert.alert(t('common.error'), t('reports.pdfError'));
    } finally {
      setExportingType(null);
    }
  };

  const hasData = currentMonthIncomes.length > 0 || currentMonthExpenses.length > 0;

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

      {/* Month Navigator */}
      <View style={styles.monthNavigator}>
        <TouchableOpacity onPress={handlePrevMonth} style={styles.navArrowBtn}>
          <Ionicons name={prevChevron} size={20} color={colors.primary} />
        </TouchableOpacity>
        <Text style={styles.monthLabelText}>{monthLabel}</Text>
        <TouchableOpacity onPress={handleNextMonth} style={styles.navArrowBtn}>
          <Ionicons name={nextChevron} size={20} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {/* Minimal Visual PDF Download Strip */}
      <Text style={[styles.sectionHeading, { textAlign }, urduTextStyle]}>
        {t('reports.downloadPdfTitle')}
      </Text>
      <View style={styles.pdfStrip}>
        <TouchableOpacity
          style={[styles.pdfTile, shadows.sm]}
          onPress={handleExportMonthlyFinance}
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
            {t('reports.pdfMonthlyFinance')}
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
          {t('reports.monthlySummary')}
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
      </Card>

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
  monthNavigator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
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
