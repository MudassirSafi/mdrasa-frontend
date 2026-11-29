import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import * as Crypto from 'expo-crypto';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';
import {
  getFirebaseAuth,
  getFirestoreDb,
  isFirebaseConfigured,
} from '../../services/firebase';
import { authRepository } from '../../repositories/auth.repository';
import { madrasaRepository } from '../../repositories/madrasa.repository';
import { getQueueCounts } from '../../sync/queue';
import { syncEngine } from '../../sync/engine';
import { migrateLegacyTenantRecords } from '../../database/tenantMigration';
import type { AppLanguage, UserModel, UserRole } from '../../database/schema';
import type { AuthState, AuthUser, SignOutResult, SignUpInput } from './auth.types';

const OFFLINE_LOCAL_USER_ID = 'local-offline-admin';
const OFFLINE_LOCAL_MADRASA_ID = 'default_madrasa';

const initialState: AuthState = {
  isAuthenticated: false,
  isLoading: true,
  isOfflineMode: false,
  user: null,
  madrasaId: null,
  role: null,
};

interface AuthContextValue extends AuthState {
  isFirebaseAvailable: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: SignUpInput) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  continueOffline: () => Promise<void>;
  signOut: (force?: boolean) => Promise<SignOutResult>;
  deleteAccount: () => Promise<void>;
  syncLanguagePreference: (language: AppLanguage) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>(initialState);
  const isFirebaseAvailable = useMemo(() => isFirebaseConfigured(), []);

  useEffect(() => {
    let mounted = true;

    async function bootstrapSession() {
      try {
        // 1. Immediately restore locally cached user session for instant offline startup
        const cachedUser = await authRepository.getActiveUser();
        if (cachedUser && mounted) {
          const offlineOnly = cachedUser.id === OFFLINE_LOCAL_USER_ID;
          setState({
            isAuthenticated: true,
            isLoading: false,
            isOfflineMode: offlineOnly,
            user: {
              uid: cachedUser.id,
              email: cachedUser.email,
              displayName: cachedUser.name,
            },
            madrasaId: cachedUser.madrasaId,
            role: cachedUser.role,
          });
        } else if (!isFirebaseAvailable && mounted) {
          // If Firebase is not configured, seamlessly allow offline-only personal mode
          const now = new Date().toISOString();
          const localUser: UserModel = {
            id: OFFLINE_LOCAL_USER_ID,
            madrasaId: OFFLINE_LOCAL_MADRASA_ID,
            email: 'local@madrasa.offline',
            name: 'Administrator',
            role: 'Admin',
            language: 'en',
            createdAt: now,
            updatedAt: now,
          };
          await authRepository.saveUser(localUser);
          setState({
            isAuthenticated: true,
            isLoading: false,
            isOfflineMode: true,
            user: {
              uid: localUser.id,
              email: localUser.email,
              displayName: localUser.name,
            },
            madrasaId: localUser.madrasaId,
            role: localUser.role,
          });
        } else if (mounted) {
          setState((prev) => ({ ...prev, isLoading: false }));
        }
      } catch (err) {
        console.warn('Auth bootstrap error:', err);
        if (mounted) {
          setState((prev) => ({ ...prev, isLoading: false }));
        }
      }
    }

    bootstrapSession();

    // 2. Subscribe to Firebase Auth state when configured
    const auth = getFirebaseAuth();
    let unsubscribe: (() => void) | undefined;
    if (auth) {
      unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
        if (!mounted) return;
        if (!fbUser) return;

        try {
          const firestore = getFirestoreDb();
          if (!firestore) return;
          const userSnap = await getDoc(doc(firestore, 'users', fbUser.uid));
          if (userSnap.exists()) {
            const data = userSnap.data() as UserModel;
            const userRecord: UserModel = {
              id: fbUser.uid,
              madrasaId: data.madrasaId,
              email: data.email || fbUser.email || '',
              name: data.name || fbUser.displayName || 'Admin',
              role: (data.role as UserRole) || 'Admin',
              language: data.language || 'en',
              createdAt: data.createdAt || new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            await authRepository.saveUser(userRecord);
            if (mounted) {
              setState({
                isAuthenticated: true,
                isLoading: false,
                isOfflineMode: false,
                user: {
                  uid: userRecord.id,
                  email: userRecord.email,
                  displayName: userRecord.name,
                },
                madrasaId: userRecord.madrasaId,
                role: userRecord.role,
              });
            }
          }
        } catch (err) {
          // Offline or transient Firestore error — keep cached SQLite session intact
          console.warn('Firebase auth profile refresh skipped (offline?):', err);
        }
      });
    }

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [isFirebaseAvailable]);

  const signIn = useCallback(async (email: string, password: string): Promise<void> => {
    const auth = getFirebaseAuth();
    const firestore = getFirestoreDb();
    if (!auth || !firestore) {
      throw new Error('Firebase is not configured. Check your .env file.');
    }

    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    const uid = cred.user.uid;
    const now = new Date().toISOString();

    const userRef = doc(firestore, 'users', uid);
    const userSnap = await getDoc(userRef);

    let userRecord: UserModel;
    if (userSnap.exists()) {
      const data = userSnap.data() as UserModel;
      userRecord = {
        id: uid,
        madrasaId: data.madrasaId,
        email: data.email || cred.user.email || email.trim(),
        name: data.name || cred.user.displayName || 'Admin',
        role: (data.role as UserRole) || 'Admin',
        language: data.language || 'en',
        createdAt: data.createdAt || now,
        updatedAt: now,
      };
    } else {
      // Bootstrap profile for a Firebase Auth user created directly in Console
      const newMadrasaId = Crypto.randomUUID();
      userRecord = {
        id: uid,
        madrasaId: newMadrasaId,
        email: cred.user.email || email.trim(),
        name: cred.user.displayName || email.split('@')[0] || 'Admin',
        role: 'Admin',
        language: 'en',
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(userRef, userRecord);
      await setDoc(doc(firestore, 'madrasas', newMadrasaId), {
        id: newMadrasaId,
        name: 'Madrasa Dar-ul-Uloom',
        currency: 'Rs',
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
    }

    await authRepository.saveUser(userRecord);
    // Preserve any pre-existing offline records by migrating them into this madrasa
    await migrateLegacyTenantRecords(userRecord.madrasaId);

    setState({
      isAuthenticated: true,
      isLoading: false,
      isOfflineMode: false,
      user: {
        uid: userRecord.id,
        email: userRecord.email,
        displayName: userRecord.name,
      },
      madrasaId: userRecord.madrasaId,
      role: userRecord.role,
    });

    // Safe new-device restore + push any migrated local records
    syncEngine
      .pullRemoteChanges(userRecord.madrasaId, true)
      .then(() => syncEngine.processQueue({ forceImmediate: true, madrasaId: userRecord.madrasaId }))
      .catch((err) => console.warn('Initial sync after sign-in failed:', err));
  }, []);

  const signUp = useCallback(async (input: SignUpInput): Promise<void> => {
    const auth = getFirebaseAuth();
    const firestore = getFirestoreDb();
    if (!auth || !firestore) {
      throw new Error('Firebase is not configured. Check your .env file.');
    }

    const cred = await createUserWithEmailAndPassword(auth, input.email.trim(), input.password);
    const uid = cred.user.uid;
    const now = new Date().toISOString();
    const madrasaId = Crypto.randomUUID();

    await updateProfile(cred.user, { displayName: input.name.trim() });

    const userRecord: UserModel = {
      id: uid,
      madrasaId,
      email: cred.user.email || input.email.trim(),
      name: input.name.trim(),
      role: 'Admin',
      language: input.language || 'en',
      createdAt: now,
      updatedAt: now,
    };

    // 1. Create /users/{uid} first so Security Rules recognize this user as Admin of madrasaId
    await setDoc(doc(firestore, 'users', uid), userRecord);

    // 2. Create /madrasas/{madrasaId}
    const madrasaDoc = {
      id: madrasaId,
      name: input.madrasaName.trim() || 'Madrasa Dar-ul-Uloom',
      currency: 'Rs',
      version: 1,
      updatedBy: uid,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(doc(firestore, 'madrasas', madrasaId), madrasaDoc);

    // 3. Persist locally & migrate any pre-existing offline records
    await authRepository.saveUser(userRecord);
    await madrasaRepository.upsertFromRemote(madrasaDoc);
    await migrateLegacyTenantRecords(madrasaId);

    setState({
      isAuthenticated: true,
      isLoading: false,
      isOfflineMode: false,
      user: {
        uid: userRecord.id,
        email: userRecord.email,
        displayName: userRecord.name,
      },
      madrasaId,
      role: 'Admin',
    });

    syncEngine.processQueue({ forceImmediate: true, madrasaId }).catch(() => {});
  }, []);

  const sendPasswordReset = useCallback(async (email: string): Promise<void> => {
    const auth = getFirebaseAuth();
    if (!auth) {
      throw new Error('Firebase is not configured.');
    }
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const continueOffline = useCallback(async (): Promise<void> => {
    const now = new Date().toISOString();
    const localUser: UserModel = {
      id: OFFLINE_LOCAL_USER_ID,
      madrasaId: OFFLINE_LOCAL_MADRASA_ID,
      email: 'local@madrasa.offline',
      name: 'Administrator',
      role: 'Admin',
      language: 'en',
      createdAt: now,
      updatedAt: now,
    };
    await authRepository.saveUser(localUser);
    setState({
      isAuthenticated: true,
      isLoading: false,
      isOfflineMode: true,
      user: {
        uid: localUser.id,
        email: localUser.email,
        displayName: localUser.name,
      },
      madrasaId: localUser.madrasaId,
      role: localUser.role,
    });
  }, []);

  const signOut = useCallback(async (force = false): Promise<SignOutResult> => {
    const counts = await getQueueCounts();
    const totalPending = counts.pending + counts.syncing + counts.failed;
    if (totalPending > 0 && !force) {
      return { signedOut: false, hasPendingSync: true, pendingCount: totalPending };
    }

    const auth = getFirebaseAuth();
    if (auth?.currentUser) {
      await firebaseSignOut(auth);
    }
    await authRepository.clearSession();

    setState({
      ...initialState,
      isLoading: false,
    });
    return { signedOut: true };
  }, []);

  const deleteAccount = useCallback(async (): Promise<void> => {
    const auth = getFirebaseAuth();
    const firestore = getFirestoreDb();

    if (auth?.currentUser) {
      const uid = auth.currentUser.uid;
      if (firestore) {
        try {
          await deleteDoc(doc(firestore, 'users', uid));
        } catch (err) {
          console.warn('Could not delete Firestore user doc:', err);
        }
      }
      await deleteUser(auth.currentUser);
    }

    await authRepository.clearSession();
    setState({
      ...initialState,
      isLoading: false,
    });
  }, []);

  const syncLanguagePreference = useCallback(
    async (language: AppLanguage): Promise<void> => {
      if (!state.user) return;
      try {
        await authRepository.updateLanguage(state.user.uid, language);
        const auth = getFirebaseAuth();
        const firestore = getFirestoreDb();
        if (auth?.currentUser && firestore && !state.isOfflineMode) {
          await setDoc(
            doc(firestore, 'users', auth.currentUser.uid),
            { language, updatedAt: new Date().toISOString() },
            { merge: true }
          );
        }
      } catch (err) {
        console.warn('Language preference cloud sync skipped:', err);
      }
    },
    [state.user, state.isOfflineMode]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      isFirebaseAvailable,
      signIn,
      signUp,
      sendPasswordReset,
      continueOffline,
      signOut,
      deleteAccount,
      syncLanguagePreference,
    }),
    [
      state,
      isFirebaseAvailable,
      signIn,
      signUp,
      sendPasswordReset,
      continueOffline,
      signOut,
      deleteAccount,
      syncLanguagePreference,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within <AuthProvider>');
  }
  return ctx;
}
