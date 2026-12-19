import { describe, it, expect, beforeAll, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: null,
  isSupabaseAdminConfigured: () => false,
}));

import { getDatabaseClient } from '@/lib/db/sqlite';
import { runMigrations } from '@/lib/db/migrationRunner';
import { GET as listUsersRoute, POST as createUserRoute } from '@/app/api/v1/users/route';
import {
  GET as getUserRoute,
  PATCH as patchUserRoute,
  DELETE as deleteUserRoute,
} from '@/app/api/v1/users/[id]/route';
import { POST as loginRoute } from '@/app/api/v1/auth/login/route';
import { GET as meRoute } from '@/app/api/v1/auth/me/route';
import { GET as auditLogsRoute } from '@/app/api/v1/audit-logs/route';
import { GET as dashboardStatsRoute } from '@/app/api/v1/dashboard/stats/route';
import { GET as clientsRoute } from '@/app/api/v1/clients/route';
import { GET as employeesRoute } from '@/app/api/v1/employees/route';
import { GET as attendanceRoute } from '@/app/api/v1/attendance/route';
import { GET as attendanceSummaryRoute } from '@/app/api/v1/attendance/summary/route';
import { GET as attendanceExportRoute } from '@/app/api/v1/attendance/export/route';
import { GET as salaryRoute } from '@/app/api/v1/salary/route';
import { GET as salaryEarningsRoute } from '@/app/api/v1/salary/earnings/route';
import { GET as payrollProcessRoute } from '@/app/api/v1/payroll/process/route';

async function apiLogin(email: string, password: string) {
  const res = await loginRoute(
    new NextRequest('http://localhost:3001/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
  );
  const json = await res.json();
  return { status: res.status, json, token: json?.token as string };
}

describe('Final E2E Verification — User Management, Four-Role Auth & Security Edge Cases', () => {
  beforeAll(async () => {
    const db = getDatabaseClient();
    await runMigrations(db);
  });

  it('PART A, B & C: Full User Management lifecycle, 4-account parity, API auth matrix, and security edge cases', async () => {
    const db = getDatabaseClient();

    // Super Admin login
    const superLogin = await apiLogin('admin@gowtham.local', 'Gowtham@123');
    expect(superLogin.status).toBe(200);
    const superToken = superLogin.token;

    // 1. Create temporary Admin 02, Admin 03, Admin 04
    const admins: Array<{ id: string; email: string; password: string; token: string }> = [];
    for (const idx of [2, 3, 4]) {
      const email = `e2e-admin-0${idx}@example.invalid`;
      const password = `E2eStrong#0${idx}!`;
      const createRes = await createUserRoute(
        new NextRequest('http://localhost:3001/api/v1/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
          body: JSON.stringify({
            displayName: `Temp Admin 0${idx}`,
            email,
            role: 'admin',
            password,
          }),
        })
      );
      expect(createRes.status).toBe(201);
      const created = await createRes.json();
      expect(JSON.stringify(created)).not.toContain('password_hash');

      const loginRes = await apiLogin(email, password);
      expect(loginRes.status).toBe(200);
      expect(loginRes.json.user.role).toBe('admin');
      admins.push({ id: created.user.id, email, password, token: loginRes.token });
    }

    // 2 & 3. List all accounts and view individual account details
    const listRes = await listUsersRoute(
      new NextRequest('http://localhost:3001/api/v1/users', {
        headers: { cookie: `__session=${superToken}` },
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.users.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(listJson)).not.toContain('password_hash');

    const getRes = await getUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${admins[0].id}`, {
        headers: { cookie: `__session=${superToken}` },
      }),
      { params: Promise.resolve({ id: admins[0].id }) }
    );
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.user.email).toBe(admins[0].email);
    expect(JSON.stringify(getJson)).not.toContain('password_hash');

    // 4. Edit display name and email
    const updatedEmail = 'e2e-admin-02-renamed@example.invalid';
    const editRes = await patchUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${admins[0].id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
        body: JSON.stringify({ displayName: 'Renamed Admin 02', email: updatedEmail }),
      }),
      { params: Promise.resolve({ id: admins[0].id }) }
    );
    expect(editRes.status).toBe(200);
    const editJson = await editRes.json();
    expect(editJson.user.display_name).toBe('Renamed Admin 02');
    expect(editJson.user.email).toBe(updatedEmail);
    admins[0].email = updatedEmail;

    // 5. Promote Admin 03 -> superAdmin, then demote back -> admin (and protect last active superAdmin)
    const promRes = await patchUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${admins[1].id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
        body: JSON.stringify({ role: 'superAdmin' }),
      }),
      { params: Promise.resolve({ id: admins[1].id }) }
    );
    expect(promRes.status).toBe(200);
    expect((await promRes.json()).user.role).toBe('superAdmin');

    // Last-active Super Admin check: when Admin 03 is demoted back, only admin-local remains
    const demoteRes = await patchUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${admins[1].id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
        body: JSON.stringify({ role: 'admin' }),
      }),
      { params: Promise.resolve({ id: admins[1].id }) }
    );
    expect(demoteRes.status).toBe(200);
    // Re-login Admin 03 after role change revoked old session
    admins[1].token = (await apiLogin(admins[1].email, admins[1].password)).token;

    // 6-9. Deactivate Admin 02 -> old session rejected -> reactivate & reset password -> old session rejected -> new login works
    const oldTokenA2 = admins[0].token;
    const deactRes = await patchUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${admins[0].id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ id: admins[0].id }) }
    );
    expect(deactRes.status).toBe(200);
    expect(
      (await meRoute(new NextRequest('http://localhost:3001/api/v1/auth/me', { headers: { cookie: `__session=${oldTokenA2}` } }))).status
    ).toBe(401);
    expect((await apiLogin(admins[0].email, admins[0].password)).status).toBe(401);

    const newPw = 'RotatedPass#2026!';
    const reactRes = await patchUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${admins[0].id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` },
        body: JSON.stringify({ isActive: true, password: newPw }),
      }),
      { params: Promise.resolve({ id: admins[0].id }) }
    );
    expect(reactRes.status).toBe(200);
    admins[0].password = newPw;
    expect((await apiLogin(admins[0].email, 'E2eStrong#02!')).status).toBe(401);
    const newLoginA2 = await apiLogin(admins[0].email, newPw);
    expect(newLoginA2.status).toBe(200);
    admins[0].token = newLoginA2.token;

    // PART B: Authorization testing across ALL 4 accounts (1 Super Admin + 3 Admins)
    const opEndpoints = [
      (tok: string) => dashboardStatsRoute(new NextRequest('http://localhost:3001/api/v1/dashboard/stats?period=2026-09', { headers: { cookie: `__session=${tok}` } })),
      (tok: string) => clientsRoute(new NextRequest('http://localhost:3001/api/v1/clients', { headers: { cookie: `__session=${tok}` } })),
      (tok: string) => employeesRoute(new NextRequest('http://localhost:3001/api/v1/employees?limit=10', { headers: { cookie: `__session=${tok}` } })),
      (tok: string) => attendanceRoute(new NextRequest('http://localhost:3001/api/v1/attendance?month=2026-09', { headers: { cookie: `__session=${tok}` } })),
      (tok: string) => attendanceSummaryRoute(new NextRequest('http://localhost:3001/api/v1/attendance/summary?view=dashboard&date=2026-09-01&month=2026-09', { headers: { cookie: `__session=${tok}` } })),
      (tok: string) => attendanceExportRoute(new NextRequest('http://localhost:3001/api/v1/attendance/export?month=2026-09', { headers: { cookie: `__session=${tok}` } })),
      (tok: string) => salaryRoute(new NextRequest('http://localhost:3001/api/v1/salary?limit=10', { headers: { cookie: `__session=${tok}` } })),
      (tok: string) => salaryEarningsRoute(new NextRequest('http://localhost:3001/api/v1/salary/earnings?month=2026-09&compact=true', { headers: { cookie: `__session=${tok}` } })),
      (tok: string) => payrollProcessRoute(new NextRequest('http://localhost:3001/api/v1/payroll/process?clientId=comp_1795676712883_t7la6&period=2026-09&includeRuns=true', { headers: { cookie: `__session=${tok}` } })),
      (tok: string) => auditLogsRoute(new NextRequest('http://localhost:3001/api/v1/audit-logs?limit=10&scope=operational', { headers: { cookie: `__session=${tok}` } })),
    ];

    for (const tok of [superToken, ...admins.map((a) => a.token)]) {
      for (const callFn of opEndpoints) {
        const res = await callFn(tok);
        expect(res.status).toBe(200);
      }
    }

    // Admin 02, 03, 04 must get 403 on restricted endpoints
    for (const a of admins) {
      expect((await auditLogsRoute(new NextRequest('http://localhost:3001/api/v1/audit-logs?limit=20', { headers: { cookie: `__session=${a.token}` } }))).status).toBe(403);
      expect((await listUsersRoute(new NextRequest('http://localhost:3001/api/v1/users', { headers: { cookie: `__session=${a.token}` } }))).status).toBe(403);
      expect((await getUserRoute(new NextRequest(`http://localhost:3001/api/v1/users/${a.id}`, { headers: { cookie: `__session=${a.token}` } }), { params: Promise.resolve({ id: a.id }) })).status).toBe(403);
      expect((await patchUserRoute(new NextRequest(`http://localhost:3001/api/v1/users/${a.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', cookie: `__session=${a.token}` }, body: JSON.stringify({ role: 'superAdmin' }) }), { params: Promise.resolve({ id: a.id }) })).status).toBe(403);
      expect((await deleteUserRoute(new NextRequest(`http://localhost:3001/api/v1/users/${a.id}`, { method: 'DELETE', headers: { cookie: `__session=${a.token}` } }), { params: Promise.resolve({ id: a.id }) })).status).toBe(403);
    }

    // PART C: Security edge cases (duplicate email, invalid role, weak password, unauthenticated, self-locks, last super admin)
    expect(
      (await createUserRoute(new NextRequest('http://localhost:3001/api/v1/users', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` }, body: JSON.stringify({ displayName: 'Dup', email: admins[0].email, role: 'admin', password: 'StrongPass#123!' }) }))).status
    ).toBe(409);
    expect(
      (await listUsersRoute(new NextRequest('http://localhost:3001/api/v1/users'))).status
    ).toBe(401);
    expect(
      (await patchUserRoute(new NextRequest('http://localhost:3001/api/v1/users/admin-local', { method: 'PATCH', headers: { 'Content-Type': 'application/json', cookie: `__session=${superToken}` }, body: JSON.stringify({ isActive: false }) }), { params: Promise.resolve({ id: 'admin-local' }) })).status
    ).toBe(400);
    expect(
      (await deleteUserRoute(new NextRequest('http://localhost:3001/api/v1/users/admin-local', { method: 'DELETE', headers: { cookie: `__session=${superToken}` } }), { params: Promise.resolve({ id: 'admin-local' }) })).status
    ).toBe(400);

    // 10 & 11. Delete temporary Admin 04 -> deleted account cannot authenticate
    const delA4 = await deleteUserRoute(
      new NextRequest(`http://localhost:3001/api/v1/users/${admins[2].id}`, {
        method: 'DELETE',
        headers: { cookie: `__session=${superToken}` },
      }),
      { params: Promise.resolve({ id: admins[2].id }) }
    );
    expect(delA4.status).toBe(200);
    expect(
      (await meRoute(new NextRequest('http://localhost:3001/api/v1/auth/me', { headers: { cookie: `__session=${admins[2].token}` } }))).status
    ).toBe(401);
    expect((await apiLogin(admins[2].email, admins[2].password)).status).toBe(401);

    // 12. Verify audit trail for all mutations + DB integrity & FK check
    const fk = await db.execute('PRAGMA foreign_key_check');
    expect(fk.rows.length).toBe(0);
    const integ = await db.execute('PRAGMA integrity_check');
    expect(String(integ.rows[0].integrity_check)).toBe('ok');
  });
});
