import React, { useEffect, useState, useCallback } from 'react';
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { colors, spacing, typography, radius, shadows } from '../src/theme';
import { Badge, Button, Card, FormModal, Input, SelectDropdown } from '../src/components';
import {
  attendanceRepository,
  feesRepository,
  madrasaRepository,
  studentRepository,
  transactionRepository,
} from '../src/repositories';
import { useAuth } from '../src/features/auth/auth.context';
import { useSyncContext } from '../src/sync/sync.context';
import { formatCurrency, translateValidationMessage, useRTL } from '../src/i18n';
import { studentSchema, type StudentFormData } from '../src/features/students/student.schema';
import { PAYMENT_METHODS } from '../src/features/finance/transaction.schema';
import type { AttendanceStatus, StudentFeeModel, StudentModel } from '../src/database/schema';

const PROGRAM_PRESETS = ['Hifz', 'Nazra', 'Tajweed', 'Dars-e-Nizami', 'Primary'] as const;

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

export default function StudentDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { backIcon, textAlign, urduTextStyle } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const today = new Date().toISOString().split('T')[0];
  const nowDate = new Date();
  const currentYear = nowDate.getFullYear();
  const currentMonth = nowDate.getMonth() + 1;

  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState('Rs');
  const [student, setStudent] = useState<StudentModel | null>(null);
  const [todayAttendance, setTodayAttendance] = useState<AttendanceStatus | null>(null);
  const [monthAtt, setMonthAtt] = useState({ present: 0, absent: 0, leave: 0 });
  const [monthFeePaid, setMonthFeePaid] = useState(0);
  const [studentYearFees, setStudentYearFees] = useState<StudentFeeModel[]>([]);

  // Edit Modal
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [formData, setFormData] = useState<StudentFormData>({
    fullName: '',
    guardianName: '',
    phone: '',
    dob: '',
    program: 'Hifz',
    admissionDate: today,
    status: 'ACTIVE',
    address: '',
    notes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Record Fee Modal
  const [isFeeOpen, setIsFeeOpen] = useState(false);
  const [feeMonth, setFeeMonth] = useState<number>(currentMonth);
  const [feeAmount, setFeeAmount] = useState('');
  const [feeMethod, setFeeMethod] = useState<(typeof PAYMENT_METHODS)[number]>('CASH');
  const [feeNote, setFeeNote] = useState('');

  const loadStudent = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      const [m, rec, todayMap, attSum, feesMap, yearFees] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        studentRepository.findById(id),
        attendanceRepository.getAttendanceForDate(activeMadrasaId, today),
        attendanceRepository.getStudentMonthlySummary(activeMadrasaId, id, currentYear, currentMonth),
        transactionRepository.getStudentFeesByMonth(activeMadrasaId, currentYear, currentMonth),
        feesRepository.getFeesForYear(activeMadrasaId, currentYear),
      ]);
      if (m?.currency) setCurrency(m.currency);
      setStudent(rec && !rec.deletedAt ? rec : null);
      setTodayAttendance(todayMap[id] ?? null);
      setMonthAtt({ present: attSum.present, absent: attSum.absent, leave: attSum.leave });
      const mine = yearFees.filter((f) => f.studentId === id);
      setStudentYearFees(mine);
      if (rec) {
        const currentMonthRec = mine.find((f) => f.month === currentMonth);
        const legacyFee =
          feesMap[rec.id] || feesMap[`name:${rec.fullName.trim().toLowerCase()}`] || 0;
        setMonthFeePaid(currentMonthRec ? currentMonthRec.amount : legacyFee);
      }
    } catch (err) {
      console.error('Failed to load student detail:', err);
    } finally {
      setLoading(false);
    }
  }, [id, activeMadrasaId, today, currentYear, currentMonth]);

  useEffect(() => {
    loadStudent();
  }, [loadStudent]);

  const translateProgram = (prog?: string) => {
    if (!prog) return '-';
    const key = `students.programs.${prog}`;
    const res = t(key);
    return res === key ? prog : res;
  };

  const handleMarkAttendance = async (status: AttendanceStatus) => {
    if (!student || !canEdit) return;
    setTodayAttendance(status);
    await attendanceRepository.markAttendance({
      madrasaId: activeMadrasaId,
      studentId: student.id,
      date: today,
      status,
    });
    await loadStudent();
    await refreshStats();
  };

  const handleOpenEdit = () => {
    if (!student) return;
    setFormData({
      fullName: student.fullName,
      guardianName: student.guardianName || '',
      phone: student.phone || '',
      dob: student.dob || '',
      program: student.program || 'Hifz',
      admissionDate: student.admissionDate,
      status: student.status,
      address: student.address || '',
      notes: student.notes || '',
    });
    setErrors({});
    setIsEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!student) return;
    const res = studentSchema.safeParse(formData);
    if (!res.success) {
      const errs: Record<string, string> = {};
      res.error.issues.forEach((iss) => {
        if (iss.path[0]) errs[iss.path[0] as string] = translateValidationMessage(iss.message);
      });
      setErrors(errs);
      return;
    }
    setSubmitting(true);
    try {
      await studentRepository.updateStudent({
        ...student,
        fullName: formData.fullName.trim(),
        guardianName: formData.guardianName?.trim() || undefined,
        phone: formData.phone?.trim() || undefined,
        program: formData.program,
        admissionDate: formData.admissionDate,
        status: formData.status,
        address: formData.address?.trim() || undefined,
        notes: formData.notes?.trim() || undefined,
        updatedBy: user?.uid,
        updatedAt: new Date().toISOString(),
      });
      setIsEditOpen(false);
      await loadStudent();
      await refreshStats();
    } catch {
      Alert.alert(t('common.error'), t('students.saveError'));
    } finally {
      setSubmitting(false);
    }
  };

  // Admission-aware & paid-month-aware fee eligibility for the current year
  const feeMonthState = React.useMemo(() => {
    const paidSet = new Set(studentYearFees.map((f) => f.month));
    let admYear = 0;
    let admMonth = 1;
    if (student?.admissionDate && /^\d{4}-\d{2}/.test(student.admissionDate)) {
      const parts = student.admissionDate.split('-').map(Number);
      admYear = parts[0] || 0;
      admMonth = parts[1] || 1;
    }

    const options = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => {
      const isBeforeAdmission =
        admYear > currentYear || (admYear === currentYear && m < admMonth);
      const isPaid = paidSet.has(m);
      return {
        month: m,
        value: String(m),
        label: `${t(`common.monthsShort.${m}` as const)} ${currentYear}`,
        isPaid,
        isBeforeAdmission,
        disabled: isPaid || isBeforeAdmission,
        badge: isPaid
          ? t('finance.paidBadge')
          : isBeforeAdmission
          ? t('fees.beforeAdmission')
          : undefined,
      };
    });

    const unpaidEligible = options.filter((o) => !o.disabled);
    const allEligiblePaid = unpaidEligible.length === 0;
    const defaultMonth =
      unpaidEligible.find((o) => o.month === currentMonth)?.month ??
      unpaidEligible[0]?.month ??
      currentMonth;

    return { options, unpaidEligible, allEligiblePaid, defaultMonth };
  }, [studentYearFees, student?.admissionDate, currentYear, currentMonth, t]);

  const handleOpenFeeModal = () => {
    if (feeMonthState.allEligiblePaid) return;
    setFeeMonth(feeMonthState.defaultMonth);
    setFeeAmount('');
    setFeeMethod('CASH');
    setFeeNote('');
    setIsFeeOpen(true);
  };

  const handleRecordFee = async () => {
    if (!student) return;
    const amount = Number(feeAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      Alert.alert(t('common.error'), t('validation.amountPositive'));
      return;
    }
    const chosen = feeMonthState.options.find((o) => o.month === feeMonth);
    if (!chosen || chosen.disabled) {
      Alert.alert(t('common.error'), t('fees.duplicateError'));
      return;
    }
    setSubmitting(true);
    try {
      await feesRepository.recordMonthlyFee({
        madrasaId: activeMadrasaId,
        studentId: student.id,
        studentName: student.fullName,
        year: currentYear,
        month: feeMonth,
        amount,
        paidDate: today,
        paymentMethod: feeMethod,
        note: feeNote.trim() || undefined,
        actorId: user?.uid || 'admin',
      });
      setIsFeeOpen(false);
      setFeeAmount('');
      setFeeNote('');
      await loadStudent();
      await refreshStats();
      Alert.alert(t('common.success'), t('students.feeRecordedSuccess'));
    } catch (err) {
      if (err instanceof Error && err.message === 'DUPLICATE_MONTH_FEE') {
        Alert.alert(t('common.error'), t('fees.duplicateError'));
      } else {
        Alert.alert(t('common.error'), t('finance.saveIncomeError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleArchive = () => {
    if (!student || !canEdit) return;
    const nextStatus = student.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
    const title =
      nextStatus === 'ARCHIVED' ? t('students.archiveConfirm') : t('students.restoreConfirm');
    Alert.alert(title, student.fullName, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.save'),
        onPress: async () => {
          await studentRepository.updateStudent({
            ...student,
            status: nextStatus,
            updatedBy: user?.uid,
            updatedAt: new Date().toISOString(),
          });
          await loadStudent();
          await refreshStats();
        },
      },
    ]);
  };

  const handleDelete = () => {
    if (!student || !canEdit) return;
    Alert.alert(t('students.deleteConfirm'), student.fullName, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await studentRepository.softDelete(student.id, user?.uid);
          await refreshStats();
          router.back();
        },
      },
    ]);
  };

  const initials = student
    ? student.fullName
        .split(' ')
        .slice(0, 2)
        .map((p) => p.charAt(0).toUpperCase())
        .join('')
    : '';

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name={backIcon} size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { textAlign }, urduTextStyle]}>
          {t('students.studentDetail')}
        </Text>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : !student ? (
        <View style={styles.centerBox}>
          <Ionicons name="person-outline" size={48} color={colors.textMuted} />
          <Text style={styles.notFoundText}>{t('students.notFound')}</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom + 24, 32) },
          ]}
        >
          {/* Minimal Visual Profile Hero */}
          <View style={[styles.heroCard, shadows.md]}>
            <View style={styles.avatarLarge}>
              <Text style={styles.avatarLargeText}>{initials}</Text>
            </View>
            <Text style={[styles.heroName, urduTextStyle]}>{student.fullName}</Text>
            <View style={styles.heroBadges}>
              {student.program ? (
                <View style={styles.programPill}>
                  <Ionicons name="book-outline" size={13} color={colors.textInverse} />
                  <Text style={styles.programPillText}>{translateProgram(student.program)}</Text>
                </View>
              ) : null}
              <Badge
                label={student.status === 'ACTIVE' ? t('students.active') : t('students.archived')}
                variant={student.status === 'ACTIVE' ? 'success' : 'neutral'}
                size="sm"
              />
            </View>
          </View>

          {/* 4-Icon Quick Action Strip: Call, Edit, Archive, Delete */}
          <View style={styles.quickStrip}>
            {student.phone ? (
              <TouchableOpacity
                style={[styles.quickBtn, shadows.sm]}
                onPress={() => Linking.openURL(`tel:${student.phone}`)}
              >
                <View style={[styles.quickIconCircle, { backgroundColor: colors.successLight }]}>
                  <Ionicons name="call" size={20} color={colors.success} />
                </View>
                <Text style={styles.quickBtnLabel}>{t('students.call')}</Text>
              </TouchableOpacity>
            ) : null}

            {canEdit && (
              <>
                <TouchableOpacity style={[styles.quickBtn, shadows.sm]} onPress={handleOpenEdit}>
                  <View style={[styles.quickIconCircle, { backgroundColor: colors.secondaryLight }]}>
                    <Ionicons name="create" size={20} color={colors.secondary} />
                  </View>
                  <Text style={styles.quickBtnLabel}>{t('common.edit')}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.quickBtn, shadows.sm]}
                  onPress={handleToggleArchive}
                >
                  <View style={[styles.quickIconCircle, { backgroundColor: colors.warningLight }]}>
                    <Ionicons
                      name={student.status === 'ACTIVE' ? 'archive' : 'refresh'}
                      size={20}
                      color={colors.warning}
                    />
                  </View>
                  <Text style={styles.quickBtnLabel}>
                    {student.status === 'ACTIVE' ? t('students.archive') : t('students.restore')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity style={[styles.quickBtn, shadows.sm]} onPress={handleDelete}>
                  <View style={[styles.quickIconCircle, { backgroundColor: colors.errorLight }]}>
                    <Ionicons name="trash" size={20} color={colors.error} />
                  </View>
                  <Text style={[styles.quickBtnLabel, { color: colors.error }]}>
                    {t('common.delete')}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>

          {/* Compact Today's Attendance & Fee Strip */}
          <Card style={styles.attendanceCard} elevation="sm">
            <View style={styles.attHeaderRow}>
              <Text style={[styles.cardMiniTitle, urduTextStyle]}>
                {t('students.markAttendance')}
              </Text>
              <Text style={styles.attSummaryText}>
                {t('students.present')}: {monthAtt.present} • {t('students.absent')}:{' '}
                {monthAtt.absent} • {t('students.leave')}: {monthAtt.leave}
              </Text>
            </View>

            {canEdit && (
              <View style={styles.attPills}>
                {(['PRESENT', 'ABSENT', 'LEAVE'] as const).map((st) => {
                  const active = todayAttendance === st;
                  const activeBg =
                    st === 'PRESENT'
                      ? colors.success
                      : st === 'ABSENT'
                      ? colors.error
                      : colors.warning;
                  return (
                    <TouchableOpacity
                      key={st}
                      style={[
                        styles.attPill,
                        active && { backgroundColor: activeBg, borderColor: activeBg },
                      ]}
                      onPress={() => handleMarkAttendance(st)}
                    >
                      <Text style={[styles.attPillText, active && { color: colors.textInverse }]}>
                        {st === 'PRESENT'
                          ? t('students.present')
                          : st === 'ABSENT'
                          ? t('students.absent')
                          : t('students.leave')}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <View style={styles.feeFooterRow}>
              <View>
                <Text style={styles.infoLabel}>{t('students.monthlyFeePaid')}</Text>
                <Text style={styles.feeAmountVal}>{formatCurrency(monthFeePaid, currency)}</Text>
              </View>
              {canEdit && (
                <Button
                  title={
                    feeMonthState.allEligiblePaid
                      ? t('fees.allFeesPaid')
                      : t('students.recordFee')
                  }
                  icon={
                    feeMonthState.allEligiblePaid
                      ? 'checkmark-circle-outline'
                      : 'cash-outline'
                  }
                  onPress={handleOpenFeeModal}
                  disabled={feeMonthState.allEligiblePaid}
                  style={styles.feeBtn}
                />
              )}
            </View>
          </Card>

          {/* Clean Full Details Card */}
          <Card style={styles.infoCard} elevation="sm">
            <InfoRow
              icon="people-outline"
              label={t('students.guardianName')}
              value={student.guardianName || '-'}
            />
            <View style={styles.divider} />
            <InfoRow
              icon="call-outline"
              label={t('students.phone')}
              value={student.phone || '-'}
              ltrValue
            />
            <View style={styles.divider} />
            <InfoRow
              icon="book-outline"
              label={t('students.program')}
              value={translateProgram(student.program)}
            />
            <View style={styles.divider} />
            <InfoRow
              icon="calendar-outline"
              label={t('students.admissionDate')}
              value={student.admissionDate}
              ltrValue
            />
            <View style={styles.divider} />
            <InfoRow
              icon="location-outline"
              label={t('students.address')}
              value={student.address || '-'}
            />
            {student.notes ? (
              <>
                <View style={styles.divider} />
                <InfoRow
                  icon="document-text-outline"
                  label={t('students.notes')}
                  value={student.notes}
                />
              </>
            ) : null}
          </Card>
        </ScrollView>
      )}

      {/* Edit Student Modal */}
      <FormModal
        visible={isEditOpen}
        title={t('students.editStudent')}
        onClose={() => setIsEditOpen(false)}
      >
        <Input
          label={t('students.fullName')}
          value={formData.fullName}
          onChangeText={(val) => setFormData((p) => ({ ...p, fullName: val }))}
          error={errors.fullName}
          placeholder={t('students.fullNamePlaceholder')}
        />
        <Input
          label={t('students.guardianName')}
          value={formData.guardianName}
          onChangeText={(val) => setFormData((p) => ({ ...p, guardianName: val }))}
          placeholder={t('students.guardianPlaceholder')}
        />
        <Input
          label={t('students.phone')}
          value={formData.phone}
          onChangeText={(val) => setFormData((p) => ({ ...p, phone: val }))}
          keyboardType="phone-pad"
          placeholder={t('students.phonePlaceholder')}
        />
        <Text style={[styles.inputLabel, { textAlign }, urduTextStyle]}>{t('students.program')}</Text>
        <View style={styles.presetChips}>
          {PROGRAM_PRESETS.map((prog) => (
            <TouchableOpacity
              key={prog}
              style={[styles.presetChip, formData.program === prog && styles.presetChipActive]}
              onPress={() => setFormData((p) => ({ ...p, program: prog }))}
            >
              <Text
                style={[
                  styles.presetChipText,
                  formData.program === prog && styles.presetChipTextActive,
                ]}
              >
                {translateProgram(prog)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Input
          label={t('students.admissionDate')}
          value={formData.admissionDate}
          onChangeText={(val) => setFormData((p) => ({ ...p, admissionDate: val }))}
          placeholder="YYYY-MM-DD"
          forceLTR
        />
        <Input
          label={t('students.address')}
          value={formData.address}
          onChangeText={(val) => setFormData((p) => ({ ...p, address: val }))}
          placeholder={t('students.addressPlaceholder')}
        />
        <Input
          label={t('students.notes')}
          value={formData.notes}
          onChangeText={(val) => setFormData((p) => ({ ...p, notes: val }))}
          placeholder={t('students.notesPlaceholder')}
          multiline
          numberOfLines={3}
          style={styles.multilineInput}
        />
        <View style={styles.modalActions}>
          <Button
            title={t('common.cancel')}
            variant="outline"
            onPress={() => setIsEditOpen(false)}
            style={styles.modalCancelBtn}
          />
          <Button
            title={t('common.save')}
            onPress={handleSaveEdit}
            loading={submitting}
            style={styles.modalSaveBtn}
          />
        </View>
      </FormModal>

      {/* Record Fee Modal */}
      <FormModal
        visible={isFeeOpen}
        title={t('students.recordFee')}
        onClose={() => setIsFeeOpen(false)}
      >
        <SelectDropdown
          label={t('fees.selectMonth')}
          icon="calendar-outline"
          value={String(feeMonth)}
          options={feeMonthState.options}
          onSelect={(val) => setFeeMonth(Number(val))}
        />
        <Input
          label={`${t('finance.amount')} (${currency})`}
          value={feeAmount}
          onChangeText={setFeeAmount}
          keyboardType="numeric"
          placeholder="0"
        />
        <SelectDropdown
          label={t('finance.paymentMethod')}
          icon="card-outline"
          value={feeMethod}
          options={PAYMENT_METHODS.map((m) => ({
            value: m,
            label: t(`finance.methods.${m}` as const),
          }))}
          onSelect={(val) => setFeeMethod(val as (typeof PAYMENT_METHODS)[number])}
        />
        <Input
          label={t('finance.note')}
          value={feeNote}
          onChangeText={setFeeNote}
          placeholder={t('finance.incomeNotePlaceholder')}
        />
        <View style={styles.modalActions}>
          <Button
            title={t('common.cancel')}
            variant="outline"
            onPress={() => setIsFeeOpen(false)}
            style={styles.modalCancelBtn}
          />
          <Button
            title={t('common.save')}
            onPress={handleRecordFee}
            loading={submitting}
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
    backgroundColor: colors.primary,
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  avatarLarge: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  avatarLargeText: {
    fontSize: 24,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  heroName: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    textAlign: 'center',
  },
  heroBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  programPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  programPillText: {
    fontSize: typography.sizes.xs,
    color: colors.textInverse,
    fontWeight: typography.weights.semibold,
  },
  quickStrip: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  quickBtn: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  quickIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickBtnLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.text,
  },
  attendanceCard: {
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  attHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  cardMiniTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  attSummaryText: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  attPills: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  attPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  attPillText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
  },
  feeFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.md,
  },
  feeAmountVal: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.primary,
    marginTop: 2,
  },
  feeBtn: {
    minHeight: 38,
    paddingHorizontal: spacing.md,
  },
  infoCard: {
    padding: spacing.md,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    gap: spacing.md,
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
