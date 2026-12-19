import type { Client, InStatement } from '@libsql/client';
import { queryOne, queryAll, batch } from '@/lib/db/sqlite';

export interface BulkMasterRecordInput {
  employeeId: string;
  employeeCode?: string;
  effectiveFrom: string;
  basic: number;
  da: number;
  hra?: number;
  otherAllowance?: number;
  elWages?: number;
  conveyance?: number;
  variableTransport?: number;
  washingAllowance?: number;
  configuredComponents?: string[];
  remarks?: string;
}

export interface BulkMasterImportParams {
  clientId?: string | null;
  records: BulkMasterRecordInput[];
  overwriteExisting?: boolean;
  userId: string;
  userEmail: string;
}

export class BulkMasterValidationError extends Error {
  constructor(message: string, public statusCode = 400) {
    super(message);
    this.name = 'BulkMasterValidationError';
  }
}

export interface PendingSalaryEmployeeItem {
  id: string;
  employee_code: string;
  old_code: string | null;
  name: string;
  designation: string;
  department: string;
  current_client_id: string;
  status: string;
}

export async function getPendingSalaryStructureSummary(
  db: Client,
  clientId: string
): Promise<{
  client: { id: string; name: string; code: string; status: string };
  totalEmployees: number;
  assignedCount: number;
  pendingCount: number;
  pendingEmployees: PendingSalaryEmployeeItem[];
  companyEmployees: PendingSalaryEmployeeItem[];
  assignedEmployeeIds: string[];
}> {
  if (!clientId || clientId === 'all' || !String(clientId).trim()) {
    throw new BulkMasterValidationError(
      'Please select a specific client company.',
      400
    );
  }

  const client = await queryOne<{ id: string; name: string; code: string; status: string }>(
    'SELECT id, name, code, status FROM client_companies WHERE id = ? LIMIT 1',
    [clientId],
    db
  );
  if (!client) {
    throw new BulkMasterValidationError('Selected client company not found.', 404);
  }

  const companyEmployees = await queryAll<PendingSalaryEmployeeItem>(
    `SELECT id, employee_code, old_code, name,
            COALESCE(designation, '') as designation,
            COALESCE(department, '') as department,
            current_client_id,
            COALESCE(status, 'active') as status
     FROM employees
     WHERE current_client_id = ?
       AND (status IS NULL OR LOWER(status) = 'active')
     ORDER BY employee_code ASC, name ASC`,
    [clientId],
    db
  );

  const activeStructures = await queryAll<{ employee_id: string }>(
    `SELECT DISTINCT employee_id
     FROM salary_structures
     WHERE client_id = ? AND is_active = 1`,
    [clientId],
    db
  );

  const assignedSet = new Set(activeStructures.map((s) => s.employee_id));
  const pendingEmployees = companyEmployees.filter((e) => !assignedSet.has(e.id));
  const assignedCount = companyEmployees.length - pendingEmployees.length;

  return {
    client,
    totalEmployees: companyEmployees.length,
    assignedCount,
    pendingCount: pendingEmployees.length,
    pendingEmployees,
    companyEmployees,
    assignedEmployeeIds: Array.from(assignedSet),
  };
}

export async function processBulkSalaryMasterImport(
  db: Client,
  params: BulkMasterImportParams
) {
  const { clientId: requestedClientId, records, overwriteExisting = false, userId, userEmail } = params;

  if (!Array.isArray(records) || records.length === 0) {
    throw new BulkMasterValidationError('No salary master records provided', 400);
  }

  // 1. Validate that companyId is explicitly provided, exists, and is active (never infer or silently fallback)
  if (!requestedClientId || requestedClientId === 'all' || !String(requestedClientId).trim()) {
    throw new BulkMasterValidationError(
      'Target client company not found or not specified. Please select a specific active client company.',
      400
    );
  }

  const targetClient = await queryOne<{ id: string; name: string; status: string }>(
    'SELECT id, name, status FROM client_companies WHERE id = ? LIMIT 1',
    [requestedClientId],
    db
  );

  if (!targetClient) {
    throw new BulkMasterValidationError(
      'Target client company not found or not specified. Please select a specific active client company.',
      400
    );
  }

  if (String(targetClient.status || '').toLowerCase() !== 'active') {
    throw new BulkMasterValidationError(
      `Target client company "${targetClient.name}" is inactive (${targetClient.status}). Cannot import salary masters.`,
      400
    );
  }

  // 2. Resolve approved_by user id
  let approvedByUserId = userId;
  const adminUser = await queryOne<{ id: string }>(
    'SELECT id FROM users WHERE id = ? OR email = ? LIMIT 1',
    [userId, userEmail],
    db
  );
  if (adminUser) {
    approvedByUserId = adminUser.id;
  } else {
    const defaultAdmin = await queryOne<{ id: string }>(
      'SELECT id FROM users LIMIT 1',
      [],
      db
    );
    approvedByUserId = defaultAdmin?.id || 'admin-local';
  }

  // 3. Fetch employees to validate strict membership within targetClient.id
  const allEmployees = await queryAll<{
    id: string;
    employee_code: string;
    old_code: string | null;
    name: string;
    current_client_id: string | null;
  }>('SELECT id, employee_code, old_code, name, current_client_id FROM employees', [], db);

  const empById = new Map<string, (typeof allEmployees)[0]>();
  const empByCodeInClient = new Map<string, (typeof allEmployees)[0]>();
  for (const e of allEmployees) {
    empById.set(e.id, e);
    if (e.current_client_id === targetClient.id) {
      if (e.employee_code) empByCodeInClient.set(e.employee_code.toUpperCase().trim(), e);
      if (e.old_code) empByCodeInClient.set(e.old_code.toUpperCase().trim(), e);
    }
  }

  // 4. Fetch existing active salary structures scoped strictly to targetClient.id
  const existingStructures = await queryAll<{
    id: string;
    employee_id: string;
    gross_salary_paise: number;
    version: number;
    is_active: number;
    effective_from: string;
  }>(
    'SELECT id, employee_id, gross_salary_paise, version, is_active, effective_from FROM salary_structures WHERE client_id = ? AND is_active = 1',
    [targetClient.id],
    db
  );

  const existingByEmpId = new Map<string, (typeof existingStructures)[0]>();
  for (const s of existingStructures) {
    existingByEmpId.set(s.employee_id, s);
  }

  // 5. Validate every single record before any database operation
  const toPaise = (val: unknown) => Math.max(0, Math.round((Number(val) || 0) * 100));

  const preparedRecords: Array<{
    emp: (typeof allEmployees)[0];
    effectiveFrom: string;
    basicPaise: number;
    daPaise: number;
    hraPaise: number;
    otherAllowancePaise: number;
    elWagesPaise: number;
    conveyancePaise: number;
    variableTransportPaise: number;
    washingAllowancePaise: number;
    configuredComponents?: string[];
    totalActualPaise: number;
    remarks: string;
    existing?: (typeof existingStructures)[0];
  }> = [];

  const seenEmployeeIds = new Set<string>();

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    let emp = rec.employeeId ? empById.get(rec.employeeId) : undefined;
    if (!emp && rec.employeeCode) {
      emp = empByCodeInClient.get(rec.employeeCode.toUpperCase().trim());
    }

    if (!emp) {
      throw new BulkMasterValidationError(
        `Record #${i + 1}: Unrecognized employee ID "${rec.employeeId}" / Code "${rec.employeeCode}". Name-only matching is forbidden.`,
        400
      );
    }

    if (emp.current_client_id !== targetClient.id) {
      throw new BulkMasterValidationError(
        `Record #${i + 1}: Employee ${emp.employee_code} belongs to client '${emp.current_client_id}', not ${targetClient.name} (${targetClient.id}). Cross-client updates rejected.`,
        400
      );
    }

    if (seenEmployeeIds.has(emp.id)) {
      throw new BulkMasterValidationError(
        `Duplicate employee ${emp.employee_code} (${emp.name}) present multiple times in import payload.`,
        400
      );
    }
    seenEmployeeIds.add(emp.id);

    const basicPaise = toPaise(rec.basic);
    const daPaise = toPaise(rec.da);
    const hraPaise = toPaise(rec.hra);
    const otherAllowancePaise = toPaise(rec.otherAllowance);
    const elWagesPaise = toPaise(rec.elWages);
    const conveyancePaise = toPaise(rec.conveyance);
    const variableTransportPaise = toPaise(rec.variableTransport);
    const washingAllowancePaise = toPaise(rec.washingAllowance);

    const totalActualPaise =
      basicPaise +
      daPaise +
      hraPaise +
      otherAllowancePaise +
      elWagesPaise +
      conveyancePaise +
      variableTransportPaise +
      washingAllowancePaise;
    const effectiveFrom = rec.effectiveFrom || '2026-09-01';

    preparedRecords.push({
      emp,
      effectiveFrom,
      basicPaise,
      daPaise,
      hraPaise,
      otherAllowancePaise,
      elWagesPaise,
      conveyancePaise,
      variableTransportPaise,
      washingAllowancePaise,
      configuredComponents: rec.configuredComponents,
      totalActualPaise,
      remarks: rec.remarks || `${targetClient.name} Bulk Salary Master Import`,
      existing: existingByEmpId.get(emp.id),
    });
  }

  // 6. Build atomic batch statements
  const ssCols = await queryAll<{ name: string }>({ sql: `PRAGMA table_info(salary_structures)`, args: [] }, db);
  const hasConvCol = ssCols.some((c) => c.name === 'conveyance_paise');
  const now = new Date().toISOString();
  const batchStatements: InStatement[] = [];
  let updatedCount = 0;
  let createdCount = 0;
  let skippedCount = 0;
  let totalMonthlyActualPaise = 0;

  for (let idx = 0; idx < preparedRecords.length; idx++) {
    const item = preparedRecords[idx];
    const prev = item.existing;
    let version = 1;
    const newStructureId = `sal_${item.emp.id}_${Date.now()}_${idx}`;

    totalMonthlyActualPaise += item.totalActualPaise;

    if (prev) {
      if (!overwriteExisting) {
        skippedCount++;
        continue;
      }

      updatedCount++;
      version = (prev.version || 1) + 1;

      batchStatements.push({
        sql: `UPDATE salary_structures 
              SET status = 'superseded', is_active = 0, effective_to = ?, updated_at = ?
              WHERE id = ?`,
        args: [item.effectiveFrom, now, prev.id],
      });

      const revId = `rev_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      batchStatements.push({
        sql: `INSERT INTO salary_revisions (
          id, structure_id, employee_id, client_id, revision_number, effective_date,
          previous_gross_paise, new_gross_paise, previous_components_json, new_components_json,
          reason, changed_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          revId,
          prev.id,
          item.emp.id,
          targetClient.id,
          version,
          item.effectiveFrom,
          prev.gross_salary_paise,
          item.totalActualPaise,
          JSON.stringify([]),
          JSON.stringify([
            { code: 'basic', amount: item.basicPaise / 100 },
            { code: 'da', amount: item.daPaise / 100 },
            { code: 'hra', amount: item.hraPaise / 100 },
            { code: 'other_allowance', amount: item.otherAllowancePaise / 100 },
            { code: 'el_wages', amount: item.elWagesPaise / 100 },
          ]),
          item.remarks || 'Bulk Excel Salary Master Update',
          approvedByUserId,
          now,
        ],
      });
    } else {
      createdCount++;
    }

    if (hasConvCol) {
      batchStatements.push({
        sql: `INSERT INTO salary_structures (
          id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
          basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, conveyance_paise, total_actual_earnings_paise,
          total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from, effective_from_date,
          effective_to, status, is_active, version, remarks, approved_by, created_at, updated_at
        ) VALUES (?, ?, ?, 'monthly_fixed', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, NULL, 'active', 1, ?, ?, ?, ?, ?)`,
        args: [
          newStructureId,
          item.emp.id,
          targetClient.id,
          item.totalActualPaise,
          item.totalActualPaise,
          item.basicPaise,
          item.daPaise,
          item.hraPaise,
          item.otherAllowancePaise,
          item.elWagesPaise,
          item.conveyancePaise,
          item.totalActualPaise,
          item.totalActualPaise,
          item.totalActualPaise,
          item.effectiveFrom,
          item.effectiveFrom,
          version,
          item.remarks,
          approvedByUserId,
          now,
          now,
        ],
      });
    } else {
      batchStatements.push({
        sql: `INSERT INTO salary_structures (
          id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
          basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise,
          total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from, effective_from_date,
          effective_to, status, is_active, version, remarks, approved_by, created_at, updated_at
        ) VALUES (?, ?, ?, 'monthly_fixed', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, NULL, 'active', 1, ?, ?, ?, ?, ?)`,
        args: [
          newStructureId,
          item.emp.id,
          targetClient.id,
          item.totalActualPaise,
          item.totalActualPaise,
          item.basicPaise,
          item.daPaise,
          item.hraPaise,
          item.otherAllowancePaise,
          item.elWagesPaise,
          item.totalActualPaise,
          item.totalActualPaise,
          item.totalActualPaise,
          item.effectiveFrom,
          item.effectiveFrom,
          version,
          item.remarks,
          approvedByUserId,
          now,
          now,
        ],
      });
    }

    const hasSet = item.configuredComponents && item.configuredComponents.length > 0
      ? new Set(item.configuredComponents)
      : null;
    const components = [
      ...(item.basicPaise > 0 || hasSet?.has('basic') ? [{ code: 'basic', name: 'Basic', amountPaise: item.basicPaise, sort: 1 }] : []),
      ...(item.daPaise > 0 || hasSet?.has('da') ? [{ code: 'da', name: 'DA (Dearness Allowance)', amountPaise: item.daPaise, sort: 2 }] : []),
      ...(item.hraPaise > 0 || hasSet?.has('hra') ? [{ code: 'hra', name: 'HRA (House Rent Allowance)', amountPaise: item.hraPaise, sort: 3 }] : []),
      ...(item.variableTransportPaise > 0 || hasSet?.has('variable_transport') ? [{ code: 'variable_transport', name: 'Variable Transport Allowance', amountPaise: item.variableTransportPaise, sort: 4 }] : []),
      ...(item.washingAllowancePaise > 0 || hasSet?.has('washing_allowance') ? [{ code: 'washing_allowance', name: 'Washing Allowance', amountPaise: item.washingAllowancePaise, sort: 5 }] : []),
      ...(item.otherAllowancePaise > 0 || hasSet?.has('other_allowance') ? [{ code: 'other_allowance', name: 'Other Allowance', amountPaise: item.otherAllowancePaise, sort: 6 }] : []),
      ...(item.elWagesPaise > 0 || hasSet?.has('el_wages') ? [{ code: 'el_wages', name: 'EL Wages', amountPaise: item.elWagesPaise, sort: 7 }] : []),
      ...(item.conveyancePaise > 0 || hasSet?.has('conveyance')
        ? [{ code: 'conveyance', name: 'Conveyance Allowance', amountPaise: item.conveyancePaise, sort: 8 }]
        : []),
    ];

    for (const cmp of components) {
      batchStatements.push({
        sql: `INSERT INTO salary_structure_components (
          id, structure_id, code, name, category, calc_type, amount_paise,
          percentage, base_component_code, formula_expression,
          is_attendance_dependent, is_statutory, sort_order
        ) VALUES (?, ?, ?, ?, 'earning', 'fixed', ?, 0, NULL, 'configured', 0, 0, ?)`,
        args: [
          `cmp_${newStructureId}_${cmp.code}`,
          newStructureId,
          cmp.code,
          cmp.name,
          cmp.amountPaise,
          cmp.sort,
        ],
      });
    }
  }

  if (batchStatements.length > 0) {
    await batch(batchStatements, db);
  }

  return {
    ok: true,
    message: `Successfully processed ${createdCount + updatedCount} Salary Masters for client ${targetClient.name} (${skippedCount} existing skipped)`,
    stats: {
      totalProcessed: preparedRecords.length,
      created: createdCount,
      updated: updatedCount,
      skipped: skippedCount,
      totalMonthlyActualEarnings: Math.round(totalMonthlyActualPaise) / 100,
      clientCompany: targetClient.name,
      clientId: targetClient.id,
    },
  };
}
