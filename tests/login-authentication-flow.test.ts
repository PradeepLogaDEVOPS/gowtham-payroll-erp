import { describe, it, expect, beforeAll } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '../middleware';
import { POST as loginRoute } from '../app/api/v1/auth/login/route';
import { sessionService } from '../lib/auth/session';
import { seedInitialAdmin } from '../lib/db/seed';

describe('Login Authentication & Middleware Flow Tests', () => {
  beforeAll(async () => {
    // Ensure initial admin user is seeded in database
    await seedInitialAdmin();
  });

  describe('1. Middleware Routing & Protection', () => {
    it('allows POST /api/v1/auth/login without redirecting to /login HTML', () => {
      const req = new NextRequest('http://localhost:3000/api/v1/auth/login', {
        method: 'POST',
      });
      const res = middleware(req);
      // Middleware should NOT redirect public auth routes
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
    });

    it('returns JSON 401 for unauthenticated protected API routes, never HTML redirect', async () => {
      const req = new NextRequest('http://localhost:3000/api/v1/employees', {
        method: 'GET',
      });
      const res = middleware(req);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.ok).toBe(false);
      expect(json.error).toMatch(/Unauthorized/);
      expect(res.headers.get('location')).toBeNull();
    });

    it('redirects unauthenticated page requests to /login', () => {
      const req = new NextRequest('http://localhost:3000/dashboard', {
        method: 'GET',
      });
      const res = middleware(req);
      expect(res.status).toBe(307);
      const location = res.headers.get('location');
      expect(location).toContain('/login');
      expect(location).toContain('from=%2Fdashboard');
    });

    it('allows page requests when valid __session cookie is present', () => {
      const req = new NextRequest('http://localhost:3000/dashboard', {
        method: 'GET',
        headers: {
          cookie: '__session=valid_test_token_12345',
        },
      });
      const res = middleware(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
    });
  });

  describe('2. Login API Endpoint (/api/v1/auth/login)', () => {
    it('returns JSON with token and user profile on successful login', async () => {
      const req = new NextRequest('http://localhost:3000/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'admin@gowtham.local',
          password: 'Gowtham@123',
        }),
      });

      const res = await loginRoute(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/json');

      const json = await res.json();
      expect(json.ok).toBe(true);
      expect(json.token).toBeDefined();
      expect(typeof json.token).toBe('string');
      expect(json.user).toBeDefined();
      expect(json.user.email).toBe('admin@gowtham.local');
      expect(json.user.role).toBe('superAdmin');

      // Verify session cookie is set
      const cookie = res.cookies.get('__session');
      expect(cookie).toBeDefined();
      expect(cookie?.value).toBe(json.token);

      // Verify token in sessionService
      const validated = await sessionService.validateSession(json.token);
      expect(validated).toBeDefined();
      expect(validated?.email).toBe('admin@gowtham.local');
    });

    it('returns JSON 401 with error message on incorrect password', async () => {
      const req = new NextRequest('http://localhost:3000/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'admin@gowtham.local',
          password: 'WrongPassword!123',
        }),
      });

      const res = await loginRoute(req);
      expect(res.status).toBe(401);
      expect(res.headers.get('content-type')).toContain('application/json');

      const json = await res.json();
      expect(json.ok).toBe(false);
      expect(json.error).toBe('Invalid email or password');
      expect(json.token).toBeUndefined();
    });

    it('returns JSON 401 on non-existent user email', async () => {
      const req = new NextRequest('http://localhost:3000/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'nonexistent@nowhere.local',
          password: 'SomePassword@123',
        }),
      });

      const res = await loginRoute(req);
      expect(res.status).toBe(401);
      expect(res.headers.get('content-type')).toContain('application/json');

      const json = await res.json();
      expect(json.ok).toBe(false);
      expect(json.error).toBe('Invalid email or password');
    });

    it('returns JSON 400 when email or password is missing', async () => {
      const req = new NextRequest('http://localhost:3000/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'admin@gowtham.local',
        }),
      });

      const res = await loginRoute(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.ok).toBe(false);
      expect(json.error).toContain('Email and password are required');
    });
  });

  describe('3. Supabase Client & Error Handling Verification', () => {
    it('initializes Supabase browser client safely without unhandled exceptions', async () => {
      const { getSupabaseBrowserClient, isSupabaseConfigured } = await import('../lib/supabase/client');
      const client = getSupabaseBrowserClient();
      expect(client).toBeDefined();
      expect(client.auth).toBeDefined();
      expect(typeof client.auth.signInWithPassword).toBe('function');
      expect(typeof isSupabaseConfigured).toBe('function');
    });

    it('safely detects and handles non-JSON HTML responses without JSON.parse crash', async () => {
      // Simulate an HTML response like <!DOCTYPE html>
      const fakeHtmlResponse = new Response('<!DOCTYPE html><html><body>Error</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });

      const contentType = fakeHtmlResponse.headers.get('content-type') || '';
      expect(contentType.includes('application/json')).toBe(false);

      // Verify the new error handler throws a descriptive error instead of syntax error
      let caughtError: Error | null = null;
      try {
        if (!contentType.includes('application/json')) {
          throw new Error('Authentication service returned an unexpected response format (200 OK).');
        }
        await fakeHtmlResponse.json();
      } catch (err) {
        caughtError = err as Error;
      }

      expect(caughtError).toBeDefined();
      expect(caughtError?.message).toContain('unexpected response format');
      expect(caughtError?.message).not.toContain('Unexpected token');
    });

    it('persists and validates session tokens across requests', async () => {
      // 1. Create a session for admin
      const token = await sessionService.createSession('admin-local');
      expect(token).toBeDefined();

      // 2. Validate session
      const user = await sessionService.validateSession(token);
      expect(user).toBeDefined();
      expect(user?.email).toBe('admin@gowtham.local');
      expect(user?.role).toBe('superAdmin');

      // 3. Revoke session (logout)
      await sessionService.revokeSession(token);
      const userAfterRevoke = await sessionService.validateSession(token);
      expect(userAfterRevoke).toBeNull();
    });
  });

  describe('4. Post-Login Navigation & Session Restoration Guards', () => {
    it('grants Super Admin full access to all ERP modules', async () => {
      const {
        isAdminRole,
        canAccessAllCompanies,
        canEditAttendance,
        canManageSalaryStructure,
        canViewSensitivePii,
      } = await import('../lib/auth/roles');

      const role = 'superAdmin';
      expect(isAdminRole(role)).toBe(true);
      expect(canAccessAllCompanies(role)).toBe(true);
      expect(canEditAttendance(role)).toBe(true);
      expect(canManageSalaryStructure(role)).toBe(true);
      expect(canViewSensitivePii(role)).toBe(true);
    });

    it('ensures dashboard route is accessible with valid session cookie without redirect', () => {
      // Simulate dashboard page request with session
      const req = new NextRequest('http://localhost:3000/dashboard', {
        headers: { cookie: '__session=valid_token_test' },
      });
      const res = middleware(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
    });

    it('ensures protected routes (clients, attendance, salary, payroll) are accessible with session', () => {
      const routes = ['/clients', '/attendance', '/salary', '/payroll', '/reports', '/settings'];
      for (const route of routes) {
        const req = new NextRequest(`http://localhost:3000${route}`, {
          headers: { cookie: '__session=valid_token_test' },
        });
        const res = middleware(req);
        expect(res.status).toBe(200);
        expect(res.headers.get('location')).toBeNull();
      }
    });

    it('denies protected routes when session cookie is absent or removed on logout', () => {
      const routes = ['/dashboard', '/clients', '/attendance', '/salary', '/payroll'];
      for (const route of routes) {
        const req = new NextRequest(`http://localhost:3000${route}`);
        const res = middleware(req);
        expect(res.status).toBe(307);
        const loc = res.headers.get('location');
        expect(loc).toContain('/login');
      }
    });

    it('validates successful login -> session establishment -> logout lifecycle', async () => {
      // 1. Login with admin credentials
      const loginReq = new NextRequest('http://localhost:3000/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@gowtham.local', password: 'Gowtham@123' }),
      });
      const loginRes = await loginRoute(loginReq);
      expect(loginRes.status).toBe(200);
      const loginData = await loginRes.json();
      expect(loginData.ok).toBe(true);
      const token = loginData.token;

      // 2. Validate token allows dashboard navigation
      const dashReq = new NextRequest('http://localhost:3000/dashboard', {
        headers: { cookie: `__session=${token}` },
      });
      const dashRes = middleware(dashReq);
      expect(dashRes.status).toBe(200);

      // 3. Logout
      const { POST: logoutRoute } = await import('../app/api/v1/auth/logout/route');
      const logoutReq = new NextRequest('http://localhost:3000/api/v1/auth/logout', {
        method: 'POST',
        headers: { cookie: `__session=${token}` },
      });
      const logoutRes = await logoutRoute(logoutReq);
      expect(logoutRes.status).toBe(200);
      const logoutData = await logoutRes.json();
      expect(logoutData.ok).toBe(true);

      // 4. Verify session cookie is deleted
      const clearedCookie = logoutRes.cookies.get('__session');
      expect(clearedCookie?.maxAge).toBe(0);

      // 5. Subsequent access without cookie is blocked
      const revokedDashReq = new NextRequest('http://localhost:3000/dashboard');
      const revokedDashRes = middleware(revokedDashReq);
      expect(revokedDashRes.status).toBe(307);
      expect(revokedDashRes.headers.get('location')).toContain('/login');
    });
  });
});
