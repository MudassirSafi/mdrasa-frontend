import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  RefreshControl,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { colors, spacing, typography, radius, shadows } from '../../src/theme';
import { Button, Input, SearchBar, EmptyState, FormModal } from '../../src/components';
import { studentRepository } from '../../src/repositories';
import { useAuth } from '../../src/features/auth/auth.context';
import { useSyncContext } from '../../src/sync/sync.context';
import { translateValidationMessage, useRTL } from '../../src/i18n';
import type { StudentModel } from '../../src/database/schema';
import { studentSchema, StudentFormData } from '../../src/features/students/student.schema';

const PROGRAM_PRESETS = ['Hifz', 'Nazra', 'Tajweed', 'Dars-e-Nizami', 'Primary'] as const;

export default function StudentsScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const { textAlign, urduTextStyle, forwardChevron } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const [students, setStudents] = useState<StudentModel[]>([]);
  const [filteredStudents, setFilteredStudents] = useState<StudentModel[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ALL');
  const [programFilter, setProgramFilter] = useState<string>('ALL');
  const [isProgramDropdownOpen, setIsProgramDropdownOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Add Student Modal
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [formData, setFormData] = useState<StudentFormData>({
    fullName: '',
    guardianName: '',
    phone: '',
    dob: '',
    program: 'Hifz',
    admissionDate: new Date().toISOString().split('T')[0],
    status: 'ACTIVE',
    address: '',
    notes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadStudents = useCallback(async () => {
    try {
      const data =
        statusFilter === 'ALL'
          ? await studentRepository.getStudentsByMadrasa(activeMadrasaId)
          : await studentRepository.getStudentsByMadrasa(activeMadrasaId, statusFilter);
      setStudents(data);
    } catch (e) {
      console.error('Failed to load students:', e);
    }
  }, [statusFilter, activeMadrasaId]);

  useFocusEffect(
    useCallback(() => {
      loadStudents();
    }, [loadStudents])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadStudents();
    setRefreshing(false);
  };

  useEffect(() => {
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
          (s.phone && s.phone.includes(q)) ||
          (s.program && s.program.toLowerCase().includes(q))
      );
    }
    setFilteredStudents(list);
  }, [searchQuery, programFilter, students]);

  const translateProgram = (prog?: string) => {
    if (!prog) return '';
    if (prog === 'ALL') return t('students.allPrograms');
    const key = `students.programs.${prog}`;
    const res = t(key);
    return res === key ? prog : res;
  };

  const handleOpenAddModal = () => {
    setFormData({
      fullName: '',
      guardianName: '',
      phone: '',
      dob: '',
      program: programFilter !== 'ALL' ? programFilter : 'Hifz',
      admissionDate: new Date().toISOString().split('T')[0],
      status: 'ACTIVE',
      address: '',
      notes: '',
    });
    setErrors({});
    setIsModalVisible(true);
  };

  const handleSaveStudent = async () => {
    const result = studentSchema.safeParse(formData);
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of result.error.issues) {
        if (issue.path[0]) {
          fieldErrors[issue.path[0] as string] = translateValidationMessage(issue.message);
        }
      }
      setErrors(fieldErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      const now = new Date().toISOString();
      const newStudent: StudentModel = {
        id: Crypto.randomUUID(),
        madrasaId: activeMadrasaId,
        fullName: formData.fullName.trim(),
        guardianName: formData.guardianName?.trim() || undefined,
        phone: formData.phone?.trim() || undefined,
        dob: formData.dob || undefined,
        program: formData.program,
        admissionDate: formData.admissionDate,
        status: formData.status,
        address: formData.address?.trim() || undefined,
        notes: formData.notes?.trim() || undefined,
        updatedBy: user?.uid,
        syncStatus: 'PENDING',
        createdAt: now,
        updatedAt: now,
      };
      await studentRepository.createStudent(newStudent);

      setIsModalVisible(false);
      await loadStudents();
      await refreshStats();
    } catch (e) {
      console.error('Failed to save student:', e);
      Alert.alert(t('common.error'), t('students.saveError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Action Bar */}
      <View style={styles.topBar}>
        <View style={styles.titleWrap}>
          <Text style={[styles.screenTitle, urduTextStyle]} numberOfLines={1}>
            {t('students.title')}
          </Text>
          <View style={styles.countPill}>
            <Text style={styles.countPillText}>{filteredStudents.length}</Text>
          </View>
        </View>
        <View style={styles.topActions}>
          <TouchableOpacity
            style={styles.attendanceQuickBtn}
            onPress={() => router.push('/attendance')}
            activeOpacity={0.8}
          >
            <Ionicons name="checkmark-done-outline" size={14} color={colors.primaryDark} />
            <Text style={[styles.attendanceQuickText, urduTextStyle]} numberOfLines={1}>
              {t('attendance.title')}
            </Text>
          </TouchableOpacity>
          {canEdit && (
            <TouchableOpacity
              style={styles.compactAddBtn}
              onPress={handleOpenAddModal}
              activeOpacity={0.85}
            >
              <Ionicons name="add" size={16} color={colors.textInverse} />
              <Text style={[styles.compactAddText, urduTextStyle]} numberOfLines={1}>
                {t('common.add')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t('common.search')}
        />
      </View>

      {/* Filter Row: Program Dropdown + Compact Status Chips */}
      <View style={styles.filtersRow}>
        <TouchableOpacity
          style={[
            styles.dropdownTrigger,
            programFilter !== 'ALL' && styles.dropdownTriggerActive,
          ]}
          onPress={() => setIsProgramDropdownOpen(true)}
          activeOpacity={0.8}
        >
          <Ionicons
            name="book-outline"
            size={15}
            color={programFilter !== 'ALL' ? colors.textInverse : colors.primary}
          />
          <Text
            style={[
              styles.dropdownText,
              programFilter !== 'ALL' && styles.dropdownTextActive,
            ]}
            numberOfLines={1}
          >
            {translateProgram(programFilter)}
          </Text>
          <Ionicons
            name="chevron-down"
            size={15}
            color={programFilter !== 'ALL' ? colors.textInverse : colors.textSecondary}
          />
        </TouchableOpacity>

        <View style={styles.statusChips}>
          {(['ALL', 'ACTIVE', 'ARCHIVED'] as const).map((filter) => (
            <TouchableOpacity
              key={filter}
              style={[styles.filterChip, statusFilter === filter && styles.filterChipActive]}
              onPress={() => setStatusFilter(filter)}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.filterChipText,
                  statusFilter === filter && styles.filterChipTextActive,
                ]}
              >
                {filter === 'ALL'
                  ? t('students.all')
                  : filter === 'ACTIVE'
                  ? t('students.active')
                  : t('students.archived')}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Minimalistic Serial-Numbered Student List */}
      <FlatList
        data={filteredStudents}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
        }
        ListEmptyComponent={
          <EmptyState
            icon="people-outline"
            title={t('students.noStudents')}
            description={t('students.noStudentsDesc')}
            actionTitle={canEdit ? t('students.addStudent') : undefined}
            onAction={canEdit ? handleOpenAddModal : undefined}
          />
        }
        renderItem={({ item, index }) => (
          <TouchableOpacity
            style={[styles.studentRow, shadows.sm]}
            activeOpacity={0.75}
            onPress={() =>
              router.push({
                pathname: '/student-detail',
                params: { id: item.id },
              })
            }
          >
            {/* Serial Number Circle */}
            <View style={styles.serialBadge}>
              <Text style={styles.serialText}>{index + 1}</Text>
            </View>

            {/* Student Name + Minimal Program Pill */}
            <View style={styles.rowBody}>
              <Text style={[styles.rowName, { textAlign }]} numberOfLines={1}>
                {item.fullName}
              </Text>
              {item.program ? (
                <Text style={[styles.rowProgram, { textAlign }]} numberOfLines={1}>
                  {translateProgram(item.program)}
                </Text>
              ) : null}
            </View>

            {/* Status Dot + Chevron */}
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor:
                    item.status === 'ACTIVE' ? colors.success : colors.textMuted,
                },
              ]}
            />
            <Ionicons name={forwardChevron} size={18} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      />

      {/* Program Dropdown Modal */}
      <FormModal
        visible={isProgramDropdownOpen}
        title={t('students.program')}
        onClose={() => setIsProgramDropdownOpen(false)}
      >
        {(['ALL', ...PROGRAM_PRESETS] as const).map((prog) => {
          const selected = programFilter === prog;
          return (
            <TouchableOpacity
              key={prog}
              style={[styles.dropdownOption, selected && styles.dropdownOptionActive]}
              onPress={() => {
                setProgramFilter(prog);
                setIsProgramDropdownOpen(false);
              }}
            >
              <Text
                style={[
                  styles.dropdownOptionText,
                  selected && styles.dropdownOptionTextActive,
                ]}
              >
                {translateProgram(prog)}
              </Text>
              {selected && <Ionicons name="checkmark-circle" size={20} color={colors.primary} />}
            </TouchableOpacity>
          );
        })}
      </FormModal>

      {/* Add Student Modal */}
      <FormModal
        visible={isModalVisible}
        title={t('students.addStudent')}
        onClose={() => setIsModalVisible(false)}
      >
        <Input
          label={t('students.fullName')}
          value={formData.fullName}
          onChangeText={(val) => setFormData((prev) => ({ ...prev, fullName: val }))}
          error={errors.fullName}
          placeholder={t('students.fullNamePlaceholder')}
        />

        <Input
          label={t('students.guardianName')}
          value={formData.guardianName}
          onChangeText={(val) => setFormData((prev) => ({ ...prev, guardianName: val }))}
          placeholder={t('students.guardianPlaceholder')}
        />

        <Input
          label={t('students.phone')}
          value={formData.phone}
          onChangeText={(val) => setFormData((prev) => ({ ...prev, phone: val }))}
          keyboardType="phone-pad"
          placeholder={t('students.phonePlaceholder')}
        />

        <Text style={[styles.inputLabel, { textAlign }, urduTextStyle]}>
          {t('students.program')}
        </Text>
        <View style={styles.presetChips}>
          {PROGRAM_PRESETS.map((prog) => (
            <TouchableOpacity
              key={prog}
              style={[styles.presetChip, formData.program === prog && styles.presetChipActive]}
              onPress={() => setFormData((prev) => ({ ...prev, program: prog }))}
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
          onChangeText={(val) => setFormData((prev) => ({ ...prev, admissionDate: val }))}
          placeholder={t('students.datePlaceholder')}
          error={errors.admissionDate}
          forceLTR
        />

        <Input
          label={t('students.address')}
          value={formData.address}
          onChangeText={(val) => setFormData((prev) => ({ ...prev, address: val }))}
          placeholder={t('students.addressPlaceholder')}
        />

        <Input
          label={t('students.notes')}
          value={formData.notes}
          onChangeText={(val) => setFormData((prev) => ({ ...prev, notes: val }))}
          placeholder={t('students.notesPlaceholder')}
          multiline
          numberOfLines={3}
          style={styles.multilineInput}
        />

        <View style={styles.modalActions}>
          <Button
            title={t('common.cancel')}
            variant="outline"
            onPress={() => setIsModalVisible(false)}
            style={styles.modalCancelBtn}
          />
          <Button
            title={t('common.save')}
            onPress={handleSaveStudent}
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
  titleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginEnd: spacing.xs,
  },
  screenTitle: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.primary,
    flexShrink: 1,
  },
  countPill: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  countPillText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  attendanceQuickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.full,
  },
  attendanceQuickText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  compactAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.primary,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: radius.full,
  },
  compactAddText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  searchContainer: {
    paddingHorizontal: spacing.lg,
    marginVertical: spacing.xs,
  },
  filtersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginVertical: spacing.sm,
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radius.full,
  },
  dropdownTriggerActive: {
    backgroundColor: colors.primary,
  },
  dropdownText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.primary,
    maxWidth: 120,
  },
  dropdownTextActive: {
    color: colors.textInverse,
  },
  statusChips: {
    flexDirection: 'row',
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  filterChipTextActive: {
    color: colors.textInverse,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xxxl,
  },
  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  serialBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serialText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  rowBody: {
    flex: 1,
  },
  rowName: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.semibold,
    color: colors.text,
  },
  rowProgram: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dropdownOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    marginBottom: spacing.xs,
    backgroundColor: colors.surfaceSubtle,
  },
  dropdownOptionActive: {
    backgroundColor: colors.primaryLight,
  },
  dropdownOptionText: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.medium,
    color: colors.text,
  },
  dropdownOptionTextActive: {
    color: colors.primaryDark,
    fontWeight: typography.weights.bold,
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
    backgroundColor: colors.secondary,
    borderColor: colors.secondary,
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
