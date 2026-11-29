import type { AppLanguage, UserRole } from '../../database/schema';

export interface AuthUser {
  uid: string;
  email: string;
  displayName?: string;
}

export interface AuthState {
  isAuthenticated: boolean;
  isLoading: boolean;
  isOfflineMode: boolean;
  user: AuthUser | null;
  madrasaId: string | null;
  role: UserRole | null;
}

export interface SignOutResult {
  signedOut: boolean;
  hasPendingSync?: boolean;
  pendingCount?: number;
}

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
  madrasaName: string;
  language?: AppLanguage;
}
