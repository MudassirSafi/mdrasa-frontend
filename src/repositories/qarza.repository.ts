import * as Crypto from 'expo-crypto';
import { getDatabase } from '../database/connection';
import { enqueueSyncOperation } from '../sync/queue';
import type {
  QarzaModel,
  QarzaRepaymentModel,
  QarzaStatus,
} from '../database/schema';

export interface QarzaTotals {
  totalBorrowed: number;
  totalReturned: number;
  totalRemaining: number;
  openCount: number;
  settledCount: number;
}

export function computeQarzaStatus(amount: number, paidAmount: number): QarzaStatus {
  if (paidAmount >= amount - 0.001) return 'SETTLED';
  if (paidAmount > 0) return 'PARTIAL';
  return 'OPEN';
}

export class QarzaRepository {
  async createQarza(qarza: QarzaModel): Promise<void> {
    if (!Number.isFinite(qarza.amount) || qarza.amount <= 0) {
      throw new Error('Qarza amount must be greater than zero');
    }
    const db = await getDatabase();
    const now = new Date().toISOString();
    const paidAmount = Math.max(0, qarza.paidAmount || 0);
    const status = computeQarzaStatus(qarza.amount, paidAmount);

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO qarza (
          id, madrasaId, lenderName, lenderPhone, amount, paidAmount, purpose,
          date, dueDate, status, note, version, deletedAt, updatedBy, syncStatus, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, 'PENDING', ?, ?);`,
        qarza.id,
        qarza.madrasaId,
        qarza.lenderName,
        qarza.lenderPhone || null,
        qarza.amount,
        paidAmount,
        qarza.purpose,
        qarza.date,
        qarza.dueDate || null,
        status,
        qarza.note || null,
        qarza.updatedBy || null,
        qarza.createdAt || now,
        now
      );

      await enqueueSyncOperation(
        'qarza',
        qarza.id,
        'INSERT',
        {
          ...qarza,
          paidAmount,
          status,
          version: 1,
          createdAt: qarza.createdAt || now,
          updatedAt: now,
        },
        db
      );
    });
  }

  async updateQarza(qarza: QarzaModel): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const existing = await this.findById(qarza.id);
    const nextVersion = (existing?.version ?? 1) + 1;
    const paidAmount = existing?.paidAmount ?? qarza.paidAmount ?? 0;
    const status = computeQarzaStatus(qarza.amount, paidAmount);

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE qarza
         SET lenderName = ?, lenderPhone = ?, amount = ?, purpose = ?,
             date = ?, dueDate = ?, status = ?, note = ?,
             version = ?, updatedBy = ?, syncStatus = 'PENDING', updatedAt = ?
         WHERE id = ?;`,
        qarza.lenderName,
        qarza.lenderPhone || null,
        qarza.amount,
        qarza.purpose,
        qarza.date,
        qarza.dueDate || null,
        status,
        qarza.note || null,
        nextVersion,
        qarza.updatedBy || null,
        now,
        qarza.id
      );

      await enqueueSyncOperation(
        'qarza',
        qarza.id,
        'UPDATE',
        {
          ...qarza,
          paidAmount,
          status,
          version: nextVersion,
          updatedAt: now,
        },
        db
      );
    });
  }

  async recordRepayment(params: {
    qarzaId: string;
    madrasaId: string;
    amount: number;
    date: string;
    paymentMethod?: 'CASH' | 'BANK_TRANSFER' | 'EASYPAISA_JAZZCASH' | 'CHEQUE';
    note?: string;
    createdBy: string;
  }): Promise<{ repayment: QarzaRepaymentModel; updatedQarza: QarzaModel }> {
    if (!Number.isFinite(params.amount) || params.amount <= 0) {
      throw new Error('Repayment amount must be greater than zero');
    }

    const db = await getDatabase();
    const now = new Date().toISOString();
    const existing = await this.findById(params.qarzaId);
    if (!existing) {
      throw new Error('Qarza record not found');
    }

    const remaining = Math.max(0, existing.amount - existing.paidAmount);
    const appliedAmount = Math.min(params.amount, remaining > 0 ? remaining : params.amount);
    const nextPaid = Number((existing.paidAmount + appliedAmount).toFixed(2));
    const nextStatus = computeQarzaStatus(existing.amount, nextPaid);
    const nextVersion = (existing.version ?? 1) + 1;

    const repayment: QarzaRepaymentModel = {
      id: Crypto.randomUUID(),
      madrasaId: params.madrasaId,
      qarzaId: params.qarzaId,
      amount: appliedAmount,
      date: params.date,
      paymentMethod: params.paymentMethod || 'CASH',
      note: params.note?.trim() || undefined,
      createdBy: params.createdBy,
      syncStatus: 'PENDING',
      createdAt: now,
      updatedAt: now,
    };

    const updatedQarza: QarzaModel = {
      ...existing,
      paidAmount: nextPaid,
      status: nextStatus,
      version: nextVersion,
      updatedBy: params.createdBy,
      syncStatus: 'PENDING',
      updatedAt: now,
    };

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO qarza_repayments (
          id, madrasaId, qarzaId, amount, date, paymentMethod, note, createdBy, syncStatus, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?);`,
        repayment.id,
        repayment.madrasaId,
        repayment.qarzaId,
        repayment.amount,
        repayment.date,
        repayment.paymentMethod || 'CASH',
        repayment.note || null,
        repayment.createdBy,
        now,
        now
      );

      await db.runAsync(
        `UPDATE qarza
         SET paidAmount = ?, status = ?, version = ?, updatedBy = ?, syncStatus = 'PENDING', updatedAt = ?
         WHERE id = ?;`,
        nextPaid,
        nextStatus,
        nextVersion,
        params.createdBy,
        now,
        params.qarzaId
      );

      await enqueueSyncOperation('qarza_repayments', repayment.id, 'INSERT', { ...repayment }, db);
      await enqueueSyncOperation('qarza', updatedQarza.id, 'UPDATE', { ...updatedQarza }, db);
    });

    return { repayment, updatedQarza };
  }

  async softDeleteQarza(id: string, updatedBy?: string): Promise<void> {
    const db = await getDatabase();
    const existing = await this.findById(id);
    if (!existing) return;
    const now = new Date().toISOString();
    const nextVersion = (existing.version ?? 1) + 1;

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `UPDATE qarza
         SET deletedAt = ?, version = ?, updatedBy = ?, syncStatus = 'PENDING', updatedAt = ?
         WHERE id = ?;`,
        now,
        nextVersion,
        updatedBy || null,
        now,
        id
      );

      await enqueueSyncOperation(
        'qarza',
        id,
        'DELETE',
        { ...existing, deletedAt: now, version: nextVersion, updatedAt: now },
        db
      );
    });
  }

  async findById(id: string): Promise<QarzaModel | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<QarzaModel>(
      `SELECT * FROM qarza WHERE id = ? AND deletedAt IS NULL;`,
      id
    );
    return row ?? null;
  }

  async getQarzaList(
    madrasaId: string,
    filter: 'ALL' | 'ACTIVE' | 'SETTLED' = 'ALL'
  ): Promise<QarzaModel[]> {
    const db = await getDatabase();
    if (filter === 'ACTIVE') {
      return await db.getAllAsync<QarzaModel>(
        `SELECT * FROM qarza
         WHERE madrasaId = ? AND deletedAt IS NULL AND status IN ('OPEN', 'PARTIAL')
         ORDER BY date DESC, createdAt DESC;`,
        madrasaId
      );
    }
    if (filter === 'SETTLED') {
      return await db.getAllAsync<QarzaModel>(
        `SELECT * FROM qarza
         WHERE madrasaId = ? AND deletedAt IS NULL AND status = 'SETTLED'
         ORDER BY updatedAt DESC;`,
        madrasaId
      );
    }
    return await db.getAllAsync<QarzaModel>(
      `SELECT * FROM qarza
       WHERE madrasaId = ? AND deletedAt IS NULL
       ORDER BY CASE WHEN status = 'SETTLED' THEN 1 ELSE 0 END ASC, date DESC, createdAt DESC;`,
      madrasaId
    );
  }

  async getRepaymentsForQarza(madrasaId: string, qarzaId: string): Promise<QarzaRepaymentModel[]> {
    const db = await getDatabase();
    return await db.getAllAsync<QarzaRepaymentModel>(
      `SELECT * FROM qarza_repayments
       WHERE madrasaId = ? AND qarzaId = ?
       ORDER BY date DESC, createdAt DESC;`,
      madrasaId,
      qarzaId
    );
  }

  async getQarzaTotals(madrasaId: string): Promise<QarzaTotals> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{
      totalBorrowed: number;
      totalReturned: number;
      openCount: number;
      settledCount: number;
    }>(
      `SELECT
        COALESCE(SUM(amount), 0) as totalBorrowed,
        COALESCE(SUM(paidAmount), 0) as totalReturned,
        COALESCE(SUM(CASE WHEN status IN ('OPEN', 'PARTIAL') THEN 1 ELSE 0 END), 0) as openCount,
        COALESCE(SUM(CASE WHEN status = 'SETTLED' THEN 1 ELSE 0 END), 0) as settledCount
       FROM qarza
       WHERE madrasaId = ? AND deletedAt IS NULL;`,
      madrasaId
    );

    const totalBorrowed = row?.totalBorrowed ?? 0;
    const totalReturned = row?.totalReturned ?? 0;
    return {
      totalBorrowed,
      totalReturned,
      totalRemaining: Math.max(0, totalBorrowed - totalReturned),
      openCount: row?.openCount ?? 0,
      settledCount: row?.settledCount ?? 0,
    };
  }
}

export const qarzaRepository = new QarzaRepository();
