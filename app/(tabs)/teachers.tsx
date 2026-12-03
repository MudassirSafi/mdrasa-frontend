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
import { madrasaRepository, teacherRepository } from '../../src/repositories';
import { useAuth } from '../../src/features/auth/auth.context';
import { useSyncContext } from '../../src/sync/sync.context';
import { formatCurrency, translateValidationMessage, useRTL } from '../../src/i18n';
import type { TeacherModel } from '../../src/database/schema';
import { teacherSchema, TeacherFormData } from '../../src/features/teachers/teacher.schema';

const ROLE_PRESETS = [
  'Imam',
  'Mohtamem',
  'Head Teacher',
  'Quran Teacher',
  'Tajweed Teacher',
  'Nazra Teacher',
  'Assistant',
] as const;

export default function TeachersScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const { textAlign, urduTextStyle, forwardChevron } = useRTL();
  const { madrasaId, user, role } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const [currency, setCurrency] = useState('Rs');
  const [teachers, setTeachers] = useState<TeacherModel[]>([]);
  const [filteredTeachers, setFilteredTeachers] = useState<TeacherModel[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [isRoleDropdownOpen, setIsRoleDropdownOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Add Teacher Modal
  const [isModalVisible, setIsModalVisible] = useState(false);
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

  useFocusEffect(
    useCallback(() => {
      loadTeachers();
    }, [loadTeachers])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadTeachers();
    setRefreshing(false);
  };

  useEffect(() => {
    let list = teachers;
    if (roleFilter !== 'ALL') {
      list = list.filter((tch) => tch.role === roleFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (tch) =>
          tch.name.toLowerCase().includes(q) ||
          (tch.role && tch.role.toLowerCase().includes(q)) ||
          (tch.subject && tch.subject.toLowerCase().includes(q)) ||
          (tch.phone && tch.phone.includes(q))
      );
    }
    setFilteredTeachers(list);
  }, [searchQuery, roleFilter, teachers]);

  const translateRole = (r?: string) => {
    if (!r || r === 'ALL') return t('teachers.allRoles');
    const key = `teachers.roles.${r}`;
    const res = t(key);
    return res === key ? r : res;
  };

  const handleOpenAddModal = () => {
    setFormData({
      name: '',
      phone: '',
      role: roleFilter !== 'ALL' ? roleFilter : 'Quran Teacher',
      subject: '',
      salary: 0,
      joiningDate: new Date().toISOString().split('T')[0],
      status: 'ACTIVE',
      notes: '',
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

  return (
    <View style={styles.container}>
      {/* Top Action Bar */}
      <View style={styles.topBar}>
        <View style={styles.titleWrap}>
          <Text style={[styles.screenTitle, urduTextStyle]} numberOfLines={1}>
            {t('teachers.title')}
          </Text>
          <View style={styles.countPill}>
            <Text style={styles.countPillText}>{filteredTeachers.length}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <TouchableOpacity
            style={styles.attendancePill}
            onPress={() => router.push({ pathname: '/attendance', params: { target: 'TEACHERS' } })}
            activeOpacity={0.8}
          >
            <Ionicons name="checkmark-done-outline" size={14} color={colors.primaryDark} />
            <Text style={styles.attendancePillText} numberOfLines={1}>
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
              <Text style={styles.compactAddText} numberOfLines={1}>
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

      {/* Filter Row: Role Dropdown + Status Chips */}
      <View style={styles.filtersRow}>
        <TouchableOpacity
          style={[styles.dropdownTrigger, roleFilter !== 'ALL' && styles.dropdownTriggerActive]}
          onPress={() => setIsRoleDropdownOpen(true)}
          activeOpacity={0.8}
        >
          <Ionicons
            name="briefcase-outline"
            size={15}
            color={roleFilter !== 'ALL' ? colors.textInverse : colors.primary}
          />
          <Text
            style={[styles.dropdownText, roleFilter !== 'ALL' && styles.dropdownTextActive]}
            numberOfLines={1}
          >
            {translateRole(roleFilter)}
          </Text>
          <Ionicons
            name="chevron-down"
            size={15}
            color={roleFilter !== 'ALL' ? colors.textInverse : colors.textSecondary}
          />
        </TouchableOpacity>

        <View style={styles.statusChips}>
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
      </View>

      {/* Minimalistic Serial-Numbered Teacher List */}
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
        renderItem={({ item, index }) => (
          <TouchableOpacity
            style={[styles.teacherRow, shadows.sm]}
            activeOpacity={0.75}
            onPress={() =>
              router.push({ pathname: '/teacher-detail', params: { id: item.id } })
            }
          >
            <View
              style={[
                styles.serialBadge,
                item.status !== 'ACTIVE' && styles.serialBadgeInactive,
              ]}
            >
              <Text
                style={[
                  styles.serialText,
                  item.status !== 'ACTIVE' && styles.serialTextInactive,
                ]}
              >
                {index + 1}
              </Text>
            </View>

            <View style={styles.rowBody}>
              <Text style={[styles.teacherName, { textAlign }, urduTextStyle]} numberOfLines={1}>
                {item.name}
              </Text>
              <View style={styles.rowSubMeta}>
                {item.role ? (
                  <Text style={styles.roleTag} numberOfLines={1}>
                    {translateRole(item.role)}
                  </Text>
                ) : null}
                {item.subject ? (
                  <Text style={styles.subjectTag} numberOfLines={1}>
                    • {item.subject}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={styles.rowRight}>
              <Text style={styles.salaryBadge}>
                {formatCurrency(item.salary || 0, currency)}
              </Text>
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
            </View>
          </TouchableOpacity>
        )}
      />

      {/* Role Dropdown Modal */}
      <FormModal
        visible={isRoleDropdownOpen}
        onClose={() => setIsRoleDropdownOpen(false)}
        title={t('teachers.role')}
      >
        {(['ALL', ...ROLE_PRESETS] as const).map((r) => {
          const selected = roleFilter === r;
          return (
            <TouchableOpacity
              key={r}
              style={[styles.dropdownOption, selected && styles.dropdownOptionActive]}
              onPress={() => {
                setRoleFilter(r);
                setIsRoleDropdownOpen(false);
              }}
            >
              <Text
                style={[
                  styles.dropdownOptionText,
                  selected && styles.dropdownOptionTextActive,
                  urduTextStyle,
                ]}
              >
                {translateRole(r)}
              </Text>
              {selected && <Ionicons name="checkmark-circle" size={20} color={colors.primary} />}
            </TouchableOpacity>
          );
        })}
      </FormModal>

      {/* Add Teacher Modal */}
      <FormModal
        visible={isModalVisible}
        onClose={() => setIsModalVisible(false)}
        title={t('teachers.addTeacher')}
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
        <Text style={[styles.inputLabel, { textAlign }, urduTextStyle]}>{t('teachers.role')}</Text>
        <View style={styles.presetChips}>
          {ROLE_PRESETS.map((r) => (
            <TouchableOpacity
              key={r}
              style={[styles.presetChip, formData.role === r && styles.presetChipActive]}
              onPress={() => setFormData((p) => ({ ...p, role: r }))}
            >
              <Text
                style={[styles.presetChipText, formData.role === r && styles.presetChipTextActive]}
              >
                {translateRole(r)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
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
        <Input
          label={t('teachers.notes')}
          value={formData.notes}
          onChangeText={(val) => setFormData((p) => ({ ...p, notes: val }))}
          placeholder={t('teachers.notesPlaceholder')}
          multiline
          numberOfLines={2}
        />
        <View style={styles.modalActions}>
          <Button
            title={t('common.cancel')}
            variant="outline"
            onPress={() => setIsModalVisible(false)}
            style={{ flex: 1 }}
          />
          <Button
            title={t('common.save')}
            onPress={handleSaveTeacher}
            loading={isSubmitting}
            style={{ flex: 1 }}
          />
        </View>
      </FormModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  screenTitle: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.text,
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
  addBtn: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
  },
  attendancePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.full,
  },
  attendancePillText: {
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
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  filterChipTextActive: {
    color: colors.textInverse,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: 100,
    gap: spacing.sm,
  },
  teacherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  serialBadge: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serialBadgeInactive: {
    backgroundColor: colors.surfaceSubtle,
  },
  serialText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  serialTextInactive: {
    color: colors.textMuted,
  },
  rowBody: {
    flex: 1,
  },
  teacherName: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  rowSubMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  roleTag: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.primary,
  },
  subjectTag: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  salaryBadge: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.text,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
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
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
    borderRadius: radius.md,
    marginBottom: 4,
  },
  dropdownOptionActive: {
    backgroundColor: colors.primaryLight,
  },
  dropdownOptionText: {
    fontSize: typography.sizes.md,
    color: colors.text,
  },
  dropdownOptionTextActive: {
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  inputLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  presetChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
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
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  presetChipTextActive: {
    color: colors.textInverse,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
});
