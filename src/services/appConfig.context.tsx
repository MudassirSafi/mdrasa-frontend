import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { getFirestoreDb } from './firebase';

export interface GlobalAppConfig {
  maintenanceMode: boolean;
  maintenanceMessageEn: string;
  maintenanceMessageUr: string;
  minAppVersion: string;
  allowNewSignups: boolean;
  announcementEn: string;
  announcementUr: string;
  supportWhatsApp: string;
}

export const DEFAULT_SUPPORT_WHATSAPP = '03319613655';
export const SECONDARY_SUPPORT_WHATSAPP = '03371322889';

export const DEFAULT_APP_CONFIG: GlobalAppConfig = {
  maintenanceMode: false,
  maintenanceMessageEn: 'Scheduled maintenance is in progress. Please check back shortly.',
  maintenanceMessageUr: 'نظام کی مرمت جاری ہے۔ براہ کرم تھوڑی دیر بعد دوبارہ کوشش کریں۔',
  minAppVersion: '1.0.0',
  allowNewSignups: false,
  announcementEn: '',
  announcementUr: '',
  supportWhatsApp: DEFAULT_SUPPORT_WHATSAPP,
};

export function formatWhatsAppUrl(phone: string, message?: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  // Convert Pakistani local 03xx... to international 923xx...
  const intl = digits.startsWith('0') ? `92${digits.slice(1)}` : digits;
  const text = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${intl}${text}`;
}

interface AppConfigContextValue {
  config: GlobalAppConfig;
  isLoaded: boolean;
  refreshConfig: () => Promise<void>;
}

const AppConfigContext = createContext<AppConfigContextValue>({
  config: DEFAULT_APP_CONFIG,
  isLoaded: true,
  refreshConfig: async () => {},
});

function mergeConfig(data?: Record<string, unknown>): GlobalAppConfig {
  if (!data) return DEFAULT_APP_CONFIG;
  return {
    maintenanceMode: Boolean(data.maintenanceMode),
    maintenanceMessageEn:
      typeof data.maintenanceMessageEn === 'string' && data.maintenanceMessageEn.trim()
        ? data.maintenanceMessageEn
        : DEFAULT_APP_CONFIG.maintenanceMessageEn,
    maintenanceMessageUr:
      typeof data.maintenanceMessageUr === 'string' && data.maintenanceMessageUr.trim()
        ? data.maintenanceMessageUr
        : DEFAULT_APP_CONFIG.maintenanceMessageUr,
    minAppVersion:
      typeof data.minAppVersion === 'string' && data.minAppVersion.trim()
        ? data.minAppVersion
        : DEFAULT_APP_CONFIG.minAppVersion,
    allowNewSignups: data.allowNewSignups === true,
    announcementEn: typeof data.announcementEn === 'string' ? data.announcementEn.trim() : '',
    announcementUr: typeof data.announcementUr === 'string' ? data.announcementUr.trim() : '',
    supportWhatsApp:
      typeof data.supportWhatsApp === 'string' && data.supportWhatsApp.trim()
        ? data.supportWhatsApp.trim()
        : DEFAULT_SUPPORT_WHATSAPP,
  };
}

export function AppConfigProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<GlobalAppConfig>(DEFAULT_APP_CONFIG);
  const [isLoaded, setIsLoaded] = useState(false);

  const refreshConfig = useCallback(async () => {
    const db = getFirestoreDb();
    if (!db) {
      setIsLoaded(true);
      return;
    }
    try {
      const snap = await getDoc(doc(db, 'app_config', 'global'));
      if (snap.exists()) {
        setConfig(mergeConfig(snap.data() as Record<string, unknown>));
      } else {
        setConfig(DEFAULT_APP_CONFIG);
      }
    } catch (err) {
      console.warn('Could not refresh app_config/global:', err);
    } finally {
      setIsLoaded(true);
    }
  }, []);

  useEffect(() => {
    const db = getFirestoreDb();
    if (!db) {
      setIsLoaded(true);
      return;
    }

    const ref = doc(db, 'app_config', 'global');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          setConfig(mergeConfig(snap.data() as Record<string, unknown>));
        } else {
          setConfig(DEFAULT_APP_CONFIG);
        }
        setIsLoaded(true);
      },
      (err) => {
        console.warn('AppConfig snapshot error (using defaults):', err.message);
        setIsLoaded(true);
      }
    );

    return () => unsub();
  }, []);

  const value = useMemo(
    () => ({ config, isLoaded, refreshConfig }),
    [config, isLoaded, refreshConfig]
  );

  return <AppConfigContext.Provider value={value}>{children}</AppConfigContext.Provider>;
}

export function useAppConfig() {
  return useContext(AppConfigContext);
}
