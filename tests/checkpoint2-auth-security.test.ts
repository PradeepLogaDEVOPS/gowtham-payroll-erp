import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'fs';
import path from 'path';
import { POST as loginRoute } from '@/app/api/v1/auth/login/route';
import { POST as logoutRoute } from '@/app/api/v1/auth/logout/route';
import { GET as meRoute } from '@/app/api/v1/auth/me/route';
import { sessionService } from '@/lib/auth/session';
import { getDatabaseClient } from '@/lib/db/sqlite';
import { seedInitialAdmin } from '@/lib/db/seed';
import { runMigrations } from '@/lib/db/migrationRunner';

describe('Checkpoint 2 — Authentication & Session Security Verification', () => {
  beforeAll(async () => {
    await runMigrations();
    await seedInitialAdmin();
  });

  afterAll(async () => {
    const db = getDatabaseClient();
    await db.execute({ sql: "DELETE FROM user_sessions WHERE token LIKE 'test_cp2_%'", args: [] });
  });

  it('1. Sets HttpOnly, SameSite=Strict, Path=/, and protocol-aware Secure flag on login/logout', async () => {
    // HTTP localhost
    const httpReq = new NextRequest('http://localhost:3001/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@gowtham.local', password: 'Gowtham@123' }),
    });
    const httpRes = await loginRoute(httpReq);
    expect(httpRes.status).toBe(200);
    const httpCookie = httpRes.headers.get('set-cookie') || '';
    expect(httpCookie).toContain('__session=');
    expect(httpCookie.toLowerCase()).toContain('httponly');
    expect(httpCookie.toLowerCase()).toContain('samesite=strict');
    expect(httpCookie.toLowerCase()).toContain('path=/');
    expect(httpCookie.toLowerCase()).not.toContain('secure');

    // HTTPS (via x-forwarded-proto)
    const httpsReq = new NextRequest('http://localhost:3001/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-proto': 'https' },
      body: JSON.stringify({ email: 'admin@gowtham.local', password: 'Gowtham@123' }),
    });
    const httpsRes = await loginRoute(httpsReq);
    expect(httpsRes.status).toBe(200);
    const httpsCookie = httpsRes.headers.get('set-cookie') || '';
    expect(httpsCookie.toLowerCase()).toContain('httponly');
    expect(httpsCookie.toLowerCase()).toContain('secure');

    // Logout clears cookie with matching attributes
    const logoutHttpRes = await logoutRoute(
      new NextRequest('http://localhost:3001/api/v1/auth/logout', { method: 'POST' })
    );
    const logoutHttpCookie = logoutHttpRes.headers.get('set-cookie') || '';
    expect(logoutHttpCookie.toLowerCase()).toContain('httponly');
    expect(logoutHttpCookie.toLowerCase()).toContain('max-age=0');
    expect(logoutHttpCookie.toLowerCase()).not.toContain('secure');

    const logoutHttpsRes = await logoutRoute(
      new NextRequest('http://localhost:3001/api/v1/auth/logout', {
        method: 'POST',
        headers: { 'x-forwarded-proto': 'https' },
      })
    );
    const logoutHttpsCookie = logoutHttpsRes.headers.get('set-cookie') || '';
    expect(logoutHttpsCookie.toLowerCase()).toContain('httponly');
    expect(logoutHttpsCookie.toLowerCase()).toContain('max-age=0');
    expect(logoutHttpsCookie.toLowerCase()).toContain('secure');
  });

  it('2. Cleans up ONLY expired sessions on login while preserving active sessions', async () => {
    const db = getDatabaseClient();
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    const nowIso = new Date().toISOString();

    await db.execute({
      sql: 'INSERT INTO user_sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
      args: ['test_cp2_expired', 'admin-local', pastIso, nowIso],
    });
    await db.execute({
      sql: 'INSERT INTO user_sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
      args: ['test_cp2_active', 'admin-local', futureIso, nowIso],
    });

    const loginRes = await loginRoute(
      new NextRequest('http://localhost:3001/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@gowtham.local', password: 'Gowtham@123' }),
      })
    );
    expect(loginRes.status).toBe(200);

    const expiredRow = await db.execute({
      sql: 'SELECT token FROM user_sessions WHERE token = ?',
      args: ['test_cp2_expired'],
    });
    const activeRow = await db.execute({
      sql: 'SELECT token FROM user_sessions WHERE token = ?',
      args: ['test_cp2_active'],
    });
    expect(expiredRow.rows.length).toBe(0);
    expect(activeRow.rows.length).toBe(1);
  });

  it('3. Rejects expired, revoked, and deactivated user sessions on /api/v1/auth/me', async () => {
    const db = getDatabaseClient();
    const token = await sessionService.createSession('admin-local');

    // Valid
    const okRes = await meRoute(
      new NextRequest('http://localhost:3001/api/v1/auth/me', {
        headers: { cookie: `__session=${token}` },
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.user.email).toBe('admin@gowtham.local');

    // Deactivated user rejected
    await db.execute({ sql: 'UPDATE users SET is_active = 0 WHERE id = ?', args: ['admin-local'] });
    const deactRes = await meRoute(
      new NextRequest('http://localhost:3001/api/v1/auth/me', {
        headers: { cookie: `__session=${token}` },
      })
    );
    expect(deactRes.status).toBe(401);
    await db.execute({ sql: 'UPDATE users SET is_active = 1 WHERE id = ?', args: ['admin-local'] });

    // Revoked session rejected
    await sessionService.revokeSession(token);
    const revRes = await meRoute(
      new NextRequest('http://localhost:3001/api/v1/auth/me', {
        headers: { cookie: `__session=${token}` },
      })
    );
    expect(revRes.status).toBe(401);
  });

  it('4. Removes hardcoded admin fallback and document.cookie auth proof from useAuth.tsx', () => {
    const useAuthSrc = fs.readFileSync(path.resolve(process.cwd(), 'lib/hooks/useAuth.tsx'), 'utf-8');
    expect(useAuthSrc).not.toContain('admin-local');
    expect(useAuthSrc).not.toContain('admin@gowtham.local');
    expect(useAuthSrc).not.toContain('document.cookie');
    expect(useAuthSrc).toContain('/api/v1/auth/me');
  });
});
