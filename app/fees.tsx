import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  Alert,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, spacing, typography, radius, shadows } from '../src/theme';
import { Button, Input, SearchBar, EmptyState, FormModal, SelectDropdown } from '../src/components';
import { feesRepository, madrasaRepository, studentRepository } from '../src/repositories';
import { useAuth } from '../src/features/auth/auth.context';
import { useSyncContext } from '../src/sync/sync.context';
import { formatCurrency, useRTL } from '../src/i18n';
import { PAYMENT_METHODS } from '../src/features/finance/transaction.schema';
import type { MadrasaModel, StudentFeeModel, StudentModel } from '../src/database/schema';

const PROGRAM_PRESETS = ['Hifz', 'Nazra', 'Tajweed', 'Dars-e-Nizami', 'Primary'] as const;
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export default function StudentFeesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { backIcon, prevChevron, nextChevron, textAlign, urduTextStyle } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [viewMode, setViewMode] = useState<'MONTH' | 'MATRIX'>('MONTH');
  const [programFilter, setProgramFilter] = useState<string>('ALL');
  const [isProgramOpen, setIsProgramOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const [madrasa, setMadrasa] = useState<MadrasaModel | null>(null);
  const [students, setStudents] = useState<StudentModel[]>([]);
  const [yearFees, setYearFees] = useState<StudentFeeModel[]>([]);

  // Fee Entry / Edit Modal
  const [modalTarget, setModalTarget] = useState<{
    student: StudentModel;
    month: number;
    existing: StudentFeeModel | null;
  } | null>(null);
  const [amount, setAmount] = useState('');
  const [paidDate, setPaidDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [paymentMethod, setPaymentMethod] = useState<(typeof PAYMENT_METHODS)[number]>('CASH');
  const [editReason, setEditReason] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const currency = madrasa?.currency || 'Rs';

  const loadData = useCallback(async () => {
    try {
      const [m, activeStudents, fees] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        studentRepository.getStudentsByMadrasa(activeMadrasaId, 'ACTIVE'),
        feesRepository.getFeesForYear(activeMadrasaId, year),
      ]);
      setMadrasa(m);
      setStudents(activeStudents);
      setYearFees(fees);
    } catch (e) {
      console.error('Failed to load fees data:', e);
    }
  }, [activeMadrasaId, year]);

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

  // Fast O(1) lookup map: `${studentId}_${month}` -> StudentFeeModel
  const feeLookup = useMemo(() => {
    const map: Record<string, StudentFeeModel> = {};
    for (const f of yearFees) {
      map[`${f.studentId}_${f.month}`] = f;
    }
    return map;
  }, [yearFees]);

  const filteredStudents = useMemo(() => {
    let list = students;
    if (programFilter !== 'ALL') {
      list = list.filter((s) => s.program === programFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (s) =>
          s.fullName.toLowerCase().includes(q) ||
          (s.guardianName && s.guardianName.toLowerCase().includes(q)) ||
          (s.phone && s.phone.includes(q))
      );
    }
    return list;
  }, [students, programFilter, searchQuery]);

  const stats = useMemo(() => {
    let collected = 0;
    let paidCount = 0;
    let unpaidCount = 0;
    if (viewMode === 'MONTH') {
      for (const s of filteredStudents) {
        const rec = feeLookup[`${s.id}_${selectedMonth}`];
        if (rec) {
          collected += rec.amount;
          paidCount += 1;
        } else {
          unpaidCount += 1;
        }
      }
    } else {
      for (const s of filteredStudents) {
        let studentPaidAny = false;
        for (const m of MONTHS) {
          const rec = feeLookup[`${s.id}_${m}`];
          if (rec) {
            collected += rec.amount;
            studentPaidAny = true;
          }
        }
        if (studentPaidAny) paidCount += 1;
        else unpaidCount += 1;
      }
    }
    return { collected, paidCount, unpaidCount };
  }, [filteredStudents, feeLookup, viewMode, selectedMonth]);

  const translateProgram = (prog: string) => {
    if (prog === 'ALL') return t('students.allPrograms');
    const key = `students.programs.${prog}`;
    const res = t(key);
    return res === key ? prog : res;
  };

  const openFeeModal = (student: StudentModel, month: number) => {
    const existing = feeLookup[`${student.id}_${month}`] || null;
    if (!canEdit && !existing) return;
    setModalTarget({ student, month, existing });
    setAmount(existing ? String(existing.amount) : '');
    setPaidDate(existing?.paidDate || new Date().toISOString().split('T')[0]);
    setPaymentMethod((existing?.paymentMethod as (typeof PAYMENT_METHODS)[number]) || 'CASH');
    setEditReason(existing?.editReason || '');
    setNote(existing?.note || '');
  };

  const handleSaveFee = async () => {
    if (!modalTarget || !canEdit) return;
    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      Alert.alert(t('common.error'), t('validation.amountPositive'));
      return;
    }

    setSaving(true);
    try {
      const actorId = user?.uid || 'admin';
      if (modalTarget.existing) {
        await feesRepository.editMonthlyFee({
          feeId: modalTarget.existing.id,
          amount: numAmt,
          paidDate: paidDate.trim() || new Date().toISOString().split('T')[0],
          paymentMethod,
          editReason,
          note,
          actorId,
        });
      } else {
        await feesRepository.recordMonthlyFee({
          madrasaId: activeMadrasaId,
          studentId: modalTarget.student.id,
          studentName: modalTarget.student.fullName,
          year,
          month: modalTarget.month,
          amount: numAmt,
          paidDate: paidDate.trim() || new Date().toISOString().split('T')[0],
          paymentMethod,
          note,
          actorId,
        });
      }
      setModalTarget(null);
      await loadData();
      await refreshStats();
    } catch (err) {
      if (err instanceof Error && err.message === 'DUPLICATE_MONTH_FEE') {
        Alert.alert(t('common.error'), t('fees.duplicateError'));
      } else {
        console.error('Save fee error:', err);
        Alert.alert(t('common.error'), t('common.genericError'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteFee = () => {
    if (!modalTarget?.existing || !canEdit) return;
    const feeId = modalTarget.existing.id;
    Alert.alert(t('fees.deleteConfirmTitle'), t('fees.deleteConfirmDesc'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await feesRepository.deleteMonthlyFee(feeId, user?.uid || 'admin');
          setModalTarget(null);
          await loadData();
          await refreshStats();
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      {/* Emerald Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 8, 16) }]}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name={backIcon} size={22} color={colors.textInverse} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, urduTextStyle]}>{t('fees.title')}</Text>
          <View style={styles.yearNav}>
            <TouchableOpacity onPress={() => setYear((y) => y - 1)} style={styles.yearArrow}>
              <Ionicons name={prevChevron} size={16} color={colors.textInverse} />
            </TouchableOpacity>
            <Text style={styles.yearText}>{year}</Text>
            <TouchableOpacity onPress={() => setYear((y) => y + 1)} style={styles.yearArrow}>
              <Ionicons name={nextChevron} size={16} color={colors.textInverse} />
            </TouchableOpacity>
          </View>
        </View>

        {/* View Mode Toggle: Month View | 12-Month Table */}
        <View style={styles.modeBar}>
          {(['MONTH', 'MATRIX'] as const).map((m) => {
            const active = viewMode === m;
            return (
              <TouchableOpacity
                key={m}
                style={[styles.modeBtn, active && styles.modeBtnActive]}
                onPress={() => setViewMode(m)}
              >
                <Text style={[styles.modeBtnText, active && styles.modeBtnTextActive, urduTextStyle]}>
                  {m === 'MONTH' ? t('fees.monthView') : t('fees.matrixView')}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Summary Strip */}
        <View style={styles.summaryStrip}>
          <View style={styles.summaryCol}>
            <Text style={styles.summaryLabel}>{t('fees.totalCollected')}</Text>
            <Text style={[styles.summaryVal, { color: '#86EFAC' }]}>
              {formatCurrency(stats.collected, currency)}
            </Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryCol}>
            <Text style={styles.summaryLabel}>{t('fees.paidCount')}</Text>
            <Text style={styles.summaryVal}>{stats.paidCount}</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryCol}>
            <Text style={styles.summaryLabel}>{t('fees.unpaidCount')}</Text>
            <Text style={[styles.summaryVal, { color: '#FCA5A5' }]}>{stats.unpaidCount}</Text>
          </View>
        </View>
      </View>

      {/* Month Strip (in Month View) */}
      {viewMode === 'MONTH' && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.monthStrip}
        >
          {MONTHS.map((m) => {
            const active = selectedMonth === m;
            return (
              <TouchableOpacity
                key={m}
                style={[styles.monthChip, active && styles.monthChipActive]}
                onPress={() => setSelectedMonth(m)}
              >
                <Text style={[styles.monthChipText, active && styles.monthChipTextActive]}>
                  {t(`common.monthsShort.${m}`)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {/* Search + Program Dropdown */}
      <View style={styles.controlsWrap}>
        <View style={{ flex: 1 }}>
          <SearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t('common.search')}
          />
        </View>
        <TouchableOpacity
          style={styles.programBtn}
          onPress={() => setIsProgramOpen((v) => !v)}
        >
          <Ionicons name="school-outline" size={15} color={colors.primary} />
          <Text style={styles.programBtnText} numberOfLines={1}>
            {translateProgram(programFilter)}
          </Text>
          <Ionicons name="chevron-down" size={14} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {isProgramOpen && (
        <View style={styles.dropdownMenu}>
          {(['ALL', ...PROGRAM_PRESETS] as const).map((p) => {
            const sel = programFilter === p;
            return (
              <TouchableOpacity
                key={p}
                style={[styles.dropdownItem, sel && styles.dropdownItemActive]}
                onPress={() => {
                  setProgramFilter(p);
                  setIsProgramOpen(false);
                }}
              >
                <Text style={[styles.dropdownItemText, sel && styles.dropdownItemTextActive]}>
                  {translateProgram(p)}
                </Text>
                {sel && <Ionicons name="checkmark" size={16} color={colors.primary} />}
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {/* Content: Month Table OR 12-Month Matrix */}
      {filteredStudents.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title={t('fees.noStudents')}
          description={t('fees.noStudentsDesc')}
        />
      ) : viewMode === 'MONTH' ? (
        <>
          <View style={styles.tableHeader}>
            <Text style={[styles.thText, { width: 32, textAlign: 'center' }]}>
              {t('fees.colSerial')}
            </Text>
            <Text style={[styles.thText, { flex: 1, marginStart: 8, textAlign }, urduTextStyle]}>
              {t('fees.colStudent')}
            </Text>
            <Text style={[styles.thText, { width: 112, textAlign: 'center' }]}>
              {t(`common.monthsShort.${selectedMonth}`)} {year}
            </Text>
          </View>

          <FlatList
            data={filteredStudents}
            keyExtractor={(item) => item.id}
            contentContainerStyle={[
              styles.listContent,
              { paddingBottom: Math.max(insets.bottom + 28, 36) },
            ]}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
            }
            renderItem={({ item, index }) => {
              const rec = feeLookup[`${item.id}_${selectedMonth}`];
              const isPaid = Boolean(rec);
              const isEdited = Boolean(rec?.isEdited);

              return (
                <TouchableOpacity
                  style={[styles.tableRow, isPaid && styles.tableRowPaid]}
                  onPress={() => openFeeModal(item, selectedMonth)}
                  activeOpacity={0.78}
                >
                  <View style={[styles.serialCell, isPaid && styles.serialPaid]}>
                    <Text style={[styles.serialText, isPaid && { color: '#15803D' }]}>
                      {index + 1}
                    </Text>
                  </View>

                  <View style={styles.studentCell}>
                    <Text style={[styles.studentName, { textAlign }, urduTextStyle]} numberOfLines={1}>
                      {item.fullName}
                    </Text>
                    {item.guardianName ? (
                      <Text style={[styles.fatherName, { textAlign }, urduTextStyle]} numberOfLines={1}>
                        {item.guardianName}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.feeCellWrap}>
                    {isPaid && rec ? (
                      <View style={styles.paidPill}>
                        <Text style={styles.paidPillAmt}>
                          {formatCurrency(rec.amount, currency)}
                        </Text>
                        {isEdited && (
                          <View style={styles.editedTinyTag}>
                            <Text style={styles.editedTinyText}>{t('fees.editedBadge')}</Text>
                          </View>
                        )}
                      </View>
                    ) : (
                      <View style={styles.unpaidPill}>
                        <Ionicons name="add" size={14} color={colors.primary} />
                        <Text style={styles.unpaidPillText}>{t('fees.enterFee')}</Text>
                      </View>
                    )}
                  </View>
                </TouchableOpacity>
              );
            }}
          />
        </>
      ) : (
        /* 12-Month Horizontal Matrix Table */
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator
          contentContainerStyle={{ paddingHorizontal: spacing.md }}
        >
          <View>
            <View style={styles.matrixHeader}>
              <Text style={[styles.thText, { width: 32, textAlign: 'center' }]}>#</Text>
              <Text style={[styles.thText, { width: 145, marginStart: 6 }]}>
                {t('fees.colStudent')}
              </Text>
              {MONTHS.map((m) => (
                <Text key={m} style={[styles.thText, { width: 76, textAlign: 'center' }]}>
                  {t(`common.monthsShort.${m}`)}
                </Text>
              ))}
            </View>

            <FlatList
              data={filteredStudents}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ paddingBottom: Math.max(insets.bottom + 28, 36) }}
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
              }
              renderItem={({ item, index }) => (
                <View style={styles.matrixRow}>
                  <View style={styles.serialCell}>
                    <Text style={styles.serialText}>{index + 1}</Text>
                  </View>
                  <View style={{ width: 145, marginHorizontal: 6 }}>
                    <Text style={styles.studentName} numberOfLines={1}>
                      {item.fullName}
                    </Text>
                    {item.guardianName ? (
                      <Text style={styles.fatherName} numberOfLines={1}>
                        {item.guardianName}
                      </Text>
                    ) : null}
                  </View>
                  {MONTHS.map((m) => {
                    const rec = feeLookup[`${item.id}_${m}`];
                    return (
                      <TouchableOpacity
                        key={m}
                        style={[
                          styles.matrixCell,
                          rec ? styles.matrixCellPaid : styles.matrixCellEmpty,
                        ]}
                        onPress={() => openFeeModal(item, m)}
                        activeOpacity={0.75}
                      >
                        {rec ? (
                          <>
                            <Text style={styles.matrixPaidAmt} numberOfLines={1}>
                              {rec.amount.toLocaleString()}
                            </Text>
                            {rec.isEdited ? <View style={styles.editedDot} /> : null}
                          </>
                        ) : (
                          <Text style={styles.matrixPlus}>+</Text>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            />
          </View>
        </ScrollView>
      )}

      {/* Enter / Edit Monthly Fee Modal */}
      <FormModal
        visible={Boolean(modalTarget)}
        onClose={() => setModalTarget(null)}
        title={modalTarget?.existing ? t('fees.editFee') : t('fees.enterFee')}
      >
        {modalTarget && (
          <>
            <View style={styles.modalHeaderCard}>
              <Text style={[styles.modalStudentName, { textAlign }, urduTextStyle]}>
                {modalTarget.student.fullName}
              </Text>
              <Text style={styles.modalMonthTag}>
                {t(`common.monthsShort.${modalTarget.month}`)} {year}
              </Text>
            </View>

            {/* Clear Amber Edited Audit Trail Banner */}
            {modalTarget.existing?.isEdited ? (
              <View style={styles.editedAlertBox}>
                <Ionicons name="alert-circle" size={18} color="#B45309" />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.editedAlertTitle, { textAlign }, urduTextStyle]}>
                    {t('fees.editedTrail', {
                      old: formatCurrency(
                        modalTarget.existing.originalAmount ?? modalTarget.existing.amount,
                        currency
                      ),
                      new: formatCurrency(modalTarget.existing.amount, currency),
                    })}
                  </Text>
                  {modalTarget.existing.editReason ? (
                    <Text style={[styles.editedAlertSub, { textAlign }, urduTextStyle]}>
                      {modalTarget.existing.editReason}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}

            <Input
              label={`${t('fees.feeAmount')} (${currency})`}
              value={amount}
              onChangeText={setAmount}
              keyboardType="numeric"
              placeholder="0"
            />

            <Input
              label={t('fees.paidDate')}
              value={paidDate}
              onChangeText={setPaidDate}
              placeholder="YYYY-MM-DD"
              forceLTR
            />

            <SelectDropdown
              label={t('finance.paymentMethod')}
              icon="card-outline"
              value={paymentMethod}
              options={PAYMENT_METHODS.map((m) => ({
                value: m,
                label: t(`finance.methods.${m}` as const),
              }))}
              onSelect={(val) => setPaymentMethod(val as (typeof PAYMENT_METHODS)[number])}
            />

            {modalTarget.existing && (
              <Input
                label={t('fees.editReason')}
                value={editReason}
                onChangeText={setEditReason}
                placeholder={t('fees.editReasonPlaceholder')}
              />
            )}

            <Input
              label={t('finance.note')}
              value={note}
              onChangeText={setNote}
              placeholder={t('finance.incomeNotePlaceholder')}
            />

            {canEdit && (
              <View style={styles.modalBtnRow}>
                {modalTarget.existing && (
                  <Button
                    title={t('common.delete')}
                    variant="danger"
                    icon="trash-outline"
                    onPress={handleDeleteFee}
                    style={{ flex: 1 }}
                  />
                )}
                <Button
                  title={t('common.save')}
                  onPress={handleSaveFee}
                  loading={saving}
                  style={{ flex: 2 }}
                />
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
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  headerTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  yearNav: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: radius.full,
    paddingHorizontal: 4,
    paddingVertical: 3,
    gap: 4,
  },
  yearArrow: { padding: 4 },
  yearText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    minWidth: 42,
    textAlign: 'center',
  },
  modeBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: radius.full,
    padding: 3,
    marginBottom: spacing.sm,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: radius.full,
    alignItems: 'center',
  },
  modeBtnActive: { backgroundColor: colors.surface },
  modeBtnText: {
    fontSize: typography.sizes.xs + 1,
    fontWeight: typography.weights.semibold,
    color: 'rgba(255,255,255,0.88)',
  },
  modeBtnTextActive: { color: colors.primaryDark, fontWeight: typography.weights.bold },
  summaryStrip: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: radius.lg,
    paddingVertical: spacing.sm,
  },
  summaryCol: { flex: 1, alignItems: 'center' },
  summaryDivider: { width: 1, backgroundColor: 'rgba(255,255,255,0.2)' },
  summaryLabel: { fontSize: 11, color: colors.primaryLight },
  summaryVal: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    marginTop: 1,
  },
  monthStrip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: 6,
  },
  monthChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  monthChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  monthChipText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  monthChipTextActive: { color: colors.textInverse, fontWeight: typography.weights.bold },
  controlsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  programBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 11,
    maxWidth: 120,
  },
  programBtnText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.text,
  },
  dropdownMenu: {
    marginHorizontal: spacing.md,
    marginTop: 4,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 4,
    ...shadows.sm,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  dropdownItemActive: { backgroundColor: colors.primaryLight },
  dropdownItemText: { fontSize: typography.sizes.sm, color: colors.textSecondary },
  dropdownItemTextActive: { fontWeight: typography.weights.bold, color: colors.primaryDark },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    backgroundColor: colors.primaryDark,
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
  },
  thText: {
    fontSize: 11,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    textTransform: 'uppercase',
  },
  listContent: { paddingHorizontal: spacing.md },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
  },
  tableRowPaid: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  serialCell: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serialPaid: { backgroundColor: '#DCFCE7' },
  serialText: { fontSize: typography.sizes.xs, fontWeight: typography.weights.bold, color: colors.textSecondary },
  studentCell: { flex: 1, marginHorizontal: 8 },
  studentName: { fontSize: typography.sizes.sm + 1, fontWeight: typography.weights.bold, color: colors.text },
  fatherName: { fontSize: 11, color: colors.textSecondary },
  feeCellWrap: { width: 112, alignItems: 'flex-end' },
  paidPill: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
  },
  paidPillAmt: { fontSize: typography.sizes.xs + 1, fontWeight: typography.weights.bold, color: '#15803D' },
  editedTinyTag: {
    backgroundColor: '#FEF3C7',
    borderRadius: radius.full,
    paddingHorizontal: 6,
    paddingVertical: 1,
    marginTop: 2,
  },
  editedTinyText: { fontSize: 9, fontWeight: typography.weights.bold, color: '#B45309' },
  unpaidPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: colors.surface,
  },
  unpaidPillText: { fontSize: 11, fontWeight: typography.weights.bold, color: colors.primary },
  matrixHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    backgroundColor: colors.primaryDark,
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
  },
  matrixRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
  },
  matrixCell: {
    width: 70,
    height: 36,
    marginHorizontal: 3,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  matrixCellPaid: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  matrixCellEmpty: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderDark,
  },
  matrixPaidAmt: { fontSize: 11, fontWeight: typography.weights.bold, color: '#15803D' },
  matrixPlus: { fontSize: 15, fontWeight: typography.weights.bold, color: colors.textMuted },
  editedDot: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#D97706',
  },
  modalHeaderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.primaryLight,
    padding: spacing.md,
    borderRadius: radius.md,
    marginBottom: spacing.md,
  },
  modalStudentName: {
    flex: 1,
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  modalMonthTag: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  editedAlertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: radius.md,
    padding: spacing.sm + 2,
    marginBottom: spacing.md,
  },
  editedAlertTitle: {
    fontSize: typography.sizes.xs + 1,
    fontWeight: typography.weights.bold,
    color: '#92400E',
  },
  editedAlertSub: {
    fontSize: typography.sizes.xs,
    color: '#B45309',
    marginTop: 2,
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
});
