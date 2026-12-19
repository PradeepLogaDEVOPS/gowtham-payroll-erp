import { describe, expect, it } from 'vitest';
import { mergeUniqueEmployeesById } from '@/lib/hooks/useEmployees';
import type { Employee } from '@/lib/types/domain';

function makeEmployee(id: string, employeeCode: string, name: string): Employee {
  return {
    id,
    slNo: 1,
    employeeCode,
    employeeId: employeeCode,
    name,
    currentClientId: 'comp_1795676712883_t7la6',
    currentClientName: 'Paharpur',
    status: 'active',
    dateOfJoining: '2025-01-01',
    createdAt: '2025-01-01T00:00:00.000Z',
    createdBy: 'system',
    updatedAt: '2025-01-01T00:00:00.000Z',
    updatedBy: 'system',
  } as Employee;
}

describe('mergeUniqueEmployeesById', () => {
  it('appends new employees and deduplicates overlapping database IDs', () => {
    const existing = [
      makeEmployee('emp_1', 'PPE001', 'Alice'),
      makeEmployee('emp_2', 'PPE002', 'Bob'),
    ];
    const incoming = [
      makeEmployee('emp_2', 'PPE002', 'Bob'),
      makeEmployee('emp_3', 'PPE003', 'Charlie'),
    ];

    const merged = mergeUniqueEmployeesById(existing, incoming);
    expect(merged.map((e) => e.id)).toEqual(['emp_1', 'emp_2', 'emp_3']);
    expect(merged.map((e) => e.employeeCode)).toEqual(['PPE001', 'PPE002', 'PPE003']);
  });

  it('preserves distinct database IDs even if employee names match', () => {
    const existing = [makeEmployee('emp_1', 'PPE001', 'Rajesh Kumar')];
    const incoming = [makeEmployee('emp_2', 'PPE051', 'Rajesh Kumar')];

    const merged = mergeUniqueEmployeesById(existing, incoming);
    expect(merged.map((e) => e.id)).toEqual(['emp_1', 'emp_2']);
  });
});
