import React, { useEffect, useState } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nextProvider } from 'react-i18next';
import i18n, { initPersistedLanguage } from '../src/i18n';
import { getDatabase } from '../src/database/connection';
import { AuthProvider, useAuth } from '../src/features/auth/auth.context';
import { SyncProvider } from '../src/sync/sync.context';
import { AppConfigProvider } from '../src/services/appConfig.context';
import { MaintenanceGate, LocationGate } from '../src/components/AppGates';
import { WelcomeSplash } from '../src/components/WelcomeSplash';
import { syncRepository } from '../src/repositories/sync.repository';

const WELCOME_SEEN_KEY = 'medvonizam_welcome_seen_v1';

function AuthNavigationGate() {
  const { isAuthenticated, isOfflineMode, isLoading, user, madrasaId } = useAuth();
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

  const inLoginScreen = segments[0] === 'login';

  return (
    <MaintenanceGate>
      <LocationGate
        enabled={!isLoading && isAuthenticated && !inLoginScreen}
        uid={user?.uid}
        madrasaId={madrasaId}
      >
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            animation: 'fade',
          }}
        />
      </LocationGate>
    </MaintenanceGate>
  );
}

export default function RootLayout() {
  const [appReady, setAppReady] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);

  useEffect(() => {
    async function initApp() {
      try {
        await getDatabase();
        await initPersistedLanguage();
        const seen = await syncRepository.getMetadata(WELCOME_SEEN_KEY);
        if (seen !== '1') {
          setShowWelcome(true);
        }
      } catch (error) {
        console.error('Failed to initialize app:', error);
      } finally {
        setAppReady(true);
      }
    }
    initApp();
  }, []);

  const handleWelcomeComplete = () => {
    setShowWelcome(false);
    syncRepository.setMetadata(WELCOME_SEEN_KEY, '1').catch(() => {});
  };

  if (!appReady) {
    return null;
  }

  if (showWelcome) {
    return (
      <SafeAreaProvider>
        <WelcomeSplash onComplete={handleWelcomeComplete} />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <I18nextProvider i18n={i18n}>
        <AppConfigProvider>
          <AuthProvider>
            <SyncProvider>
              <AuthNavigationGate />
            </SyncProvider>
          </AuthProvider>
        </AppConfigProvider>
      </I18nextProvider>
    </SafeAreaProvider>
  );
}
