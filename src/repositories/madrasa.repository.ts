import { BaseRepository } from './base.repository';
import type { MadrasaModel, SyncEntityType } from '../database/schema';
import { enqueueSyncOperation } from '../sync/queue';

export class MadrasaRepository extends BaseRepository<MadrasaModel> {
  protected readonly tableName = 'madrasa';
  protected readonly syncEntityType: SyncEntityType = 'madrasa';
  protected readonly supportsSoftDelete = true;

  async getCurrentMadrasa(madrasaId?: string): Promise<MadrasaModel | null> {
    const db = await this.getDb();
    if (madrasaId) {
      const byId = await db.getFirstAsync<MadrasaModel>(
        `SELECT * FROM ${this.tableName} WHERE id = ? AND deletedAt IS NULL LIMIT 1;`,
        madrasaId
      );
      if (byId) return byId;
    }
    const row = await db.getFirstAsync<MadrasaModel>(
      `SELECT * FROM ${this.tableName} WHERE deletedAt IS NULL ORDER BY createdAt ASC LIMIT 1;`
    );
    return row ?? null;
  }

  async save(madrasa: MadrasaModel): Promise<void> {
    const db = await this.getDb();
    const existing = await this.findById(madrasa.id);
    const now = new Date().toISOString();

    await db.withTransactionAsync(async () => {
      if (existing) {
        const nextVersion = (existing.version ?? 1) + 1;
        await db.runAsync(
          `UPDATE madrasa
           SET name = ?, address = ?, phone = ?, currency = ?, attendanceSessions = ?, version = ?, updatedBy = ?, syncStatus = 'PENDING', updatedAt = ?
           WHERE id = ?;`,
          madrasa.name,
          madrasa.address || null,
          madrasa.phone || null,
          madrasa.currency,
          madrasa.attendanceSessions || 'MORNING,DAY,NIGHT',
          nextVersion,
          madrasa.updatedBy || null,
          now,
          madrasa.id
        );
        await enqueueSyncOperation(
          this.syncEntityType,
          madrasa.id,
          'UPDATE',
          {
            ...madrasa,
            attendanceSessions: madrasa.attendanceSessions || 'MORNING,DAY,NIGHT',
            version: nextVersion,
            updatedAt: now,
          },
          db
        );
      } else {
        const created = madrasa.createdAt || now;
        await db.runAsync(
          `INSERT INTO madrasa (id, name, address, phone, currency, attendanceSessions, version, updatedBy, syncStatus, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'PENDING', ?, ?);`,
          madrasa.id,
          madrasa.name,
          madrasa.address || null,
          madrasa.phone || null,
          madrasa.currency,
          madrasa.attendanceSessions || 'MORNING,DAY,NIGHT',
          madrasa.updatedBy || null,
          created,
          now
        );
        await enqueueSyncOperation(
          this.syncEntityType,
          madrasa.id,
          'INSERT',
          {
            ...madrasa,
            attendanceSessions: madrasa.attendanceSessions || 'MORNING,DAY,NIGHT',
            version: 1,
            createdAt: created,
            updatedAt: now,
          },
          db
        );
      }
    });
  }

  async upsertFromRemote(remote: MadrasaModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT OR REPLACE INTO madrasa (
        id, name, address, phone, currency, attendanceSessions, version, deletedAt, updatedBy, syncStatus, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?);`,
      remote.id,
      remote.name,
      remote.address || null,
      remote.phone || null,
      remote.currency || 'Rs',
      remote.attendanceSessions || 'MORNING,DAY,NIGHT',
      remote.version ?? 1,
      remote.deletedAt || null,
      remote.updatedBy || null,
      remote.createdAt || now,
      remote.updatedAt || now
    );
  }
}

export const madrasaRepository = new MadrasaRepository();
