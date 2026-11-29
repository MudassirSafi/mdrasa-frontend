import { SQLiteDatabase } from 'expo-sqlite';
import { getDatabase } from '../database/connection';
import { enqueueSyncOperation } from '../sync/queue';
import type { SyncEntityType } from '../database/schema';

export abstract class BaseRepository<T extends { id: string }> {
  protected abstract readonly tableName: string;
  protected abstract readonly syncEntityType?: SyncEntityType;
  protected readonly supportsSoftDelete: boolean = false;

  protected async getDb(): Promise<SQLiteDatabase> {
    return await getDatabase();
  }

  async findById(id: string): Promise<T | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<T>(
      `SELECT * FROM ${this.tableName} WHERE id = ?;`,
      id
    );
    return row ?? null;
  }

  async findAll(options?: {
    whereClause?: string;
    params?: unknown[];
    orderBy?: string;
    limit?: number;
    offset?: number;
  }): Promise<T[]> {
    const db = await this.getDb();
    let query = `SELECT * FROM ${this.tableName}`;

    if (options?.whereClause) {
      query += ` WHERE ${options.whereClause}`;
    }
    if (options?.orderBy) {
      query += ` ORDER BY ${options.orderBy}`;
    }
    if (options?.limit) {
      query += ` LIMIT ${options.limit}`;
      if (options?.offset) {
        query += ` OFFSET ${options.offset}`;
      }
    }

    const rows = await db.getAllAsync<T>(query, (options?.params || []) as (string | number | null)[]);
    return rows;
  }

  async count(whereClause?: string, params: unknown[] = []): Promise<number> {
    const db = await this.getDb();
    let query = `SELECT COUNT(*) as total FROM ${this.tableName}`;
    if (whereClause) {
      query += ` WHERE ${whereClause}`;
    }
    const result = await db.getFirstAsync<{ total: number }>(query, params as (string | number | null)[]);
    return result?.total ?? 0;
  }

  /**
   * Soft-deletes a record when supported (preserving tenant isolation and sync integrity),
   * or hard-deletes otherwise, inside a single SQLite transaction with sync queue enqueue.
   */
  async softDelete(id: string, updatedBy?: string): Promise<boolean> {
    const db = await this.getDb();
    const existing = await this.findById(id);
    if (!existing) return false;

    const now = new Date().toISOString();
    const existingRecord = existing as unknown as Record<string, unknown>;
    const nextVersion = (Number(existingRecord.version) || 1) + 1;

    if (this.supportsSoftDelete) {
      let changed = false;
      await db.withTransactionAsync(async () => {
        const result = await db.runAsync(
          `UPDATE ${this.tableName}
           SET deletedAt = ?, updatedAt = ?, version = ?, updatedBy = ?, syncStatus = 'PENDING'
           WHERE id = ? AND deletedAt IS NULL;`,
          now,
          now,
          nextVersion,
          updatedBy || null,
          id
        );
        changed = result.changes > 0;
        if (changed && this.syncEntityType) {
          await enqueueSyncOperation(
            this.syncEntityType,
            id,
            'DELETE',
            {
              ...existingRecord,
              deletedAt: now,
              updatedAt: now,
              version: nextVersion,
              updatedBy: updatedBy || undefined,
            },
            db
          );
        }
      });
      return changed;
    }

    let changed = false;
    await db.withTransactionAsync(async () => {
      const result = await db.runAsync(
        `DELETE FROM ${this.tableName} WHERE id = ?;`,
        id
      );
      changed = result.changes > 0;
      if (changed && this.syncEntityType) {
        await enqueueSyncOperation(
          this.syncEntityType,
          id,
          'DELETE',
          { id, madrasaId: existingRecord.madrasaId, deletedAt: now },
          db
        );
      }
    });
    return changed;
  }

  /**
   * Backward-compatible alias that safely uses softDelete when supported.
   */
  async delete(id: string, updatedBy?: string): Promise<boolean> {
    return await this.softDelete(id, updatedBy);
  }
}
