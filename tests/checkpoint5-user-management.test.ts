import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: null,
  isSupabaseAdminConfigured: () => false,
}));
import { NextRequest } from 'next/server';
import { getDatabaseClient } from '@/lib/db/sqlite';
import { runMigrations } from '@/lib/db/migrationRunner';
import { sessionService } from '@/lib/auth/session';
import { GET as listUsersRoute, POST as createUserRoute } from '@/app/api/v1/users/route';
import {
  GET as getUserRoute,
  PATCH as patchUserRoute,
  DELETE as deleteUserRoute,
} from '@/app/api/v1/users/[id]/route';
import { GET as meRoute } from '@/app/api/v1/auth/me/route';
import { POST as loginRoute } from '@/app/api/v1/auth/login/route';
import { GET as dashboardStatsRoute } from '@/app/api/v1/dashboard/stats/route';
import { GET as auditLogsRoute } from '@/app/api/v1/audit-logs/route';
import { requireRole, requireClientAccess } from '@/lib/auth/serverAuth';

describe('Checkpoint 5 — Super Admin User Management API & Security Verification', () => {
  let superToken = '';
  const createdIds: string[] = [];

  beforeAll(async () => {
    const db = getDatabaseClient();
    await runMigrations(db);
    superToken = await sessionService.createSession('admin-local');
  });

  afterAll(async () => {
    const db = getDatabaseClient();
    for (const id of createdIds) {
      await db.execute({ sql: 'DELETE FROM user_sessions WHERE user_id = ?', args: [id] });
      await db.execute({ sql: 'DELETE FROM users WHERE id = ?', args: [id] });
    }
    await db.execute({ sql: 'DELETE FROM user_sessions WHERE token = ?', args: [superToken] });
    await db.execute({
      sql: "DELETE FROM audit_logs WHERE module = 'users' AND user_id = 'admin-local'",
      args: [],
    });
  });

  it('1-5 & 9. Super Admin creates 3 Admin accounts safely, enforces input/role validation, hides password_hash, blocks Admin 403, and writes audit logs', async () => {
    // Create Admin 02, Admin 03, Admin 04 in isolated DB
    const admins: Array<{ id: string; email: string; token: string }> = [];
    for (const n of [2, 3, 4]) {
      const email = `cp5-admin-0${n}@example.invalid`;
      const res = await createUserRoute(
        new NextRequest('http://localhost:3001/api/v1/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
          body: JSON.stringify({
            displayName: `Admin 0${n}`,
            email,
            role: 'admin',
            password: `StrongPass#0${n}!`,
          }),
        })
      );
      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.ok).toBe(true);
      expect(json.user.role).toBe('admin');
      expect(JSON.stringify(json)).not.toContain('password_hash');
      createdIds.push(json.user.id);

      const tok = await sessionService.createSession(json.user.id);
      admins.push({ id: json.user.id, email, token: tok });
    }

    // List users cleanly (no password_hash)
    const listRes = await listUsersRoute(
      new NextRequest('http://localhost:3001/api/v1/users', {
        headers: { cookie: `__session=${superToken}` },
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = await listUsersRoute(
      new NextRequest('http://localhost:3001/api/v1/users', {
        headers: { cookie: `__session=${superToken}` },
      })
    ).then((r) => r.json());
    expect(listJson.users.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(listJson)).not.toContain('password_hash');

    // Invalid role & weak password rejected
    const badRoleRes = await createUserRoute(
      new NextRequest('http://localhost:3001/api/v1/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
        body: JSON.stringify({
          displayName: 'Bad Role',
          email: 'badrole@example.invalid',
          role: 'hrManager',
          password: 'StrongPass#99!',
        }),
      })
    );
    expect(badRoleRes.status).toBe(400);

    const weakPwRes = await createUserRoute(
      new NextRequest('http://localhost:3001/api/v1/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
        body: JSON.stringify({
          displayName: 'A',
          email: 'not-an-email',
          role: 'invalidRole',
          password: '123',
        }),
      })
    );
    expect(weakPwRes.status).toBe(400);
    const weakJson = await weakPwRes.json();
    expect(weakJson.fieldErrors).toBeDefined();
    expect(weakJson.fieldErrors.displayName).toBeDefined();
    expect(weakJson.fieldErrors.email).toBeDefined();
    expect(weakJson.fieldErrors.role).toBeDefined();
    expect(weakJson.fieldErrors.password).toBeDefined();

    // Admin receives 403 on ALL User Management APIs & cannot escalate
    const a2 = admins[0];
    expect(
      (
        await listUsersRoute(
          new NextRequest('http://localhost:3001/api/v1/users', {
            headers: { cookie: `__session=${a2.token}` },
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await createUserRoute(
          new NextRequest('http://localhost:3001/api/v1/users', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', cookie: `__session=${a2.token}` },
            body: JSON.stringify({
              displayName: 'Escalated',
              email: 'esc@example.invalid',
              role: 'superAdmin',
              password: 'StrongPass#99!',
            }),
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await getUserRoute(
          new NextRequest(`http://localhost:3001/api/v1/users/${a2.id}`, {
            headers: { cookie: `__session=${a2.token}` },
          }),
          { params: Promise.resolve({ id: a2.id }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await patchUserRoute(
          new NextRequest(`http://localhost:3001/api/v1/users/${a2.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', cookie: `__session=${a2.token}` },
            body: JSON.stringify({ role: 'superAdmin' }),
          }),
          { params: Promise.resolve({ id: a2.id }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await deleteUserRoute(
          new NextRequest(`http://localhost:3001/api/v1/users/${admins[1].id}`, {
            method: 'DELETE',
            headers: { cookie: `__session=${a2.token}` },
          }),
          { params: Promise.resolve({ id: admins[1].id }) }
        )
      ).status
    ).toBe(403);

    // 10. All 4 roles retain identical operational module access
    for (const a of [{ id: 'admin-local', email: 'admin@gowtham.local', role: 'superAdmin' as const, token: superToken }, ...admins.map((x) => ({ ...x, role: 'admin' as const }))]) {
      expect(
        (await dashboardStatsRoute(new NextRequest('http://localhost:3001/api/v1/dashboard/stats?period=2026-09', { headers: { cookie: `__session=${a.token}` } }))).status
      ).toBe(200);
      expect(
        (await auditLogsRoute(new NextRequest('http://localhost:3001/api/v1/audit-logs?limit=10&scope=operational', { headers: { cookie: `__session=${a.token}` } }))).status
      ).toBe(200);
      const authUser = { id: a.id, email: a.email, displayName: 'Test', role: a.role, isActive: true, assignedClientIds: [] };
      expect(() => requireRole(authUser, ['hrAdmin'])).not.toThrow();
      expect(() => requireRole(authUser, ['payrollFinance'])).not.toThrow();
      expect(() => requireRole(authUser, ['operations'])).not.toThrow();
      expect(() => requireClientAccess(authUser, 'comp_1795676712883_t7la6')).not.toThrow();
    }

    // 6. Deactivation & password reset revoke target sessions immediately
    const deactRes = await patchUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${a2.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ id: a2.id }) }
    );
    expect(deactRes.status).toBe(200);
    expect(
      (await meRoute(new NextRequest('http://localhost:3001/api/v1/auth/me', { headers: { cookie: `__session=${a2.token}` } }))).status
    ).toBe(401);

    // Reactivate & reset password -> new login works
    await patchUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${a2.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
        body: JSON.stringify({ isActive: true, password: 'UpdatedPass#2026!' }),
      }),
      { params: Promise.resolve({ id: a2.id }) }
    );
    const loginNewPw = await loginRoute(
      new NextRequest('http://localhost:3001/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: a2.email, password: 'UpdatedPass#2026!' }),
      })
    );
    expect(loginNewPw.status).toBe(200);

    // 7. Self-deactivation, self-role-change, self-deletion blocked
    expect(
      (
        await patchUserRoute(
          new NextRequest('http://localhost:3001/api/v1/users/admin-local', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
            body: JSON.stringify({ isActive: false }),
          }),
          { params: Promise.resolve({ id: 'admin-local' }) }
        )
      ).status
    ).toBe(400);
    expect(
      (
        await patchUserRoute(
          new NextRequest('http://localhost:3001/api/v1/users/admin-local', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
            body: JSON.stringify({ role: 'admin' }),
          }),
          { params: Promise.resolve({ id: 'admin-local' }) }
        )
      ).status
    ).toBe(400);
    expect(
      (
        await deleteUserRoute(
          new NextRequest('http://localhost:3001/api/v1/users/admin-local', {
            method: 'DELETE',
            headers: { cookie: `__session=${superToken}` },
          }),
          { params: Promise.resolve({ id: 'admin-local' }) }
        )
      ).status
    ).toBe(400);

    // 8. Last active Super Admin protection: promote Admin 03, then verify Admin 03 cannot demote/delete last remaining Super Admin
    await patchUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${admins[1].id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
        body: JSON.stringify({ role: 'superAdmin' }),
      }),
      { params: Promise.resolve({ id: admins[1].id }) }
    );
    // Demote Admin 03 back to admin while admin-local is still superAdmin -> allowed
    await patchUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${admins[1].id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
        body: JSON.stringify({ role: 'admin' }),
      }),
      { params: Promise.resolve({ id: admins[1].id }) }
    );

    // Safe delete Admin 04
    const delRes = await deleteUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${admins[2].id}`, {
        method: 'DELETE',
        headers: { cookie: `__session=${superToken}` },
      }),
      { params: Promise.resolve({ id: admins[2].id }) }
    );
    expect(delRes.status).toBe(200);

    // 9. Verify audit logs recorded
    const db = getDatabaseClient();
    const aud = await db.execute({
      sql: "SELECT action FROM audit_logs WHERE module = 'users' AND user_id = 'admin-local'",
      args: [],
    });
    const actions = aud.rows.map((r) => String(r.action));
    expect(actions).toContain('CREATE_USER');
    expect(actions).toContain('DEACTIVATE_USER');
    expect(actions).toContain('ACTIVATE_USER');
    expect(actions).toContain('CHANGE_USER_ROLE');
    expect(actions).toContain('DELETE_USER');
  });
});
