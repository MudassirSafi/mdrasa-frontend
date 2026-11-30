import * as Crypto from 'expo-crypto';
import { getDatabase } from '../database/connection';
import { enqueueSyncOperation } from '../sync/queue';
import type { AttendanceStatus, StudentAttendanceModel } from '../database/schema';

export interface StudentAttendanceSummary {
  studentId: string;
  present: number;
  absent: number;
  leave: number;
}

export class AttendanceRepository {
  async markAttendance(params: {
    madrasaId: string;
    studentId: string;
    date: string;
    status: AttendanceStatus;
    note?: string;
  }): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.withTransactionAsync(async () => {
      const existing = await db.getFirstAsync<StudentAttendanceModel>(
        `SELECT * FROM student_attendance WHERE madrasaId = ? AND studentId = ? AND date = ?;`,
        params.madrasaId,
        params.studentId,
        params.date
      );

      if (existing) {
        await db.runAsync(
          `UPDATE student_attendance SET status = ?, note = ?, syncStatus = 'PENDING', updatedAt = ? WHERE id = ?;`,
          params.status,
          params.note || null,
          now,
          existing.id
        );
        await enqueueSyncOperation(
          'student_attendance',
          existing.id,
          'UPDATE',
          { ...existing, status: params.status, note: params.note || undefined, updatedAt: now },
          db
        );
      } else {
        const id = Crypto.randomUUID();
        await db.runAsync(
          `INSERT INTO student_attendance (id, madrasaId, studentId, date, status, note, syncStatus, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, ?);`,
          id,
          params.madrasaId,
          params.studentId,
          params.date,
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

  async getAttendanceForDate(madrasaId: string, date: string): Promise<Record<string, AttendanceStatus>> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<StudentAttendanceModel>(
      `SELECT * FROM student_attendance WHERE madrasaId = ? AND date = ?;`,
      madrasaId,
      date
    );
    const map: Record<string, AttendanceStatus> = {};
    for (const r of rows) {
      map[r.studentId] = r.status;
    }
    return map;
  }

  async getMonthlySummary(
    madrasaId: string,
    year: number,
    month: number
  ): Promise<Record<string, StudentAttendanceSummary>> {
    const db = await getDatabase();
    const monthPattern = `${year}-${String(month).padStart(2, '0')}%`;
    const rows = await db.getAllAsync<{
      studentId: string;
      status: AttendanceStatus;
      cnt: number;
    }>(
      `SELECT studentId, status, COUNT(*) as cnt
       FROM student_attendance
       WHERE madrasaId = ? AND date LIKE ?
       GROUP BY studentId, status;`,
      madrasaId,
      monthPattern
    );

    const map: Record<string, StudentAttendanceSummary> = {};
    for (const r of rows) {
      if (!map[r.studentId]) {
        map[r.studentId] = { studentId: r.studentId, present: 0, absent: 0, leave: 0 };
      }
      if (r.status === 'PRESENT') map[r.studentId].present = r.cnt;
      if (r.status === 'ABSENT') map[r.studentId].absent = r.cnt;
      if (r.status === 'LEAVE') map[r.studentId].leave = r.cnt;
    }
    return map;
  }

  async getStudentMonthlySummary(
    madrasaId: string,
    studentId: string,
    year: number,
    month: number
  ): Promise<StudentAttendanceSummary> {
    const all = await this.getMonthlySummary(madrasaId, year, month);
    return all[studentId] || { studentId, present: 0, absent: 0, leave: 0 };
  }
}

export const attendanceRepository = new AttendanceRepository();
