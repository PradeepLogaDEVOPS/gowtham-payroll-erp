import { getSupabaseBrowserClient } from './client';

/**
 * Generates the next sequential employee code, e.g. "EMP-00001".
 * Uses PostgreSQL sequence via RPC or falls back to querying the maximum employee code.
 */
export async function getNextEmployeeCode(): Promise<string> {
  const supabase = getSupabaseBrowserClient();

  try {
    // 1. Try PostgreSQL sequence RPC if present
    const { data, error } = await supabase.rpc('get_next_employee_code');
    if (!error && data) {
      return String(data);
    }
  } catch {
    // Fall back to max code query below
  }

  try {
    // 2. Query maximum employee code directly from employees table
    const { data: employees, error } = await supabase
      .from('employees')
      .select('employee_code')
      .order('employee_code', { ascending: false })
      .limit(1);

    if (!error && employees && employees.length > 0) {
      const lastCode = employees[0].employee_code || '';
      const match = lastCode.match(/\d+/);
      const nextNum = match ? parseInt(match[0], 10) + 1 : 1;
      return `EMP-${String(nextNum).padStart(5, '0')}`;
    }
  } catch {
    // Fall back to local REST API
  }

  try {
    // 3. Fall back to local API
    const res = await fetch('/api/v1/employees?limit=1');
    if (res.ok) {
      const json = await res.json();
      const total = (json.total || 0) + 1;
      return `EMP-${String(total).padStart(5, '0')}`;
    }
  } catch {
    // Fall back to timestamp suffix
  }

  const rand = Math.floor(10000 + Math.random() * 90000);
  return `EMP-${rand}`;
}
