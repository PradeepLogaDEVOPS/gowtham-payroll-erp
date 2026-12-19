import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const TEST_DB_PATH = path.join(os.tmpdir(), `salary_dup_prev_${Date.now()}.sqlite`);
process.env.PAYROLL_DB_PATH = TEST_DB_PATH;

const mockUser = {
  id: 'user_super_1',
  email: 'admin@gowtham.local',
  role: 'superAdmin',
  assignedClientIds: [],
  isActive: true,
};

vi.mock('@/lib/auth/session', () => ({
  sessionService: {
    validateSession: vi.fn(async () => mockUser),
  },
}));
vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => false,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {},
}));

import { getDatabaseClient } from '@/lib/db/sqlite';
import { initDatabase } from '@/lib/db/schema';
import { POST as postSalary } from '@/app/api/v1/salary/route';
import { POST as postRevision } from '@/app/api/v1/salary/revisions/route';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';

function makeJsonReq(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: {
      cookie: '__session=test-token',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('Salary structure duplicate prevention & revision preservation', () => {
  beforeAll(async () => {
    const db = getDatabaseClient();
    await initDatabase(db);
    const now = new Date().toISOString();

    await db.execute({
      sql: `INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      args: ['user_super_1', 'admin@gowtham.local', 'hash', 'Admin', 'superAdmin', now, now],
    });

    await db.execute({
      sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      args: ['comp_1', 'CC-002', 'Ammega Pattravakkam', 'Contact', '9000000001', 'c1@test.local', now, now],
    });

    await db.execute({
      sql: `INSERT INTO employees (id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, '2026-01-01', 'Tech', 'Ops', '9000000001', 'active', ?, ?)`,
      args: ['emp_1', 'AMPON001', 'comp_1', 'B. DEENA', now, now],
    });
  });

  afterAll(() => {
    try {
      const db = getDatabaseClient();
      db?.close();
    } catch {
      // ignore
    }
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(TEST_DB_PATH + suffix)) {
          fs.unlinkSync(TEST_DB_PATH + suffix);
        }
      } catch {
        // ignore
      }
    }
  });

  it('creates initial salary structure, rejects duplicate/overlapping POST with 409, and allows legitimate revision', async () => {
    // 1. Initial creation succeeds
    const res1 = await postSalary(
      makeJsonReq('http://localhost:3002/api/v1/salary', {
        employeeId: 'emp_1',
        clientId: 'comp_1',
        basicPaise: 1200000,
        daPaise: 450000,
        hraPaise: 530000,
        totalActualEarningsPaise: 2180000,
        grossSalaryPaise: 2180000,
        effectiveFrom: '2026-10-01',
      })
    );
    expect(res1.status).toBe(201);
    const j1 = await res1.json();
    expect(j1.ok).toBe(true);
    const firstId = j1.structure.id as string;

    // 2. Exact same employee + company + effectiveFrom is rejected with 409
    const resDupExact = await postSalary(
      makeJsonReq('http://localhost:3002/api/v1/salary', {
        employeeId: 'emp_1',
        clientId: 'comp_1',
        basicPaise: 1200000,
        daPaise: 450000,
        hraPaise: 530000,
        totalActualEarningsPaise: 2180000,
        grossSalaryPaise: 2180000,
        effectiveFrom: '2026-10-01',
      })
    );
    expect(resDupExact.status).toBe(409);
    const jDupExact = await resDupExact.json();
    expect(jDupExact.ok).toBe(false);
    expect(jDupExact.error).toContain('Duplicate salary structure');

    // 3. Overlapping active period (different effectiveFrom without revision) is rejected with 409
    const resDupOverlap = await postSalary(
      makeJsonReq('http://localhost:3002/api/v1/salary', {
        employeeId: 'emp_1',
        clientId: 'comp_1',
        basicPaise: 1300000,
        daPaise: 450000,
        hraPaise: 530000,
        totalActualEarningsPaise: 2280000,
        grossSalaryPaise: 2280000,
        effectiveFrom: '2026-12-13',
      })
    );
    expect(resDupOverlap.status).toBe(409);
    const jDupOverlap = await resDupOverlap.json();
    expect(jDupOverlap.ok).toBe(false);
    expect(jDupOverlap.error).toContain('overlapping active salary master');

    // 4. Legitimate salary revision succeeds and supersedes the old structure
    const resRev = await postRevision(
      makeJsonReq('http://localhost:3002/api/v1/salary/revisions', {
        structureId: firstId,
        effectiveDate: '2026-11-01',
        reason: 'Annual increment',
        basicPaise: 1300000,
        daPaise: 450000,
        hraPaise: 530000,
      })
    );
    expect(resRev.status).toBe(201);
    const jRev = await resRev.json();
    expect(jRev.ok).toBe(true);
    expect(jRev.newStructure.id).not.toBe(firstId);

    const db = getDatabaseClient();
    const activeRows = await db.execute({
      sql: `SELECT id, status, is_active FROM salary_structures WHERE employee_id = 'emp_1'`,
      args: [],
    });
    expect(activeRows.rows.length).toBe(2);
    const activeOnly = activeRows.rows.filter((r) => Number(r.is_active) === 1);
    expect(activeOnly.length).toBe(1);
    expect(activeOnly[0].id).toBe(jRev.newStructure.id);

    // 5. Repository createStructure with earlier effectiveFrom never leaves two active structures
    const repo = new SalaryRepository();
    const overwritten = await repo.createStructure({
      employeeId: 'emp_1',
      clientId: 'comp_1',
      salaryType: 'monthly_fixed',
      baseRatePaise: 2180000,
      basicPaise: 1200000,
      daPaise: 450000,
      hraPaise: 530000,
      totalActualEarningsPaise: 2180000,
      grossSalaryPaise: 2180000,
      effectiveFrom: '2026-10-15',
      status: 'active',
    });
    const afterRepo = await db.execute({
      sql: `SELECT id, is_active FROM salary_structures WHERE employee_id = 'emp_1' AND is_active = 1`,
      args: [],
    });
    expect(afterRepo.rows.length).toBe(1);
    expect(afterRepo.rows[0].id).toBe(overwritten.id);
  });
});
