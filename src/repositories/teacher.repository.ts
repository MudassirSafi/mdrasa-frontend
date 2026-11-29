import { BaseRepository } from './base.repository';
import type { SyncEntityType, TeacherModel } from '../database/schema';
import { enqueueSyncOperation } from '../sync/queue';

export class TeacherRepository extends BaseRepository<TeacherModel> {
  protected readonly tableName = 'teachers';
  protected readonly syncEntityType: SyncEntityType = 'teachers';
  protected readonly supportsSoftDelete = true;

  async getTeachersByMadrasa(
    madrasaId: string,
    status?: 'ACTIVE' | 'INACTIVE'
  ): Promise<TeacherModel[]> {
    const where = status
      ? 'madrasaId = ? AND status = ? AND deletedAt IS NULL'
      : 'madrasaId = ? AND deletedAt IS NULL';
    const params = status ? [madrasaId, status] : [madrasaId];

    return await this.findAll({
      whereClause: where,
      params,
      orderBy: 'name ASC',
    });
  }

  async countActive(madrasaId: string): Promise<number> {
    return await this.count('madrasaId = ? AND status = ? AND deletedAt IS NULL', [
      madrasaId,
      'ACTIVE',
    ]);
  }

  async searchTeachers(madrasaId: string, query: string): Promise<TeacherModel[]> {
    const term = `%${query.trim()}%`;
    return await this.findAll({
      whereClause:
        'madrasaId = ? AND deletedAt IS NULL AND (name LIKE ? OR phone LIKE ? OR role LIKE ? OR subject LIKE ?)',
      params: [madrasaId, term, term, term, term],
      orderBy: 'name ASC',
    });
  }

  async getActiveTeachersWithSalaries(madrasaId: string): Promise<TeacherModel[]> {
    return await this.findAll({
      whereClause: 'madrasaId = ? AND status = ? AND salary > 0 AND deletedAt IS NULL',
      params: [madrasaId, 'ACTIVE'],
      orderBy: 'name ASC',
    });
  }

  async createTeacher(teacher: TeacherModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    const createdAt = teacher.createdAt || now;
    const updatedAt = teacher.updatedAt || now;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO teachers (
          id, madrasaId, name, phone, role, subject, salary,
          joiningDate, status, notes, version, deletedAt, updatedBy,
          syncStatus, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, 'PENDING', ?, ?);`,
        teacher.id,
        teacher.madrasaId,
        teacher.name,
        teacher.phone || null,
        teacher.role || null,
        teacher.subject || null,
        teacher.salary || 0,
        teacher.joiningDate || null,
        teacher.status,
        teacher.notes || null,
        teacher.updatedBy || null,
        createdAt,
        updatedAt
      );

      await enqueueSyncOperation(
        this.syncEntityType,
        teacher.id,
        'INSERT',
        {
          ...teacher,
          version: 1,
          deletedAt: null,
          createdAt,
          updatedAt,
        },
        db
      );
    });
  }

  async updateTeacher(teacher: TeacherModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    const existing = await this.findById(teacher.id);
    const nextVersion = (existing?.version ?? teacher.version ?? 1) + 1;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE teachers SET
          name = ?, phone = ?, role = ?, subject = ?, salary = ?,
          joiningDate = ?, status = ?, notes = ?, version = ?, updatedBy = ?,
          syncStatus = 'PENDING', updatedAt = ?
        WHERE id = ?;`,
        teacher.name,
        teacher.phone || null,
        teacher.role || null,
        teacher.subject || null,
        teacher.salary || 0,
        teacher.joiningDate || null,
        teacher.status,
        teacher.notes || null,
        nextVersion,
        teacher.updatedBy || null,
        now,
        teacher.id
      );

      await enqueueSyncOperation(
        this.syncEntityType,
        teacher.id,
        'UPDATE',
        {
          ...teacher,
          version: nextVersion,
          updatedAt: now,
        },
        db
      );
    });
  }

  async upsertFromRemote(remote: TeacherModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT OR REPLACE INTO teachers (
        id, madrasaId, name, phone, role, subject, salary,
        joiningDate, status, notes, version, deletedAt, updatedBy,
        syncStatus, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?);`,
      remote.id,
      remote.madrasaId,
      remote.name,
      remote.phone || null,
      remote.role || null,
      remote.subject || null,
      remote.salary || 0,
      remote.joiningDate || null,
      remote.status || 'ACTIVE',
      remote.notes || null,
      remote.version ?? 1,
      remote.deletedAt || null,
      remote.updatedBy || null,
      remote.createdAt || now,
      remote.updatedAt || now
    );
  }
}

export const teacherRepository = new TeacherRepository();
