import type { SQLiteDatabase } from 'expo-sqlite';

export const CURRENT_DB_VERSION = 6;

async function addColumnIfMissing(
  db: SQLiteDatabase,
  table: string,
  column: string,
  definition: string
): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table});`);
  const exists = columns.some((c) => c.name === column);
  if (!exists) {
    await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export async function runMigrations(db: SQLiteDatabase): Promise<void> {
  // Enable WAL mode for better reliability and concurrent read/write performance
  await db.execAsync('PRAGMA journal_mode = WAL;');

  // Create migrations table if not exists
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      appliedAt TEXT NOT NULL
    );
  `);

  const result = await db.getAllAsync<{ version: number }>(
    'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1;'
  );

  const currentVersion = result.length > 0 ? result[0].version : 0;

  if (currentVersion < 1) {
    await db.withTransactionAsync(async () => {
      // 1. Madrasa table
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS madrasa (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          address TEXT,
          phone TEXT,
          currency TEXT NOT NULL DEFAULT 'PKR',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
      `);

      // 2. Users table
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          email TEXT NOT NULL,
          name TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('Admin', 'Staff', 'Viewer')),
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
      `);

      // 3. Students table
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS students (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          fullName TEXT NOT NULL,
          guardianName TEXT,
          phone TEXT,
          dob TEXT,
          program TEXT,
          admissionDate TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          address TEXT,
          notes TEXT,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_students_madrasa ON students(madrasaId);
        CREATE INDEX IF NOT EXISTS idx_students_status ON students(status);
      `);

      // 4. Teachers table
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS teachers (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          name TEXT NOT NULL,
          phone TEXT,
          role TEXT,
          subject TEXT,
          salary REAL DEFAULT 0,
          joiningDate TEXT,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          notes TEXT,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_teachers_madrasa ON teachers(madrasaId);
      `);

      // 5. Sponsors table
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS sponsors (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          name TEXT NOT NULL,
          phone TEXT,
          monthlyCommitment REAL NOT NULL DEFAULT 0,
          startDate TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          notes TEXT,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sponsors_madrasa ON sponsors(madrasaId);
      `);

      // 6. Income table
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS income (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          amount REAL NOT NULL,
          category TEXT NOT NULL,
          sponsorId TEXT,
          receivedFrom TEXT,
          date TEXT NOT NULL,
          paymentMethod TEXT,
          note TEXT,
          createdBy TEXT NOT NULL,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_income_madrasa_date ON income(madrasaId, date);
        CREATE INDEX IF NOT EXISTS idx_income_category ON income(category);
      `);

      // 7. Expenses table
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS expenses (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          amount REAL NOT NULL,
          category TEXT NOT NULL,
          teacherId TEXT,
          salaryMonth TEXT,
          paidTo TEXT,
          date TEXT NOT NULL,
          paymentMethod TEXT,
          note TEXT,
          createdBy TEXT NOT NULL,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_expenses_madrasa_date ON expenses(madrasaId, date);
        CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category);
      `);

      // 8. Financial summary cache table
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS financial_summary (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          month INTEGER NOT NULL,
          year INTEGER NOT NULL,
          openingBalance REAL NOT NULL DEFAULT 0,
          totalIncome REAL NOT NULL DEFAULT 0,
          totalExpense REAL NOT NULL DEFAULT 0,
          closingBalance REAL NOT NULL DEFAULT 0,
          calculatedAt TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_financial_summary ON financial_summary(madrasaId, year, month);
      `);

      // 9. Persistent Sync Queue table (CRITICAL)
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS sync_queue (
          queueId TEXT PRIMARY KEY NOT NULL,
          entityType TEXT NOT NULL,
          entityId TEXT NOT NULL,
          operation TEXT NOT NULL,
          payload TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          attemptCount INTEGER NOT NULL DEFAULT 0,
          createdAt TEXT NOT NULL,
          lastAttemptAt TEXT,
          lastError TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_sync_queue_status ON sync_queue(status, createdAt);
      `);

      // 10. Sync metadata table
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS sync_metadata (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
      `);

      // Record migration version 1
      await db.runAsync(
        'INSERT OR IGNORE INTO schema_migrations (version, appliedAt) VALUES (?, ?);',
        1,
        new Date().toISOString()
      );
    });
  }

  // Non-destructive Migration v2: versioning, soft-deletes, backoff, conflict log, audit trail
  if (currentVersion < 2) {
    await db.withTransactionAsync(async () => {
      // Version & soft-delete metadata across entity tables
      const versionedTables = ['madrasa', 'students', 'teachers', 'sponsors'];
      for (const tbl of versionedTables) {
        await addColumnIfMissing(db, tbl, 'version', 'INTEGER NOT NULL DEFAULT 1');
        await addColumnIfMissing(db, tbl, 'deletedAt', 'TEXT');
        await addColumnIfMissing(db, tbl, 'updatedBy', 'TEXT');
      }
      await addColumnIfMissing(db, 'madrasa', 'syncStatus', "TEXT NOT NULL DEFAULT 'PENDING'");

      // Immutable financial records: reversal/adjustment links + versioning
      for (const finTbl of ['income', 'expenses']) {
        await addColumnIfMissing(db, finTbl, 'adjustmentOfId', 'TEXT');
        await addColumnIfMissing(db, finTbl, 'isReversal', 'INTEGER NOT NULL DEFAULT 0');
        await addColumnIfMissing(db, finTbl, 'version', 'INTEGER NOT NULL DEFAULT 1');
        await addColumnIfMissing(db, finTbl, 'deletedAt', 'TEXT');
      }

      // User language preference
      await addColumnIfMissing(db, 'users', 'language', "TEXT DEFAULT 'en'");

      // Exponential backoff scheduling column on sync_queue
      await addColumnIfMissing(db, 'sync_queue', 'nextRetryAt', 'TEXT');

      // Conflict log table (preserves conflicts instead of silently discarding data)
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS conflict_log (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          entityType TEXT NOT NULL,
          entityId TEXT NOT NULL,
          localPayload TEXT NOT NULL,
          remotePayload TEXT NOT NULL,
          resolution TEXT,
          resolvedAt TEXT,
          createdAt TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_conflict_log_madrasa ON conflict_log(madrasaId, resolvedAt);
      `);

      // Audit events table (immutable financial & security trail)
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS audit_events (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          actorId TEXT NOT NULL,
          action TEXT NOT NULL,
          entityType TEXT NOT NULL,
          entityId TEXT NOT NULL,
          details TEXT,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_audit_events_madrasa ON audit_events(madrasaId, createdAt);
      `);

      // Helpful indexes for soft-delete & delta sync
      await db.execAsync(`
        CREATE INDEX IF NOT EXISTS idx_students_deleted ON students(madrasaId, deletedAt);
        CREATE INDEX IF NOT EXISTS idx_teachers_deleted ON teachers(madrasaId, deletedAt);
        CREATE INDEX IF NOT EXISTS idx_sponsors_deleted ON sponsors(madrasaId, deletedAt);
        CREATE INDEX IF NOT EXISTS idx_sync_queue_retry ON sync_queue(status, nextRetryAt, createdAt);
      `);

      await db.runAsync(
        'INSERT OR IGNORE INTO schema_migrations (version, appliedAt) VALUES (?, ?);',
        2,
        new Date().toISOString()
      );
    });
  }

  // Non-destructive Migration v3: Student Attendance + Student Fee Linkage
  if (currentVersion < 3) {
    await db.withTransactionAsync(async () => {
      await addColumnIfMissing(db, 'income', 'studentId', 'TEXT');

      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS student_attendance (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          studentId TEXT NOT NULL,
          date TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('PRESENT', 'ABSENT', 'LEAVE')),
          note TEXT,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_unique ON student_attendance(madrasaId, studentId, date);
        CREATE INDEX IF NOT EXISTS idx_attendance_madrasa_date ON student_attendance(madrasaId, date);
      `);

      await db.runAsync(
        'INSERT OR IGNORE INTO schema_migrations (version, appliedAt) VALUES (?, ?);',
        3,
        new Date().toISOString()
      );
    });
  }

  // Non-destructive Migration v4: 3-Session Daily Attendance (MORNING/DAY/NIGHT) + Madrasa session prefs
  if (currentVersion < 4) {
    await db.withTransactionAsync(async () => {
      await addColumnIfMissing(
        db,
        'madrasa',
        'attendanceSessions',
        "TEXT NOT NULL DEFAULT 'MORNING,DAY,NIGHT'"
      );

      // Rebuild student_attendance safely to expand unique constraint to (madrasaId, studentId, date, session)
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS student_attendance_v4 (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          studentId TEXT NOT NULL,
          date TEXT NOT NULL,
          session TEXT NOT NULL DEFAULT 'MORNING' CHECK(session IN ('MORNING', 'DAY', 'NIGHT')),
          status TEXT NOT NULL CHECK(status IN ('PRESENT', 'ABSENT', 'LEAVE')),
          note TEXT,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
      `);

      const existingCols = await db.getAllAsync<{ name: string }>(
        'PRAGMA table_info(student_attendance);'
      );
      if (existingCols.length > 0) {
        const hasSession = existingCols.some((c) => c.name === 'session');
        if (hasSession) {
          await db.execAsync(`
            INSERT OR IGNORE INTO student_attendance_v4
              (id, madrasaId, studentId, date, session, status, note, syncStatus, createdAt, updatedAt)
            SELECT id, madrasaId, studentId, date, session, status, note, syncStatus, createdAt, updatedAt
            FROM student_attendance;
          `);
        } else {
          await db.execAsync(`
            INSERT OR IGNORE INTO student_attendance_v4
              (id, madrasaId, studentId, date, session, status, note, syncStatus, createdAt, updatedAt)
            SELECT id, madrasaId, studentId, date, 'MORNING', status, note, syncStatus, createdAt, updatedAt
            FROM student_attendance;
          `);
        }
        await db.execAsync('DROP TABLE student_attendance;');
      }

      await db.execAsync(`
        ALTER TABLE student_attendance_v4 RENAME TO student_attendance;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_unique_session
          ON student_attendance(madrasaId, studentId, date, session);
        CREATE INDEX IF NOT EXISTS idx_attendance_madrasa_date_session
          ON student_attendance(madrasaId, date, session);
      `);

      await db.runAsync(
        'INSERT OR IGNORE INTO schema_migrations (version, appliedAt) VALUES (?, ?);',
        4,
        new Date().toISOString()
      );
    });
  }

  // Non-destructive Migration v5: Optional Qarza (Borrow & Repayment) Ledger
  if (currentVersion < 5) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS qarza (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          lenderName TEXT NOT NULL,
          lenderPhone TEXT,
          amount REAL NOT NULL CHECK(amount > 0),
          paidAmount REAL NOT NULL DEFAULT 0 CHECK(paidAmount >= 0),
          purpose TEXT NOT NULL,
          date TEXT NOT NULL,
          dueDate TEXT,
          status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'PARTIAL', 'SETTLED')),
          note TEXT,
          version INTEGER NOT NULL DEFAULT 1,
          deletedAt TEXT,
          updatedBy TEXT,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_qarza_madrasa_status ON qarza(madrasaId, status, deletedAt);

        CREATE TABLE IF NOT EXISTS qarza_repayments (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          qarzaId TEXT NOT NULL,
          amount REAL NOT NULL CHECK(amount > 0),
          date TEXT NOT NULL,
          paymentMethod TEXT DEFAULT 'CASH',
          note TEXT,
          createdBy TEXT NOT NULL,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_qarza_repayments_qarza ON qarza_repayments(madrasaId, qarzaId, date);
      `);

      await db.runAsync(
        'INSERT OR IGNORE INTO schema_migrations (version, appliedAt) VALUES (?, ?);',
        5,
        new Date().toISOString()
      );
    });
  }

  // Non-destructive Migration v6: Monthly Student Fees (anti-duplicate + edit audit) & Teacher Attendance
  if (currentVersion < 6) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS student_fees (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          studentId TEXT NOT NULL,
          year INTEGER NOT NULL,
          month INTEGER NOT NULL CHECK(month >= 1 AND month <= 12),
          amount REAL NOT NULL CHECK(amount > 0),
          paidDate TEXT NOT NULL,
          paymentMethod TEXT DEFAULT 'CASH',
          incomeId TEXT,
          isEdited INTEGER NOT NULL DEFAULT 0,
          originalAmount REAL,
          editedAt TEXT,
          editReason TEXT,
          note TEXT,
          version INTEGER NOT NULL DEFAULT 1,
          deletedAt TEXT,
          updatedBy TEXT,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_student_fees_unique_month
          ON student_fees(madrasaId, studentId, year, month)
          WHERE deletedAt IS NULL;
        CREATE INDEX IF NOT EXISTS idx_student_fees_madrasa_year
          ON student_fees(madrasaId, year, month, deletedAt);

        CREATE TABLE IF NOT EXISTS teacher_attendance (
          id TEXT PRIMARY KEY NOT NULL,
          madrasaId TEXT NOT NULL,
          teacherId TEXT NOT NULL,
          date TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('PRESENT', 'ABSENT', 'LEAVE')),
          note TEXT,
          syncStatus TEXT NOT NULL DEFAULT 'PENDING',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_teacher_attendance_unique
          ON teacher_attendance(madrasaId, teacherId, date);
        CREATE INDEX IF NOT EXISTS idx_teacher_attendance_madrasa_date
          ON teacher_attendance(madrasaId, date);
      `);

      await db.runAsync(
        'INSERT OR IGNORE INTO schema_migrations (version, appliedAt) VALUES (?, ?);',
        6,
        new Date().toISOString()
      );
    });
  }
}
