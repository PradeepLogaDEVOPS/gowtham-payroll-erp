/**
 * Lifecycle-aware payroll snapshot reconciliation helpers.
 *
 * Draft / pre-approval runs MUST reconcile saved manual deductions against
 * the draft snapshot so unresolved mismatches block approval/finalization.
 *
 * Approved / Finalized / Locked / Paid runs treat saved `payroll_employee_details`
 * snapshots as immutable historical records and must never be compared against
 * editable `payroll_manual_deductions` rows or trigger draft-only warnings.
 */

const IMMUTABLE_PAYROLL_STAGES = new Set([
  'approved',
  'finalized',
  'locked',
  'paid',
  'submitted for approval',
  'submitted',
  'readyforreview',
]);

const POST_APPROVAL_IMMUTABLE_STAGES = new Set([
  'approved',
  'finalized',
  'locked',
  'paid',
]);

export function isPostApprovalImmutableStage(status?: string | null): boolean {
  if (!status) return false;
  return POST_APPROVAL_IMMUTABLE_STAGES.has(String(status).trim().toLowerCase());
}

export function isDeductionEditingLockedStage(status?: string | null): boolean {
  if (!status) return false;
  return IMMUTABLE_PAYROLL_STAGES.has(String(status).trim().toLowerCase());
}

export interface SnapshotDeductionRow {
  employeeId: string;
  uniform?: number;
  advance?: number;
  room?: number;
  lwf?: number;
}

export interface ManualDeductionRow {
  employee_id: string;
  employee_code?: string | null;
  uniform_paise?: number | null;
  advance_paise?: number | null;
  room_paise?: number | null;
  lwf_paise?: number | null;
}

export function findDraftSnapshotDeductionMismatches(options: {
  runStatus?: string | null;
  snapshotRows: SnapshotDeductionRow[];
  manualDeductions: ManualDeductionRow[];
}): string[] {
  if (isPostApprovalImmutableStage(options.runStatus)) {
    return [];
  }

  const snapMap = new Map(options.snapshotRows.map((r) => [r.employeeId, r]));
  const mismatches: string[] = [];

  for (const d of options.manualDeductions) {
    const snap = snapMap.get(d.employee_id);
    if (!snap) continue;

    if (
      Math.round((snap.uniform || 0) * 100) !== Number(d.uniform_paise || 0) ||
      Math.round((snap.advance || 0) * 100) !== Number(d.advance_paise || 0) ||
      Math.round((snap.room || 0) * 100) !== Number(d.room_paise || 0) ||
      Math.round((snap.lwf || 0) * 100) !== Number(d.lwf_paise || 0)
    ) {
      mismatches.push(d.employee_code || d.employee_id);
    }
  }

  return mismatches;
}
