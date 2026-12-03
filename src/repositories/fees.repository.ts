import * as Crypto from 'expo-crypto';
import { getDatabase } from '../database/connection';
import { enqueueSyncOperation } from '../sync/queue';
import type { StudentFeeModel } from '../database/schema';

export class FeesRepository {
  /**
   * Returns all active student fee rows for a given year (keyed for fast Matrix/Month rendering).
   */
  async getFeesForYear(madrasaId: string, year: number): Promise<StudentFeeModel[]> {
    const db = await getDatabase();
    return await db.getAllAsync<StudentFeeModel>(
      `SELECT * FROM student_fees
       WHERE madrasaId = ? AND year = ? AND deletedAt IS NULL
       ORDER BY month ASC, paidDate DESC;`,
      madrasaId,
      year
    );
  }

  async getFeeForStudentMonth(
    madrasaId: string,
    studentId: string,
    year: number,
    month: number
  ): Promise<StudentFeeModel | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<StudentFeeModel>(
      `SELECT * FROM student_fees
       WHERE madrasaId = ? AND studentId = ? AND year = ? AND month = ? AND deletedAt IS NULL
       LIMIT 1;`,
      madrasaId,
      studentId,
      year,
      month
    );
    return row ?? null;
  }

  /**
   * Records a student's fee for a specific (year, month).
   * Enforces strict anti-duplicate protection: throws 'DUPLICATE_MONTH_FEE' if already paid for that month.
   * Also atomically creates a linked Income ('Student Fees') record so Finance balances stay 100% accurate.
   */
  async recordMonthlyFee(params: {
    madrasaId: string;
    studentId: string;
    studentName: string;
    year: number;
    month: number;
    amount: number;
    paidDate: string;
    paymentMethod?: 'CASH' | 'BANK_TRANSFER' | 'EASYPAISA_JAZZCASH' | 'CHEQUE';
    note?: string;
    actorId: string;
  }): Promise<StudentFeeModel> {
    if (!Number.isFinite(params.amount) || params.amount <= 0) {
      throw new Error('Fee amount must be greater than zero');
    }

    const existing = await this.getFeeForStudentMonth(
      params.madrasaId,
      params.studentId,
      params.year,
      params.month
    );
    if (existing) {
      throw new Error('DUPLICATE_MONTH_FEE');
    }

    const db = await getDatabase();
    const now = new Date().toISOString();
    const feeId = Crypto.randomUUID();
    const incomeId = Crypto.randomUUID();
    const monthStr = `${params.year}-${String(params.month).padStart(2, '0')}`;
    const method = params.paymentMethod || 'CASH';
    const incomeNote = params.note?.trim()
      ? `[FEE ${monthStr}] ${params.note.trim()}`
      : `[FEE ${monthStr}]`;

    const feeRecord: StudentFeeModel = {
      id: feeId,
      madrasaId: params.madrasaId,
      studentId: params.studentId,
      year: params.year,
      month: params.month,
      amount: params.amount,
      paidDate: params.paidDate,
      paymentMethod: method,
      incomeId,
      isEdited: 0,
      originalAmount: null,
      editedAt: null,
      editReason: null,
      note: params.note?.trim() || undefined,
      version: 1,
      deletedAt: null,
      updatedBy: params.actorId,
      syncStatus: 'PENDING',
      createdAt: now,
      updatedAt: now,
    };

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO student_fees (
          id, madrasaId, studentId, year, month, amount, paidDate, paymentMethod, incomeId,
          isEdited, originalAmount, editedAt, editReason, note, version, deletedAt, updatedBy,
          syncStatus, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, NULL, ?, 1, NULL, ?, 'PENDING', ?, ?);`,
        feeRecord.id,
        feeRecord.madrasaId,
        feeRecord.studentId,
        feeRecord.year,
        feeRecord.month,
        feeRecord.amount,
        feeRecord.paidDate,
        method,
        incomeId,
        feeRecord.note || null,
        params.actorId,
        now,
        now
      );

      await db.runAsync(
        `INSERT INTO income (
          id, madrasaId, amount, category, receivedFrom, sponsorId, studentId, date, paymentMethod,
          note, createdBy, adjustmentOfId, isReversal, version, syncStatus, createdAt, updatedAt
        ) VALUES (?, ?, ?, 'Student Fees', ?, NULL, ?, ?, ?, ?, ?, NULL, 0, 1, 'PENDING', ?, ?);`,
        incomeId,
        params.madrasaId,
        params.amount,
        params.studentName,
        params.studentId,
        params.paidDate,
        method,
        incomeNote,
        params.actorId,
        now,
        now
      );

      await enqueueSyncOperation('student_fees', feeRecord.id, 'INSERT', { ...feeRecord }, db);
      await enqueueSyncOperation(
        'income',
        incomeId,
        'INSERT',
        {
          id: incomeId,
          madrasaId: params.madrasaId,
          amount: params.amount,
          category: 'Student Fees',
          receivedFrom: params.studentName,
          studentId: params.studentId,
          date: params.paidDate,
          paymentMethod: method,
          note: incomeNote,
          createdBy: params.actorId,
          isReversal: 0,
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        db
      );
    });

    return feeRecord;
  }

  /**
   * Edits an existing monthly fee record and marks it clearly as EDITED (preserving originalAmount & editReason).
   * Also updates the linked Income entry atomically so Finance balances remain exact.
   */
  async editMonthlyFee(params: {
    feeId: string;
    amount: number;
    paidDate: string;
    paymentMethod?: 'CASH' | 'BANK_TRANSFER' | 'EASYPAISA_JAZZCASH' | 'CHEQUE';
    editReason?: string;
    note?: string;
    actorId: string;
  }): Promise<StudentFeeModel> {
    if (!Number.isFinite(params.amount) || params.amount <= 0) {
      throw new Error('Fee amount must be greater than zero');
    }
    const db = await getDatabase();
    const existing = await db.getFirstAsync<StudentFeeModel>(
      `SELECT * FROM student_fees WHERE id = ? AND deletedAt IS NULL;`,
      params.feeId
    );
    if (!existing) throw new Error('Fee record not found');

    const now = new Date().toISOString();
    const nextVersion = (existing.version ?? 1) + 1;
    // Keep the very first original amount so audit trail is never overwritten on multiple edits
    const originalAmount = existing.isEdited ? existing.originalAmount ?? existing.amount : existing.amount;
    const method = params.paymentMethod || existing.paymentMethod || 'CASH';

    const updated: StudentFeeModel = {
      ...existing,
      amount: params.amount,
      paidDate: params.paidDate,
      paymentMethod: method,
      isEdited: 1,
      originalAmount,
      editedAt: now,
      editReason: params.editReason?.trim() || existing.editReason || 'Amount corrected',
      note: params.note?.trim() || undefined,
      version: nextVersion,
      updatedBy: params.actorId,
      syncStatus: 'PENDING',
      updatedAt: now,
    };

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE student_fees
         SET amount = ?, paidDate = ?, paymentMethod = ?, isEdited = 1,
             originalAmount = ?, editedAt = ?, editReason = ?, note = ?,
             version = ?, updatedBy = ?, syncStatus = 'PENDING', updatedAt = ?
         WHERE id = ?;`,
        updated.amount,
        updated.paidDate,
        method,
        originalAmount,
        now,
        updated.editReason || null,
        updated.note || null,
        nextVersion,
        params.actorId,
        now,
        existing.id
      );

      await enqueueSyncOperation('student_fees', existing.id, 'UPDATE', { ...updated }, db);

      // Keep linked Income entry in sync
      if (existing.incomeId) {
        const inc = await db.getFirstAsync<Record<string, unknown>>(
          `SELECT * FROM income WHERE id = ? AND deletedAt IS NULL;`,
          existing.incomeId
        );
        if (inc) {
          const incNextVer = Number(inc.version ?? 1) + 1;
          await db.runAsync(
            `UPDATE income
             SET amount = ?, date = ?, paymentMethod = ?, version = ?, syncStatus = 'PENDING', updatedAt = ?
             WHERE id = ?;`,
            updated.amount,
            updated.paidDate,
            method,
            incNextVer,
            now,
            existing.incomeId
          );
          await enqueueSyncOperation(
            'income',
            existing.incomeId,
            'UPDATE',
            {
              ...inc,
              amount: updated.amount,
              date: updated.paidDate,
              paymentMethod: method,
              version: incNextVer,
              updatedAt: now,
            },
            db
          );
        }
      }

      const auditId = Crypto.randomUUID();
      const details = JSON.stringify({
        studentId: existing.studentId,
        year: existing.year,
        month: existing.month,
        oldAmount: existing.amount,
        newAmount: updated.amount,
        reason: updated.editReason,
      });
      await db.runAsync(
        `INSERT INTO audit_events (id, madrasaId, actorId, action, entityType, entityId, details, syncStatus, createdAt)
         VALUES (?, ?, ?, 'EDIT_STUDENT_FEE', 'student_fees', ?, ?, 'PENDING', ?);`,
        auditId,
        existing.madrasaId,
        params.actorId,
        existing.id,
        details,
        now
      );
      await enqueueSyncOperation(
        'audit_events',
        auditId,
        'INSERT',
        {
          id: auditId,
          madrasaId: existing.madrasaId,
          actorId: params.actorId,
          action: 'EDIT_STUDENT_FEE',
          entityType: 'student_fees',
          entityId: existing.id,
          details,
          createdAt: now,
        },
        db
      );
    });

    return updated;
  }

  /**
   * Soft-deletes a student fee entry and its linked Income entry atomically.
   */
  async deleteMonthlyFee(feeId: string, actorId: string): Promise<void> {
    const db = await getDatabase();
    const existing = await db.getFirstAsync<StudentFeeModel>(
      `SELECT * FROM student_fees WHERE id = ? AND deletedAt IS NULL;`,
      feeId
    );
    if (!existing) return;

    const now = new Date().toISOString();
    const nextVersion = (existing.version ?? 1) + 1;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE student_fees
         SET deletedAt = ?, version = ?, updatedBy = ?, syncStatus = 'PENDING', updatedAt = ?
         WHERE id = ?;`,
        now,
        nextVersion,
        actorId,
        now,
        feeId
      );
      await enqueueSyncOperation(
        'student_fees',
        feeId,
        'DELETE',
        { ...existing, deletedAt: now, version: nextVersion, updatedAt: now },
        db
      );

      if (existing.incomeId) {
        const inc = await db.getFirstAsync<Record<string, unknown>>(
          `SELECT * FROM income WHERE id = ? AND deletedAt IS NULL;`,
          existing.incomeId
        );
        if (inc) {
          const incNextVer = Number(inc.version ?? 1) + 1;
          await db.runAsync(
            `UPDATE income SET deletedAt = ?, version = ?, syncStatus = 'PENDING', updatedAt = ? WHERE id = ?;`,
            now,
            incNextVer,
            now,
            existing.incomeId
          );
          await enqueueSyncOperation(
            'income',
            existing.incomeId,
            'DELETE',
            { ...inc, deletedAt: now, version: incNextVer, updatedAt: now },
            db
          );
        }
      }
    });
  }
}

export const feesRepository = new FeesRepository();
