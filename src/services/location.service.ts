import * as Location from 'expo-location';
import { doc, setDoc } from 'firebase/firestore';
import { getFirestoreDb } from './firebase';

export interface CapturedLocation {
  lat: number;
  lng: number;
  accuracy: number | null;
  address: string;
  updatedAt: string;
}

const THROTTLE_MS = 15 * 60 * 1000; // Max 1 write per 15 minutes per session
let lastSyncedAt = 0;

export async function getLocationPermissionStatus(): Promise<{
  granted: boolean;
  canAskAgain: boolean;
}> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    return {
      granted: perm.status === 'granted',
      canAskAgain: perm.canAskAgain !== false,
    };
  } catch {
    return { granted: false, canAskAgain: true };
  }
}

export async function requestForegroundLocation(): Promise<{
  granted: boolean;
  canAskAgain: boolean;
}> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    return {
      granted: perm.status === 'granted',
      canAskAgain: perm.canAskAgain !== false,
    };
  } catch {
    return { granted: false, canAskAgain: true };
  }
}

export async function captureAndSyncLocation(params: {
  uid?: string | null;
  madrasaId?: string | null;
  force?: boolean;
}): Promise<CapturedLocation | null> {
  const nowMs = Date.now();
  if (!params.force && nowMs - lastSyncedAt < THROTTLE_MS) {
    return null;
  }

  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== 'granted') return null;

    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

    let address = '';
    try {
      const places = await Location.reverseGeocodeAsync({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      });
      if (places.length > 0) {
        const p = places[0];
        const parts = [p.name, p.street, p.district, p.city, p.region, p.country].filter(
          (v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx
        );
        address = parts.join(', ');
      }
    } catch {
      // Reverse geocoding is optional; coordinates are still authoritative
    }

    const captured: CapturedLocation = {
      lat: Number(pos.coords.latitude.toFixed(6)),
      lng: Number(pos.coords.longitude.toFixed(6)),
      accuracy: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null,
      address,
      updatedAt: new Date().toISOString(),
    };

    const db = getFirestoreDb();
    if (db) {
      const writes: Promise<void>[] = [];
      if (params.uid) {
        writes.push(
          setDoc(
            doc(db, 'users', params.uid),
            { lastLocation: captured, updatedAt: captured.updatedAt },
            { merge: true }
          )
        );
      }
      if (params.madrasaId && params.madrasaId !== 'default_madrasa') {
        writes.push(
          setDoc(
            doc(db, 'madrasas', params.madrasaId),
            { lastLocation: captured, updatedAt: captured.updatedAt },
            { merge: true }
          )
        );
      }
      if (writes.length > 0) {
        await Promise.allSettled(writes);
      }
    }

    lastSyncedAt = nowMs;
    return captured;
  } catch (err) {
    console.warn('Location capture skipped:', err);
    return null;
  }
}
