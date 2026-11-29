import { BaseRepository } from './base.repository';
import type { SponsorModel, SyncEntityType } from '../database/schema';
import { enqueueSyncOperation } from '../sync/queue';

export class SponsorRepository extends BaseRepository<SponsorModel> {
  protected readonly tableName = 'sponsors';
  protected readonly syncEntityType: SyncEntityType = 'sponsors';
  protected readonly supportsSoftDelete = true;

  async getSponsorsByMadrasa(
    madrasaId: string,
    status?: 'ACTIVE' | 'INACTIVE'
  ): Promise<SponsorModel[]> {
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

  async createSponsor(sponsor: SponsorModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    const createdAt = sponsor.createdAt || now;
    const updatedAt = sponsor.updatedAt || now;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO sponsors (
          id, madrasaId, name, phone, monthlyCommitment,
          startDate, status, notes, version, deletedAt, updatedBy,
          syncStatus, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, 'PENDING', ?, ?);`,
        sponsor.id,
        sponsor.madrasaId,
        sponsor.name,
        sponsor.phone || null,
        sponsor.monthlyCommitment,
        sponsor.startDate,
        sponsor.status,
        sponsor.notes || null,
        sponsor.updatedBy || null,
        createdAt,
        updatedAt
      );

      await enqueueSyncOperation(
        this.syncEntityType,
        sponsor.id,
        'INSERT',
        {
          ...sponsor,
          version: 1,
          deletedAt: null,
          createdAt,
          updatedAt,
        },
        db
      );
    });
  }

  async updateSponsor(sponsor: SponsorModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    const existing = await this.findById(sponsor.id);
    const nextVersion = (existing?.version ?? sponsor.version ?? 1) + 1;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE sponsors SET
          name = ?, phone = ?, monthlyCommitment = ?, startDate = ?,
          status = ?, notes = ?, version = ?, updatedBy = ?,
          syncStatus = 'PENDING', updatedAt = ?
        WHERE id = ?;`,
        sponsor.name,
        sponsor.phone || null,
        sponsor.monthlyCommitment,
        sponsor.startDate,
        sponsor.status,
        sponsor.notes || null,
        nextVersion,
        sponsor.updatedBy || null,
        now,
        sponsor.id
      );

      await enqueueSyncOperation(
        this.syncEntityType,
        sponsor.id,
        'UPDATE',
        {
          ...sponsor,
          version: nextVersion,
          updatedAt: now,
        },
        db
      );
    });
  }

  async upsertFromRemote(remote: SponsorModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT OR REPLACE INTO sponsors (
        id, madrasaId, name, phone, monthlyCommitment,
        startDate, status, notes, version, deletedAt, updatedBy,
        syncStatus, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?);`,
      remote.id,
      remote.madrasaId,
      remote.name,
      remote.phone || null,
      remote.monthlyCommitment,
      remote.startDate,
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

export const sponsorRepository = new SponsorRepository();
