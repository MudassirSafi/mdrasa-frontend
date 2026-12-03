import i18n from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import { I18nManager, Platform } from 'react-native';
import * as Localization from 'expo-localization';
import { syncRepository } from '../repositories/sync.repository';
import type { AppLanguage } from '../database/schema';

import enCommon from './locales/en/common.json';
import enAuth from './locales/en/auth.json';
import enDashboard from './locales/en/dashboard.json';
import enStudents from './locales/en/students.json';
import enTeachers from './locales/en/teachers.json';
import enFinance from './locales/en/finance.json';
import enSponsors from './locales/en/sponsors.json';
import enReports from './locales/en/reports.json';
import enSettings from './locales/en/settings.json';
import enValidation from './locales/en/validation.json';
import enAttendance from './locales/en/attendance.json';
import enQarza from './locales/en/qarza.json';
import enFees from './locales/en/fees.json';

import urCommon from './locales/ur/common.json';
import urAuth from './locales/ur/auth.json';
import urDashboard from './locales/ur/dashboard.json';
import urStudents from './locales/ur/students.json';
import urTeachers from './locales/ur/teachers.json';
import urFinance from './locales/ur/finance.json';
import urSponsors from './locales/ur/sponsors.json';
import urReports from './locales/ur/reports.json';
import urSettings from './locales/ur/settings.json';
import urValidation from './locales/ur/validation.json';
import urAttendance from './locales/ur/attendance.json';
import urQarza from './locales/ur/qarza.json';
import urFees from './locales/ur/fees.json';

const LANGUAGE_STORAGE_KEY = 'app_language';

const enBundle = {
  common: enCommon,
  nav: enCommon.nav,
  sync: enCommon.sync,
  auth: enAuth,
  dashboard: enDashboard,
  students: enStudents,
  teachers: enTeachers,
  finance: enFinance,
  sponsors: enSponsors,
  reports: enReports,
  settings: enSettings,
  validation: enValidation,
  attendance: enAttendance,
  qarza: enQarza,
  fees: enFees,
};

const urBundle = {
  common: urCommon,
  nav: urCommon.nav,
  sync: urCommon.sync,
  auth: urAuth,
  dashboard: urDashboard,
  students: urStudents,
  teachers: urTeachers,
  finance: urFinance,
  sponsors: urSponsors,
  reports: urReports,
  settings: urSettings,
  validation: urValidation,
  attendance: urAttendance,
  qarza: urQarza,
  fees: urFees,
};

export const resources = {
  en: { translation: enBundle },
  ur: { translation: urBundle },
};

function detectInitialLanguage(): AppLanguage {
  try {
    const locales = Localization.getLocales();
    if (locales?.[0]?.languageCode === 'ur') {
      return 'ur';
    }
  } catch {
    // Fallback safely to English
  }
  return 'en';
}

export const defaultLanguage: AppLanguage = 'en';

i18n.use(initReactI18next).init({
  resources,
  lng: defaultLanguage,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
  compatibilityJSON: 'v4',
});

/**
 * Restores persisted language from SQLite before the UI renders.
 * Ensures language preference survives app restarts and synchronization.
 */
export async function initPersistedLanguage(): Promise<AppLanguage> {
  try {
    const saved = await syncRepository.getMetadata(LANGUAGE_STORAGE_KEY);
    const resolved: AppLanguage =
      saved === 'ur' || saved === 'en' ? saved : detectInitialLanguage();

    if (i18n.language !== resolved) {
      await i18n.changeLanguage(resolved);
    }

    const shouldBeRTL = resolved === 'ur';
    if (I18nManager.isRTL !== shouldBeRTL) {
      I18nManager.allowRTL(shouldBeRTL);
      I18nManager.forceRTL(shouldBeRTL);
    }

    if (!saved) {
      await syncRepository.setMetadata(LANGUAGE_STORAGE_KEY, resolved);
    }

    return resolved;
  } catch (err) {
    console.warn('Could not restore persisted language:', err);
    return defaultLanguage;
  }
}

/**
 * Switches language, persists locally in SQLite, and configures native RTL direction.
 * Returns `requiresRestart: true` when native I18nManager direction flipped and needs reload.
 */
export async function changeLanguage(
  lng: AppLanguage
): Promise<{ requiresRestart: boolean }> {
  await i18n.changeLanguage(lng);
  await syncRepository.setMetadata(LANGUAGE_STORAGE_KEY, lng);

  const shouldBeRTL = lng === 'ur';
  let requiresRestart = false;

  if (Platform.OS !== 'web' && I18nManager.isRTL !== shouldBeRTL) {
    I18nManager.allowRTL(shouldBeRTL);
    I18nManager.forceRTL(shouldBeRTL);
    requiresRestart = true;
  } else if (Platform.OS === 'web' && typeof document !== 'undefined') {
    document.documentElement.dir = shouldBeRTL ? 'rtl' : 'ltr';
    document.documentElement.lang = lng;
  }

  return { requiresRestart };
}

/**
 * Reactive RTL & Urdu typography helper hook.
 */
export function useRTL() {
  const { i18n: activeI18n } = useTranslation();
  const isUrdu = activeI18n.language === 'ur';
  const isRTL = isUrdu || I18nManager.isRTL;

  return {
    isUrdu,
    isRTL,
    textAlign: (isRTL ? 'right' : 'left') as 'left' | 'right',
    rowDirection: (isRTL ? 'row-reverse' : 'row') as 'row' | 'row-reverse',
    backIcon: (isRTL ? 'arrow-forward' : 'arrow-back') as 'arrow-back' | 'arrow-forward',
    forwardChevron: (isRTL ? 'chevron-back' : 'chevron-forward') as 'chevron-back' | 'chevron-forward',
    prevChevron: (isRTL ? 'chevron-forward' : 'chevron-back') as 'chevron-back' | 'chevron-forward',
    nextChevron: (isRTL ? 'chevron-back' : 'chevron-forward') as 'chevron-back' | 'chevron-forward',
    urduTextStyle: isUrdu
      ? {
          lineHeight: 26,
          writingDirection: 'rtl' as const,
        }
      : undefined,
    ltrIsolatedStyle: {
      writingDirection: 'ltr' as const,
    },
  };
}

/**
 * Formats currency consistently while keeping numeric reading order intact in both LTR and RTL.
 */
export function formatCurrency(
  amount: number,
  currency = 'Rs',
  sign?: '+' | '-'
): string {
  const safeAmount = Number.isFinite(amount) ? Math.abs(amount) : 0;
  const formatted = safeAmount.toLocaleString('en-US');
  const prefix = sign ? sign : amount < 0 ? '-' : '';
  // Left-to-Right Isolate (U+2066 ... U+2069) prevents visual corruption of +/- and digits in Urdu RTL
  return `\u2066${prefix}${currency} ${formatted}\u2069`;
}

/**
 * Translates Zod error messages if they are i18n keys (e.g. 'validation.amountPositive').
 */
export function translateValidationMessage(message: string): string {
  if (message.startsWith('validation.') || message.startsWith('common.')) {
    return i18n.t(message);
  }
  return message;
}

export default i18n;
