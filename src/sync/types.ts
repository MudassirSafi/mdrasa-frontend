import type { SyncQueueModel, SyncStatus } from '../database/schema';

export interface SyncStats {
  pendingCount: number;
  syncingCount: number;
  failedCount: number;
  lastSyncedAt?: string;
  isOnline: boolean;
}

export interface SyncResult {
  success: boolean;
  syncedCount: number;
  failedCount: number;
  errors: Array<{ queueId: string; error: string }>;
}

export type SyncListener = (stats: SyncStats) => void;
