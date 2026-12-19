import crypto from 'crypto';
import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../db/sqlite';
import { UserRepository, type UserRow } from '../db/repositories/userRepository';

export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName: string;
  role: 'superAdmin' | 'admin' | 'hrAdmin' | 'operations' | 'payrollFinance';
  isActive: boolean;
  assignedClientIds: string[];
}

export class SessionService {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  /**
   * Generates a 64-character cryptographic token and records it in SQLite.
   * Default validity: 7 days.
   */
  async createSession(userId: string, durationDays = 7): Promise<string> {
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000).toISOString();

    await execute(
      {
        sql: `INSERT INTO user_sessions (token, user_id, expires_at, created_at)
              VALUES (?, ?, ?, ?)`,
        args: [token, userId, expiresAt, now.toISOString()],
      },
      this.c
    );

    return token;
  }

  /**
   * Validates a session token, checks expiration, and retrieves user profile with assigned clients.
   */
  async validateSession(token: string): Promise<AuthenticatedUser | null> {
    if (!token || typeof token !== 'string') return null;

    const session = await queryOne<{ token: string; user_id: string; expires_at: string }>(
      {
        sql: 'SELECT * FROM user_sessions WHERE token = ?',
        args: [token.trim()],
      },
      this.c
    );

    if (!session) return null;

    // Check expiration
    if (new Date(session.expires_at) < new Date()) {
      await this.revokeSession(token);
      return null;
    }

    const userRepo = new UserRepository(this.c);
    const user = await userRepo.findById(session.user_id);
    if (!user || user.is_active !== 1) return null;

    const assignedClientIds = await userRepo.getAssignedClients(user.id);

    return {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      role: user.role,
      isActive: user.is_active === 1,
      assignedClientIds,
    };
  }

  /**
   * Destroys a session on user logout.
   */
  async revokeSession(token: string): Promise<void> {
    await execute({ sql: 'DELETE FROM user_sessions WHERE token = ?', args: [token] }, this.c);
  }

  /**
   * Destroys all sessions for a specific user (e.g. on password change).
   */
  async revokeAllUserSessions(userId: string): Promise<void> {
    await execute({ sql: 'DELETE FROM user_sessions WHERE user_id = ?', args: [userId] }, this.c);
  }

  /**
   * Periodic garbage collection of expired tokens.
   */
  async cleanupExpired(): Promise<number> {
    const res = await execute(
      {
        sql: 'DELETE FROM user_sessions WHERE expires_at < ?',
        args: [new Date().toISOString()],
      },
      this.c
    );
    return res.rowsAffected;
  }
}

export const sessionService = new SessionService();
