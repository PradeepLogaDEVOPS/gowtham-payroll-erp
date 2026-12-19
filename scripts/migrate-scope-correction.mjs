import { createClient } from '@libsql/client';
import path from 'path';

const dbPath = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
const client = createClient({
  url: `file:${dbPath.replace(/\\/g, '/')}`,
});

async function main() {
  console.log("Migrating Scope Correction tables...");

  // 1. Create monthly_earnings_records table
  await client.execute(`
    CREATE TABLE IF NOT EXISTS monthly_earnings_records (
      id TEXT PRIMARY KEY,
      month TEXT NOT NULL,
      employee_id TEXT NOT NULL REFERENCES employees(id),
      client_id TEXT NOT NULL REFERENCES client_companies(id),
      actual_basic_paise INTEGER NOT NULL DEFAULT 0,
      actual_da_paise INTEGER NOT NULL DEFAULT 0,
      actual_hra_paise INTEGER NOT NULL DEFAULT 0,
      actual_other_allowance_paise INTEGER NOT NULL DEFAULT 0,
      actual_el_wages_paise INTEGER NOT NULL DEFAULT 0,
      total_actual_earnings_paise INTEGER NOT NULL DEFAULT 0,
      applicable_working_days REAL NOT NULL DEFAULT 30,
      eligible_paid_days REAL NOT NULL DEFAULT 0,
      earned_basic_paise INTEGER NOT NULL DEFAULT 0,
      earned_da_paise INTEGER NOT NULL DEFAULT 0,
      earned_hra_paise INTEGER NOT NULL DEFAULT 0,
      earned_other_allowance_paise INTEGER NOT NULL DEFAULT 0,
      earned_el_wages_paise INTEGER NOT NULL DEFAULT 0,
      attendance_bonus_paise INTEGER NOT NULL DEFAULT 0,
      incentive_paise INTEGER NOT NULL DEFAULT 0,
      bonus_paise INTEGER NOT NULL DEFAULT 0,
      total_earnings_paise INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(month, employee_id)
    );
  `);
  console.log("✓ Created monthly_earnings_records table");

  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_earnings_month_client ON monthly_earnings_records(month, client_id);
  `);

  // 2. Insert additional earnings components
  const now = new Date().toISOString();
  const additional = [
    { id: 'cmp_def_attendance_bonus', code: 'attendance_bonus', name: 'Attendance Bonus', category: 'earning', input_method: 'attendance', is_overridable: 1, description: 'Incentive for 100% full monthly attendance with zero unexcused absences', sort_order: 6 },
    { id: 'cmp_def_incentive', code: 'incentive', name: 'Incentive Earnings', category: 'earning', input_method: 'monthly_manual', is_overridable: 1, description: 'Monthly variable performance or operational incentive', sort_order: 7 },
    { id: 'cmp_def_statutory_bonus', code: 'statutory_bonus', name: 'Bonus (8.33%)', category: 'earning', input_method: 'formula', is_overridable: 1, description: 'Statutory 8.33% bonus allocation or monthly approved payment', sort_order: 8 },
  ];

  for (const c of additional) {
    await client.execute({
      sql: `INSERT OR REPLACE INTO salary_component_definitions (
        id, code, name, category, input_method, is_overridable, description, sort_order, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      args: [c.id, c.code, c.name, c.category, c.input_method, c.is_overridable, c.description, c.sort_order, now, now]
    });
    console.log(`✓ Seeded ${c.name} (${c.code})`);
  }

  console.log("Migration finished successfully.");
}

main().catch(console.error);
