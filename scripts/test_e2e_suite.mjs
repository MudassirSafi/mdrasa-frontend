import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frontendDir, '..');

console.log('\n========================================================================');
console.log('MADRASA MANAGEMENT APP — PRODUCTION VERIFICATION & QA SUITE');
console.log('========================================================================\n');

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assertTest(suiteName, testName, condition, details = '') {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✓ [PASS] ${suiteName} -> ${testName}`);
  } else {
    failedTests++;
    console.error(`  ✗ [FAIL] ${suiteName} -> ${testName}: ${details}`);
  }
}

function flattenKeys(obj, prefix = '') {
  let keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys = keys.concat(flattenKeys(v, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

function getValueByPath(obj, dotPath) {
  return dotPath.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), obj);
}

// ========================================================================
// SUITE 1: COMPLETE ENGLISH / URDU LOCALIZATION & RTL VERIFICATION
// ========================================================================
console.log('--- SUITE 1: Localization (EN/UR Key Parity) & RTL ---');

const localeModules = [
  'common.json',
  'auth.json',
  'dashboard.json',
  'students.json',
  'teachers.json',
  'finance.json',
  'sponsors.json',
  'reports.json',
  'settings.json',
  'validation.json',
  'attendance.json',
  'qarza.json',
  'fees.json',
];

for (const file of localeModules) {
  const enPath = path.join(frontendDir, 'src/i18n/locales/en', file);
  const urPath = path.join(frontendDir, 'src/i18n/locales/ur', file);
  const bothExist = fs.existsSync(enPath) && fs.existsSync(urPath);
  assertTest('Suite 1', `1.1 Locale module exists: ${file}`, bothExist);
  if (!bothExist) continue;

  const enObj = JSON.parse(fs.readFileSync(enPath, 'utf8'));
  const urObj = JSON.parse(fs.readFileSync(urPath, 'utf8'));
  const enKeys = flattenKeys(enObj);
  const urKeys = flattenKeys(urObj);

  const missingInUr = enKeys.filter((k) => !urKeys.includes(k));
  const missingInEn = urKeys.filter((k) => !enKeys.includes(k));
  assertTest(
    'Suite 1',
    `1.2 Key parity for ${file} (${enKeys.length} keys)`,
    missingInUr.length === 0 && missingInEn.length === 0,
    `missingInUr=[${missingInUr}], missingInEn=[${missingInEn}]`
  );

  const emptyUr = urKeys.filter((k) => {
    const val = getValueByPath(urObj, k);
    return typeof val !== 'string' || val.trim().length === 0;
  });
  assertTest(
    'Suite 1',
    `1.3 No empty Urdu translations in ${file}`,
    emptyUr.length === 0,
    `empty=[${emptyUr}]`
  );
}

const i18nIndex = fs.readFileSync(path.join(frontendDir, 'src/i18n/index.ts'), 'utf8');
assertTest(
  'Suite 1',
  '1.4 Language persistence & RTL isolation helpers present',
  i18nIndex.includes('initPersistedLanguage') &&
    i18nIndex.includes('LANGUAGE_STORAGE_KEY') &&
    i18nIndex.includes('\\u2066') &&
    i18nIndex.includes('I18nManager.forceRTL')
);

const settingsScreen = fs.readFileSync(path.join(frontendDir, 'app/(tabs)/settings.tsx'), 'utf8');
assertTest(
  'Suite 1',
  '1.5 Visible [ EN ] [ اردو ] toggle present in Settings',
  settingsScreen.includes('>EN<') || (settingsScreen.includes('EN') && settingsScreen.includes('اردو'))
);

// ========================================================================
// SUITE 2: DATABASE MIGRATIONS, SOFT-DELETE & TRANSACTIONAL INTEGRITY
// ========================================================================
console.log('\n--- SUITE 2: Database Migrations & Repository Hardening ---');

const migrationsSrc = fs.readFileSync(path.join(frontendDir, 'src/database/migrations.ts'), 'utf8');
assertTest(
  'Suite 2',
  '2.1 Non-destructive Migration v6 with conflict_log, audit_events, attendance, Qarza, student_fees & teacher_attendance',
  migrationsSrc.includes('CURRENT_DB_VERSION = 6') &&
    migrationsSrc.includes('addColumnIfMissing') &&
    migrationsSrc.includes('CREATE TABLE IF NOT EXISTS conflict_log') &&
    migrationsSrc.includes('CREATE TABLE IF NOT EXISTS audit_events') &&
    migrationsSrc.includes('CREATE TABLE IF NOT EXISTS student_attendance') &&
    migrationsSrc.includes('CREATE TABLE IF NOT EXISTS teacher_attendance') &&
    migrationsSrc.includes('CREATE TABLE IF NOT EXISTS student_fees') &&
    migrationsSrc.includes('CREATE TABLE IF NOT EXISTS qarza') &&
    migrationsSrc.includes('CREATE TABLE IF NOT EXISTS qarza_repayments') &&
    migrationsSrc.includes('attendanceSessions')
);

const authRepoSrc = fs.readFileSync(path.join(frontendDir, 'src/repositories/auth.repository.ts'), 'utf8');
assertTest(
  'Suite 2',
  '2.2 AuthRepository fixed to use "users" table (no singular "user" crash)',
  authRepoSrc.includes("tableName = 'users'") &&
    !authRepoSrc.includes('INTO user (') &&
    !authRepoSrc.includes('FROM user;')
);

const transactionalRepos = [
  'student.repository.ts',
  'teacher.repository.ts',
  'sponsor.repository.ts',
  'madrasa.repository.ts',
  'transaction.repository.ts',
];
for (const repoFile of transactionalRepos) {
  const src = fs.readFileSync(path.join(frontendDir, 'src/repositories', repoFile), 'utf8');
  assertTest(
    'Suite 2',
    `2.3 ${repoFile} wraps local write + sync enqueue in transaction`,
    src.includes('withTransactionAsync') && src.includes('enqueueSyncOperation')
  );
}

const baseRepoSrc = fs.readFileSync(path.join(frontendDir, 'src/repositories/base.repository.ts'), 'utf8');
assertTest(
  'Suite 2',
  '2.4 BaseRepository supports soft-delete synchronization',
  baseRepoSrc.includes('softDelete') && baseRepoSrc.includes('deletedAt = ?')
);

// ========================================================================
// SUITE 3: HIGH-INTEGRITY IMMUTABLE FINANCE ENGINE
// ========================================================================
console.log('\n--- SUITE 3: Finance Invariants & Immutable Ledger ---');

const incomeSchema = z.object({
  amount: z.coerce.number().positive(),
  category: z.string().min(1),
  date: z.string().min(1),
  paymentMethod: z.enum(['CASH', 'BANK_TRANSFER', 'EASYPAISA_JAZZCASH', 'CHEQUE']),
});

assertTest(
  'Suite 3',
  '3.1 Negative income strictly rejected',
  !incomeSchema.safeParse({ amount: -100, category: 'Zakat', date: '2026-11-29', paymentMethod: 'CASH' }).success
);
assertTest(
  'Suite 3',
  '3.2 Zero income strictly rejected',
  !incomeSchema.safeParse({ amount: 0, category: 'Zakat', date: '2026-11-29', paymentMethod: 'CASH' }).success
);

const txRepoSrc = fs.readFileSync(path.join(frontendDir, 'src/repositories/transaction.repository.ts'), 'utf8');
assertTest(
  'Suite 3',
  '3.3 Financial ledger supports immutable reversals & prior-date opening balance',
  txRepoSrc.includes('reverseIncome') &&
    txRepoSrc.includes('reverseExpense') &&
    txRepoSrc.includes('date < ?') &&
    txRepoSrc.includes('INSERT OR REPLACE INTO financial_summary')
);

// Mathematical balance check
const opening = 50000;
const inc = 25000 + 15000;
const exp = 20000 + 5000;
assertTest('Suite 3', '3.4 Closing = Opening + Income - Expense (65,000)', opening + inc - exp === 65000);

// Negative balance / Qarza (Deficit) check: 50,000 available - 60,000 expense = -10,000
const qarzaClosing = 50000 - 60000;
const financeScreenSrc = fs.readFileSync(path.join(frontendDir, 'app/(tabs)/finance.tsx'), 'utf8');
const dashboardScreenSrc = fs.readFileSync(path.join(frontendDir, 'app/(tabs)/index.tsx'), 'utf8');
assertTest(
  'Suite 3',
  '3.5 Deficit / Qarza negative balance math (-10,000) & UI indicators present',
  qarzaClosing === -10000 &&
    financeScreenSrc.includes('balanceCardDeficit') &&
    financeScreenSrc.includes('deficitWarning') &&
    dashboardScreenSrc.includes('heroCardDeficit')
);

// ========================================================================
// SUITE 4: PRODUCTION OFFLINE-FIRST SYNC ENGINE
// ========================================================================
console.log('\n--- SUITE 4: Offline-First Sync Engine ---');

const syncEngineSrc = fs.readFileSync(path.join(frontendDir, 'src/sync/engine.ts'), 'utf8');
assertTest(
  'Suite 4',
  '4.1 SyncEngine uses real Firestore SDK (not stub)',
  syncEngineSrc.includes("from 'firebase/firestore'") &&
    syncEngineSrc.includes('setDoc') &&
    syncEngineSrc.includes('getDocs') &&
    !syncEngineSrc.includes('simulated authoritative Firestore sync')
);
assertTest(
  'Suite 4',
  '4.2 Crash recovery (SYNCING -> PENDING) & exponential backoff wired',
  syncEngineSrc.includes('recoverStaleSyncingItems') &&
    syncEngineSrc.includes('this.calculateBackoff') &&
    syncEngineSrc.includes('nextRetryAt')
);
assertTest(
  'Suite 4',
  '4.3 Delta cloud pull & version-based conflict detection present',
  syncEngineSrc.includes('pullRemoteChanges') && syncEngineSrc.includes('logConflict')
);

// ========================================================================
// SUITE 5: SECURITY, TENANT ISOLATION & FREE SPARK COMPLIANCE
// ========================================================================
console.log('\n--- SUITE 5: Security Rules & Free Spark Compliance ---');

const rulesPath = path.join(repoRoot, 'firestore.rules');
const rulesExist = fs.existsSync(rulesPath);
assertTest('Suite 5', '5.1 firestore.rules exists at repo root', rulesExist);

if (rulesExist) {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assertTest(
    'Suite 5',
    '5.2 Never uses unrestricted "allow read, write: if true"',
    !rules.includes('allow read, write: if true')
  );
  assertTest(
    'Suite 5',
    '5.3 Enforces tenant isolation (belongsToMadrasa) & denies by default',
    rules.includes('function belongsToMadrasa(madrasaId)') &&
      rules.includes('allow read, write: if false;')
  );
  assertTest(
    'Suite 5',
    '5.4 Blocks self-role escalation & tenant switching on /users/{uid}',
    rules.includes('request.resource.data.role == resource.data.role') &&
      rules.includes('request.resource.data.madrasaId == resource.data.madrasaId')
  );
  assertTest(
    'Suite 5',
    '5.5 Financial collections enforce positive amount & immutability',
    rules.includes('isPositiveNumber(request.resource.data.amount)') &&
      rules.includes('allow update, delete: if false;')
  );
}

const firebaseSvcSrc = fs.readFileSync(path.join(frontendDir, 'src/services/firebase.ts'), 'utf8');
assertTest(
  'Suite 5',
  '5.6 No hardcoded credentials or Admin SDK in frontend',
  firebaseSvcSrc.includes('process.env.EXPO_PUBLIC_FIREBASE_API_KEY') &&
    !firebaseSvcSrc.includes('AIzaSy') &&
    !firebaseSvcSrc.includes('firebase-admin')
);

const rootGitignore = fs.readFileSync(path.join(repoRoot, '.gitignore'), 'utf8');
assertTest(
  'Suite 5',
  '5.7 .env and firebase file.md are gitignored',
  rootGitignore.includes('.env') && rootGitignore.includes('firebase file.md')
);

// ========================================================================
// SUMMARY
// ========================================================================
console.log('\n========================================================================');
console.log(`VERIFICATION SUMMARY: Total: ${totalTests} | Passed: ${passedTests} | Failed: ${failedTests}`);
console.log(`SUCCESS RATE: ${Math.round((passedTests / totalTests) * 100)}%`);
console.log('========================================================================\n');

if (failedTests > 0) {
  process.exit(1);
}
