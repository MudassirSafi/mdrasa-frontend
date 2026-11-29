import { BaseRepository } from './base.repository';
import type { StudentModel, SyncEntityType } from '../database/schema';
import { enqueueSyncOperation } from '../sync/queue';

export class StudentRepository extends BaseRepository<StudentModel> {
  protected readonly tableName = 'students';
  protected readonly syncEntityType: SyncEntityType = 'students';
  protected readonly supportsSoftDelete = true;

  async getStudentsByMadrasa(
    madrasaId: string,
    status?: 'ACTIVE' | 'ARCHIVED'
  ): Promise<StudentModel[]> {
    const where = status
      ? 'madrasaId = ? AND status = ? AND deletedAt IS NULL'
      : 'madrasaId = ? AND deletedAt IS NULL';
    const params = status ? [madrasaId, status] : [madrasaId];

    return await this.findAll({
      whereClause: where,
      params,
      orderBy: 'fullName ASC',
    });
  }

  async countActive(madrasaId: string): Promise<number> {
    return await this.count('madrasaId = ? AND status = ? AND deletedAt IS NULL', [
      madrasaId,
      'ACTIVE',
    ]);
  }

  async searchStudents(madrasaId: string, query: string): Promise<StudentModel[]> {
    const term = `%${query.trim()}%`;
    return await this.findAll({
      whereClause:
        'madrasaId = ? AND deletedAt IS NULL AND (fullName LIKE ? OR guardianName LIKE ? OR phone LIKE ?)',
      params: [madrasaId, term, term, term],
      orderBy: 'fullName ASC',
    });
  }

  async createStudent(student: StudentModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    const createdAt = student.createdAt || now;
    const updatedAt = student.updatedAt || now;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO students (
          id, madrasaId, fullName, guardianName, phone, dob, program,
          admissionDate, status, address, notes, version, deletedAt, updatedBy,
          syncStatus, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, 'PENDING', ?, ?);`,
        student.id,
        student.madrasaId,
        student.fullName,
        student.guardianName || null,
        student.phone || null,
        student.dob || null,
        student.program || null,
        student.admissionDate,
        student.status,
        student.address || null,
        student.notes || null,
        student.updatedBy || null,
        createdAt,
        updatedAt
      );

      await enqueueSyncOperation(
        this.syncEntityType,
        student.id,
        'INSERT',
        {
          ...student,
          version: 1,
          deletedAt: null,
          createdAt,
          updatedAt,
        },
        db
      );
    });
  }

  async updateStudent(student: StudentModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    const existing = await this.findById(student.id);
    const nextVersion = (existing?.version ?? student.version ?? 1) + 1;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE students SET
          fullName = ?, guardianName = ?, phone = ?, dob = ?, program = ?,
          admissionDate = ?, status = ?, address = ?, notes = ?,
          version = ?, updatedBy = ?, syncStatus = 'PENDING', updatedAt = ?
        WHERE id = ?;`,
        student.fullName,
        student.guardianName || null,
        student.phone || null,
        student.dob || null,
        student.program || null,
        student.admissionDate,
        student.status,
        student.address || null,
        student.notes || null,
        nextVersion,
        student.updatedBy || null,
        now,
        student.id
      );

      await enqueueSyncOperation(
        this.syncEntityType,
        student.id,
        'UPDATE',
        {
          ...student,
          version: nextVersion,
          updatedAt: now,
        },
        db
      );
    });
  }

  async upsertFromRemote(remote: StudentModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT OR REPLACE INTO students (
        id, madrasaId, fullName, guardianName, phone, dob, program,
        admissionDate, status, address, notes, version, deletedAt, updatedBy,
        syncStatus, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?);`,
      remote.id,
      remote.madrasaId,
      remote.fullName,
      remote.guardianName || null,
      remote.phone || null,
      remote.dob || null,
      remote.program || null,
      remote.admissionDate,
      remote.status || 'ACTIVE',
      remote.address || null,
      remote.notes || null,
      remote.version ?? 1,
      remote.deletedAt || null,
      remote.updatedBy || null,
      remote.createdAt || now,
      remote.updatedAt || now
    );
  }
}

export const studentRepository = new StudentRepository();
