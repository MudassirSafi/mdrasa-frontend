import * as Crypto from 'expo-crypto';
import { getDatabase } from '../database/connection';
import { getPendingSyncQueue, updateQueueStatus } from '../sync/queue';
import type {
  ConflictLogModel,
  SyncEntityType,
  SyncMetadataModel,
  SyncQueueModel,
  SyncStatus,
} from '../database/schema';

export class SyncRepository {
  protected async getDb() {
    return await getDatabase();
  }

  async getPendingQueue(limit = 50, forceImmediate = false): Promise<SyncQueueModel[]> {
    return await getPendingSyncQueue(limit, forceImmediate);
  }

  async markStatus(
    queueId: string,
    status: SyncStatus,
    error?: string,
    nextRetryAt?: string | null,
    entityMeta?: { entityType: SyncEntityType; entityId: string }
  ): Promise<void> {
    await updateQueueStatus(queueId, status, error, nextRetryAt, entityMeta);
  }

  async getMetadata(key: string): Promise<string | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<SyncMetadataModel>(
      `SELECT value FROM sync_metadata WHERE key = ?;`,
      key
    );
    return row?.value ?? null;
  }

  async setMetadata(key: string, value: string): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT OR REPLACE INTO sync_metadata (key, value, updatedAt) VALUES (?, ?, ?);`,
      key,
      value,
      now
    );
  }

  async logConflict(params: {
    madrasaId: string;
    entityType: SyncEntityType;
    entityId: string;
    localPayload: Record<string, unknown>;
    remotePayload: Record<string, unknown>;
  }): Promise<string> {
    const db = await this.getDb();
    const id = Crypto.randomUUID();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT INTO conflict_log (
        id, madrasaId, entityType, entityId, localPayload, remotePayload, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?);`,
      id,
      params.madrasaId,
      params.entityType,
      params.entityId,
      JSON.stringify(params.localPayload),
      JSON.stringify(params.remotePayload),
      now
    );
    return id;
  }

  async getUnresolvedConflicts(madrasaId: string): Promise<ConflictLogModel[]> {
    const db = await this.getDb();
    return await db.getAllAsync<ConflictLogModel>(
      `SELECT * FROM conflict_log
       WHERE madrasaId = ? AND resolvedAt IS NULL
       ORDER BY createdAt DESC;`,
      madrasaId
    );
  }

  async resolveConflict(
    conflictId: string,
    resolution: 'KEEP_LOCAL' | 'KEEP_REMOTE' | 'MERGED'
  ): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `UPDATE conflict_log SET resolution = ?, resolvedAt = ? WHERE id = ?;`,
      resolution,
      now,
      conflictId
    );
  }
}

export const syncRepository = new SyncRepository();
