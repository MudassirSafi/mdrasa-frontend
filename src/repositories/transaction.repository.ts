import * as Crypto from 'expo-crypto';
import type { ExpenseModel, IncomeModel } from '../database/schema';
import { enqueueSyncOperation } from '../sync/queue';

export interface FinancialTotals {
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  closingBalance: number;
}

export interface MonthlyBreakdownRow {
  month: number; // 1..12
  income: number;
  expense: number;
  net: number;
}

export type RecentActivityItem =
  | (IncomeModel & { type: 'INCOME' })
  | (ExpenseModel & { type: 'EXPENSE' });

export class TransactionRepository {
  protected async getDb() {
    const { getDatabase } = await import('../database/connection');
    return await getDatabase();
  }

  async createIncome(income: IncomeModel): Promise<void> {
    if (!Number.isFinite(income.amount) || income.amount <= 0) {
      throw new Error('Financial invariant violation: income amount must be greater than 0.');
    }

    const db = await this.getDb();
    const now = new Date().toISOString();
    const createdAt = income.createdAt || now;
    const updatedAt = income.updatedAt || now;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO income (
          id, madrasaId, amount, category, sponsorId, studentId, receivedFrom,
          date, paymentMethod, note, createdBy, adjustmentOfId, isReversal,
          version, deletedAt, syncStatus, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, 'PENDING', ?, ?);`,
        income.id,
        income.madrasaId,
        income.amount,
        income.category,
        income.sponsorId || null,
        income.studentId || null,
        income.receivedFrom || null,
        income.date,
        income.paymentMethod || 'CASH',
        income.note || null,
        income.createdBy,
        income.adjustmentOfId || null,
        income.isReversal ? 1 : 0,
        createdAt,
        updatedAt
      );

      await enqueueSyncOperation(
        'income',
        income.id,
        'INSERT',
        {
          ...income,
          version: 1,
          isReversal: income.isReversal ? 1 : 0,
          createdAt,
          updatedAt,
        },
        db
      );

      // Immutable audit event
      const auditId = Crypto.randomUUID();
      await db.runAsync(
        `INSERT INTO audit_events (id, madrasaId, actorId, action, entityType, entityId, details, syncStatus, createdAt)
         VALUES (?, ?, ?, 'CREATE_INCOME', 'income', ?, ?, 'PENDING', ?);`,
        auditId,
        income.madrasaId,
        income.createdBy,
        income.id,
        JSON.stringify({ amount: income.amount, category: income.category, date: income.date }),
        now
      );
      await enqueueSyncOperation(
        'audit_events',
        auditId,
        'INSERT',
        {
          id: auditId,
          madrasaId: income.madrasaId,
          actorId: income.createdBy,
          action: 'CREATE_INCOME',
          entityType: 'income',
          entityId: income.id,
          details: JSON.stringify({ amount: income.amount, category: income.category, date: income.date }),
          createdAt: now,
        },
        db
      );
    });
  }

  async createExpense(expense: ExpenseModel): Promise<void> {
    if (!Number.isFinite(expense.amount) || expense.amount <= 0) {
      throw new Error('Financial invariant violation: expense amount must be greater than 0.');
    }

    const db = await this.getDb();

    // Prevent duplicate monthly salary payment for the same staff member (Imam, Mohtamem, Teacher)
    if (expense.teacherId && expense.salaryMonth && !expense.isReversal) {
      const existingSalary = await db.getFirstAsync<{ id: string }>(
        `SELECT id FROM expenses
         WHERE madrasaId = ? AND teacherId = ? AND salaryMonth = ? AND deletedAt IS NULL
         LIMIT 1;`,
        expense.madrasaId,
        expense.teacherId,
        expense.salaryMonth
      );
      if (existingSalary) {
        throw new Error('SALARY_ALREADY_PAID');
      }
    }

    const now = new Date().toISOString();
    const createdAt = expense.createdAt || now;
    const updatedAt = expense.updatedAt || now;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO expenses (
          id, madrasaId, amount, category, teacherId, salaryMonth, paidTo,
          date, paymentMethod, note, createdBy, adjustmentOfId, isReversal,
          version, deletedAt, syncStatus, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, 'PENDING', ?, ?);`,
        expense.id,
        expense.madrasaId,
        expense.amount,
        expense.category,
        expense.teacherId || null,
        expense.salaryMonth || null,
        expense.paidTo || null,
        expense.date,
        expense.paymentMethod || 'CASH',
        expense.note || null,
        expense.createdBy,
        expense.adjustmentOfId || null,
        expense.isReversal ? 1 : 0,
        createdAt,
        updatedAt
      );

      await enqueueSyncOperation(
        'expenses',
        expense.id,
        'INSERT',
        {
          ...expense,
          version: 1,
          isReversal: expense.isReversal ? 1 : 0,
          createdAt,
          updatedAt,
        },
        db
      );

      const auditId = Crypto.randomUUID();
      await db.runAsync(
        `INSERT INTO audit_events (id, madrasaId, actorId, action, entityType, entityId, details, syncStatus, createdAt)
         VALUES (?, ?, ?, 'CREATE_EXPENSE', 'expenses', ?, ?, 'PENDING', ?);`,
        auditId,
        expense.madrasaId,
        expense.createdBy,
        expense.id,
        JSON.stringify({ amount: expense.amount, category: expense.category, date: expense.date }),
        now
      );
      await enqueueSyncOperation(
        'audit_events',
        auditId,
        'INSERT',
        {
          id: auditId,
          madrasaId: expense.madrasaId,
          actorId: expense.createdBy,
          action: 'CREATE_EXPENSE',
          entityType: 'expenses',
          entityId: expense.id,
          details: JSON.stringify({ amount: expense.amount, category: expense.category, date: expense.date }),
          createdAt: now,
        },
        db
      );
    });
  }

  /**
   * Immutable ledger correction: reverses an income entry by creating a counter-entry in expenses
   * referencing the original transaction ID, preserving complete financial audit history.
   */
  async reverseIncome(original: IncomeModel, actorId: string, reason: string): Promise<void> {
    const now = new Date().toISOString();
    await this.createExpense({
      id: Crypto.randomUUID(),
      madrasaId: original.madrasaId,
      amount: original.amount,
      category: 'Other',
      paidTo: original.receivedFrom || original.category,
      date: now.split('T')[0],
      paymentMethod: original.paymentMethod || 'CASH',
      note: `[REVERSAL of ${original.id.slice(0, 8)}] ${reason}`,
      createdBy: actorId,
      adjustmentOfId: original.id,
      isReversal: 1,
      syncStatus: 'PENDING',
      createdAt: now,
      updatedAt: now,
    });
  }

  /**
   * Immutable ledger correction: reverses an expense entry by creating a counter-entry in income.
   */
  async reverseExpense(original: ExpenseModel, actorId: string, reason: string): Promise<void> {
    const now = new Date().toISOString();
    await this.createIncome({
      id: Crypto.randomUUID(),
      madrasaId: original.madrasaId,
      amount: original.amount,
      category: 'Other',
      receivedFrom: original.paidTo || original.category,
      date: now.split('T')[0],
      paymentMethod: original.paymentMethod || 'CASH',
      note: `[REVERSAL of ${original.id.slice(0, 8)}] ${reason}`,
      createdBy: actorId,
      adjustmentOfId: original.id,
      isReversal: 1,
      syncStatus: 'PENDING',
      createdAt: now,
      updatedAt: now,
    });
  }

  async findIncomeById(id: string): Promise<IncomeModel | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<IncomeModel>(
      `SELECT * FROM income WHERE id = ? AND deletedAt IS NULL;`,
      id
    );
    return row ?? null;
  }

  async findExpenseById(id: string): Promise<ExpenseModel | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<ExpenseModel>(
      `SELECT * FROM expenses WHERE id = ? AND deletedAt IS NULL;`,
      id
    );
    return row ?? null;
  }

  async updateIncome(updated: IncomeModel, actorId: string): Promise<void> {
    if (!Number.isFinite(updated.amount) || updated.amount <= 0) {
      throw new Error('Income amount must be greater than zero');
    }
    const db = await this.getDb();
    const existing = await this.findIncomeById(updated.id);
    if (!existing) throw new Error('Income record not found');

    const now = new Date().toISOString();
    const nextVersion = (existing.version ?? 1) + 1;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE income
         SET amount = ?, category = ?, receivedFrom = ?, date = ?, paymentMethod = ?, note = ?,
             version = ?, syncStatus = 'PENDING', updatedAt = ?
         WHERE id = ?;`,
        updated.amount,
        updated.category,
        updated.receivedFrom || null,
        updated.date,
        updated.paymentMethod || 'CASH',
        updated.note || null,
        nextVersion,
        now,
        updated.id
      );

      await enqueueSyncOperation(
        'income',
        updated.id,
        'UPDATE',
        {
          ...existing,
          ...updated,
          version: nextVersion,
          updatedAt: now,
        },
        db
      );

      const auditId = Crypto.randomUUID();
      await db.runAsync(
        `INSERT INTO audit_events (id, madrasaId, actorId, action, entityType, entityId, details, syncStatus, createdAt)
         VALUES (?, ?, ?, 'UPDATE_INCOME', 'income', ?, ?, 'PENDING', ?);`,
        auditId,
        existing.madrasaId,
        actorId,
        existing.id,
        JSON.stringify({
          oldAmount: existing.amount,
          newAmount: updated.amount,
          category: updated.category,
          date: updated.date,
        }),
        now
      );
      await enqueueSyncOperation(
        'audit_events',
        auditId,
        'INSERT',
        {
          id: auditId,
          madrasaId: existing.madrasaId,
          actorId,
          action: 'UPDATE_INCOME',
          entityType: 'income',
          entityId: existing.id,
          details: JSON.stringify({
            oldAmount: existing.amount,
            newAmount: updated.amount,
            category: updated.category,
            date: updated.date,
          }),
          createdAt: now,
        },
        db
      );
    });
  }

  async updateExpense(updated: ExpenseModel, actorId: string): Promise<void> {
    if (!Number.isFinite(updated.amount) || updated.amount <= 0) {
      throw new Error('Expense amount must be greater than zero');
    }
    const db = await this.getDb();
    const existing = await this.findExpenseById(updated.id);
    if (!existing) throw new Error('Expense record not found');

    const now = new Date().toISOString();
    const nextVersion = (existing.version ?? 1) + 1;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE expenses
         SET amount = ?, category = ?, paidTo = ?, date = ?, paymentMethod = ?, note = ?,
             version = ?, syncStatus = 'PENDING', updatedAt = ?
         WHERE id = ?;`,
        updated.amount,
        updated.category,
        updated.paidTo || null,
        updated.date,
        updated.paymentMethod || 'CASH',
        updated.note || null,
        nextVersion,
        now,
        updated.id
      );

      await enqueueSyncOperation(
        'expenses',
        updated.id,
        'UPDATE',
        {
          ...existing,
          ...updated,
          version: nextVersion,
          updatedAt: now,
        },
        db
      );

      const auditId = Crypto.randomUUID();
      await db.runAsync(
        `INSERT INTO audit_events (id, madrasaId, actorId, action, entityType, entityId, details, syncStatus, createdAt)
         VALUES (?, ?, ?, 'UPDATE_EXPENSE', 'expenses', ?, ?, 'PENDING', ?);`,
        auditId,
        existing.madrasaId,
        actorId,
        existing.id,
        JSON.stringify({
          oldAmount: existing.amount,
          newAmount: updated.amount,
          category: updated.category,
          date: updated.date,
        }),
        now
      );
      await enqueueSyncOperation(
        'audit_events',
        auditId,
        'INSERT',
        {
          id: auditId,
          madrasaId: existing.madrasaId,
          actorId,
          action: 'UPDATE_EXPENSE',
          entityType: 'expenses',
          entityId: existing.id,
          details: JSON.stringify({
            oldAmount: existing.amount,
            newAmount: updated.amount,
            category: updated.category,
            date: updated.date,
          }),
          createdAt: now,
        },
        db
      );
    });
  }

  async softDeleteIncome(id: string, actorId: string): Promise<void> {
    const db = await this.getDb();
    const existing = await this.findIncomeById(id);
    if (!existing) return;

    const now = new Date().toISOString();
    const nextVersion = (existing.version ?? 1) + 1;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE income SET deletedAt = ?, version = ?, syncStatus = 'PENDING', updatedAt = ? WHERE id = ?;`,
        now,
        nextVersion,
        now,
        id
      );

      await enqueueSyncOperation(
        'income',
        id,
        'DELETE',
        { ...existing, deletedAt: now, version: nextVersion, updatedAt: now },
        db
      );

      const auditId = Crypto.randomUUID();
      await db.runAsync(
        `INSERT INTO audit_events (id, madrasaId, actorId, action, entityType, entityId, details, syncStatus, createdAt)
         VALUES (?, ?, ?, 'DELETE_INCOME', 'income', ?, ?, 'PENDING', ?);`,
        auditId,
        existing.madrasaId,
        actorId,
        existing.id,
        JSON.stringify({ amount: existing.amount, category: existing.category, date: existing.date }),
        now
      );
      await enqueueSyncOperation(
        'audit_events',
        auditId,
        'INSERT',
        {
          id: auditId,
          madrasaId: existing.madrasaId,
          actorId,
          action: 'DELETE_INCOME',
          entityType: 'income',
          entityId: existing.id,
          details: JSON.stringify({ amount: existing.amount, category: existing.category, date: existing.date }),
          createdAt: now,
        },
        db
      );
    });
  }

  async softDeleteExpense(id: string, actorId: string): Promise<void> {
    const db = await this.getDb();
    const existing = await this.findExpenseById(id);
    if (!existing) return;

    const now = new Date().toISOString();
    const nextVersion = (existing.version ?? 1) + 1;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE expenses SET deletedAt = ?, version = ?, syncStatus = 'PENDING', updatedAt = ? WHERE id = ?;`,
        now,
        nextVersion,
        now,
        id
      );

      await enqueueSyncOperation(
        'expenses',
        id,
        'DELETE',
        { ...existing, deletedAt: now, version: nextVersion, updatedAt: now },
        db
      );

      const auditId = Crypto.randomUUID();
      await db.runAsync(
        `INSERT INTO audit_events (id, madrasaId, actorId, action, entityType, entityId, details, syncStatus, createdAt)
         VALUES (?, ?, ?, 'DELETE_EXPENSE', 'expenses', ?, ?, 'PENDING', ?);`,
        auditId,
        existing.madrasaId,
        actorId,
        existing.id,
        JSON.stringify({ amount: existing.amount, category: existing.category, date: existing.date }),
        now
      );
      await enqueueSyncOperation(
        'audit_events',
        auditId,
        'INSERT',
        {
          id: auditId,
          madrasaId: existing.madrasaId,
          actorId,
          action: 'DELETE_EXPENSE',
          entityType: 'expenses',
          entityId: existing.id,
          details: JSON.stringify({ amount: existing.amount, category: existing.category, date: existing.date }),
          createdAt: now,
        },
        db
      );
    });
  }

  async getTeacherSalaryHistory(madrasaId: string, teacherId: string): Promise<ExpenseModel[]> {
    const db = await this.getDb();
    return await db.getAllAsync<ExpenseModel>(
      `SELECT * FROM expenses
       WHERE madrasaId = ? AND teacherId = ? AND deletedAt IS NULL
       ORDER BY date DESC, createdAt DESC
       LIMIT 24;`,
      madrasaId,
      teacherId
    );
  }

  async getSponsorPaymentHistory(madrasaId: string, sponsorId: string): Promise<IncomeModel[]> {
    const db = await this.getDb();
    return await db.getAllAsync<IncomeModel>(
      `SELECT * FROM income
       WHERE madrasaId = ? AND sponsorId = ? AND deletedAt IS NULL
       ORDER BY date DESC, createdAt DESC
       LIMIT 60;`,
      madrasaId,
      sponsorId
    );
  }

  /**
   * Aggregates total Sponsor Payment income per sponsor for a date prefix ('YYYY-MM' or 'YYYY-').
   */
  async getSponsorCollectionsByPeriod(
    madrasaId: string,
    datePrefix: string
  ): Promise<Record<string, number>> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<{ sponsorId: string; total: number }>(
      `SELECT sponsorId, COALESCE(SUM(amount), 0) as total
       FROM income
       WHERE madrasaId = ? AND sponsorId IS NOT NULL AND deletedAt IS NULL AND date LIKE ?
       GROUP BY sponsorId;`,
      madrasaId,
      `${datePrefix}%`
    );
    const map: Record<string, number> = {};
    for (const r of rows) {
      map[r.sponsorId] = r.total;
    }
    return map;
  }

  async getStudentFeesByMonth(
    madrasaId: string,
    year: number,
    month: number
  ): Promise<Record<string, number>> {
    const db = await this.getDb();
    const monthPattern = `${year}-${String(month).padStart(2, '0')}%`;
    const rows = await db.getAllAsync<{ studentId: string | null; receivedFrom: string | null; amount: number }>(
      `SELECT studentId, receivedFrom, amount FROM income
       WHERE madrasaId = ? AND category = 'Student Fees' AND deletedAt IS NULL AND date LIKE ?;`,
      madrasaId,
      monthPattern
    );
    const map: Record<string, number> = {};
    for (const r of rows) {
      const key = r.studentId || (r.receivedFrom ? `name:${r.receivedFrom.trim().toLowerCase()}` : '');
      if (key) {
        map[key] = (map[key] || 0) + (r.amount || 0);
      }
    }
    return map;
  }

  async getIncomesByPeriod(madrasaId: string, datePrefix: string): Promise<IncomeModel[]> {
    const db = await this.getDb();
    return await db.getAllAsync<IncomeModel>(
      `SELECT * FROM income
       WHERE madrasaId = ? AND deletedAt IS NULL AND date LIKE ?
       ORDER BY date DESC, createdAt DESC;`,
      madrasaId,
      `${datePrefix}%`
    );
  }

  async getExpensesByPeriod(madrasaId: string, datePrefix: string): Promise<ExpenseModel[]> {
    const db = await this.getDb();
    return await db.getAllAsync<ExpenseModel>(
      `SELECT * FROM expenses
       WHERE madrasaId = ? AND deletedAt IS NULL AND date LIKE ?
       ORDER BY date DESC, createdAt DESC;`,
      madrasaId,
      `${datePrefix}%`
    );
  }

  async calculateYearTotals(madrasaId: string, year: number): Promise<FinancialTotals> {
    const db = await this.getDb();
    const yearStart = `${year}-01-01`;
    const yearPattern = `${year}%`;

    const [priorIncome, priorExpense, incomeRow, expenseRow] = await Promise.all([
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total FROM income WHERE madrasaId = ? AND deletedAt IS NULL AND date < ?;`,
        madrasaId,
        yearStart
      ),
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE madrasaId = ? AND deletedAt IS NULL AND date < ?;`,
        madrasaId,
        yearStart
      ),
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total FROM income WHERE madrasaId = ? AND deletedAt IS NULL AND date LIKE ?;`,
        madrasaId,
        yearPattern
      ),
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE madrasaId = ? AND deletedAt IS NULL AND date LIKE ?;`,
        madrasaId,
        yearPattern
      ),
    ]);

    const openingBalance = (priorIncome?.total ?? 0) - (priorExpense?.total ?? 0);
    const totalIncome = incomeRow?.total ?? 0;
    const totalExpense = expenseRow?.total ?? 0;
    const closingBalance = openingBalance + totalIncome - totalExpense;

    return { openingBalance, totalIncome, totalExpense, closingBalance };
  }

  async getYearlyMonthlyBreakdown(
    madrasaId: string,
    year: number
  ): Promise<MonthlyBreakdownRow[]> {
    const db = await this.getDb();
    const yearPattern = `${year}-%`;

    const [incRows, expRows] = await Promise.all([
      db.getAllAsync<{ ym: string; total: number }>(
        `SELECT substr(date, 1, 7) as ym, COALESCE(SUM(amount), 0) as total
         FROM income
         WHERE madrasaId = ? AND deletedAt IS NULL AND date LIKE ?
         GROUP BY ym;`,
        madrasaId,
        yearPattern
      ),
      db.getAllAsync<{ ym: string; total: number }>(
        `SELECT substr(date, 1, 7) as ym, COALESCE(SUM(amount), 0) as total
         FROM expenses
         WHERE madrasaId = ? AND deletedAt IS NULL AND date LIKE ?
         GROUP BY ym;`,
        madrasaId,
        yearPattern
      ),
    ]);

    const incMap = new Map<number, number>();
    for (const r of incRows) {
      const m = Number(r.ym.split('-')[1]);
      if (m >= 1 && m <= 12) incMap.set(m, r.total);
    }
    const expMap = new Map<number, number>();
    for (const r of expRows) {
      const m = Number(r.ym.split('-')[1]);
      if (m >= 1 && m <= 12) expMap.set(m, r.total);
    }

    const result: MonthlyBreakdownRow[] = [];
    for (let m = 1; m <= 12; m++) {
      const income = incMap.get(m) || 0;
      const expense = expMap.get(m) || 0;
      result.push({ month: m, income, expense, net: income - expense });
    }
    return result;
  }

  async getRecentIncomes(madrasaId: string, limit = 20): Promise<IncomeModel[]> {
    const db = await this.getDb();
    return await db.getAllAsync<IncomeModel>(
      `SELECT * FROM income WHERE madrasaId = ? AND deletedAt IS NULL ORDER BY date DESC, createdAt DESC LIMIT ?;`,
      madrasaId,
      limit
    );
  }

  async getRecentExpenses(madrasaId: string, limit = 20): Promise<ExpenseModel[]> {
    const db = await this.getDb();
    return await db.getAllAsync<ExpenseModel>(
      `SELECT * FROM expenses WHERE madrasaId = ? AND deletedAt IS NULL ORDER BY date DESC, createdAt DESC LIMIT ?;`,
      madrasaId,
      limit
    );
  }

  async getRecentActivity(madrasaId: string, limit = 6): Promise<RecentActivityItem[]> {
    const [incomes, expenses] = await Promise.all([
      this.getRecentIncomes(madrasaId, limit),
      this.getRecentExpenses(madrasaId, limit),
    ]);
    const combined: RecentActivityItem[] = [
      ...incomes.map((i) => ({ ...i, type: 'INCOME' as const })),
      ...expenses.map((e) => ({ ...e, type: 'EXPENSE' as const })),
    ];
    return combined
      .sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return a.createdAt < b.createdAt ? 1 : -1;
      })
      .slice(0, limit);
  }

  /**
   * Authoritative calculation:
   * Opening = Sum(prior income) - Sum(prior expense) strictly before YYYY-MM-01
   * Closing = Opening + Sum(month income) - Sum(month expense)
   * Also updates the financial_summary cache table.
   */
  async calculateMonthTotals(
    madrasaId: string,
    year: number,
    month: number
  ): Promise<FinancialTotals> {
    const db = await this.getDb();

    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const monthPattern = `${year}-${String(month).padStart(2, '0')}%`;

    const [priorIncome, priorExpense, incomeRow, expenseRow] = await Promise.all([
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total FROM income WHERE madrasaId = ? AND deletedAt IS NULL AND date < ?;`,
        madrasaId,
        monthStart
      ),
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE madrasaId = ? AND deletedAt IS NULL AND date < ?;`,
        madrasaId,
        monthStart
      ),
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total FROM income WHERE madrasaId = ? AND deletedAt IS NULL AND date LIKE ?;`,
        madrasaId,
        monthPattern
      ),
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE madrasaId = ? AND deletedAt IS NULL AND date LIKE ?;`,
        madrasaId,
        monthPattern
      ),
    ]);

    const openingBalance = (priorIncome?.total ?? 0) - (priorExpense?.total ?? 0);
    const totalIncome = incomeRow?.total ?? 0;
    const totalExpense = expenseRow?.total ?? 0;
    const closingBalance = openingBalance + totalIncome - totalExpense;

    // Persist summary cache
    const summaryId = `${madrasaId}_${year}_${String(month).padStart(2, '0')}`;
    await db.runAsync(
      `INSERT OR REPLACE INTO financial_summary (
        id, madrasaId, month, year, openingBalance, totalIncome, totalExpense, closingBalance, calculatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      summaryId,
      madrasaId,
      month,
      year,
      openingBalance,
      totalIncome,
      totalExpense,
      closingBalance,
      new Date().toISOString()
    );

    return {
      openingBalance,
      totalIncome,
      totalExpense,
      closingBalance,
    };
  }

  /**
   * Returns list of teacher/staff IDs who have already been paid salary for a given YYYY-MM month.
   */
  async getPaidTeacherIdsForMonth(madrasaId: string, salaryMonth: string): Promise<string[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<{ teacherId: string }>(
      `SELECT DISTINCT teacherId FROM expenses
       WHERE madrasaId = ? AND salaryMonth = ? AND teacherId IS NOT NULL AND deletedAt IS NULL;`,
      madrasaId,
      salaryMonth
    );
    return rows.map((r) => r.teacherId);
  }

  /**
   * Checks whether a specific staff member (Teacher, Imam, Mohtamem) has already been paid for YYYY-MM.
   */
  async hasSalaryPaidForMonth(
    madrasaId: string,
    teacherId: string,
    salaryMonth: string
  ): Promise<boolean> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM expenses
       WHERE madrasaId = ? AND teacherId = ? AND salaryMonth = ? AND deletedAt IS NULL
       LIMIT 1;`,
      madrasaId,
      teacherId,
      salaryMonth
    );
    return Boolean(row);
  }

  /**
   * Total lifetime balance available right now
   */
  async getOverallBalance(madrasaId: string): Promise<number> {
    const db = await this.getDb();
    const [incomeRow, expenseRow] = await Promise.all([
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total FROM income WHERE madrasaId = ? AND deletedAt IS NULL;`,
        madrasaId
      ),
      db.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE madrasaId = ? AND deletedAt IS NULL;`,
        madrasaId
      ),
    ]);

    return (incomeRow?.total ?? 0) - (expenseRow?.total ?? 0);
  }

  /**
   * Immutable append-only upsert from remote Firestore (never overwrites existing local financial record).
   */
  async upsertIncomeFromRemote(remote: IncomeModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT OR IGNORE INTO income (
        id, madrasaId, amount, category, sponsorId, receivedFrom,
        date, paymentMethod, note, createdBy, adjustmentOfId, isReversal,
        version, deletedAt, syncStatus, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'SYNCED', ?, ?);`,
      remote.id,
      remote.madrasaId,
      remote.amount,
      remote.category,
      remote.sponsorId || null,
      remote.receivedFrom || null,
      remote.date,
      remote.paymentMethod || 'CASH',
      remote.note || null,
      remote.createdBy || 'remote',
      remote.adjustmentOfId || null,
      remote.isReversal ? 1 : 0,
      remote.version ?? 1,
      remote.createdAt || now,
      remote.updatedAt || now
    );
  }

  async upsertExpenseFromRemote(remote: ExpenseModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT OR IGNORE INTO expenses (
        id, madrasaId, amount, category, teacherId, salaryMonth, paidTo,
        date, paymentMethod, note, createdBy, adjustmentOfId, isReversal,
        version, deletedAt, syncStatus, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'SYNCED', ?, ?);`,
      remote.id,
      remote.madrasaId,
      remote.amount,
      remote.category,
      remote.teacherId || null,
      remote.salaryMonth || null,
      remote.paidTo || null,
      remote.date,
      remote.paymentMethod || 'CASH',
      remote.note || null,
      remote.createdBy || 'remote',
      remote.adjustmentOfId || null,
      remote.isReversal ? 1 : 0,
      remote.version ?? 1,
      remote.createdAt || now,
      remote.updatedAt || now
    );
  }
}

export const transactionRepository = new TransactionRepository();
