import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getDatabase } from '../database/connection';
import type { SyncEntityType, SyncQueueModel, SyncStatus } from '../database/schema';

const ENTITY_TABLES: Record<SyncEntityType, string> = {
  students: 'students',
  teachers: 'teachers',
  sponsors: 'sponsors',
  income: 'income',
  expenses: 'expenses',
  madrasa: 'madrasa',
  audit_events: 'audit_events',
  student_attendance: 'student_attendance',
  teacher_attendance: 'teacher_attendance',
  student_fees: 'student_fees',
  qarza: 'qarza',
  qarza_repayments: 'qarza_repayments',
};

/**
 * Enqueues a persistent sync operation.
 * Accepts an optional `db` handle so callers can execute this atomically inside `db.withTransactionAsync(...)`.
 */
export async function enqueueSyncOperation(
  entityType: SyncEntityType,
  entityId: string,
  operation: SyncQueueModel['operation'],
  payload: Record<string, unknown>,
  dbOverride?: SQLiteDatabase
): Promise<string> {
  const db = dbOverride ?? (await getDatabase());
  const queueId = Crypto.randomUUID();
  const now = new Date().toISOString();

  // Deduplicate & coalesce pending operations for the same entity (except append-only audit_events):
  // - Multiple edits while offline become 1 single Firestore write
  // - Creating then deleting an unsynced item locally cancels the pending INSERT (0 Firestore writes!)
  // - Editing then deleting coalesces into 1 single soft-delete write
  if (entityType !== 'audit_events') {
    const existing = await db.getFirstAsync<SyncQueueModel>(
      `SELECT * FROM sync_queue
       WHERE entityType = ? AND entityId = ? AND status = 'PENDING'
       ORDER BY createdAt DESC LIMIT 1;`,
      entityType,
      entityId
    );
    if (existing) {
      if (operation === 'DELETE' && existing.operation === 'INSERT') {
        await db.runAsync(`DELETE FROM sync_queue WHERE queueId = ?;`, existing.queueId);
        return existing.queueId;
      }
      if (operation === 'UPDATE' || operation === 'DELETE') {
        const nextOp =
          operation === 'DELETE'
            ? 'DELETE'
            : existing.operation === 'INSERT'
            ? 'INSERT'
            : 'UPDATE';
        await db.runAsync(
          `UPDATE sync_queue SET payload = ?, operation = ? WHERE queueId = ?;`,
          JSON.stringify(payload),
          nextOp,
          existing.queueId
        );
        return existing.queueId;
      }
    }
  }

  await db.runAsync(
    `INSERT INTO sync_queue (
      queueId, entityType, entityId, operation, payload, status, attemptCount, createdAt, nextRetryAt
    ) VALUES (?, ?, ?, ?, ?, 'PENDING', 0, ?, NULL);`,
    queueId,
    entityType,
    entityId,
    operation,
    JSON.stringify(payload),
    now
  );

  return queueId;
}

/**
 * Crash recovery: resets any items left in 'SYNCING' state (e.g. if app was killed mid-upload)
 * back to 'PENDING' so they are reliably retried on restart.
 */
export async function recoverStaleSyncingItems(): Promise<number> {
  const db = await getDatabase();
  const res = await db.runAsync(
    `UPDATE sync_queue SET status = 'PENDING' WHERE status = 'SYNCING';`
  );
  return res.changes;
}

/**
 * Returns pending or retry-eligible failed queue items respecting exponential backoff (`nextRetryAt`).
 */
export async function getPendingSyncQueue(limit = 50, forceImmediate = false): Promise<SyncQueueModel[]> {
  const db = await getDatabase();
  if (forceImmediate) {
    return await db.getAllAsync<SyncQueueModel>(
      `SELECT * FROM sync_queue
       WHERE status IN ('PENDING', 'FAILED')
       ORDER BY createdAt ASC
       LIMIT ?;`,
      limit
    );
  }
  const now = new Date().toISOString();
  // Cap automatic retries at 10 attempts so permanently invalid items never waste Firestore writes
  return await db.getAllAsync<SyncQueueModel>(
    `SELECT * FROM sync_queue
     WHERE status = 'PENDING'
        OR (status = 'FAILED' AND attemptCount < 10 AND (nextRetryAt IS NULL OR nextRetryAt <= ?))
     ORDER BY createdAt ASC
     LIMIT ?;`,
    now,
    limit
  );
}

/**
 * Marks an item SYNCING, FAILED (with backoff), or SYNCED (purges queue row & updates entity syncStatus).
 */
export async function updateQueueStatus(
  queueId: string,
  status: SyncStatus,
  error?: string,
  nextRetryAt?: string | null,
  entityMeta?: { entityType: SyncEntityType; entityId: string }
): Promise<void> {
  const db = await getDatabase();
  const now = new Date().toISOString();

  if (status === 'SYNCED') {
    await db.withTransactionAsync(async () => {
      await db.runAsync(`DELETE FROM sync_queue WHERE queueId = ?;`, queueId);
      if (entityMeta) {
        const table = ENTITY_TABLES[entityMeta.entityType];
        // Only mark entity SYNCED if no newer pending queue item exists for it
        const remaining = await db.getFirstAsync<{ cnt: number }>(
          `SELECT COUNT(*) as cnt FROM sync_queue WHERE entityType = ? AND entityId = ?;`,
          entityMeta.entityType,
          entityMeta.entityId
        );
        if ((remaining?.cnt ?? 0) === 0 && table) {
          await db.runAsync(
            `UPDATE ${table} SET syncStatus = 'SYNCED' WHERE id = ?;`,
            entityMeta.entityId
          );
        }
      }
    });
  } else if (status === 'SYNCING') {
    await db.runAsync(
      `UPDATE sync_queue SET status = 'SYNCING', lastAttemptAt = ? WHERE queueId = ?;`,
      now,
      queueId
    );
  } else {
    await db.runAsync(
      `UPDATE sync_queue
       SET status = ?,
           attemptCount = attemptCount + 1,
           lastAttemptAt = ?,
           nextRetryAt = ?,
           lastError = ?
       WHERE queueId = ?;`,
      status,
      now,
      nextRetryAt ?? null,
      error || null,
      queueId
    );
  }
}

export async function getQueueCounts(): Promise<{
  pending: number;
  syncing: number;
  failed: number;
}> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ status: string; count: number }>(
    `SELECT status, COUNT(*) as count FROM sync_queue GROUP BY status;`
  );

  let pending = 0;
  let syncing = 0;
  let failed = 0;

  for (const row of rows) {
    if (row.status === 'PENDING') pending = row.count;
    if (row.status === 'SYNCING') syncing = row.count;
    if (row.status === 'FAILED') failed = row.count;
  }

  return { pending, syncing, failed };
}

export async function clearAllSyncQueue(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(`DELETE FROM sync_queue;`);
}
