import bcrypt from 'bcryptjs';
import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  role: 'superAdmin' | 'hrAdmin' | 'operations' | 'payrollFinance';
  is_active: number;
  created_at: string;
  updated_at: string;
}

export class UserRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  async findById(id: string): Promise<UserRow | null> {
    return queryOne<UserRow>(
      { sql: 'SELECT * FROM users WHERE id = ?', args: [id] },
      this.c
    );
  }

  async findByEmail(email: string): Promise<UserRow | null> {
    return queryOne<UserRow>(
      { sql: 'SELECT * FROM users WHERE LOWER(email) = LOWER(?)', args: [email.trim()] },
      this.c
    );
  }

  async verifyCredentials(email: string, password: string): Promise<UserRow | null> {
    const user = await this.findByEmail(email);
    if (!user || user.is_active !== 1) return null;

    const matches = await bcrypt.compare(password, user.password_hash);
    if (!matches) return null;

    return user;
  }

  async create(user: {
    id?: string;
    email: string;
    password: string;
    displayName: string;
    role: 'superAdmin' | 'hrAdmin' | 'operations' | 'payrollFinance';
  }): Promise<UserRow> {
    const id = user.id || `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(user.password, salt);
    const now = new Date().toISOString();

    await execute(
      {
        sql: `INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
        args: [id, user.email.toLowerCase().trim(), passwordHash, user.displayName, user.role, now, now],
      },
      this.c
    );

    const created = await this.findById(id);
    if (!created) throw new Error('Failed to create user');
    return created;
  }

  async listAll(): Promise<Omit<UserRow, 'password_hash'>[]> {
    return queryAll<Omit<UserRow, 'password_hash'>>(
      {
        sql: 'SELECT id, email, display_name, role, is_active, created_at, updated_at FROM users ORDER BY created_at ASC',
        args: [],
      },
      this.c
    );
  }

  async setAssignedClients(userId: string, clientIds: string[]): Promise<void> {
    await execute({ sql: 'DELETE FROM user_client_access WHERE user_id = ?', args: [userId] }, this.c);
    const now = new Date().toISOString();
    for (const clientId of clientIds) {
      await execute(
        {
          sql: 'INSERT INTO user_client_access (id, user_id, client_id, created_at) VALUES (?, ?, ?, ?)',
          args: [`uca_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`, userId, clientId, now],
        },
        this.c
      );
    }
  }

  async getAssignedClients(userId: string): Promise<string[]> {
    const rows = await queryAll<{ client_id: string }>(
      { sql: 'SELECT client_id FROM user_client_access WHERE user_id = ?', args: [userId] },
      this.c
    );
    return rows.map((r) => r.client_id);
  }
}
