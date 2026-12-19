import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';

export interface AuditLogRow {
  id: string;
  user_id: string;
  user_email: string;
  action: string;
  module: string;
  record_id: string;
  client_id: string | null;
  previous_value_json: string | null;
  new_value_json: string | null;
  reason: string | null;
  ip_address: string | null;
  timestamp: string;
}

export class AuditRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  async log(entry: {
    userId: string;
    userEmail: string;
    action: string;
    module: string;
    recordId: string;
    clientId?: string | null;
    previousValue?: any;
    newValue?: any;
    reason?: string | null;
    ipAddress?: string | null;
  }): Promise<void> {
    const id = `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const now = new Date().toISOString();

    await execute(
      {
        sql: `INSERT INTO audit_logs (
          id, user_id, user_email, action, module, record_id, client_id,
          previous_value_json, new_value_json, reason, ip_address, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          entry.userId,
          entry.userEmail,
          entry.action,
          entry.module,
          entry.recordId,
          entry.clientId || null,
          entry.previousValue ? JSON.stringify(entry.previousValue) : null,
          entry.newValue ? JSON.stringify(entry.newValue) : null,
          entry.reason || null,
          entry.ipAddress || null,
          now,
        ],
      },
      this.c
    );
  }

  async list(options?: {
    module?: string;
    excludeModules?: string[];
    excludeActions?: string[];
    excludeUserEmailPatterns?: string[];
    recordId?: string;
    clientId?: string;
    clientIds?: string[];
    limit?: number;
  }): Promise<AuditLogRow[]> {
    let sql = 'SELECT * FROM audit_logs WHERE 1=1';
    const args: any[] = [];

    if (options?.module) {
      sql += ' AND module = ?';
      args.push(options.module);
    }

    if (options?.excludeModules && options.excludeModules.length > 0) {
      const placeholders = options.excludeModules.map(() => '?').join(',');
      sql += ` AND module NOT IN (${placeholders})`;
      args.push(...options.excludeModules);
    }

    if (options?.excludeActions && options.excludeActions.length > 0) {
      const placeholders = options.excludeActions.map(() => '?').join(',');
      sql += ` AND action NOT IN (${placeholders})`;
      args.push(...options.excludeActions);
    }

    if (options?.excludeUserEmailPatterns && options.excludeUserEmailPatterns.length > 0) {
      for (const pattern of options.excludeUserEmailPatterns) {
        sql += ' AND LOWER(user_email) NOT LIKE LOWER(?)';
        args.push(pattern);
      }
    }

    if (options?.recordId) {
      sql += ' AND record_id = ?';
      args.push(options.recordId);
    }

    if (options?.clientId) {
      sql += ' AND client_id = ?';
      args.push(options.clientId);
    }

    if (options?.clientIds && options.clientIds.length > 0) {
      const placeholders = options.clientIds.map(() => '?').join(',');
      sql += ` AND client_id IN (${placeholders})`;
      args.push(...options.clientIds);
    }

    sql += ' ORDER BY timestamp DESC';
    if (options?.limit) {
      sql += ' LIMIT ?';
      args.push(options.limit);
    }

    return queryAll<AuditLogRow>({ sql, args }, this.c);
  }
}
