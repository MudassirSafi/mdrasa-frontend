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
import { Badge, Button, Card, FormModal, Input, SelectDropdown } from '../src/components';
import {
  madrasaRepository,
  teacherRepository,
  transactionRepository,
} from '../src/repositories';
import { useAuth } from '../src/features/auth/auth.context';
import { useSyncContext } from '../src/sync/sync.context';
import { formatCurrency, translateValidationMessage, useRTL } from '../src/i18n';
import { teacherSchema, type TeacherFormData } from '../src/features/teachers/teacher.schema';
import { PAYMENT_METHODS } from '../src/features/finance/transaction.schema';
import type { ExpenseModel, TeacherModel } from '../src/database/schema';

const ROLE_PRESETS = [
  'Imam',
  'Mohtamem',
  'Head Teacher',
  'Quran Teacher',
  'Tajweed Teacher',
  'Nazra Teacher',
  'Assistant',
] as const;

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

export default function TeacherDetailScreen() {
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
  const currentSalaryMonth = today.slice(0, 7);

  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState('Rs');
  const [teacher, setTeacher] = useState<TeacherModel | null>(null);
  const [salaryHistory, setSalaryHistory] = useState<ExpenseModel[]>([]);

  // Edit Modal
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [formData, setFormData] = useState<TeacherFormData>({
    name: '',
    phone: '',
    role: 'Quran Teacher',
    subject: '',
    salary: 0,
    joiningDate: today,
    status: 'ACTIVE',
    notes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Pay Salary Modal
  const [isPayOpen, setIsPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMonth, setPayMonth] = useState(currentSalaryMonth);
  const [payMethod, setPayMethod] = useState<(typeof PAYMENT_METHODS)[number]>('CASH');
  const [payNote, setPayNote] = useState('');

  const loadTeacher = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      const [m, rec, history] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        teacherRepository.findById(id),
        transactionRepository.getTeacherSalaryHistory(activeMadrasaId, id),
      ]);
      if (m?.currency) setCurrency(m.currency);
      setTeacher(rec);
      setSalaryHistory(history);
    } catch (err) {
      console.error('Failed to load teacher detail:', err);
    } finally {
      setLoading(false);
    }
  }, [id, activeMadrasaId]);

  useFocusEffect(
    useCallback(() => {
      loadTeacher();
    }, [loadTeacher])
  );

  const translateRole = (r?: string) => {
    if (!r) return '';
    const key = `teachers.roles.${r}`;
    const res = t(key);
    return res === key ? r : res;
  };

  const handleOpenEdit = () => {
    if (!teacher) return;
    setFormData({
      name: teacher.name,
      phone: teacher.phone || '',
      role: teacher.role || 'Quran Teacher',
      subject: teacher.subject || '',
      salary: teacher.salary || 0,
      joiningDate: teacher.joiningDate || today,
      status: teacher.status,
      notes: teacher.notes || '',
    });
    setErrors({});
    setIsEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!teacher) return;
    const res = teacherSchema.safeParse(formData);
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
      await teacherRepository.updateTeacher({
        ...teacher,
        name: formData.name.trim(),
        phone: formData.phone?.trim() || undefined,
        role: formData.role,
        subject: formData.subject?.trim() || undefined,
        salary: Number(formData.salary) || 0,
        joiningDate: formData.joiningDate || undefined,
        status: formData.status,
        notes: formData.notes?.trim() || undefined,
        updatedBy: user?.uid,
        updatedAt: new Date().toISOString(),
      });
      setIsEditOpen(false);
      await loadTeacher();
      await refreshStats();
    } catch {
      Alert.alert(t('common.error'), t('teachers.saveError'));
    } finally {
      setSubmitting(false);
    }
  };

  const paidSalaryMonths = React.useMemo(
    () => new Set(salaryHistory.map((s) => s.salaryMonth).filter(Boolean) as string[]),
    [salaryHistory]
  );
  const isCurrentMonthPaid = paidSalaryMonths.has(currentSalaryMonth);

  const salaryMonthOptions = React.useMemo(() => {
    const yr = new Date().getFullYear();
    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => {
      const val = `${yr}-${String(m).padStart(2, '0')}`;
      const isPaid = paidSalaryMonths.has(val);
      return {
        value: val,
        label: `${t(`common.monthsShort.${m}` as const)} ${yr}`,
        badge: isPaid ? t('finance.paidBadge') : undefined,
        disabled: isPaid,
      };
    });
  }, [paidSalaryMonths, t]);

  const handleOpenPaySalary = () => {
    if (!teacher) return;
    if (isCurrentMonthPaid) {
      Alert.alert(
        t('finance.salaryPaidThisMonth'),
        t('finance.salaryAlreadyPaid', { month: currentSalaryMonth })
      );
      return;
    }
    setPayAmount(teacher.salary ? String(teacher.salary) : '');
    setPayMonth(currentSalaryMonth);
    setPayMethod('CASH');
    setPayNote('');
    setIsPayOpen(true);
  };

  const handleRecordSalary = async () => {
    if (!teacher) return;
    const numAmt = Number(payAmount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      Alert.alert(t('common.error'), t('validation.amountPositive'));
      return;
    }
    const targetMonth = payMonth.trim() || currentSalaryMonth;
    if (paidSalaryMonths.has(targetMonth)) {
      Alert.alert(t('common.error'), t('finance.salaryAlreadyPaid', { month: targetMonth }));
      return;
    }
    setSubmitting(true);
    try {
      const now = new Date().toISOString();
      await transactionRepository.createExpense({
        id: Crypto.randomUUID(),
        madrasaId: activeMadrasaId,
        amount: numAmt,
        category: 'Teacher Salary',
        teacherId: teacher.id,
        salaryMonth: targetMonth,
        paidTo: teacher.name,
        date: today,
        paymentMethod: payMethod,
        note:
          payNote.trim() ||
          t('finance.salaryNoteDefault', { month: targetMonth }),
        createdBy: user?.uid || 'admin',
        syncStatus: 'PENDING',
        createdAt: now,
        updatedAt: now,
      });
      setIsPayOpen(false);
      await loadTeacher();
      await refreshStats();
    } catch (err) {
      if (err instanceof Error && err.message === 'SALARY_ALREADY_PAID') {
        Alert.alert(t('common.error'), t('finance.salaryAlreadyPaid', { month: targetMonth }));
      } else {
        Alert.alert(t('common.error'), t('finance.saveSalaryError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = () => {
    if (!teacher) return;
    Alert.alert(t('teachers.deleteConfirm'), teacher.name, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await teacherRepository.softDelete(teacher.id, user?.uid);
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
          {t('teachers.teacherDetail')}
        </Text>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : !teacher ? (
        <View style={styles.centerBox}>
          <Ionicons name="person-outline" size={48} color={colors.textMuted} />
          <Text style={styles.notFoundText}>{t('teachers.notFound')}</Text>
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
              <Text style={styles.avatarText}>{getInitials(teacher.name)}</Text>
            </View>
            <Text style={[styles.heroName, urduTextStyle]}>{teacher.name}</Text>
            <View style={styles.heroMetaRow}>
              {teacher.role ? (
                <View style={styles.rolePill}>
                  <Text style={styles.rolePillText}>{translateRole(teacher.role)}</Text>
                </View>
              ) : null}
              <Badge
                label={teacher.status === 'ACTIVE' ? t('teachers.active') : t('teachers.inactive')}
                variant={teacher.status === 'ACTIVE' ? 'success' : 'neutral'}
                size="sm"
              />
            </View>
            <View style={styles.salaryStrip}>
              <Text style={styles.salaryStripLabel}>{t('teachers.salary')}</Text>
              <Text style={styles.salaryStripVal}>
                {formatCurrency(teacher.salary || 0, currency)}
              </Text>
            </View>
          </View>

          {/* 4-Button Visual Action Bar */}
          <View style={styles.quickActionsRow}>
            {teacher.phone ? (
              <TouchableOpacity
                style={[styles.quickBtn, { backgroundColor: '#DCFCE7' }]}
                onPress={() => Linking.openURL(`tel:${teacher.phone}`)}
              >
                <Ionicons name="call" size={18} color="#15803D" />
                <Text style={[styles.quickBtnText, { color: '#15803D' }]}>
                  {t('teachers.callTeacher')}
                </Text>
              </TouchableOpacity>
            ) : null}
            {canEdit && (
              <>
                <TouchableOpacity
                  style={[
                    styles.quickBtn,
                    {
                      backgroundColor: isCurrentMonthPaid
                        ? colors.surfaceSubtle
                        : colors.primaryLight,
                      opacity: isCurrentMonthPaid ? 0.65 : 1,
                    },
                  ]}
                  onPress={handleOpenPaySalary}
                  disabled={isCurrentMonthPaid}
                >
                  <Ionicons
                    name={isCurrentMonthPaid ? 'checkmark-circle' : 'cash-outline'}
                    size={18}
                    color={isCurrentMonthPaid ? colors.success : colors.primaryDark}
                  />
                  <Text
                    style={[
                      styles.quickBtnText,
                      { color: isCurrentMonthPaid ? colors.success : colors.primaryDark },
                    ]}
                  >
                    {isCurrentMonthPaid ? t('finance.salaryPaidThisMonth') : t('finance.paySalary')}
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

          {/* Profile Details Card */}
          <Card style={styles.detailsCard} elevation="sm">
            <InfoRow
              icon="call-outline"
              label={t('teachers.phone')}
              value={teacher.phone || '-'}
              ltrValue
            />
            <View style={styles.divider} />
            <InfoRow
              icon="briefcase-outline"
              label={t('teachers.role')}
              value={translateRole(teacher.role) || '-'}
            />
            <View style={styles.divider} />
            <InfoRow
              icon="book-outline"
              label={t('teachers.subject')}
              value={teacher.subject || '-'}
            />
            <View style={styles.divider} />
            <InfoRow
              icon="calendar-outline"
              label={t('teachers.joiningDate')}
              value={teacher.joiningDate || '-'}
              ltrValue
            />
            {teacher.notes ? (
              <>
                <View style={styles.divider} />
                <InfoRow
                  icon="document-text-outline"
                  label={t('teachers.notes')}
                  value={teacher.notes}
                />
              </>
            ) : null}
          </Card>

          {/* Salary Payout History */}
          <Text style={[styles.sectionTitle, { textAlign }, urduTextStyle]}>
            {t('teachers.salaryHistory')} ({salaryHistory.length})
          </Text>
          <Card style={styles.historyCard} elevation="sm">
            {salaryHistory.length === 0 ? (
              <Text style={[styles.emptyHistoryText, { textAlign }, urduTextStyle]}>
                {t('teachers.noSalaryHistory')}
              </Text>
            ) : (
              salaryHistory.map((tx, idx) => (
                <TouchableOpacity
                  key={tx.id}
                  style={[styles.historyRow, idx > 0 && styles.historyRowBorder]}
                  onPress={() =>
                    router.push({
                      pathname: '/transaction-detail',
                      params: { id: tx.id, type: 'EXPENSE' },
                    })
                  }
                  activeOpacity={0.75}
                >
                  <View style={styles.historyIcon}>
                    <Ionicons name="receipt-outline" size={16} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.historyMonth}>
                      {tx.salaryMonth || tx.date}
                    </Text>
                    <Text style={styles.historySub}>{tx.date}</Text>
                  </View>
                  <Text style={styles.historyAmount}>
                    {formatCurrency(tx.amount, currency)}
                  </Text>
                  <Ionicons name={forwardChevron} size={16} color={colors.textMuted} />
                </TouchableOpacity>
              ))
            )}
          </Card>
        </ScrollView>
      )}

      {/* Edit Teacher Modal */}
      <FormModal
        visible={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title={t('teachers.editTeacher')}
      >
        <Input
          label={t('teachers.name')}
          value={formData.name}
          onChangeText={(val) => setFormData((p) => ({ ...p, name: val }))}
          error={errors.name}
          placeholder={t('teachers.namePlaceholder')}
        />
        <Input
          label={t('teachers.phone')}
          value={formData.phone}
          onChangeText={(val) => setFormData((p) => ({ ...p, phone: val }))}
          keyboardType="phone-pad"
          placeholder={t('teachers.phonePlaceholder')}
          forceLTR
        />
        <SelectDropdown
          label={t('teachers.role')}
          value={formData.role || 'Quran Teacher'}
          options={ROLE_PRESETS.map((r) => ({ value: r, label: translateRole(r) }))}
          onSelect={(val) => setFormData((p) => ({ ...p, role: val }))}
          icon="briefcase-outline"
        />
        <Input
          label={t('teachers.subject')}
          value={formData.subject}
          onChangeText={(val) => setFormData((p) => ({ ...p, subject: val }))}
          placeholder={t('teachers.subjectPlaceholder')}
        />
        <Input
          label={`${t('teachers.salary')} (${currency})`}
          value={formData.salary ? String(formData.salary) : ''}
          onChangeText={(val) => setFormData((p) => ({ ...p, salary: Number(val) || 0 }))}
          keyboardType="numeric"
          placeholder={t('teachers.salaryPlaceholder')}
        />
        <Input
          label={t('teachers.joiningDate')}
          value={formData.joiningDate}
          onChangeText={(val) => setFormData((p) => ({ ...p, joiningDate: val }))}
          placeholder="YYYY-MM-DD"
          forceLTR
        />
        <Text style={[styles.modalLabel, { textAlign }, urduTextStyle]}>{t('teachers.status')}</Text>
        <View style={styles.chipWrap}>
          {(['ACTIVE', 'INACTIVE'] as const).map((st) => (
            <TouchableOpacity
              key={st}
              style={[styles.chip, formData.status === st && styles.chipActive]}
              onPress={() => setFormData((p) => ({ ...p, status: st }))}
            >
              <Text style={[styles.chipText, formData.status === st && styles.chipTextActive]}>
                {st === 'ACTIVE' ? t('teachers.active') : t('teachers.inactive')}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Input
          label={t('teachers.notes')}
          value={formData.notes}
          onChangeText={(val) => setFormData((p) => ({ ...p, notes: val }))}
          placeholder={t('teachers.notesPlaceholder')}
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

      {/* Pay Salary Modal */}
      <FormModal
        visible={isPayOpen}
        onClose={() => setIsPayOpen(false)}
        title={t('finance.paySalary')}
      >
        <Input
          label={`${t('finance.amount')} (${currency})`}
          value={payAmount}
          onChangeText={setPayAmount}
          keyboardType="numeric"
          placeholder="0"
        />
        <SelectDropdown
          label={t('finance.salaryMonth')}
          icon="calendar-outline"
          value={payMonth}
          options={salaryMonthOptions}
          onSelect={setPayMonth}
        />
        <SelectDropdown
          label={t('finance.paymentMethod')}
          icon="card-outline"
          value={payMethod}
          options={PAYMENT_METHODS.map((m) => ({
            value: m,
            label: t(`finance.methods.${m}` as const),
          }))}
          onSelect={(val) => setPayMethod(val as (typeof PAYMENT_METHODS)[number])}
        />
        <Input
          label={t('finance.note')}
          value={payNote}
          onChangeText={setPayNote}
          placeholder={t('finance.expenseNotePlaceholder')}
        />
        <Button
          title={t('finance.paySalary')}
          onPress={handleRecordSalary}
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
  rolePill: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  rolePillText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textInverse,
  },
  salaryStrip: {
    width: '100%',
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  salaryStripLabel: {
    fontSize: typography.sizes.sm,
    color: colors.primaryLight,
  },
  salaryStripVal: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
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
  historyMonth: {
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
    color: colors.primaryDark,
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
