import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  ScrollView,
  Alert,
  Linking,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import * as Crypto from 'expo-crypto';
import { colors, spacing, typography, radius } from '../../src/theme';
import { Card, Badge, Button, Input, SearchBar, EmptyState } from '../../src/components';
import { studentRepository } from '../../src/repositories';
import { useAuth } from '../../src/features/auth/auth.context';
import { useSyncContext } from '../../src/sync/sync.context';
import { translateValidationMessage, useRTL } from '../../src/i18n';
import type { StudentModel } from '../../src/database/schema';
import { studentSchema, StudentFormData } from '../../src/features/students/student.schema';

const PROGRAM_PRESETS = ['Hifz', 'Nazra', 'Tajweed', 'Dars-e-Nizami', 'Primary'] as const;

export default function StudentsScreen() {
  const { t } = useTranslation();
  const { textAlign, urduTextStyle } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const [students, setStudents] = useState<StudentModel[]>([]);
  const [filteredStudents, setFilteredStudents] = useState<StudentModel[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ALL');
  const [refreshing, setRefreshing] = useState(false);

  const [isModalVisible, setIsModalVisible] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentModel | null>(null);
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

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadStudents();
    setRefreshing(false);
  };

  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredStudents(students);
    } else {
      const q = searchQuery.toLowerCase();
      setFilteredStudents(
        students.filter(
          (s) =>
            s.fullName.toLowerCase().includes(q) ||
            (s.guardianName && s.guardianName.toLowerCase().includes(q)) ||
            (s.phone && s.phone.includes(q)) ||
            (s.program && s.program.toLowerCase().includes(q))
        )
      );
    }
  }, [searchQuery, students]);

  const translateProgram = (prog?: string) => {
    if (!prog) return '';
    const key = `students.programs.${prog}`;
    const res = t(key);
    return res === key ? prog : res;
  };

  const handleOpenAddModal = () => {
    setEditingStudent(null);
    setFormData({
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
    setErrors({});
    setIsModalVisible(true);
  };

  const handleOpenEditModal = (student: StudentModel) => {
    setEditingStudent(student);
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

      if (editingStudent) {
        const updated: StudentModel = {
          ...editingStudent,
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
          updatedAt: now,
        };
        await studentRepository.updateStudent(updated);
      } else {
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
      }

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

  const handleToggleStatus = async (student: StudentModel) => {
    const nextStatus = student.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
    const alertTitle =
      nextStatus === 'ARCHIVED' ? t('students.archiveConfirm') : t('students.restoreConfirm');

    Alert.alert(alertTitle, student.fullName, [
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
          await loadStudents();
          await refreshStats();
        },
      },
    ]);
  };

  const handleDeleteStudent = async (student: StudentModel) => {
    Alert.alert(t('students.deleteConfirm'), student.fullName, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await studentRepository.softDelete(student.id, user?.uid);
          await loadStudents();
          await refreshStats();
        },
      },
    ]);
  };

  const getInitials = (name: string) =>
    name
      .split(' ')
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('');

  return (
    <View style={styles.container}>
      {/* Top Action Bar */}
      <View style={styles.topBar}>
        <View style={styles.titleWrap}>
          <Text style={[styles.screenTitle, urduTextStyle]}>{t('students.title')}</Text>
          <Text style={styles.studentCount}>({filteredStudents.length})</Text>
        </View>
        {canEdit && (
          <Button
            title={t('students.addStudent')}
            icon="add"
            onPress={handleOpenAddModal}
            style={styles.addBtn}
          />
        )}
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t('common.search')}
        />
      </View>

      {/* Filter Chips */}
      <View style={styles.filterChips}>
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

      {/* Student List */}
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
        renderItem={({ item }) => (
          <Card style={styles.studentCard} elevation="sm">
            <View style={styles.cardHeader}>
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarText}>{getInitials(item.fullName)}</Text>
              </View>

              <View style={styles.studentInfo}>
                <View style={styles.nameRow}>
                  <Text style={[styles.studentName, { textAlign }]} numberOfLines={1}>
                    {item.fullName}
                  </Text>
                  <Badge
                    label={item.status === 'ACTIVE' ? t('students.active') : t('students.archived')}
                    variant={item.status === 'ACTIVE' ? 'success' : 'neutral'}
                  />
                </View>

                {item.guardianName ? (
                  <Text style={[styles.guardianText, { textAlign }]} numberOfLines={1}>
                    {t('students.guardianName')}: {item.guardianName}
                  </Text>
                ) : null}

                <View style={styles.metaRow}>
                  {item.program ? (
                    <View style={styles.programTag}>
                      <Ionicons name="book-outline" size={12} color={colors.secondary} />
                      <Text style={styles.programText}>{translateProgram(item.program)}</Text>
                    </View>
                  ) : null}
                  <Text style={styles.dateText}>{item.admissionDate}</Text>
                </View>
              </View>
            </View>

            {/* Action Bar */}
            <View style={styles.cardActions}>
              {item.phone ? (
                <TouchableOpacity
                  style={styles.actionIconBtn}
                  onPress={() => Linking.openURL(`tel:${item.phone}`)}
                >
                  <Ionicons name="call-outline" size={18} color={colors.primary} />
                </TouchableOpacity>
              ) : null}

              {canEdit && (
                <>
                  <TouchableOpacity
                    style={styles.actionIconBtn}
                    onPress={() => handleOpenEditModal(item)}
                  >
                    <Ionicons name="create-outline" size={18} color={colors.secondary} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.actionIconBtn}
                    onPress={() => handleToggleStatus(item)}
                  >
                    <Ionicons
                      name={item.status === 'ACTIVE' ? 'archive-outline' : 'refresh-outline'}
                      size={18}
                      color={colors.warning}
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.actionIconBtn}
                    onPress={() => handleDeleteStudent(item)}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.error} />
                  </TouchableOpacity>
                </>
              )}
            </View>
          </Card>
        )}
      />

      {/* Add / Edit Student Modal */}
      <Modal visible={isModalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, urduTextStyle]}>
                {editingStudent ? t('students.editStudent') : t('students.addStudent')}
              </Text>
              <TouchableOpacity onPress={() => setIsModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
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
                    style={[
                      styles.presetChip,
                      formData.program === prog && styles.presetChipActive,
                    ]}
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
            </ScrollView>
          </View>
        </View>
      </Modal>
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
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  screenTitle: {
    fontSize: typography.sizes.title,
    fontWeight: typography.weights.bold,
    color: colors.primary,
  },
  studentCount: {
    fontSize: typography.sizes.md,
    color: colors.textMuted,
    marginStart: spacing.xs,
  },
  addBtn: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
  },
  searchContainer: {
    paddingHorizontal: spacing.lg,
    marginVertical: spacing.sm,
  },
  filterChips: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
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
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  filterChipTextActive: {
    color: colors.textInverse,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  studentCard: {
    marginBottom: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginEnd: spacing.md,
  },
  avatarText: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  studentInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  studentName: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
    flex: 1,
    marginEnd: spacing.sm,
  },
  guardianText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs,
    gap: spacing.md,
  },
  programTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.secondaryLight,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  programText: {
    fontSize: typography.sizes.xs,
    color: colors.secondary,
    fontWeight: typography.weights.medium,
  },
  dateText: {
    fontSize: typography.sizes.xs,
    color: colors.textMuted,
    writingDirection: 'ltr',
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  actionIconBtn: {
    padding: spacing.xs,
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
