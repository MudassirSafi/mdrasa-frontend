# Madrasa Management App — Production Architecture, Setup & Operations Guide

## 1. Architecture Overview

The Madrasa Management App is an **offline-first mobile application** built with **Expo SDK 57 (React Native 0.86, Expo Router, TypeScript)** backed by a local **SQLite (`expo-sqlite`)** database and **Firebase Spark (Free Plan)** cloud services (**Firebase Authentication + Cloud Firestore + Firestore Security Rules**).

```text
Application UI (Expo Router: English LTR + Urdu RTL)
        │
Application Contexts (AuthProvider, SyncProvider, i18next)
        │
Repository Layer (Student, Teacher, Sponsor, Transaction, Madrasa, Auth, Sync)
        │
   ┌────┴──────────────────────┐
   │                           │
SQLite (madrasa_prod.db v2)   Cloud Firestore (Spark Free Plan)
   │                           │
   └───────────┬───────────────┘
               │
       SyncEngine (Push + Delta Pull + New-Device Restore)
               │
     Persistent sync_queue + conflict_log + audit_events
```

### Why Direct Client-to-Firestore (No Cloud Functions)?
- Deploying `backend/` Firebase Cloud Functions requires upgrading to the paid **Blaze** plan.
- Direct **Client SDK → Firebase Auth + Cloud Firestore + Strict `firestore.rules`** runs **100% on the Free Spark Plan** with **zero billing account** and enforces all authentication, tenant isolation (`madrasaId`), RBAC (`Admin`/`Staff`/`Viewer`), and immutable financial invariants server-side on Google's infrastructure.

---

## 2. Updated Folder Structure

```text
d:\madrasa\
├── firebase.json                 # Root Firebase config (firestore.rules + firestore.indexes.json ONLY — Spark Free)
├── firestore.rules               # Strict tenant-isolated, RBAC, immutable-ledger Security Rules
├── firestore.indexes.json        # Required Firestore query indexes
├── docs/
│   └── ARCHITECTURE_AND_SETUP.md # This documentation
├── backend/                      # Legacy Cloud Functions (NOT deployed; preserved for reference only)
└── frontend/
    ├── .env                      # Local Firebase Web config (gitignored — NEVER commit)
    ├── .env.example              # Safe template for required EXPO_PUBLIC_FIREBASE_* keys
    ├── app/
    │   ├── _layout.tsx           # DB init, persisted language restore, AuthNavigationGate
    │   ├── login.tsx             # Sign In, Sign Up, Password Reset, Offline Mode, [EN | اردو] toggle
    │   ├── (tabs)/
    │   │   ├── index.tsx         # Visual Dashboard (Balance hero, 4 stat cards, 6 quick tiles, Recent Activity)
    │   │   ├── students.tsx      # Students management (search, filter, soft-delete, EN/UR)
    │   │   ├── teachers.tsx      # Teachers management & salary info (EN/UR)
    │   │   ├── finance.tsx       # Immutable Finance ledger + Salary payouts + Reversals (EN/UR)
    │   │   └── settings.tsx      # [EN | اردو] toggle, Cloud Sync, Restore, Madrasa Profile, Account Deletion
    │   ├── sponsors.tsx          # Monthly sponsors & dual-write payment ledger (EN/UR)
    │   ├── reports.tsx           # Monthly summary & category breakdown (EN/UR)
    │   └── privacy.tsx           # Full bilingual Privacy Policy (EN/UR)
    ├── scripts/
    │   └── test_e2e_suite.mjs    # Automated QA verification suite
    └── src/
        ├── database/             # connection.ts, schema.ts, migrations.ts (v2), tenantMigration.ts
        ├── features/             # auth/ (Firebase + offline cache), students/, teachers/, sponsors/, finance/
        ├── i18n/                 # index.ts (persistence + useRTL + formatCurrency) + locales/{en,ur}/*.json
        ├── repositories/         # Transactional SQLite + sync outbox repositories
        ├── services/             # firebase.ts (env-driven Spark SDK init)
        └── sync/                 # engine.ts (push/pull/restore/conflict), queue.ts, sync.context.tsx
```

---

## 3. Database Changes (Non-Destructive Migration v1 → v2)

`src/database/migrations.ts` safely upgrades existing `madrasa_prod.db` installations without losing any local data:
- Enables SQLite `WAL` mode.
- Adds `version`, `deletedAt`, `updatedBy` columns to `madrasa`, `students`, `teachers`, `sponsors`.
- Adds `adjustmentOfId`, `isReversal`, `version`, `deletedAt` to `income` and `expenses`.
- Adds `language` to `users` and `nextRetryAt` to `sync_queue`.
- Creates `conflict_log` (preserves version conflicts without silently discarding data) and `audit_events` (immutable financial audit trail).
- Fixed `AuthRepository` table mismatch (`user` → `users`).
- `migrateLegacyTenantRecords()` safely re-parents any offline records created under `'default_madrasa'` when signing into a real Firebase madrasa account.

---

## 4. Firebase Setup Instructions (Manual Console Checklist)

Complete these one-time steps in [Firebase Console](https://console.firebase.google.com/) for project **`madrasa-9fb10`**:

1. **Verify Free Plan**: Confirm bottom-left shows **Spark (No-cost)**. Do **not** upgrade to Blaze or attach a billing card.
2. **Enable Authentication**: Go to **Build → Authentication → Sign-in method** → enable **Email/Password** only (keep Phone/SMS OFF).
3. **Create Firestore Database**: Go to **Build → Firestore Database → Create database** → choose a nearby region (e.g. `asia-south1`) → select **Start in production mode**.
4. **Deploy Security Rules & Indexes (100% Free on Spark)**:
   ```powershell
   cd d:\madrasa
   firebase login
   firebase use madrasa-9fb10
   firebase deploy --only firestore:rules,firestore:indexes
   ```
5. **Clean up temporary file**: Once you have verified `frontend/.env` works, you may safely delete `d:\madrasa\firebase file.md` (it is also already listed in `.gitignore`).

---

## 5. Environment Variables (`frontend/.env`)

See `frontend/.env.example`:
- `EXPO_PUBLIC_FIREBASE_API_KEY`
- `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `EXPO_PUBLIC_FIREBASE_PROJECT_ID`
- `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `EXPO_PUBLIC_FIREBASE_APP_ID`
- `EXPO_PUBLIC_FIREBASE_SYNC_ENABLED` (`true` or `false`)

> **Security Note:** Never place Firebase Admin SDK or Service Account private keys in the frontend or `.env`. Client web config keys are safe; all data access is enforced by Firebase Auth + `firestore.rules`.

---

## 6. Synchronization & Conflict Resolution Design

- **Local-First Writes**: Every create/update/soft-delete runs inside `db.withTransactionAsync(...)` together with `enqueueSyncOperation(...)`. UI updates immediately without waiting for network.
- **Crash Recovery**: On boot, `recoverStaleSyncingItems()` resets any interrupted `SYNCING` rows back to `PENDING`.
- **Exponential Backoff**: Failed items schedule `nextRetryAt` at `min(2^attempt * 1000ms, 60000ms)`.
- **Idempotency**: Stable client-generated UUIDs (`entityId`) prevent duplicate cloud records on retry. Immutable financial collections (`income`, `expenses`, `audit_events`) verify server existence on retry so previously committed transactions never fail.
- **Conflict Policy**:
  - **Financial records**: Immutable append-only; corrections are recorded via `reverseIncome()` / `reverseExpense()` (long-press a transaction in Finance).
  - **Profiles (`students`, `teachers`, `sponsors`, `madrasa`)**: Version-based detection; concurrent edits are logged in `conflict_log` so data is never silently lost.
- **New-Device Restore**: Signing in on a new device runs `pullRemoteChanges(madrasaId, true)` to populate SQLite while preserving any local unsynced records.

---

## 7. English / Urdu Localization & True RTL

- Modular dictionaries live in `frontend/src/i18n/locales/en/` and `frontend/src/i18n/locales/ur/` (10 domain files each, verified for 100% key parity).
- Language preference is persisted in SQLite (`sync_metadata.app_language`) and synced to `/users/{uid}.language`.
- Visible **`[ EN ] [ اردو ]`** segmented toggle is available on both **Settings** and **Login**.
- **RTL Support**: Uses logical layout properties (`marginStart`/`marginEnd`), reactive `useRTL()` directional icon mirroring (`arrow-back`/`arrow-forward`, `chevron-back`/`chevron-forward`), Unicode Left-to-Right Isolates (`\u2066...\u2069`) in `formatCurrency()` to prevent numeric/sign corruption in Urdu, and `I18nManager.forceRTL()` with restart notice when flipping native direction.

---

## 8. Build, Run & Verification Commands

```powershell
# Run Frontend (Expo)
cd d:\madrasa\frontend
npx expo start -c

# TypeScript Check & Automated QA Suite
npm run typecheck
npm run test:e2e

# Deploy Firestore Security Rules & Indexes (Free Spark Plan)
cd d:\madrasa
firebase deploy --only firestore:rules,firestore:indexes
```

---

## 9. Free-Service & Billing Audit

| Service | Plan | Monthly Cost | Billing Card Required? |
|---|---|---|---|
| Local SQLite (`expo-sqlite`) | On-device | \$0 | No |
| Firebase Authentication (Email/Password) | Spark Free | \$0 | No |
| Cloud Firestore (1 GiB, 50k reads/day, 20k writes/day) | Spark Free | \$0 | No |
| Firestore Security Rules & Indexes | Spark Free | \$0 | No |
| Cloud Functions (`backend/`) | **Not Deployed** | \$0 | No |
| Cloud Storage / Phone SMS Auth | **Not Used** | \$0 | No |

---

## 10. Remaining Limitations / Next Steps

- **Native RTL Flip Restart**: On Android/iOS, React Native's `I18nManager.forceRTL()` requires restarting the app once after switching between English and Urdu for native navigation stacks to mirror completely (handled transparently with a bilingual prompt).
- **Firebase App Check**: Can be enabled in monitoring mode later once Android SHA-256 / Play Integrity is configured in EAS production builds.
- **Staff/Viewer Invitations**: Currently new sign-ups create an `Admin` account for their own Madrasa; adding multi-user staff invitations within an existing Madrasa can be done via Admin-managed user docs or invite codes in a future iteration.
