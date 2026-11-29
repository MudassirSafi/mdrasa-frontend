import React, { useEffect, useState } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nextProvider } from 'react-i18next';
import i18n, { initPersistedLanguage } from '../src/i18n';
import { getDatabase } from '../src/database/connection';
import { AuthProvider, useAuth } from '../src/features/auth/auth.context';
import { SyncProvider } from '../src/sync/sync.context';

function AuthNavigationGate() {
  const { isAuthenticated, isOfflineMode, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    const inLoginScreen = segments[0] === 'login';

    if (!isAuthenticated && !inLoginScreen) {
      router.replace('/login');
    } else if (isAuthenticated && !isOfflineMode && inLoginScreen) {
      // Only auto-redirect away from /login once signed into a real cloud account;
      // offline-mode users are allowed to open /login to upgrade to cloud backup.
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, isOfflineMode, isLoading, segments, router]);

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'fade',
        }}
      />
    </>
  );
}

export default function RootLayout() {
  const [appReady, setAppReady] = useState(false);

  useEffect(() => {
    async function initApp() {
      try {
        await getDatabase();
        await initPersistedLanguage();
      } catch (error) {
        console.error('Failed to initialize app:', error);
      } finally {
        setAppReady(true);
      }
    }
    initApp();
  }, []);

  if (!appReady) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <I18nextProvider i18n={i18n}>
        <AuthProvider>
          <SyncProvider>
            <AuthNavigationGate />
          </SyncProvider>
        </AuthProvider>
      </I18nextProvider>
    </SafeAreaProvider>
  );
}
