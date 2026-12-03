import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, spacing, typography, radius, shadows } from '../src/theme';
import { EmptyState, FormModal, Button } from '../src/components';
import {
  attendanceRepository,
  ALL_ATTENDANCE_SESSIONS,
  parseEnabledSessions,
  type StudentAttendanceSummary,
} from '../src/repositories/attendance.repository';
import { madrasaRepository, studentRepository, teacherRepository } from '../src/repositories';
import { useAuth } from '../src/features/auth/auth.context';
import { useSyncContext } from '../src/sync/sync.context';
import { useRTL } from '../src/i18n';
import { exportAttendanceSummaryPdf } from '../src/services/pdfReports';
import type {
  AttendanceSession,
  AttendanceStatus,
  MadrasaModel,
  StudentModel,
  TeacherModel,
} from '../src/database/schema';

type AttendanceTab = 'DAILY' | 'MONTHLY' | 'YEARLY';
type AttendanceTarget = 'STUDENTS' | 'TEACHERS';
const PROGRAM_PRESETS = ['Hifz', 'Nazra', 'Tajweed', 'Dars-e-Nizami', 'Primary'] as const;

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function AttendanceScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ target?: string }>();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const { backIcon, prevChevron, nextChevron, textAlign, urduTextStyle } = useRTL();
  const { madrasaId, role, user } = useAuth();
  const { refreshStats } = useSyncContext();
  const canEdit = role !== 'Viewer';
  const activeMadrasaId = madrasaId || 'default_madrasa';

  const [target, setTarget] = useState<AttendanceTarget>(
    params.target === 'TEACHERS' ? 'TEACHERS' : 'STUDENTS'
  );
  const [tab, setTab] = useState<AttendanceTab>('DAILY');
  const [madrasa, setMadrasa] = useState<MadrasaModel | null>(null);
  const [students, setStudents] = useState<StudentModel[]>([]);
  const [teachers, setTeachers] = useState<TeacherModel[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  // Enabled sessions configured for this Madrasa
  const [enabledSessions, setEnabledSessions] = useState<AttendanceSession[]>([
    'MORNING',
    'DAY',
    'NIGHT',
  ]);
  const [activeSession, setActiveSession] = useState<AttendanceSession>('MORNING');
  const [summarySessionFilter, setSummarySessionFilter] = useState<AttendanceSession | 'ALL'>('ALL');

  // Session settings modal
  const [isSessionModalOpen, setIsSessionModalOpen] = useState(false);
  const [draftSessions, setDraftSessions] = useState<AttendanceSession[]>([
    'MORNING',
    'DAY',
    'NIGHT',
  ]);
  const [savingSessions, setSavingSessions] = useState(false);

  // Program dropdown filter
  const [programFilter, setProgramFilter] = useState<string>('ALL');
  const [isProgramDropdownOpen, setIsProgramDropdownOpen] = useState(false);

  // Daily state
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [overrideFriday, setOverrideFriday] = useState(false);
  const [dailyMap, setDailyMap] = useState<Record<string, AttendanceStatus>>({});
  const [isBulkSaving, setIsBulkSaving] = useState(false);

  // Monthly / Yearly state
  const now = new Date();
  const [summaryMonth, setSummaryMonth] = useState(now.getMonth() + 1);
  const [summaryYear, setSummaryYear] = useState(now.getFullYear());
  const [summaryMap, setSummaryMap] = useState<Record<string, StudentAttendanceSummary>>({});
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const dateKey = toDateKey(selectedDate);
  const isToday = dateKey === toDateKey(new Date());
  const isFriday = selectedDate.getDay() === 5;

  const translateProgram = (prog?: string) => {
    if (!prog || prog === 'ALL') return t('students.allPrograms');
    const key = `students.programs.${prog}`;
    const res = t(key);
    return res === key ? prog : res;
  };

  const loadData = useCallback(async () => {
    try {
      const [madrasaData, activeStudents, activeTeachers] = await Promise.all([
        madrasaRepository.getCurrentMadrasa(activeMadrasaId),
        studentRepository.getStudentsByMadrasa(activeMadrasaId, 'ACTIVE'),
        teacherRepository.getTeachersByMadrasa(activeMadrasaId, 'ACTIVE'),
      ]);
      setMadrasa(madrasaData);
      setStudents(activeStudents);
      setTeachers(activeTeachers);

      const sessions = parseEnabledSessions(madrasaData?.attendanceSessions);
      setEnabledSessions(sessions);
      const effectiveSession = sessions.includes(activeSession) ? activeSession : sessions[0];
      if (effectiveSession !== activeSession) {
        setActiveSession(effectiveSession);
      }

      if (target === 'TEACHERS') {
        if (tab === 'DAILY') {
          const map = await attendanceRepository.getTeacherAttendanceForDate(activeMadrasaId, dateKey);
          setDailyMap(map);
        } else if (tab === 'MONTHLY') {
          const map = await attendanceRepository.getTeacherMonthlySummary(
            activeMadrasaId,
            summaryYear,
            summaryMonth
          );
          setSummaryMap(map);
        } else {
          const map = await attendanceRepository.getTeacherYearlySummary(activeMadrasaId, summaryYear);
          setSummaryMap(map);
        }
      } else {
        if (tab === 'DAILY') {
          const map = await attendanceRepository.getAttendanceForDate(
            activeMadrasaId,
            dateKey,
            effectiveSession
          );
          setDailyMap(map);
        } else if (tab === 'MONTHLY') {
          const map = await attendanceRepository.getMonthlySummary(
            activeMadrasaId,
            summaryYear,
            summaryMonth,
            summarySessionFilter
          );
          setSummaryMap(map);
        } else {
          const map = await attendanceRepository.getYearlySummary(
            activeMadrasaId,
            summaryYear,
            summarySessionFilter
          );
          setSummaryMap(map);
        }
      }
    } catch (e) {
      console.error('Failed to load attendance data:', e);
    }
  }, [
    activeMadrasaId,
    activeSession,
    dateKey,
    tab,
    target,
    summaryMonth,
    summaryYear,
    summarySessionFilter,
  ]);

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

  const filteredStudents = useMemo<StudentModel[]>(() => {
    if (target === 'TEACHERS') {
      return teachers.map((tch) => ({
        id: tch.id,
        madrasaId: tch.madrasaId,
        fullName: tch.name,
        guardianName: tch.role ? t(`teachers.roles.${tch.role}`, { defaultValue: tch.role }) : tch.subject,
        program: tch.role,
        admissionDate: tch.joiningDate || '',
        status: 'ACTIVE' as const,
        syncStatus: tch.syncStatus,
        createdAt: tch.createdAt,
        updatedAt: tch.updatedAt,
      }));
    }
    if (programFilter === 'ALL') return students;
    return students.filter((s) => s.program === programFilter);
  }, [target, teachers, students, programFilter, t]);

  const dailyCounts = useMemo(() => {
    let present = 0;
    let absent = 0;
    let leave = 0;
    let unmarked = 0;
    for (const s of filteredStudents) {
      const st = dailyMap[s.id];
      if (st === 'PRESENT') present += 1;
      else if (st === 'ABSENT') absent += 1;
      else if (st === 'LEAVE') leave += 1;
      else unmarked += 1;
    }
    return { present, absent, leave, unmarked };
  }, [filteredStudents, dailyMap]);

  const shiftDate = (deltaDays: number) => {
    const next = new Date(selectedDate);
    next.setDate(next.getDate() + deltaDays);
    setSelectedDate(next);
    setOverrideFriday(false);
  };

  const goToday = () => {
    setSelectedDate(new Date());
    setOverrideFriday(false);
  };

  const shiftMonth = (delta: number) => {
    let m = summaryMonth + delta;
    let y = summaryYear;
    if (m > 12) {
      m = 1;
      y += 1;
    } else if (m < 1) {
      m = 12;
      y -= 1;
    }
    setSummaryMonth(m);
    setSummaryYear(y);
  };

  const formatDayHeader = (d: Date) => {
    const locale = i18n.language === 'ur' ? 'ur-PK' : 'en-US';
    try {
      return d.toLocaleDateString(locale, {
        weekday: 'long',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return toDateKey(d);
    }
  };

  const monthLabel = `${t(`common.monthsShort.${summaryMonth}`)} ${summaryYear}`;
  const periodLabel = tab === 'MONTHLY' ? monthLabel : String(summaryYear);

  const handleMarkSingle = async (personId: string, status: AttendanceStatus) => {
    if (!canEdit) return;
    setDailyMap((prev) => ({ ...prev, [personId]: status }));
    try {
      if (target === 'TEACHERS') {
        await attendanceRepository.markTeacherAttendance({
          madrasaId: activeMadrasaId,
          teacherId: personId,
          date: dateKey,
          status,
        });
      } else {
        await attendanceRepository.markAttendance({
          madrasaId: activeMadrasaId,
          studentId: personId,
          date: dateKey,
          session: activeSession,
          status,
        });
      }
      await refreshStats();
    } catch (e) {
      console.error('Failed to mark attendance:', e);
      await loadData();
    }
  };

  const handleMarkAllPresent = async () => {
    if (!canEdit || filteredStudents.length === 0) return;
    setIsBulkSaving(true);
    try {
      const ids = filteredStudents.map((s) => s.id);
      if (target === 'TEACHERS') {
        await attendanceRepository.markBulkTeacherAttendance({
          madrasaId: activeMadrasaId,
          teacherIds: ids,
          date: dateKey,
          status: 'PRESENT',
        });
      } else {
        await attendanceRepository.markBulkAttendance({
          madrasaId: activeMadrasaId,
          studentIds: ids,
          date: dateKey,
          session: activeSession,
          status: 'PRESENT',
        });
      }
      setDailyMap((prev) => {
        const next = { ...prev };
        for (const id of ids) next[id] = 'PRESENT';
        return next;
      });
      await refreshStats();
    } catch (e) {
      console.error('Failed to mark all present:', e);
      Alert.alert(t('common.error'), t('common.genericError'));
    } finally {
      setIsBulkSaving(false);
    }
  };

  const handleOpenSessionSettings = () => {
    setDraftSessions([...enabledSessions]);
    setIsSessionModalOpen(true);
  };

  const toggleDraftSession = (sess: AttendanceSession) => {
    setDraftSessions((prev) => {
      if (prev.includes(sess)) {
        if (prev.length === 1) return prev;
        return prev.filter((s) => s !== sess);
      }
      return ALL_ATTENDANCE_SESSIONS.filter((s) => s === sess || prev.includes(s));
    });
  };

  const handleSaveSessions = async () => {
    if (!madrasa) {
      setIsSessionModalOpen(false);
      return;
    }
    setSavingSessions(true);
    try {
      const serialized = draftSessions.join(',');
      await madrasaRepository.save({
        ...madrasa,
        attendanceSessions: serialized,
        updatedBy: user?.uid,
      });
      setEnabledSessions(draftSessions);
      if (!draftSessions.includes(activeSession)) {
        setActiveSession(draftSessions[0]);
      }
      setIsSessionModalOpen(false);
      await refreshStats();
    } catch (e) {
      console.error('Failed to save sessions:', e);
      Alert.alert(t('common.error'), t('common.genericError'));
    } finally {
      setSavingSessions(false);
    }
  };

  const handleExportPdf = async () => {
    setIsExportingPdf(true);
    try {
      await exportAttendanceSummaryPdf({
        madrasa,
        periodLabel,
        sessionLabel: t(`attendance.sessions.${summarySessionFilter}`),
        students: filteredStudents,
        summaryMap,
      });
    } catch (e) {
      console.error('Failed to export attendance PDF:', e);
      Alert.alert(t('common.error'), t('reports.pdfError'));
    } finally {
      setIsExportingPdf(false);
    }
  };

  const renderDailyRow = ({ item, index }: { item: StudentModel; index: number }) => {
    const status = dailyMap[item.id];
    const isPresent = status === 'PRESENT';
    const isAbsent = status === 'ABSENT';
    const isLeave = status === 'LEAVE';

    return (
      <View
        style={[
          styles.tableRow,
          isPresent && styles.rowPresent,
          isAbsent && styles.rowAbsent,
          isLeave && styles.rowLeave,
        ]}
      >
        <View
          style={[
            styles.serialCell,
            isPresent && styles.serialPresent,
            isAbsent && styles.serialAbsent,
            isLeave && styles.serialLeave,
          ]}
        >
          <Text
            style={[
              styles.serialText,
              isPresent && styles.serialTextPresent,
              isAbsent && styles.serialTextAbsent,
              isLeave && styles.serialTextLeave,
            ]}
          >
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

        <View style={styles.actionCell}>
          <TouchableOpacity
            style={[
              styles.statusBtn,
              isPresent ? styles.btnPresentActive : styles.btnPresentIdle,
            ]}
            onPress={() => handleMarkSingle(item.id, 'PRESENT')}
            disabled={!canEdit}
            activeOpacity={0.75}
          >
            <Text style={[styles.statusBtnText, isPresent && styles.statusBtnTextActive]}>
              {t('attendance.shortP')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.statusBtn,
              isAbsent ? styles.btnAbsentActive : styles.btnAbsentIdle,
            ]}
            onPress={() => handleMarkSingle(item.id, 'ABSENT')}
            disabled={!canEdit}
            activeOpacity={0.75}
          >
            <Text style={[styles.statusBtnText, isAbsent && styles.statusBtnTextActive]}>
              {t('attendance.shortA')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.statusBtn,
              isLeave ? styles.btnLeaveActive : styles.btnLeaveIdle,
            ]}
            onPress={() => handleMarkSingle(item.id, 'LEAVE')}
            disabled={!canEdit}
            activeOpacity={0.75}
          >
            <Text style={[styles.statusBtnText, isLeave && styles.statusBtnTextActive]}>
              {t('attendance.shortL')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderSummaryRow = ({ item, index }: { item: StudentModel; index: number }) => {
    const st = summaryMap[item.id] || {
      present: 0,
      absent: 0,
      leave: 0,
      totalMarked: 0,
      percentage: 0,
    };
    const pctBg =
      st.totalMarked === 0
        ? colors.surfaceSubtle
        : st.percentage >= 80
        ? colors.successLight
        : st.percentage >= 60
        ? colors.warningLight
        : colors.errorLight;
    const pctColor =
      st.totalMarked === 0
        ? colors.textSecondary
        : st.percentage >= 80
        ? '#15803D'
        : st.percentage >= 60
        ? '#B45309'
        : '#B91C1C';

    return (
      <View style={styles.tableRow}>
        <View style={styles.serialCell}>
          <Text style={styles.serialText}>{index + 1}</Text>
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

        <View style={styles.summaryStatsCell}>
          <Text style={styles.summaryPresent}>{st.present}</Text>
          <Text style={styles.summaryAbsent}>{st.absent}</Text>
          <Text style={styles.summaryLeave}>{st.leave}</Text>
          <View style={[styles.pctBadge, { backgroundColor: pctBg }]}>
            <Text style={[styles.pctText, { color: pctColor }]}>
              {st.totalMarked > 0 ? `${st.percentage}%` : '—'}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {/* Top Emerald Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 8, 16) }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.headerIconBtn}>
            <Ionicons name={backIcon} size={22} color={colors.textInverse} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, urduTextStyle]}>{t('attendance.title')}</Text>
          {canEdit ? (
            <TouchableOpacity onPress={handleOpenSessionSettings} style={styles.headerIconBtn}>
              <Ionicons name="options-outline" size={20} color={colors.textInverse} />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 38 }} />
          )}
        </View>

        {/* Target Switcher: Students | Teachers */}
        <View style={[styles.modeBar, { marginBottom: spacing.xs }]}>
          {(['STUDENTS', 'TEACHERS'] as const).map((tgt) => {
            const active = target === tgt;
            return (
              <TouchableOpacity
                key={tgt}
                style={[styles.modeBtn, active && styles.modeBtnActive]}
                onPress={() => setTarget(tgt)}
              >
                <Text style={[styles.modeBtnText, active && styles.modeBtnTextActive, urduTextStyle]}>
                  {tgt === 'STUDENTS' ? t('students.title') : t('teachers.title')}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Segmented Mode Switcher: Daily | Monthly | Yearly */}
        <View style={styles.modeBar}>
          {(['DAILY', 'MONTHLY', 'YEARLY'] as const).map((m) => {
            const active = tab === m;
            return (
              <TouchableOpacity
                key={m}
                style={[styles.modeBtn, active && styles.modeBtnActive]}
                onPress={() => setTab(m)}
              >
                <Text style={[styles.modeBtnText, active && styles.modeBtnTextActive, urduTextStyle]}>
                  {t(`attendance.${m.toLowerCase()}`)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Date / Period Navigator Strip */}
      <View style={styles.navBar}>
        {tab === 'DAILY' ? (
          <>
            <TouchableOpacity onPress={() => shiftDate(-1)} style={styles.navArrow}>
              <Ionicons name={prevChevron} size={20} color={colors.primary} />
            </TouchableOpacity>
            <View style={styles.navCenter}>
              <Text style={[styles.navDateText, urduTextStyle]}>{formatDayHeader(selectedDate)}</Text>
              {!isToday && (
                <TouchableOpacity onPress={goToday} style={styles.todayChip}>
                  <Text style={styles.todayChipText}>{t('attendance.today')}</Text>
                </TouchableOpacity>
              )}
            </View>
            <TouchableOpacity onPress={() => shiftDate(1)} style={styles.navArrow}>
              <Ionicons name={nextChevron} size={20} color={colors.primary} />
            </TouchableOpacity>
          </>
        ) : (
          <>
            <TouchableOpacity
              onPress={() =>
                tab === 'MONTHLY' ? shiftMonth(-1) : setSummaryYear((y) => y - 1)
              }
              style={styles.navArrow}
            >
              <Ionicons name={prevChevron} size={20} color={colors.primary} />
            </TouchableOpacity>
            <Text style={[styles.navDateText, urduTextStyle]}>{periodLabel}</Text>
            <TouchableOpacity
              onPress={() =>
                tab === 'MONTHLY' ? shiftMonth(1) : setSummaryYear((y) => y + 1)
              }
              style={styles.navArrow}
            >
              <Ionicons name={nextChevron} size={20} color={colors.primary} />
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* Controls Strip: Session Pills + Program Dropdown */}
      <View style={styles.controlsWrap}>
        {target === 'STUDENTS' && (
        <View style={styles.sessionRow}>
          {tab === 'DAILY'
            ? enabledSessions.map((sess) => {
                const active = activeSession === sess;
                return (
                  <TouchableOpacity
                    key={sess}
                    style={[styles.sessionPill, active && styles.sessionPillActive]}
                    onPress={() => setActiveSession(sess)}
                  >
                    <Ionicons
                      name={
                        sess === 'MORNING'
                          ? 'sunny-outline'
                          : sess === 'DAY'
                          ? 'partly-sunny-outline'
                          : 'moon-outline'
                      }
                      size={14}
                      color={active ? colors.textInverse : colors.primary}
                    />
                    <Text
                      style={[
                        styles.sessionPillText,
                        active && styles.sessionPillTextActive,
                        urduTextStyle,
                      ]}
                    >
                      {t(`attendance.sessions.${sess}`)}
                    </Text>
                  </TouchableOpacity>
                );
              })
            : (['ALL', ...enabledSessions] as const).map((sess) => {
                const active = summarySessionFilter === sess;
                return (
                  <TouchableOpacity
                    key={sess}
                    style={[styles.sessionPill, active && styles.sessionPillActive]}
                    onPress={() => setSummarySessionFilter(sess)}
                  >
                    <Text
                      style={[
                        styles.sessionPillText,
                        active && styles.sessionPillTextActive,
                        urduTextStyle,
                      ]}
                    >
                      {t(`attendance.sessions.${sess}`)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
        </View>
        )}

        <View style={styles.filterActionRow}>
          {target === 'STUDENTS' ? (
          <TouchableOpacity
            style={styles.programDropdownBtn}
            onPress={() => setIsProgramDropdownOpen((v) => !v)}
            activeOpacity={0.8}
          >
            <Ionicons name="school-outline" size={15} color={colors.primary} />
            <Text style={[styles.programDropdownText, urduTextStyle]} numberOfLines={1}>
              {translateProgram(programFilter)}
            </Text>
            <Ionicons
              name={isProgramDropdownOpen ? 'chevron-up' : 'chevron-down'}
              size={15}
              color={colors.textSecondary}
            />
          </TouchableOpacity>
          ) : (
            <View style={{ flex: 1 }} />
          )}

          {tab === 'DAILY' && canEdit && (!isFriday || overrideFriday) && filteredStudents.length > 0 ? (
            <TouchableOpacity
              style={styles.allPresentBtn}
              onPress={handleMarkAllPresent}
              disabled={isBulkSaving}
              activeOpacity={0.8}
            >
              {isBulkSaving ? (
                <ActivityIndicator size="small" color={colors.textInverse} />
              ) : (
                <>
                  <Ionicons name="checkmark-done-outline" size={16} color={colors.textInverse} />
                  <Text style={[styles.allPresentText, urduTextStyle]}>
                    {t('attendance.markAllPresent')}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          ) : tab !== 'DAILY' ? (
            <TouchableOpacity
              style={styles.pdfBtn}
              onPress={handleExportPdf}
              disabled={isExportingPdf}
              activeOpacity={0.8}
            >
              {isExportingPdf ? (
                <ActivityIndicator size="small" color={colors.textInverse} />
              ) : (
                <>
                  <Ionicons name="document-text-outline" size={16} color={colors.textInverse} />
                  <Text style={[styles.allPresentText, urduTextStyle]}>
                    {tab === 'MONTHLY'
                      ? t('attendance.downloadMonthlyPdf')
                      : t('attendance.downloadYearlyPdf')}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          ) : null}
        </View>

        {isProgramDropdownOpen && (
          <View style={styles.dropdownMenu}>
            {(['ALL', ...PROGRAM_PRESETS] as const).map((prog) => {
              const selected = programFilter === prog;
              return (
                <TouchableOpacity
                  key={prog}
                  style={[styles.dropdownItem, selected && styles.dropdownItemActive]}
                  onPress={() => {
                    setProgramFilter(prog);
                    setIsProgramDropdownOpen(false);
                  }}
                >
                  <Text
                    style={[
                      styles.dropdownItemText,
                      selected && styles.dropdownItemTextActive,
                      urduTextStyle,
                    ]}
                  >
                    {translateProgram(prog)}
                  </Text>
                  {selected && <Ionicons name="checkmark" size={16} color={colors.primary} />}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>

      {/* Main Content */}
      {tab === 'DAILY' && isFriday && !overrideFriday ? (
        <View style={styles.fridayContainer}>
          <View style={styles.fridayCard}>
            <View style={styles.fridayIconWrap}>
              <Ionicons name="moon" size={32} color={colors.primary} />
            </View>
            <Text style={[styles.fridayTitle, urduTextStyle]}>
              {t('attendance.fridayOffTitle')}
            </Text>
            <Text style={[styles.fridayDesc, urduTextStyle]}>
              {t('attendance.fridayOffDesc')}
            </Text>
            {canEdit && (
              <TouchableOpacity
                style={styles.overrideBtn}
                onPress={() => setOverrideFriday(true)}
              >
                <Text style={[styles.overrideBtnText, urduTextStyle]}>
                  {t('attendance.overrideFriday')}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      ) : (
        <>
          {/* Daily Summary Strip */}
          {tab === 'DAILY' && (
            <View style={styles.summaryStrip}>
              <View style={[styles.stripPill, { backgroundColor: colors.successLight }]}>
                <View style={[styles.dot, { backgroundColor: colors.success }]} />
                <Text style={[styles.stripText, { color: '#15803D' }, urduTextStyle]}>
                  {t('attendance.present')}: {dailyCounts.present}
                </Text>
              </View>
              <View style={[styles.stripPill, { backgroundColor: colors.errorLight }]}>
                <View style={[styles.dot, { backgroundColor: colors.error }]} />
                <Text style={[styles.stripText, { color: '#B91C1C' }, urduTextStyle]}>
                  {t('attendance.absent')}: {dailyCounts.absent}
                </Text>
              </View>
              <View style={[styles.stripPill, { backgroundColor: colors.warningLight }]}>
                <View style={[styles.dot, { backgroundColor: colors.warning }]} />
                <Text style={[styles.stripText, { color: '#B45309' }, urduTextStyle]}>
                  {t('attendance.leave')}: {dailyCounts.leave}
                </Text>
              </View>
              <View style={[styles.stripPill, { backgroundColor: colors.surfaceSubtle }]}>
                <View style={[styles.dot, { backgroundColor: colors.textMuted }]} />
                <Text style={[styles.stripText, { color: colors.textSecondary }, urduTextStyle]}>
                  {t('attendance.unmarked')}: {dailyCounts.unmarked}
                </Text>
              </View>
            </View>
          )}

          {/* Table Column Header */}
          <View style={styles.tableHeader}>
            <Text style={[styles.thText, { width: 32, textAlign: 'center' }]}>
              {t('attendance.colSerial')}
            </Text>
            <Text style={[styles.thText, { flex: 1, marginStart: 8, textAlign }, urduTextStyle]}>
              {t('attendance.colStudent')}
            </Text>
            {tab === 'DAILY' ? (
              <View style={styles.actionCell}>
                <Text style={[styles.thText, { width: 34, textAlign: 'center' }]}>
                  {t('attendance.shortP')}
                </Text>
                <Text style={[styles.thText, { width: 34, textAlign: 'center' }]}>
                  {t('attendance.shortA')}
                </Text>
                <Text style={[styles.thText, { width: 34, textAlign: 'center' }]}>
                  {t('attendance.shortL')}
                </Text>
              </View>
            ) : (
              <View style={styles.summaryStatsCell}>
                <Text style={[styles.thText, { width: 26, textAlign: 'center' }]}>
                  {t('attendance.shortP')}
                </Text>
                <Text style={[styles.thText, { width: 26, textAlign: 'center' }]}>
                  {t('attendance.shortA')}
                </Text>
                <Text style={[styles.thText, { width: 26, textAlign: 'center' }]}>
                  {t('attendance.shortL')}
                </Text>
                <Text style={[styles.thText, { width: 44, textAlign: 'center' }]}>
                  {t('attendance.colPercent')}
                </Text>
              </View>
            )}
          </View>

          <FlatList
            data={filteredStudents}
            keyExtractor={(item) => item.id}
            renderItem={tab === 'DAILY' ? renderDailyRow : renderSummaryRow}
            contentContainerStyle={[
              styles.listContent,
              { paddingBottom: Math.max(insets.bottom + 24, 32) },
            ]}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={colors.primary}
              />
            }
            ListEmptyComponent={
              <EmptyState
                icon="people-outline"
                title={t('attendance.noActiveStudents')}
                description={t('attendance.noActiveStudentsDesc')}
              />
            }
          />
        </>
      )}

      {/* Session Settings Modal */}
      <FormModal
        visible={isSessionModalOpen}
        onClose={() => setIsSessionModalOpen(false)}
        title={t('attendance.sessionSettingsTitle')}
      >
        <Text style={[styles.modalHint, { textAlign }, urduTextStyle]}>
          {t('attendance.sessionSettingsHint')}
        </Text>
        <View style={styles.sessionOptionList}>
          {ALL_ATTENDANCE_SESSIONS.map((sess) => {
            const checked = draftSessions.includes(sess);
            return (
              <TouchableOpacity
                key={sess}
                style={[styles.sessionOptionRow, checked && styles.sessionOptionRowActive]}
                onPress={() => toggleDraftSession(sess)}
                activeOpacity={0.8}
              >
                <View style={styles.sessionOptionLeft}>
                  <Ionicons
                    name={
                      sess === 'MORNING'
                        ? 'sunny-outline'
                        : sess === 'DAY'
                        ? 'partly-sunny-outline'
                        : 'moon-outline'
                    }
                    size={20}
                    color={checked ? colors.primary : colors.textSecondary}
                  />
                  <Text
                    style={[
                      styles.sessionOptionText,
                      checked && styles.sessionOptionTextActive,
                      urduTextStyle,
                    ]}
                  >
                    {t(`attendance.sessions.${sess}`)}
                  </Text>
                </View>
                <Ionicons
                  name={checked ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={checked ? colors.primary : colors.textMuted}
                />
              </TouchableOpacity>
            );
          })}
        </View>
        <Button
          title={t('common.save')}
          onPress={handleSaveSessions}
          loading={savingSessions}
          style={{ marginTop: spacing.lg, width: '100%' }}
        />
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  headerIconBtn: {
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
  modeBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: radius.full,
    padding: 3,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: radius.full,
    alignItems: 'center',
  },
  modeBtnActive: {
    backgroundColor: colors.surface,
  },
  modeBtnText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: 'rgba(255,255,255,0.88)',
  },
  modeBtnTextActive: {
    color: colors.primaryDark,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.sm,
  },
  navArrow: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
  },
  navCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  navDateText: {
    fontSize: typography.sizes.sm + 1,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  todayChip: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  todayChipText: {
    fontSize: 11,
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  controlsWrap: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    gap: spacing.xs + 2,
  },
  sessionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  sessionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sessionPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  sessionPillText: {
    fontSize: typography.sizes.xs + 1,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  sessionPillTextActive: {
    color: colors.textInverse,
  },
  filterActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  programDropdownBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 8,
  },
  programDropdownText: {
    flex: 1,
    fontSize: typography.sizes.xs + 1,
    fontWeight: typography.weights.semibold,
    color: colors.text,
  },
  allPresentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.success,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  pdfBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  allPresentText: {
    fontSize: typography.sizes.xs + 1,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  dropdownMenu: {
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
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  dropdownItemActive: {
    backgroundColor: colors.primaryLight,
  },
  dropdownItemText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
  },
  dropdownItemTextActive: {
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
  summaryStrip: {
    flexDirection: 'row',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    gap: spacing.xs,
  },
  stripPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 6,
    borderRadius: radius.md,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  stripText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
  },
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
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    textTransform: 'uppercase',
  },
  listContent: {
    paddingHorizontal: spacing.md,
  },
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
  rowPresent: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
  },
  rowAbsent: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  serialCell: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serialPresent: {
    backgroundColor: '#BBF7D0',
  },
  serialAbsent: {
    backgroundColor: '#FECACA',
  },
  serialLeave: {
    backgroundColor: '#FDE68A',
  },
  rowLeave: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  serialText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
  },
  serialTextPresent: {
    color: '#15803D',
  },
  serialTextAbsent: {
    color: '#B91C1C',
  },
  serialTextLeave: {
    color: '#B45309',
  },
  studentCell: {
    flex: 1,
    marginHorizontal: 10,
  },
  studentName: {
    fontSize: typography.sizes.sm + 1,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  fatherName: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 1,
  },
  actionCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  btnPresentIdle: {
    backgroundColor: colors.surface,
    borderColor: '#86EFAC',
  },
  btnPresentActive: {
    backgroundColor: colors.success,
    borderColor: '#0F766E',
  },
  btnAbsentIdle: {
    backgroundColor: colors.surface,
    borderColor: '#FCA5A5',
  },
  btnAbsentActive: {
    backgroundColor: colors.error,
    borderColor: '#B91C1C',
  },
  btnLeaveIdle: {
    backgroundColor: colors.surface,
    borderColor: '#FCD34D',
  },
  btnLeaveActive: {
    backgroundColor: colors.warning,
    borderColor: '#B45309',
  },
  statusBtnText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
  },
  statusBtnTextActive: {
    color: colors.textInverse,
  },
  summaryStatsCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  summaryLeave: {
    width: 26,
    textAlign: 'center',
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: '#B45309',
  },
  summaryPresent: {
    width: 30,
    textAlign: 'center',
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: '#15803D',
  },
  summaryAbsent: {
    width: 30,
    textAlign: 'center',
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: '#B91C1C',
  },
  pctBadge: {
    width: 48,
    paddingVertical: 4,
    borderRadius: radius.full,
    alignItems: 'center',
  },
  pctText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
  },
  fridayContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  fridayCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.primaryLight,
    ...shadows.sm,
  },
  fridayIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  fridayTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
    textAlign: 'center',
  },
  fridayDesc: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  overrideBtn: {
    marginTop: spacing.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  overrideBtnText: {
    fontSize: typography.sizes.xs + 1,
    fontWeight: typography.weights.semibold,
    color: colors.primaryDark,
  },
  modalHint: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  sessionOptionList: {
    gap: spacing.sm,
  },
  sessionOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  sessionOptionRowActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  sessionOptionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sessionOptionText: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.medium,
    color: colors.textSecondary,
  },
  sessionOptionTextActive: {
    fontWeight: typography.weights.bold,
    color: colors.primaryDark,
  },
});
