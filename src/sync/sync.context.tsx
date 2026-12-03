import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { getQueueCounts } from './queue';
import { syncEngine } from './engine';
import { syncRepository } from '../repositories/sync.repository';
import { isFirebaseConfigured } from '../services/firebase';
import { useAuth } from '../features/auth/auth.context';
import type { SyncStats } from './types';

interface SyncTriggerResult {
  synced: number;
  failed: number;
  pulled: number;
  skippedReason?: string;
}

interface SyncContextValue {
  stats: SyncStats;
  isSyncing: boolean;
  isFirebaseReady: boolean;
  conflictCount: number;
  refreshStats: () => Promise<void>;
  triggerSync: (forceImmediate?: boolean) => Promise<SyncTriggerResult>;
  restoreFromCloud: (madrasaId: string) => Promise<{ pulledCount: number; conflictCount: number }>;
}

const defaultStats: SyncStats = {
  pendingCount: 0,
  syncingCount: 0,
  failedCount: 0,
  isOnline: true,
  lastSyncedAt: undefined,
};

const SyncContext = createContext<SyncContextValue>({
  stats: defaultStats,
  isSyncing: false,
  isFirebaseReady: false,
  conflictCount: 0,
  refreshStats: async () => {},
  triggerSync: async () => ({ synced: 0, failed: 0, pulled: 0 }),
  restoreFromCloud: async () => ({ pulledCount: 0, conflictCount: 0 }),
});

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { madrasaId, isOfflineMode } = useAuth();
  const [stats, setStats] = useState<SyncStats>(defaultStats);
  const [isSyncing, setIsSyncing] = useState(false);
  const [conflictCount, setConflictCount] = useState(0);
  const isFirebaseReady = useMemo(() => isFirebaseConfigured(), []);

  const refreshStats = useCallback(async () => {
    try {
      const [counts, lastSyncedAt, conflicts] = await Promise.all([
        getQueueCounts(),
        syncRepository.getMetadata('last_synced_at'),
        madrasaId ? syncRepository.getUnresolvedConflicts(madrasaId) : Promise.resolve([]),
      ]);
      setStats((prev) => ({
        ...prev,
        pendingCount: counts.pending,
        syncingCount: counts.syncing,
        failedCount: counts.failed,
        lastSyncedAt: lastSyncedAt ?? undefined,
      }));
      setConflictCount(conflicts.length);
    } catch (e) {
      console.warn('Could not read sync queue counts:', e);
    }
  }, [madrasaId]);

  const triggerSync = useCallback(
    async (forceImmediate = false): Promise<SyncTriggerResult> => {
      setIsSyncing(true);
      let synced = 0;
      let failed = 0;
      let pulled = 0;
      let skippedReason: string | undefined;
      try {
        const pushRes = await syncEngine.processQueue({ forceImmediate, madrasaId });
        synced = pushRes.synced;
        failed = pushRes.failed;
        skippedReason = pushRes.skippedReason;
        if (madrasaId && !isOfflineMode && isFirebaseReady) {
          const pullRes = await syncEngine.pullRemoteChanges(madrasaId, false);
          pulled = pullRes.pulledCount;
        }
      } catch (err) {
        console.warn('Sync trigger error:', err);
      } finally {
        setIsSyncing(false);
        await refreshStats();
      }
      return { synced, failed, pulled, skippedReason };
    },
    [refreshStats, madrasaId, isOfflineMode, isFirebaseReady]
  );

  const restoreFromCloud = useCallback(
    async (targetMadrasaId: string) => {
      const result = await syncEngine.pullRemoteChanges(targetMadrasaId, true);
      await refreshStats();
      return result;
    },
    [refreshStats]
  );

  useEffect(() => {
    refreshStats();
    syncEngine.startWorker();

    const unsubscribeNet = NetInfo.addEventListener((state: NetInfoState) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      setStats((prev) => ({
        ...prev,
        isOnline: online,
      }));
      if (online) {
        triggerSync(false);
      }
    });

    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        triggerSync(false);
      }
    });

    return () => {
      unsubscribeNet();
      appStateSub.remove();
      syncEngine.stopWorker();
    };
  }, [refreshStats, triggerSync]);

  const value = useMemo(
    () => ({
      stats,
      isSyncing,
      isFirebaseReady,
      conflictCount,
      refreshStats,
      triggerSync,
      restoreFromCloud,
    }),
    [stats, isSyncing, isFirebaseReady, conflictCount, refreshStats, triggerSync, restoreFromCloud]
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSyncContext(): SyncContextValue {
  const context = useContext(SyncContext);
  if (!context) {
    throw new Error('useSyncContext must be used within a SyncProvider');
  }
  return context;
}
