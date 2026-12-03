export const colors = {
  primary: '#013E45', // MedvoNizam Deep Teal
  primaryLight: '#E0F4F3', // Soft Turquoise tint
  primaryDark: '#012B30', // Deeper Teal for headers/pressed states
  
  secondary: '#25B8B0', // MedvoNizam Turquoise accent
  secondaryLight: '#E6F8F7',
  
  background: '#F7FAFA', // Clean crisp light canvas
  surface: '#FFFFFF', // Pure white cards
  surfaceSubtle: '#EFF5F5',
  
  text: '#0F1E22',
  textSecondary: '#476166',
  textMuted: '#8CA0A4',
  textInverse: '#FFFFFF',
  
  border: '#DCE7E8',
  borderDark: '#C2D4D6',
  
  // Semantic Alerts
  success: '#0D9488',
  successLight: '#CCFBF1',
  warning: '#D97706',
  warningLight: '#FEF3C7',
  error: '#DC2626',
  errorLight: '#FEE2E2',
  info: '#0284C7',
  infoLight: '#E0F2FE',

  // Status badges for Sync
  syncPending: '#F59E0B',
  syncSyncing: '#25B8B0',
  syncSynced: '#0D9488',
  syncFailed: '#EF4444',
} as const;

export type Colors = typeof colors;
