import NetInfo from '@react-native-community/netinfo';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  getPendingSyncQueue,
  recoverStaleSyncingItems,
  updateQueueStatus,
} from './queue';
import { syncRepository } from '../repositories/sync.repository';
import { studentRepository } from '../repositories/student.repository';
import { teacherRepository } from '../repositories/teacher.repository';
import { sponsorRepository } from '../repositories/sponsor.repository';
import { madrasaRepository } from '../repositories/madrasa.repository';
import { transactionRepository } from '../repositories/transaction.repository';
import {
  getFirebaseAuth,
  getFirestoreDb,
  isFirebaseConfigured,
} from '../services/firebase';
import type {
  ExpenseModel,
  IncomeModel,
  MadrasaModel,
  SponsorModel,
  StudentModel,
  SyncQueueModel,
  TeacherModel,
} from '../database/schema';

export interface SyncEngineStatus {
  isSyncing: boolean;
  lastSyncedAt?: string;
  lastError?: string;
}

const IMMUTABLE_COLLECTIONS = new Set(['audit_events']);

/**
 * Compact Firestore payload sanitizer:
 * Strips undefined, null (except explicit deletedAt), and empty strings to minimize cloud storage & bandwidth.
 */
function sanitizeForFirestore(obj: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    if (value === null && key !== 'deletedAt') continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    clean[key] = value;
  }
  return clean;
}

class SyncEngine {
  private isSyncing = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private intervalMs = 60000; // Battery & quota friendly 60s idle poll (0 Firestore calls when queue is empty)
  private initializedRecovery = false;
  private lastPullAttemptMs = 0;
  private readonly pullCooldownMs = 5 * 60 * 1000; // Max 1 automatic cloud pull per 5 minutes

  /**
   * Calculates exponential backoff delay in ms based on attempt count (2s, 4s, 8s, 16s, 32s, max 60s)
   */
  calculateBackoff(attemptCount: number): number {
    return Math.min(Math.pow(2, Math.max(1, attemptCount)) * 1000, 60000);
  }

  /**
   * Main outbound sync processor
   */
  async processQueue(options?: {
    forceImmediate?: boolean;
    madrasaId?: string | null;
  }): Promise<{
    processed: number;
    synced: number;
    failed: number;
    skippedReason?: string;
  }> {
    if (this.isSyncing) {
      return { processed: 0, synced: 0, failed: 0, skippedReason: 'already_syncing' };
    }

    if (!isFirebaseConfigured()) {
      return { processed: 0, synced: 0, failed: 0, skippedReason: 'firebase_not_configured' };
    }

    const auth = getFirebaseAuth();
    const db = getFirestoreDb();
    if (!auth || !db || !auth.currentUser) {
      return { processed: 0, synced: 0, failed: 0, skippedReason: 'unauthenticated' };
    }

    const netState = await NetInfo.fetch();
    const isOnline = Boolean(netState.isConnected && netState.isInternetReachable !== false);
    if (!isOnline) {
      return { processed: 0, synced: 0, failed: 0, skippedReason: 'offline' };
    }

    this.isSyncing = true;
    let synced = 0;
    let failed = 0;

    try {
      // Crash recovery on first run after app boot
      if (!this.initializedRecovery) {
        await recoverStaleSyncingItems();
        this.initializedRecovery = true;
      }

      const pendingItems = await getPendingSyncQueue(50, Boolean(options?.forceImmediate));
      if (pendingItems.length === 0) {
        return { processed: 0, synced: 0, failed: 0 };
      }

      for (const item of pendingItems) {
        try {
          await updateQueueStatus(item.queueId, 'SYNCING');

          await this.syncItemToCloud(item);

          await updateQueueStatus(item.queueId, 'SYNCED', undefined, null, {
            entityType: item.entityType,
            entityId: item.entityId,
          });
          synced++;
        } catch (itemErr) {
          const errMsg = itemErr instanceof Error ? itemErr.message : String(itemErr);
          const nextAttempt = (item.attemptCount || 0) + 1;
          const backoffMs = this.calculateBackoff(nextAttempt);
          const nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
          await updateQueueStatus(item.queueId, 'FAILED', errMsg, nextRetryAt);
          failed++;
        }
      }

      if (synced > 0) {
        const now = new Date().toISOString();
        await syncRepository.setMetadata('last_synced_at', now);
      }

      return {
        processed: pendingItems.length,
        synced,
        failed,
      };
    } finally {
      this.isSyncing = false;
    }
  }

  /**
   * Authoritative idempotent Cloud Firestore write (Spark Free Plan — direct client SDK + Security Rules)
   */
  private async syncItemToCloud(item: SyncQueueModel): Promise<void> {
    const firestore = getFirestoreDb();
    if (!firestore) {
      throw new Error('Firestore is not initialized.');
    }

    const rawPayload = JSON.parse(item.payload) as Record<string, unknown>;
    const madrasaId =
      item.entityType === 'madrasa'
        ? String(rawPayload.id || item.entityId)
        : String(rawPayload.madrasaId || '');

    if (!madrasaId) {
      throw new Error(`Missing madrasaId in sync payload for ${item.entityType}/${item.entityId}`);
    }

    const docRef =
      item.entityType === 'madrasa'
        ? doc(firestore, 'madrasas', madrasaId)
        : doc(firestore, 'madrasas', madrasaId, item.entityType, item.entityId);

    const payload = sanitizeForFirestore({
      ...rawPayload,
      id: item.entityId,
      ...(item.entityType !== 'madrasa' ? { madrasaId } : {}),
      _lastSyncedAt: serverTimestamp(),
    });
    // Do not persist local-only SQLite syncStatus column to cloud
    delete payload.syncStatus;

    // Immutable collections (income, expenses, audit_events):
    // Idempotent retry handling — if a previous attempt succeeded on server before network drop,
    // verify existence so we never fail with permission-denied on retry.
    if (IMMUTABLE_COLLECTIONS.has(item.entityType)) {
      if (item.attemptCount > 0) {
        const existingSnap = await getDoc(docRef);
        if (existingSnap.exists()) {
          return; // Already safely committed on server
        }
      }
      await setDoc(docRef, payload);
      return;
    }

    // Mutable collections (students, teachers, sponsors, madrasa):
    // Soft-delete & update both use idempotent merge with stable client UUID.
    await setDoc(docRef, payload, { merge: true });
  }

  /**
   * Pulls remote changes from Firestore for the authorized madrasa (delta sync or full new-device restore).
   * Preserves local unsynced records and logs version conflicts instead of silently overwriting data.
   */
  async pullRemoteChanges(
    madrasaId: string,
    fullRestore = false
  ): Promise<{ pulledCount: number; conflictCount: number }> {
    if (!isFirebaseConfigured() || !madrasaId) {
      return { pulledCount: 0, conflictCount: 0 };
    }

    const auth = getFirebaseAuth();
    const firestore = getFirestoreDb();
    if (!auth?.currentUser || !firestore) {
      return { pulledCount: 0, conflictCount: 0 };
    }

    const netState = await NetInfo.fetch();
    const isOnline = Boolean(netState.isConnected && netState.isInternetReachable !== false);
    if (!isOnline) {
      return { pulledCount: 0, conflictCount: 0 };
    }

    const nowMs = Date.now();
    if (!fullRestore && nowMs - this.lastPullAttemptMs < this.pullCooldownMs) {
      return { pulledCount: 0, conflictCount: 0 };
    }
    this.lastPullAttemptMs = nowMs;

    const metaKey = `last_pulled_at_${madrasaId}`;
    const lastPulledAt = fullRestore ? null : await syncRepository.getMetadata(metaKey);

    let pulledCount = 0;
    let conflictCount = 0;

    // 1. Pull Madrasa root profile
    try {
      const madrasaSnap = await getDoc(doc(firestore, 'madrasas', madrasaId));
      if (madrasaSnap.exists()) {
        const remote = madrasaSnap.data() as MadrasaModel;
        const local = await madrasaRepository.findById(madrasaId);
        if (local && local.syncStatus === 'PENDING' && (local.version ?? 1) !== (remote.version ?? 1)) {
          await syncRepository.logConflict({
            madrasaId,
            entityType: 'madrasa',
            entityId: madrasaId,
            localPayload: local as unknown as Record<string, unknown>,
            remotePayload: remote as unknown as Record<string, unknown>,
          });
          conflictCount++;
        } else {
          await madrasaRepository.upsertFromRemote({ ...remote, id: madrasaId });
          pulledCount++;
        }
      }
    } catch (e) {
      console.warn('Pull madrasa profile warning:', e);
    }

    // 2. Pull mutable collections with version-based conflict detection
    const mutableCollections: Array<{
      name: 'students' | 'teachers' | 'sponsors';
      findLocal: (id: string) => Promise<{ syncStatus?: string; version?: number } | null>;
      upsert: (data: never) => Promise<void>;
    }> = [
      {
        name: 'students',
        findLocal: (id) => studentRepository.findById(id),
        upsert: (d) => studentRepository.upsertFromRemote(d as StudentModel),
      },
      {
        name: 'teachers',
        findLocal: (id) => teacherRepository.findById(id),
        upsert: (d) => teacherRepository.upsertFromRemote(d as TeacherModel),
      },
      {
        name: 'sponsors',
        findLocal: (id) => sponsorRepository.findById(id),
        upsert: (d) => sponsorRepository.upsertFromRemote(d as SponsorModel),
      },
    ];

    for (const col of mutableCollections) {
      const colRef = collection(firestore, 'madrasas', madrasaId, col.name);
      const q = lastPulledAt
        ? query(colRef, where('updatedAt', '>', lastPulledAt))
        : query(colRef);
      const snapshot = await getDocs(q);

      for (const docSnap of snapshot.docs) {
        const remote = { ...docSnap.data(), id: docSnap.id, madrasaId } as Record<string, unknown>;
        const local = await col.findLocal(docSnap.id);

        if (
          local &&
          local.syncStatus === 'PENDING' &&
          Number(local.version ?? 1) !== Number(remote.version ?? 1)
        ) {
          await syncRepository.logConflict({
            madrasaId,
            entityType: col.name,
            entityId: docSnap.id,
            localPayload: local as unknown as Record<string, unknown>,
            remotePayload: remote,
          });
          conflictCount++;
        } else {
          await col.upsert(remote as never);
          pulledCount++;
        }
      }
    }

    // 3. Pull immutable financial collections (append-only, never overwrites local)
    const incomeColRef = collection(firestore, 'madrasas', madrasaId, 'income');
    const incomeQ = lastPulledAt
      ? query(incomeColRef, where('updatedAt', '>', lastPulledAt))
      : query(incomeColRef);
    const incomeSnap = await getDocs(incomeQ);
    for (const docSnap of incomeSnap.docs) {
      const remote = { ...docSnap.data(), id: docSnap.id, madrasaId } as IncomeModel;
      await transactionRepository.upsertIncomeFromRemote(remote);
      pulledCount++;
    }

    const expenseColRef = collection(firestore, 'madrasas', madrasaId, 'expenses');
    const expenseQ = lastPulledAt
      ? query(expenseColRef, where('updatedAt', '>', lastPulledAt))
      : query(expenseColRef);
    const expenseSnap = await getDocs(expenseQ);
    for (const docSnap of expenseSnap.docs) {
      const remote = { ...docSnap.data(), id: docSnap.id, madrasaId } as ExpenseModel;
      await transactionRepository.upsertExpenseFromRemote(remote);
      pulledCount++;
    }

    await syncRepository.setMetadata(metaKey, new Date().toISOString());
    return { pulledCount, conflictCount };
  }

  /**
   * Starts periodic sync background worker
   */
  startWorker(): void {
    if (this.timer) return;

    this.timer = setInterval(() => {
      this.processQueue().catch((err) => {
        console.warn('Background sync error:', err);
      });
    }, this.intervalMs);

    // Also trigger on start
    this.processQueue().catch(() => {});
  }

  /**
   * Stops background worker
   */
  stopWorker(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const syncEngine = new SyncEngine();
