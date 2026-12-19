import { createClient } from '@libsql/client';
import path from 'path';

const dbPath = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
const client = createClient({
  url: `file:${dbPath.replace(/\\/g, '/')}`,
});

async function migrate() {
  console.log("Starting Phase 4 schema migration...");

  // 1. Alter salary_structures
  const cols = [
    'ALTER TABLE salary_structures ADD COLUMN effective_from_date TEXT',
    'ALTER TABLE salary_structures ADD COLUMN is_active INTEGER DEFAULT 1',
    'ALTER TABLE salary_structures ADD COLUMN basic_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN da_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN hra_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN other_allowance_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN el_wages_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN total_actual_earnings_paise INTEGER DEFAULT 0',
    'ALTER TABLE salary_structures ADD COLUMN remarks TEXT',
  ];

  for (const c of cols) {
    try {
      await client.execute(c);
      console.log(`Executed: ${c}`);
    } catch (e) {
      // Column might already exist
    }
  }

  // 2. Create salary_revisions
  await client.execute(`
    CREATE TABLE IF NOT EXISTS salary_revisions (
      id TEXT PRIMARY KEY,
      structure_id TEXT NOT NULL REFERENCES salary_structures(id) ON DELETE CASCADE,
      employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
      client_id TEXT REFERENCES client_companies(id),
      revision_number INTEGER NOT NULL DEFAULT 1,
      effective_date TEXT NOT NULL,
      previous_gross_paise INTEGER NOT NULL DEFAULT 0,
      new_gross_paise INTEGER NOT NULL DEFAULT 0,
      previous_components_json TEXT,
      new_components_json TEXT,
      reason TEXT NOT NULL,
      changed_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  console.log("salary_revisions table ready");

  // 3. Create monthly_salary_inputs
  await client.execute(`
    CREATE TABLE IF NOT EXISTS monthly_salary_inputs (
      id TEXT PRIMARY KEY,
      month TEXT NOT NULL,
      employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
      client_id TEXT REFERENCES client_companies(id) ON DELETE RESTRICT,
      component_code TEXT NOT NULL,
      master_amount_paise INTEGER NOT NULL DEFAULT 0,
      override_amount_paise INTEGER NOT NULL DEFAULT 0,
      remarks TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(month, employee_id, component_code)
    );
  `);
  console.log("monthly_salary_inputs table ready");

  // 4. Create salary_component_definitions
  await client.execute(`
    CREATE TABLE IF NOT EXISTS salary_component_definitions (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('earning', 'deduction', 'employer_contribution')),
      input_method TEXT NOT NULL CHECK(input_method IN ('fixed_master', 'monthly_manual', 'formula', 'attendance', 'recurring', 'monthly_override')),
      is_overridable INTEGER NOT NULL DEFAULT 0,
      description TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  console.log("salary_component_definitions table ready");

  // 5. Seed component definitions
  const now = new Date().toISOString();
  const defaultComponents = [
    { id: 'cmp_def_basic', code: 'basic', name: 'Basic', category: 'earning', input_method: 'fixed_master', is_overridable: 0, description: 'Core basic pay fixed in salary master', sort_order: 1 },
    { id: 'cmp_def_da', code: 'da', name: 'DA (Dearness Allowance)', category: 'earning', input_method: 'recurring', is_overridable: 0, description: 'Cost of living allowance fixed in salary master', sort_order: 2 },
    { id: 'cmp_def_hra', code: 'hra', name: 'HRA (House Rent Allowance)', category: 'earning', input_method: 'recurring', is_overridable: 0, description: 'House rent allowance fixed in salary master', sort_order: 3 },
    { id: 'cmp_def_other_allowance', code: 'other_allowance', name: 'Other Allowance', category: 'earning', input_method: 'monthly_override', is_overridable: 1, description: 'Flexible allowance with monthly override capability', sort_order: 4 },
    { id: 'cmp_def_el_wages', code: 'el_wages', name: 'EL Wages', category: 'earning', input_method: 'monthly_override', is_overridable: 1, description: 'Earned leave wages with monthly variable override', sort_order: 5 },
  ];

  for (const comp of defaultComponents) {
    await client.execute({
      sql: `INSERT OR REPLACE INTO salary_component_definitions (
        id, code, name, category, input_method, is_overridable, description, sort_order, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      args: [comp.id, comp.code, comp.name, comp.category, comp.input_method, comp.is_overridable, comp.description, comp.sort_order, now, now]
    });
  }
  console.log("Seeded 5 default actual earnings components.");

  // Check columns on salary_structures
  const info = await client.execute("PRAGMA table_info(salary_structures)");
  console.log("salary_structures columns:", info.rows.map(r => r.name));
}

migrate().catch(console.error);
