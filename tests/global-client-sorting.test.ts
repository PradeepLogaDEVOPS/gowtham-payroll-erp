import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const TEST_DB_PATH = path.join(os.tmpdir(), `global_client_sorting_${Date.now()}.sqlite`);
process.env.PAYROLL_DB_PATH = TEST_DB_PATH;

let activeUser = {
  id: 'u_super_sort',
  email: 'super@gowtham.local',
  role: 'superAdmin',
  assignedClientIds: [] as string[],
  isActive: true,
};

vi.mock('@/lib/auth/session', () => ({
  sessionService: {
    validateSession: vi.fn(async () => activeUser),
  },
}));
vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => false,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {},
}));

import { getDatabaseClient } from '@/lib/db/sqlite';
import { runMigrations } from '@/lib/db/migrationRunner';
import { GET as getClients } from '@/app/api/v1/clients/route';
import { GET as getDashboardStats } from '@/app/api/v1/dashboard/stats/route';
import { GET as getPayrollConfig } from '@/app/api/v1/payroll/config/route';
import { sortClientsByCode } from '@/lib/utils/clientSorting';

describe('Global Numeric Client Code Sorting Across ERP', () => {
  beforeAll(async () => {
    const db = getDatabaseClient();
    await runMigrations(db);
    const now = new Date().toISOString();

    // Insert 25 companies in deliberately scrambled name/code order, including non-sequential gaps test
    const codes = Array.from({ length: 25 }, (_, idx) => `CC-${String(25 - idx).padStart(3, '0')}`);
    for (const code of codes) {
      const num = Number(code.split('-')[1]);
      // Deliberately reverse alphabetical names to prove numeric code sort wins over alphabetical name sort
      const name = `${String.fromCharCode(90 - (num % 26))} Company ${num}`;
      await db.execute({
        sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
              VALUES (?, ?, ?, 'Mgr', '9000000000', 'c@test.local', 'active', ?, ?)`,
        args: [`comp_${num}`, code, name, now, now],
      });
    }
  });

  afterAll(() => {
    try {
      getDatabaseClient()?.close();
    } catch {}
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(TEST_DB_PATH + suffix)) fs.unlinkSync(TEST_DB_PATH + suffix);
      } catch {}
    }
  });

  it('sorts all 25 companies in ascending numeric Client Code order in /api/v1/clients, /api/v1/dashboard/stats, and /api/v1/payroll/config', async () => {
    const expectedCodes = Array.from({ length: 25 }, (_, idx) => `CC-${String(idx + 1).padStart(3, '0')}`);

    const clientsRes = await getClients(
      new NextRequest('http://localhost/api/v1/clients?status=active', {
        headers: { cookie: '__session=test-token' },
      })
    );
    const clientsJson = await clientsRes.json();
    expect(clientsRes.status).toBe(200);
    expect(clientsJson.clients).toHaveLength(25);
    expect(clientsJson.clients.map((c: any) => c.code)).toEqual(expectedCodes);

    const dashRes = await getDashboardStats(
      new NextRequest('http://localhost/api/v1/dashboard/stats?period=2026-10', {
        headers: { cookie: '__session=test-token' },
      })
    );
    const dashJson = await dashRes.json();
    expect(dashRes.status).toBe(200);
    expect(dashJson.stats.allClients).toHaveLength(25);
    expect(dashJson.stats.allClients.map((c: any) => c.code)).toEqual(expectedCodes);
    expect(dashJson.stats.clients.map((c: any) => c.code)).toEqual(expectedCodes);

    const cfgRes = await getPayrollConfig(
      new NextRequest('http://localhost/api/v1/payroll/config?summary=true&period=2026-10', {
        headers: { cookie: '__session=test-token' },
      })
    );
    const cfgJson = await cfgRes.json();
    expect(cfgRes.status).toBe(200);
    expect(cfgJson.items).toHaveLength(25);
    expect(cfgJson.items.map((i: any) => i.clientCode)).toEqual(expectedCodes);
  });

  it('handles non-sequential codes, new codes, and company-level authorization scoping', async () => {
    const mixed = sortClientsByCode([
      { code: 'CC-011', name: 'A' },
      { code: 'CC-002', name: 'Z' },
      { code: 'CC-100', name: 'B' },
      { code: 'CC-025', name: 'C' },
      { code: 'CC-009', name: 'D' },
      { code: 'CC-010', name: 'E' },
    ]);
    expect(mixed.map((x) => x.code)).toEqual(['CC-002', 'CC-009', 'CC-010', 'CC-011', 'CC-025', 'CC-100']);

    activeUser = {
      id: 'u_hr_scoped',
      email: 'hr@gowtham.local',
      role: 'hrAdmin',
      assignedClientIds: ['comp_11', 'comp_2', 'comp_9'],
      isActive: true,
    };

    const scopedRes = await getClients(
      new NextRequest('http://localhost/api/v1/clients?status=active', {
        headers: { cookie: '__session=test-token' },
      })
    );
    const scopedJson = await scopedRes.json();
    expect(scopedJson.clients.map((c: any) => c.code)).toEqual(['CC-002', 'CC-009', 'CC-011']);
  });
});
