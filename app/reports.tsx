import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, spacing, typography, radius } from '../src/theme';
import { Card, Badge, EmptyState } from '../src/components';
import { madrasaRepository, transactionRepository } from '../src/repositories';
import { useAuth } from '../src/features/auth/auth.context';
import { formatCurrency, useRTL } from '../src/i18n';
import type { IncomeModel, ExpenseModel } from '../src/database/schema';

interface CategoryBreakdown {
  category: string;
  amount: number;
  percentage: number;
}

export default function ReportsScreen() {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const { backIcon, prevChevron, nextChevron, textAlign, urduTextStyle } = useRTL();
  const { madrasaId } = useAuth();

  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth() + 1;

  const [currency, setCurrency] = useState('Rs');
  const [incomes, setIncomes] = useState<IncomeModel[]>([]);
  const [expenses, setExpenses] = useState<ExpenseModel[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const activeMadrasaId = madrasaId || 'default_madrasa';

  const loadReportData = useCallback(async () => {
    try {
      const [madrasa, inc, exp] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        transactionRepository.getRecentIncomes(activeMadrasaId, 500),
        transactionRepository.getRecentExpenses(activeMadrasaId, 500),
      ]);
      if (madrasa?.currency) setCurrency(madrasa.currency);
      setIncomes(inc);
      setExpenses(exp);
    } catch (e) {
      console.error('Failed to load reports data:', e);
    }
  }, [activeMadrasaId]);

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

  const hasData = currentMonthIncomes.length > 0 || currentMonthExpenses.length > 0;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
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
