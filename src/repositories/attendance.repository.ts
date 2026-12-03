import * as Crypto from 'expo-crypto';
import { getDatabase } from '../database/connection';
import { enqueueSyncOperation } from '../sync/queue';
import type {
  AttendanceSession,
  AttendanceStatus,
  StudentAttendanceModel,
} from '../database/schema';

export const ALL_ATTENDANCE_SESSIONS: AttendanceSession[] = ['MORNING', 'DAY', 'NIGHT'];

export function parseEnabledSessions(raw?: string | null): AttendanceSession[] {
  if (!raw) return [...ALL_ATTENDANCE_SESSIONS];
  const parsed = raw
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s): s is AttendanceSession =>
      s === 'MORNING' || s === 'DAY' || s === 'NIGHT'
    );
  return parsed.length > 0 ? parsed : ['MORNING'];
}

export interface StudentAttendanceSummary {
  studentId: string;
  present: number;
  absent: number;
  leave: number;
  totalMarked: number;
  percentage: number;
}

export class AttendanceRepository {
  async markAttendance(params: {
    madrasaId: string;
    studentId: string;
    date: string;
    session?: AttendanceSession;
    status: AttendanceStatus;
    note?: string;
  }): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const session: AttendanceSession = params.session || 'MORNING';

    await db.withTransactionAsync(async () => {
      const existing = await db.getFirstAsync<StudentAttendanceModel>(
        `SELECT * FROM student_attendance
         WHERE madrasaId = ? AND studentId = ? AND date = ? AND session = ?;`,
        params.madrasaId,
        params.studentId,
        params.date,
        session
      );

      if (existing) {
        await db.runAsync(
          `UPDATE student_attendance
           SET status = ?, note = ?, syncStatus = 'PENDING', updatedAt = ?
           WHERE id = ?;`,
          params.status,
          params.note || null,
          now,
          existing.id
        );
        await enqueueSyncOperation(
          'student_attendance',
          existing.id,
          'UPDATE',
          {
            ...existing,
            session,
            status: params.status,
            note: params.note || undefined,
            updatedAt: now,
          },
          db
        );
      } else {
        const id = Crypto.randomUUID();
        await db.runAsync(
          `INSERT INTO student_attendance (
            id, madrasaId, studentId, date, session, status, note, syncStatus, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?);`,
          id,
          params.madrasaId,
          params.studentId,
          params.date,
          session,
          params.status,
          params.note || null,
          now,
          now
        );
        await enqueueSyncOperation(
          'student_attendance',
          id,
          'INSERT',
          {
            id,
            madrasaId: params.madrasaId,
            studentId: params.studentId,
            date: params.date,
            session,
            status: params.status,
            note: params.note || undefined,
            createdAt: now,
            updatedAt: now,
          },
          db
        );
      }
    });
  }

  /**
   * 1-tap Mark All Present (or Absent) inside a single fast SQLite transaction.
   */
  async markBulkAttendance(params: {
    madrasaId: string;
    studentIds: string[];
    date: string;
    session: AttendanceSession;
    status: AttendanceStatus;
  }): Promise<void> {
    if (params.studentIds.length === 0) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.withTransactionAsync(async () => {
      for (const studentId of params.studentIds) {
        const existing = await db.getFirstAsync<StudentAttendanceModel>(
          `SELECT * FROM student_attendance
           WHERE madrasaId = ? AND studentId = ? AND date = ? AND session = ?;`,
          params.madrasaId,
          studentId,
          params.date,
          params.session
        );
        if (existing) {
          await db.runAsync(
            `UPDATE student_attendance SET status = ?, syncStatus = 'PENDING', updatedAt = ? WHERE id = ?;`,
            params.status,
            now,
            existing.id
          );
          await enqueueSyncOperation(
            'student_attendance',
            existing.id,
            'UPDATE',
            { ...existing, session: params.session, status: params.status, updatedAt: now },
            db
          );
        } else {
          const id = Crypto.randomUUID();
          await db.runAsync(
            `INSERT INTO student_attendance (
              id, madrasaId, studentId, date, session, status, note, syncStatus, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, NULL, 'PENDING', ?, ?);`,
            id,
            params.madrasaId,
            studentId,
            params.date,
            params.session,
            params.status,
            now,
            now
          );
          await enqueueSyncOperation(
            'student_attendance',
            id,
            'INSERT',
            {
              id,
              madrasaId: params.madrasaId,
              studentId,
              date: params.date,
              session: params.session,
              status: params.status,
              createdAt: now,
              updatedAt: now,
            },
            db
          );
        }
      }
    });
  }

  async getAttendanceForDate(
    madrasaId: string,
    date: string,
    session: AttendanceSession = 'MORNING'
  ): Promise<Record<string, AttendanceStatus>> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<StudentAttendanceModel>(
      `SELECT * FROM student_attendance WHERE madrasaId = ? AND date = ? AND session = ?;`,
      madrasaId,
      date,
      session
    );
    const map: Record<string, AttendanceStatus> = {};
    for (const r of rows) {
      map[r.studentId] = r.status;
    }
    return map;
  }

  private async getSummaryByPrefix(
    madrasaId: string,
    datePrefix: string,
    session?: AttendanceSession | 'ALL'
  ): Promise<Record<string, StudentAttendanceSummary>> {
    const db = await getDatabase();
    const pattern = `${datePrefix}%`;
    const filterSession = session && session !== 'ALL';

    const rows = filterSession
      ? await db.getAllAsync<{ studentId: string; status: AttendanceStatus; cnt: number }>(
          `SELECT studentId, status, COUNT(*) as cnt
           FROM student_attendance
           WHERE madrasaId = ? AND date LIKE ? AND session = ?
           GROUP BY studentId, status;`,
          madrasaId,
          pattern,
          session
        )
      : await db.getAllAsync<{ studentId: string; status: AttendanceStatus; cnt: number }>(
          `SELECT studentId, status, COUNT(*) as cnt
           FROM student_attendance
           WHERE madrasaId = ? AND date LIKE ?
           GROUP BY studentId, status;`,
          madrasaId,
          pattern
        );

    const map: Record<string, StudentAttendanceSummary> = {};
    for (const r of rows) {
      if (!map[r.studentId]) {
        map[r.studentId] = {
          studentId: r.studentId,
          present: 0,
          absent: 0,
          leave: 0,
          totalMarked: 0,
          percentage: 0,
        };
      }
      if (r.status === 'PRESENT') map[r.studentId].present = r.cnt;
      if (r.status === 'ABSENT') map[r.studentId].absent = r.cnt;
      if (r.status === 'LEAVE') map[r.studentId].leave = r.cnt;
    }

    for (const entry of Object.values(map)) {
      entry.totalMarked = entry.present + entry.absent + entry.leave;
      entry.percentage =
        entry.totalMarked > 0 ? Math.round((entry.present / entry.totalMarked) * 100) : 0;
    }
    return map;
  }

  async getMonthlySummary(
    madrasaId: string,
    year: number,
    month: number,
    session?: AttendanceSession | 'ALL'
  ): Promise<Record<string, StudentAttendanceSummary>> {
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    return await this.getSummaryByPrefix(madrasaId, prefix, session);
  }

  async getYearlySummary(
    madrasaId: string,
    year: number,
    session?: AttendanceSession | 'ALL'
  ): Promise<Record<string, StudentAttendanceSummary>> {
    return await this.getSummaryByPrefix(madrasaId, String(year), session);
  }

  async getStudentMonthlySummary(
    madrasaId: string,
    studentId: string,
    year: number,
    month: number
  ): Promise<StudentAttendanceSummary> {
    const all = await this.getMonthlySummary(madrasaId, year, month, 'ALL');
    return (
      all[studentId] || {
        studentId,
        present: 0,
        absent: 0,
        leave: 0,
        totalMarked: 0,
        percentage: 0,
      }
    );
  }

  async getStudentYearlySummary(
    madrasaId: string,
    studentId: string,
    year: number
  ): Promise<StudentAttendanceSummary> {
    const all = await this.getYearlySummary(madrasaId, year, 'ALL');
    return (
      all[studentId] || {
        studentId,
        present: 0,
        absent: 0,
        leave: 0,
        totalMarked: 0,
        percentage: 0,
      }
    );
  }

  // =========================================================================
  // TEACHER / STAFF ATTENDANCE (Daily, Bulk, Monthly, Yearly)
  // =========================================================================

  async markTeacherAttendance(params: {
    madrasaId: string;
    teacherId: string;
    date: string;
    status: AttendanceStatus;
    note?: string;
  }): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.withTransactionAsync(async () => {
      const existing = await db.getFirstAsync<{ id: string }>(
        `SELECT id FROM teacher_attendance WHERE madrasaId = ? AND teacherId = ? AND date = ?;`,
        params.madrasaId,
        params.teacherId,
        params.date
      );

      if (existing) {
        await db.runAsync(
          `UPDATE teacher_attendance SET status = ?, note = ?, syncStatus = 'PENDING', updatedAt = ? WHERE id = ?;`,
          params.status,
          params.note || null,
          now,
          existing.id
        );
        await enqueueSyncOperation(
          'teacher_attendance',
          existing.id,
          'UPDATE',
          {
            id: existing.id,
            madrasaId: params.madrasaId,
            teacherId: params.teacherId,
            date: params.date,
            status: params.status,
            note: params.note || undefined,
            updatedAt: now,
          },
          db
        );
      } else {
        const id = Crypto.randomUUID();
        await db.runAsync(
          `INSERT INTO teacher_attendance (id, madrasaId, teacherId, date, status, note, syncStatus, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, ?);`,
          id,
          params.madrasaId,
          params.teacherId,
          params.date,
          params.status,
          params.note || null,
          now,
          now
        );
        await enqueueSyncOperation(
          'teacher_attendance',
          id,
          'INSERT',
          {
            id,
            madrasaId: params.madrasaId,
            teacherId: params.teacherId,
            date: params.date,
            status: params.status,
            note: params.note || undefined,
            createdAt: now,
            updatedAt: now,
          },
          db
        );
      }
    });
  }

  async markBulkTeacherAttendance(params: {
    madrasaId: string;
    teacherIds: string[];
    date: string;
    status: AttendanceStatus;
  }): Promise<void> {
    if (params.teacherIds.length === 0) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.withTransactionAsync(async () => {
      for (const teacherId of params.teacherIds) {
        const existing = await db.getFirstAsync<{ id: string }>(
          `SELECT id FROM teacher_attendance WHERE madrasaId = ? AND teacherId = ? AND date = ?;`,
          params.madrasaId,
          teacherId,
          params.date
        );
        if (existing) {
          await db.runAsync(
            `UPDATE teacher_attendance SET status = ?, syncStatus = 'PENDING', updatedAt = ? WHERE id = ?;`,
            params.status,
            now,
            existing.id
          );
          await enqueueSyncOperation(
            'teacher_attendance',
            existing.id,
            'UPDATE',
            {
              id: existing.id,
              madrasaId: params.madrasaId,
              teacherId,
              date: params.date,
              status: params.status,
              updatedAt: now,
            },
            db
          );
        } else {
          const id = Crypto.randomUUID();
          await db.runAsync(
            `INSERT INTO teacher_attendance (id, madrasaId, teacherId, date, status, note, syncStatus, createdAt, updatedAt)
             VALUES (?, ?, ?, ?, ?, NULL, 'PENDING', ?, ?);`,
            id,
            params.madrasaId,
            teacherId,
            params.date,
            params.status,
            now,
            now
          );
          await enqueueSyncOperation(
            'teacher_attendance',
            id,
            'INSERT',
            {
              id,
              madrasaId: params.madrasaId,
              teacherId,
              date: params.date,
              status: params.status,
              createdAt: now,
              updatedAt: now,
            },
            db
          );
        }
      }
    });
  }

  async getTeacherAttendanceForDate(
    madrasaId: string,
    date: string
  ): Promise<Record<string, AttendanceStatus>> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ teacherId: string; status: AttendanceStatus }>(
      `SELECT teacherId, status FROM teacher_attendance WHERE madrasaId = ? AND date = ?;`,
      madrasaId,
      date
    );
    const map: Record<string, AttendanceStatus> = {};
    for (const r of rows) map[r.teacherId] = r.status;
    return map;
  }

  private async getTeacherSummaryByPrefix(
    madrasaId: string,
    datePrefix: string
  ): Promise<Record<string, StudentAttendanceSummary>> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ teacherId: string; status: AttendanceStatus; cnt: number }>(
      `SELECT teacherId, status, COUNT(*) as cnt
       FROM teacher_attendance
       WHERE madrasaId = ? AND date LIKE ?
       GROUP BY teacherId, status;`,
      madrasaId,
      `${datePrefix}%`
    );
    const map: Record<string, StudentAttendanceSummary> = {};
    for (const r of rows) {
      if (!map[r.teacherId]) {
        map[r.teacherId] = {
          studentId: r.teacherId,
          present: 0,
          absent: 0,
          leave: 0,
          totalMarked: 0,
          percentage: 0,
        };
      }
      if (r.status === 'PRESENT') map[r.teacherId].present = r.cnt;
      if (r.status === 'ABSENT') map[r.teacherId].absent = r.cnt;
      if (r.status === 'LEAVE') map[r.teacherId].leave = r.cnt;
    }
    for (const entry of Object.values(map)) {
      entry.totalMarked = entry.present + entry.absent + entry.leave;
      entry.percentage =
        entry.totalMarked > 0 ? Math.round((entry.present / entry.totalMarked) * 100) : 0;
    }
    return map;
  }

  async getTeacherMonthlySummary(
    madrasaId: string,
    year: number,
    month: number
  ): Promise<Record<string, StudentAttendanceSummary>> {
    return await this.getTeacherSummaryByPrefix(
      madrasaId,
      `${year}-${String(month).padStart(2, '0')}`
    );
  }

  async getTeacherYearlySummary(
    madrasaId: string,
    year: number
  ): Promise<Record<string, StudentAttendanceSummary>> {
    return await this.getTeacherSummaryByPrefix(madrasaId, String(year));
  }
}

export const attendanceRepository = new AttendanceRepository();
