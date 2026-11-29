export const colors = {
  primary: '#0F5132', // Deep emerald green
  primaryLight: '#D1E7DD',
  primaryDark: '#0A3622',
  
  secondary: '#2B6CB0', // Muted slate blue
  secondaryLight: '#EBF8FF',
  
  background: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceSubtle: '#F1F5F9',
  
  text: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#94A3B8',
  textInverse: '#FFFFFF',
  
  border: '#E2E8F0',
  borderDark: '#CBD5E1',
  
  // Semantic Alerts
  success: '#16A34A',
  successLight: '#DCFCE7',
  warning: '#D97706',
  warningLight: '#FEF3C7',
  error: '#DC2626',
  errorLight: '#FEE2E2',
  info: '#2563EB',
  infoLight: '#DBEAFE',

  // Status badges for Sync
  syncPending: '#F59E0B',
  syncSyncing: '#3B82F6',
  syncSynced: '#10B981',
  syncFailed: '#EF4444',
} as const;

export type Colors = typeof colors;
