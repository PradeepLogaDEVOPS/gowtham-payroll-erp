import type { Client } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';

export interface DeploymentRow {
  id: string;
  employee_id: string;
  employee_name?: string;
  employee_code?: string;
  client_id: string;
  client_name?: string;
  location: string;
  designation: string;
  department: string;
  start_date: string;
  end_date: string | null;
  status: 'active' | 'ended' | 'transferred';
  transfer_reason: string | null;
  created_at: string;
  updated_at: string;
}

export class DeploymentRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  async getHistoryForEmployee(employeeId: string): Promise<DeploymentRow[]> {
    return queryAll<DeploymentRow>(
      {
        sql: `SELECT d.*, c.name as client_name 
              FROM employee_deployments d
              LEFT JOIN client_companies c ON d.client_id = c.id
              WHERE d.employee_id = ?
              ORDER BY d.start_date DESC`,
        args: [employeeId],
      },
      this.c
    );
  }

  async transferEmployee(data: {
    employeeId: string;
    newClientId: string;
    newLocation: string;
    newDesignation?: string;
    newDepartment?: string;
    effectiveDate: string;
    reason: string;
  }): Promise<DeploymentRow> {
    const now = new Date().toISOString();

    // 1. End-date existing active deployment
    await execute(
      {
        sql: `UPDATE employee_deployments 
              SET status = 'transferred', end_date = ?, updated_at = ?
              WHERE employee_id = ? AND status = 'active'`,
        args: [data.effectiveDate, now, data.employeeId],
      },
      this.c
    );

    // 2. Fetch employee to copy designation/department if not specified
    const emp = await queryOne<{ designation: string; department: string }>(
      { sql: 'SELECT designation, department FROM employees WHERE id = ?', args: [data.employeeId] },
      this.c
    );

    const designation = data.newDesignation || emp?.designation || 'Staff';
    const department = data.newDepartment || emp?.department || 'Operations';

    // 3. Create new deployment row
    const newId = `dep_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    await execute(
      {
        sql: `INSERT INTO employee_deployments 
              (id, employee_id, client_id, location, designation, department, start_date, status, transfer_reason, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        args: [
          newId,
          data.employeeId,
          data.newClientId,
          data.newLocation,
          designation,
          department,
          data.effectiveDate,
          data.reason,
          now,
          now,
        ],
      },
      this.c
    );

    // 4. Update employee master current_client_id and work_location
    await execute(
      {
        sql: `UPDATE employees 
              SET current_client_id = ?, work_location = ?, designation = ?, department = ?, updated_at = ?
              WHERE id = ?`,
        args: [data.newClientId, data.newLocation, designation, department, now, data.employeeId],
      },
      this.c
    );

    const created = await queryOne<DeploymentRow>(
      {
        sql: `SELECT d.*, c.name as client_name 
              FROM employee_deployments d
              LEFT JOIN client_companies c ON d.client_id = c.id
              WHERE d.id = ?`,
        args: [newId],
      },
      this.c
    );

    if (!created) throw new Error('Failed to record transfer deployment');
    return created;
  }
}
