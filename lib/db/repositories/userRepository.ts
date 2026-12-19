import bcrypt from 'bcryptjs';
import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  role: 'superAdmin' | 'admin' | 'hrAdmin' | 'operations' | 'payrollFinance';
  is_active: number;
  created_at: string;
  updated_at: string;
}

export type SafeUserRow = Omit<UserRow, 'password_hash'>;

export function toSafeUser(row: UserRow): SafeUserRow {
  const { password_hash: _omitted, ...safe } = row;
  return safe;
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

  async findSafeById(id: string): Promise<SafeUserRow | null> {
    return queryOne<SafeUserRow>(
      {
        sql: 'SELECT id, email, display_name, role, is_active, created_at, updated_at FROM users WHERE id = ?',
        args: [id],
      },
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
    role: 'superAdmin' | 'admin' | 'hrAdmin' | 'operations' | 'payrollFinance';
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

  async listAll(): Promise<SafeUserRow[]> {
    return queryAll<SafeUserRow>(
      {
        sql: 'SELECT id, email, display_name, role, is_active, created_at, updated_at FROM users ORDER BY created_at ASC',
        args: [],
      },
      this.c
    );
  }

  async countActiveSuperAdmins(): Promise<number> {
    const row = await queryOne<{ cnt: number }>(
      {
        sql: "SELECT COUNT(*) as cnt FROM users WHERE role = 'superAdmin' AND is_active = 1",
        args: [],
      },
      this.c
    );
    return Number(row?.cnt ?? 0);
  }

  async updateUser(
    id: string,
    updates: {
      displayName?: string;
      email?: string;
      role?: UserRow['role'];
      isActive?: boolean;
      password?: string;
    }
  ): Promise<SafeUserRow> {
    const setClauses: string[] = [];
    const args: any[] = [];

    if (updates.displayName !== undefined) {
      setClauses.push('display_name = ?');
      args.push(updates.displayName.trim());
    }
    if (updates.email !== undefined) {
      setClauses.push('email = ?');
      args.push(updates.email.toLowerCase().trim());
    }
    if (updates.role !== undefined) {
      setClauses.push('role = ?');
      args.push(updates.role);
    }
    if (updates.isActive !== undefined) {
      setClauses.push('is_active = ?');
      args.push(updates.isActive ? 1 : 0);
    }
    if (updates.password !== undefined) {
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(updates.password, salt);
      setClauses.push('password_hash = ?');
      args.push(passwordHash);
    }

    const now = new Date().toISOString();
    setClauses.push('updated_at = ?');
    args.push(now);
    args.push(id);

    await execute(
      {
        sql: `UPDATE users SET ${setClauses.join(', ')} WHERE id = ?`,
        args,
      },
      this.c
    );

    const updated = await this.findSafeById(id);
    if (!updated) throw new Error('User not found after update');
    return updated;
  }

  async deleteUser(id: string): Promise<boolean> {
    const res = await execute({ sql: 'DELETE FROM users WHERE id = ?', args: [id] }, this.c);
    return res.rowsAffected > 0;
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
