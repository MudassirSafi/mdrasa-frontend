import { getDatabase } from './connection';
import { enqueueSyncOperation } from '../sync/queue';
import type { SyncEntityType } from './schema';

const LEGACY_TENANT_IDS = ['default_madrasa', 'dev-madrasa-001'];

/**
 * Safely re-parents any pre-existing offline records saved under legacy local tenant IDs
 * ('default_madrasa' or 'dev-madrasa-001') to the authenticated user's real `madrasaId`,
 * ensuring zero local data loss when upgrading or signing in for the first time.
 */
export async function migrateLegacyTenantRecords(targetMadrasaId: string): Promise<number> {
  if (!targetMadrasaId || LEGACY_TENANT_IDS.includes(targetMadrasaId)) {
    return 0;
  }

  const db = await getDatabase();
  let migratedCount = 0;

  const tables: Array<{ table: string; syncType: SyncEntityType }> = [
    { table: 'students', syncType: 'students' },
    { table: 'teachers', syncType: 'teachers' },
    { table: 'sponsors', syncType: 'sponsors' },
    { table: 'income', syncType: 'income' },
    { table: 'expenses', syncType: 'expenses' },
  ];

  await db.withTransactionAsync(async () => {
    for (const legacyId of LEGACY_TENANT_IDS) {
      for (const { table, syncType } of tables) {
        const rows = await db.getAllAsync<Record<string, unknown>>(
          `SELECT * FROM ${table} WHERE madrasaId = ?;`,
          legacyId
        );
        if (rows.length === 0) continue;

        await db.runAsync(
          `UPDATE ${table} SET madrasaId = ?, syncStatus = 'PENDING' WHERE madrasaId = ?;`,
          targetMadrasaId,
          legacyId
        );

        for (const row of rows) {
          const updatedRow = { ...row, madrasaId: targetMadrasaId };
          await enqueueSyncOperation(syncType, String(row.id), 'INSERT', updatedRow, db);
          migratedCount++;
        }
      }

      // Migrate madrasa profile if legacy exists and target does not
      const legacyMadrasa = await db.getFirstAsync<Record<string, unknown>>(
        `SELECT * FROM madrasa WHERE id = ?;`,
        legacyId
      );
      const targetMadrasa = await db.getFirstAsync<{ id: string }>(
        `SELECT id FROM madrasa WHERE id = ?;`,
        targetMadrasaId
      );
      if (legacyMadrasa && !targetMadrasa) {
        await db.runAsync(`UPDATE madrasa SET id = ?, syncStatus = 'PENDING' WHERE id = ?;`, targetMadrasaId, legacyId);
        await enqueueSyncOperation('madrasa', targetMadrasaId, 'INSERT', { ...legacyMadrasa, id: targetMadrasaId }, db);
        migratedCount++;
      }

      // Clear financial_summary cache for legacy tenant so it recomputes cleanly
      await db.runAsync(`DELETE FROM financial_summary WHERE madrasaId = ?;`, legacyId);
    }
  });

  return migratedCount;
}
