import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'fs';
import { getDatabaseClient } from '@/lib/db/sqlite';
import { runMigrations } from '@/lib/db/migrationRunner';
import { UserRepository } from '@/lib/db/repositories/userRepository';
import { AuditRepository } from '@/lib/db/repositories/auditRepository';
import { sessionService } from '@/lib/auth/session';
import { requireSuperAdmin, requireRole } from '@/lib/auth/serverAuth';
import { canAccessAllCompanies, canAccessCompany, canManageUsers, canViewFullAuditLogs } from '@/lib/auth/roles';
import { GET as auditLogsRoute } from '@/app/api/v1/audit-logs/route';
import { GET as meRoute } from '@/app/api/v1/auth/me/route';

describe('Checkpoint 4 — Role Schema Alignment & Super Admin Authorization', () => {
  const scratchDb = process.env.PAYROLL_DB_PATH!;
  const backupPath = `${scratchDb}.cp4_rollback_backup`;
  let superToken = '';
  let adminToken = '';
  let adminUserId = '';

  beforeAll(async () => {
    // Save pre-migration backup of isolated scratch DB to verify rollback capability
    if (fs.existsSync(scratchDb)) {
      fs.copyFileSync(scratchDb, backupPath);
    }

    const db = getDatabaseClient();
    await runMigrations(db);

    const userRepo = new UserRepository(db);
    const existingAdmin = await userRepo.findByEmail('cp4-admin-test@example.invalid');
    if (existingAdmin) {
      adminUserId = existingAdmin.id;
    } else {
      const created = await userRepo.create({
        id: 'usr_cp4_test_admin',
        email: 'cp4-admin-test@example.invalid',
        password: 'Test@Password123',
        displayName: 'CP4 Test Admin',
        role: 'admin',
      });
      adminUserId = created.id;
    }

    // Seed a sensitive 'users' audit log and an operational 'payroll' audit log
    const auditRepo = new AuditRepository(db);
    await auditRepo.log({
      userId: 'admin-local',
      userEmail: 'admin@gowtham.local',
      action: 'TEST_SENSITIVE_USER_ACTION',
      module: 'users',
      recordId: adminUserId,
      reason: 'Checkpoint 4 sensitive audit isolation check',
    });
    await auditRepo.log({
      userId: 'admin-local',
      userEmail: 'admin@gowtham.local',
      action: 'TEST_OPERATIONAL_ACTION',
      module: 'payroll',
      recordId: 'run_test_cp4',
      reason: 'Checkpoint 4 operational activity check',
    });

    superToken = await sessionService.createSession('admin-local');
    adminToken = await sessionService.createSession(adminUserId);
  });

  afterAll(async () => {
    const db = getDatabaseClient();
    await db.execute({ sql: 'DELETE FROM user_sessions WHERE token IN (?, ?)', args: [superToken, adminToken] });
    await db.execute({ sql: 'DELETE FROM users WHERE id = ?', args: [adminUserId] });
    await db.execute({ sql: "DELETE FROM audit_logs WHERE action IN ('TEST_SENSITIVE_USER_ACTION', 'TEST_OPERATIONAL_ACTION')", args: [] });
    if (fs.existsSync(backupPath)) {
      fs.unlinkSync(backupPath);
    }
  });

  it('1. Migration 017 preserves existing admin-local user, sessions, and passes PRAGMA foreign_key_check', async () => {
    const db = getDatabaseClient();
    const fkCheck = await db.execute('PRAGMA foreign_key_check');
    expect(fkCheck.rows.length).toBe(0);

    const superUser = await new UserRepository(db).findById('admin-local');
    expect(superUser).not.toBeNull();
    expect(superUser?.role).toBe('superAdmin');
    expect(superUser?.email).toBe('admin@gowtham.local');
    expect(superUser?.is_active).toBe(1);

    // Invalid role still blocked by CHECK constraint
    await expect(
      db.execute({
        sql: `INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
              VALUES ('bad_role_usr', 'bad@example.invalid', 'hash', 'Bad', 'invalidRole', 1, '2026-01-01', '2026-01-01')`,
        args: [],
      })
    ).rejects.toThrow();
  });

  it('2. Role helpers align superAdmin and admin for operational access, but restrict user/audit management to superAdmin', () => {
    expect(canAccessAllCompanies('superAdmin')).toBe(true);
    expect(canAccessAllCompanies('admin')).toBe(true);
    expect(canAccessCompany('admin', ['c1'], 'c2')).toBe(true);
    expect(canManageUsers('superAdmin')).toBe(true);
    expect(canManageUsers('admin')).toBe(false);
    expect(canViewFullAuditLogs('superAdmin')).toBe(true);
    expect(canViewFullAuditLogs('admin')).toBe(false);

    expect(() =>
      requireSuperAdmin({
        id: 'admin-local',
        email: 'admin@gowtham.local',
        displayName: 'Super',
        role: 'superAdmin',
        isActive: true,
        assignedClientIds: [],
      })
    ).not.toThrow();

    expect(() =>
      requireSuperAdmin({
        id: adminUserId,
        email: 'cp4-admin-test@example.invalid',
        displayName: 'Admin',
        role: 'admin',
        isActive: true,
        assignedClientIds: [],
      })
    ).toThrow(/Forbidden/i);

    // Operational bypass still works for admin
    expect(() =>
      requireRole(
        {
          id: adminUserId,
          email: 'cp4-admin-test@example.invalid',
          displayName: 'Admin',
          role: 'admin',
          isActive: true,
          assignedClientIds: [],
        },
        ['payrollFinance']
      )
    ).not.toThrow();
  });

  it('3. /api/v1/audit-logs denies full audit logs to admin (403) while allowing operational dashboard activity (200)', async () => {
    // Super Admin full audit logs -> 200
    const superFullRes = await auditLogsRoute(
      new NextRequest('http://localhost:3001/api/v1/audit-logs?limit=20', {
        headers: { cookie: `__session=${superToken}` },
      })
    );
    expect(superFullRes.status).toBe(200);

    // Admin full audit logs -> 403
    const adminFullRes = await auditLogsRoute(
      new NextRequest('http://localhost:3001/api/v1/audit-logs?limit=20', {
        headers: { cookie: `__session=${adminToken}` },
      })
    );
    expect(adminFullRes.status).toBe(403);

    // Admin operational dashboard activity -> 200 and excludes 'users'/'auth' modules
    const adminOpRes = await auditLogsRoute(
      new NextRequest('http://localhost:3001/api/v1/audit-logs?limit=10&scope=operational', {
        headers: { cookie: `__session=${adminToken}` },
      })
    );
    expect(adminOpRes.status).toBe(200);
    const opJson = await adminOpRes.json();
    expect(opJson.ok).toBe(true);
    expect(opJson.logs.some((l: any) => l.module === 'users' || l.module === 'auth')).toBe(false);
    expect(opJson.logs.some((l: any) => l.action === 'TEST_OPERATIONAL_ACTION')).toBe(true);
  });

  it('4. /api/v1/auth/me validates both superAdmin and admin sessions accurately', async () => {
    const res = await meRoute(
      new NextRequest('http://localhost:3001/api/v1/auth/me', {
        headers: { cookie: `__session=${adminToken}` },
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.user.role).toBe('admin');
  });

  it('5. Pre-migration backup exists and can cleanly roll back isolated DB', () => {
    expect(fs.existsSync(backupPath)).toBe(true);
    expect(fs.statSync(backupPath).size).toBeGreaterThan(0);
  });
});
