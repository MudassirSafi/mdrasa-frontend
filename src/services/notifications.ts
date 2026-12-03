import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { syncRepository } from '../repositories/sync.repository';

const QARZA_CHANNEL_ID = 'qarza-reminders';

// Show notifications prominently even when the app is in the foreground
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

async function ensureNotificationPermissions(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(QARZA_CHANNEL_ID, {
        name: 'Qarza Return Reminders',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#25B8B0',
        sound: 'default',
      });
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    if (existingStatus === 'granted') return true;

    const { status } = await Notifications.requestPermissionsAsync();
    return status === 'granted';
  } catch (err) {
    console.warn('Notification permission check failed:', err);
    return false;
  }
}

function metaKeyForQarza(qarzaId: string): string {
  return `qarza_notif_${qarzaId}`;
}

/**
 * Cancels any previously scheduled local device notification for a Qarza entry.
 */
export async function cancelQarzaReminder(qarzaId: string): Promise<void> {
  try {
    const existingId = await syncRepository.getMetadata(metaKeyForQarza(qarzaId));
    if (existingId) {
      await Notifications.cancelScheduledNotificationAsync(existingId).catch(() => {});
      await syncRepository.setMetadata(metaKeyForQarza(qarzaId), '');
    }
  } catch (err) {
    console.warn('Failed to cancel Qarza reminder:', err);
  }
}

/**
 * Schedules a local device notification on the exact Expected Return Date (`YYYY-MM-DD`).
 * Fires at 9:00 AM local time on that date (or 60 seconds from now if today is selected after 9 AM).
 */
export async function scheduleQarzaReminder(params: {
  qarzaId: string;
  lenderName: string;
  remainingAmount: number;
  currency: string;
  dueDate: string; // YYYY-MM-DD
}): Promise<boolean> {
  const { qarzaId, lenderName, remainingAmount, currency, dueDate } = params;

  // Always clear previous reminder first
  await cancelQarzaReminder(qarzaId);

  if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || remainingAmount <= 0) {
    return false;
  }

  const granted = await ensureNotificationPermissions();
  if (!granted) return false;

  const [yStr, mStr, dStr] = dueDate.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (!year || !month || !day) return false;

  const now = new Date();
  let triggerDate = new Date(year, month - 1, day, 9, 0, 0, 0);

  // If the user selected today's date and 9:00 AM has already passed, notify in 60 seconds
  const isToday =
    now.getFullYear() === year &&
    now.getMonth() === month - 1 &&
    now.getDate() === day;

  if (triggerDate.getTime() <= now.getTime()) {
    if (isToday) {
      triggerDate = new Date(now.getTime() + 60 * 1000);
    } else {
      // Past date — do not schedule an old notification
      return false;
    }
  }

  try {
    const notifId = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'MedvoNizam — Qarza Return Reminder',
        body: `Expected return date today for ${lenderName} (${currency} ${remainingAmount.toLocaleString()}).`,
        sound: 'default',
        data: { qarzaId, type: 'QARZA_DUE' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
        channelId: Platform.OS === 'android' ? QARZA_CHANNEL_ID : undefined,
      },
    });
    await syncRepository.setMetadata(metaKeyForQarza(qarzaId), notifId);
    return true;
  } catch (err) {
    console.warn('Failed to schedule Qarza reminder:', err);
    return false;
  }
}
