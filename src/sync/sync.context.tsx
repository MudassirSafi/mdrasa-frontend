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

interface SyncContextValue {
  stats: SyncStats;
  isFirebaseReady: boolean;
  conflictCount: number;
  refreshStats: () => Promise<void>;
  triggerSync: (forceImmediate?: boolean) => Promise<void>;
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
  isFirebaseReady: false,
  conflictCount: 0,
  refreshStats: async () => {},
  triggerSync: async () => {},
  restoreFromCloud: async () => ({ pulledCount: 0, conflictCount: 0 }),
});

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { madrasaId, isOfflineMode } = useAuth();
  const [stats, setStats] = useState<SyncStats>(defaultStats);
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
    async (forceImmediate = false) => {
      try {
        await syncEngine.processQueue({ forceImmediate, madrasaId });
        if (madrasaId && !isOfflineMode && isFirebaseReady) {
          await syncEngine.pullRemoteChanges(madrasaId, false);
        }
      } catch (err) {
        console.warn('Sync trigger error:', err);
      } finally {
        await refreshStats();
      }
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
      isFirebaseReady,
      conflictCount,
      refreshStats,
      triggerSync,
      restoreFromCloud,
    }),
    [stats, isFirebaseReady, conflictCount, refreshStats, triggerSync, restoreFromCloud]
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
