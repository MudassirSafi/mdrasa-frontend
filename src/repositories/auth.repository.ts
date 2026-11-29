import { BaseRepository } from './base.repository';
import type { AppLanguage, UserModel } from '../database/schema';

export class AuthRepository extends BaseRepository<UserModel> {
  protected readonly tableName = 'users';
  protected readonly syncEntityType = undefined;

  async getActiveUser(): Promise<UserModel | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<UserModel>(
      `SELECT * FROM ${this.tableName} ORDER BY updatedAt DESC LIMIT 1;`
    );
    return row ?? null;
  }

  async saveUser(user: UserModel): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT OR REPLACE INTO users (id, madrasaId, email, name, role, language, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      user.id,
      user.madrasaId,
      user.email,
      user.name,
      user.role,
      user.language || 'en',
      user.createdAt || now,
      now
    );
  }

  async updateLanguage(userId: string, language: AppLanguage): Promise<void> {
    const db = await this.getDb();
    const now = new Date().toISOString();
    await db.runAsync(
      `UPDATE users SET language = ?, updatedAt = ? WHERE id = ?;`,
      language,
      now,
      userId
    );
  }

  async clearSession(): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(`DELETE FROM users;`);
  }
}

export const authRepository = new AuthRepository();
