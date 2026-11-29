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
import { madrasaRepository, teacherRepository } from '../../src/repositories';
import { useAuth } from '../../src/features/auth/auth.context';
import { useSyncContext } from '../../src/sync/sync.context';
import { formatCurrency, translateValidationMessage, useRTL } from '../../src/i18n';
import type { TeacherModel } from '../../src/database/schema';
import { teacherSchema, TeacherFormData } from '../../src/features/teachers/teacher.schema';

const ROLE_PRESETS = [
  'Head Teacher',
  'Quran Teacher',
  'Tajweed Teacher',
  'Nazra Teacher',
  'Assistant',
] as const;

export default function TeachersScreen() {
  const { t } = useTranslation();
  const { textAlign, urduTextStyle } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const [currency, setCurrency] = useState('Rs');
  const [teachers, setTeachers] = useState<TeacherModel[]>([]);
  const [filteredTeachers, setFilteredTeachers] = useState<TeacherModel[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [refreshing, setRefreshing] = useState(false);

  const [isModalVisible, setIsModalVisible] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<TeacherModel | null>(null);
  const [formData, setFormData] = useState<TeacherFormData>({
    name: '',
    phone: '',
    role: 'Quran Teacher',
    subject: '',
    salary: 0,
    joiningDate: new Date().toISOString().split('T')[0],
    status: 'ACTIVE',
    notes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadTeachers = useCallback(async () => {
    try {
      const [madrasa, data] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        statusFilter === 'ALL'
          ? teacherRepository.getTeachersByMadrasa(activeMadrasaId)
          : teacherRepository.getTeachersByMadrasa(activeMadrasaId, statusFilter),
      ]);
      if (madrasa?.currency) setCurrency(madrasa.currency);
      setTeachers(data);
    } catch (e) {
      console.error('Failed to load teachers:', e);
    }
  }, [statusFilter, activeMadrasaId]);

  useEffect(() => {
    loadTeachers();
  }, [loadTeachers]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadTeachers();
    setRefreshing(false);
  };

  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredTeachers(teachers);
    } else {
      const q = searchQuery.toLowerCase();
      setFilteredTeachers(
        teachers.filter(
          (tch) =>
            tch.name.toLowerCase().includes(q) ||
            (tch.role && tch.role.toLowerCase().includes(q)) ||
            (tch.subject && tch.subject.toLowerCase().includes(q)) ||
            (tch.phone && tch.phone.includes(q))
        )
      );
    }
  }, [searchQuery, teachers]);

  const translateRole = (r?: string) => {
    if (!r) return '';
    const key = `teachers.roles.${r}`;
    const res = t(key);
    return res === key ? r : res;
  };

  const handleOpenAddModal = () => {
    setEditingTeacher(null);
    setFormData({
      name: '',
      phone: '',
      role: 'Quran Teacher',
      subject: '',
      salary: 0,
      joiningDate: new Date().toISOString().split('T')[0],
      status: 'ACTIVE',
      notes: '',
    });
    setErrors({});
    setIsModalVisible(true);
  };

  const handleOpenEditModal = (teacher: TeacherModel) => {
    setEditingTeacher(teacher);
    setFormData({
      name: teacher.name,
      phone: teacher.phone || '',
      role: teacher.role || 'Quran Teacher',
      subject: teacher.subject || '',
      salary: teacher.salary || 0,
      joiningDate: teacher.joiningDate || new Date().toISOString().split('T')[0],
      status: teacher.status,
      notes: teacher.notes || '',
    });
    setErrors({});
    setIsModalVisible(true);
  };

  const handleSaveTeacher = async () => {
    const result = teacherSchema.safeParse(formData);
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

      if (editingTeacher) {
        const updated: TeacherModel = {
          ...editingTeacher,
          name: formData.name.trim(),
          phone: formData.phone?.trim() || undefined,
          role: formData.role,
          subject: formData.subject?.trim() || undefined,
          salary: Number(formData.salary) || 0,
          joiningDate: formData.joiningDate || undefined,
          status: formData.status,
          notes: formData.notes?.trim() || undefined,
          updatedBy: user?.uid,
          updatedAt: now,
        };
        await teacherRepository.updateTeacher(updated);
      } else {
        const newTeacher: TeacherModel = {
          id: Crypto.randomUUID(),
          madrasaId: activeMadrasaId,
          name: formData.name.trim(),
          phone: formData.phone?.trim() || undefined,
          role: formData.role,
          subject: formData.subject?.trim() || undefined,
          salary: Number(formData.salary) || 0,
          joiningDate: formData.joiningDate || undefined,
          status: formData.status,
          notes: formData.notes?.trim() || undefined,
          updatedBy: user?.uid,
          syncStatus: 'PENDING',
          createdAt: now,
          updatedAt: now,
        };
        await teacherRepository.createTeacher(newTeacher);
      }

      setIsModalVisible(false);
      await loadTeachers();
      await refreshStats();
    } catch (e) {
      console.error('Failed to save teacher:', e);
      Alert.alert(t('common.error'), t('teachers.saveError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleStatus = async (teacher: TeacherModel) => {
    const nextStatus = teacher.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const alertTitle =
      nextStatus === 'INACTIVE'
        ? t('teachers.deactivateConfirm')
        : t('teachers.activateConfirm');

    Alert.alert(alertTitle, teacher.name, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.save'),
        onPress: async () => {
          await teacherRepository.updateTeacher({
            ...teacher,
            status: nextStatus,
            updatedBy: user?.uid,
            updatedAt: new Date().toISOString(),
          });
          await loadTeachers();
          await refreshStats();
        },
      },
    ]);
  };

  const handleDeleteTeacher = async (teacher: TeacherModel) => {
    Alert.alert(t('teachers.deleteConfirm'), teacher.name, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await teacherRepository.softDelete(teacher.id, user?.uid);
          await loadTeachers();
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
          <Text style={[styles.screenTitle, urduTextStyle]}>{t('teachers.title')}</Text>
          <Text style={styles.teacherCount}>({filteredTeachers.length})</Text>
        </View>
        {canEdit && (
          <Button
            title={t('teachers.addTeacher')}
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
        {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((filter) => (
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
                ? t('teachers.all')
                : filter === 'ACTIVE'
                ? t('teachers.active')
                : t('teachers.inactive')}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Teacher List */}
      <FlatList
        data={filteredTeachers}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
        }
        ListEmptyComponent={
          <EmptyState
            icon="school-outline"
            title={t('teachers.noTeachers')}
            description={t('teachers.noTeachersDesc')}
            actionTitle={canEdit ? t('teachers.addTeacher') : undefined}
            onAction={canEdit ? handleOpenAddModal : undefined}
          />
        }
        renderItem={({ item }) => (
          <Card style={styles.teacherCard} elevation="sm">
            <View style={styles.cardHeader}>
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarText}>{getInitials(item.name)}</Text>
              </View>

              <View style={styles.teacherInfo}>
                <View style={styles.nameRow}>
                  <Text style={[styles.teacherName, { textAlign }]} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Badge
                    label={item.status === 'ACTIVE' ? t('teachers.active') : t('teachers.inactive')}
                    variant={item.status === 'ACTIVE' ? 'success' : 'neutral'}
                  />
                </View>

                <View style={styles.roleRow}>
                  {item.role ? (
                    <Text style={styles.roleText}>{translateRole(item.role)}</Text>
                  ) : null}
                  {item.subject ? (
                    <Text style={styles.subjectText}>• {item.subject}</Text>
                  ) : null}
                </View>

                <View style={styles.metaRow}>
                  <View style={styles.salaryTag}>
                    <Ionicons name="cash-outline" size={13} color={colors.primary} />
                    <Text style={styles.salaryText}>
                      {formatCurrency(item.salary || 0, currency)} {t('common.perMonth')}
                    </Text>
                  </View>
                  {item.joiningDate ? (
                    <Text style={styles.dateText}>{item.joiningDate}</Text>
                  ) : null}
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
                      name={item.status === 'ACTIVE' ? 'pause-circle-outline' : 'play-circle-outline'}
                      size={18}
                      color={colors.warning}
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.actionIconBtn}
                    onPress={() => handleDeleteTeacher(item)}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.error} />
                  </TouchableOpacity>
                </>
              )}
            </View>
          </Card>
        )}
      />

      {/* Add / Edit Teacher Modal */}
      <Modal visible={isModalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, urduTextStyle]}>
                {editingTeacher ? t('teachers.editTeacher') : t('teachers.addTeacher')}
              </Text>
              <TouchableOpacity onPress={() => setIsModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
              <Input
                label={t('teachers.name')}
                value={formData.name}
                onChangeText={(val) => setFormData((prev) => ({ ...prev, name: val }))}
                error={errors.name}
                placeholder={t('teachers.namePlaceholder')}
              />

              <Input
                label={t('teachers.phone')}
                value={formData.phone}
                onChangeText={(val) => setFormData((prev) => ({ ...prev, phone: val }))}
                keyboardType="phone-pad"
                placeholder={t('teachers.phonePlaceholder')}
              />

              <Text style={[styles.inputLabel, { textAlign }, urduTextStyle]}>
                {t('teachers.role')}
              </Text>
              <View style={styles.presetChips}>
                {ROLE_PRESETS.map((r) => (
                  <TouchableOpacity
                    key={r}
                    style={[styles.presetChip, formData.role === r && styles.presetChipActive]}
                    onPress={() => setFormData((prev) => ({ ...prev, role: r }))}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        formData.role === r && styles.presetChipTextActive,
                      ]}
                    >
                      {translateRole(r)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Input
                label={t('teachers.subject')}
                value={formData.subject}
                onChangeText={(val) => setFormData((prev) => ({ ...prev, subject: val }))}
                placeholder={t('teachers.subjectPlaceholder')}
              />

              <Input
                label={`${t('teachers.salary')} (${currency})`}
                value={String(formData.salary || '')}
                onChangeText={(val) => setFormData((prev) => ({ ...prev, salary: Number(val) || 0 }))}
                keyboardType="numeric"
                error={errors.salary}
                placeholder={t('teachers.salaryPlaceholder')}
              />

              <Input
                label={t('teachers.joiningDate')}
                value={formData.joiningDate}
                onChangeText={(val) => setFormData((prev) => ({ ...prev, joiningDate: val }))}
                placeholder={t('teachers.datePlaceholder')}
                forceLTR
              />

              <Input
                label={t('teachers.notes')}
                value={formData.notes}
                onChangeText={(val) => setFormData((prev) => ({ ...prev, notes: val }))}
                placeholder={t('teachers.notesPlaceholder')}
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
                  onPress={handleSaveTeacher}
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
  teacherCount: {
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
  teacherCard: {
    marginBottom: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.secondaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginEnd: spacing.md,
  },
  avatarText: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.secondary,
  },
  teacherInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  teacherName: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
    flex: 1,
    marginEnd: spacing.sm,
  },
  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    gap: 4,
  },
  roleText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  subjectText: {
    fontSize: typography.sizes.sm,
    color: colors.textMuted,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs,
    gap: spacing.md,
  },
  salaryTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryLight + '50',
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  salaryText: {
    fontSize: typography.sizes.xs,
    color: colors.primaryDark,
    fontWeight: typography.weights.semibold,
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
