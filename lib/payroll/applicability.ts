/**
 * Shared Employee PF & ESI Applicability resolution helpers.
 *
 * Precedence (for PF and ESI independently):
 *   1. Employee Override (`employee.pf_applicable` / `esi_applicable` in {0, 1})
 *   2. Company Default (`company.default_pf_applicable` / `default_esi_applicable` in {0, 1})
 *   3. Unconfigured (both NULL) -> never silently assumed Yes or No.
 */

export type ApplicabilityFlag = 0 | 1 | null;
export type ApplicabilityFormValue = 'inherit' | 'yes' | 'no';
export type ApplicabilityDefaultFormValue = 'unconfigured' | 'yes' | 'no';
export type ApplicabilitySource = 'employee_override' | 'company_default' | 'unconfigured';

export interface ResolvedStatutoryApplicability {
  pfApplicable: boolean | null; // true = Yes, false = No, null = Unconfigured
  esiApplicable: boolean | null;
  pfSource: ApplicabilitySource;
  esiSource: ApplicabilitySource;
  hasUnconfigured: boolean;
}

export function normalizeApplicabilityFlag(val: unknown): ApplicabilityFlag {
  if (val === 1 || val === '1' || val === true || val === 'yes' || val === 'YES' || val === 'Yes') {
    return 1;
  }
  if (val === 0 || val === '0' || val === false || val === 'no' || val === 'NO' || val === 'No') {
    return 0;
  }
  return null;
}

export function flagToFormValue(val: unknown): ApplicabilityFormValue {
  const n = normalizeApplicabilityFlag(val);
  if (n === 1) return 'yes';
  if (n === 0) return 'no';
  return 'inherit';
}

export function formValueToFlag(val: unknown): ApplicabilityFlag {
  return normalizeApplicabilityFlag(val);
}

export function resolveEmployeeStatutoryApplicability(params: {
  employeePfApplicable?: unknown;
  employeeEsiApplicable?: unknown;
  companyDefaultPfApplicable?: unknown;
  companyDefaultEsiApplicable?: unknown;
}): ResolvedStatutoryApplicability {
  const empPf = normalizeApplicabilityFlag(params.employeePfApplicable);
  const empEsi = normalizeApplicabilityFlag(params.employeeEsiApplicable);
  const compPf = normalizeApplicabilityFlag(params.companyDefaultPfApplicable);
  const compEsi = normalizeApplicabilityFlag(params.companyDefaultEsiApplicable);

  let pfApplicable: boolean | null = null;
  let pfSource: ApplicabilitySource = 'unconfigured';
  if (empPf !== null) {
    pfApplicable = empPf === 1;
    pfSource = 'employee_override';
  } else if (compPf !== null) {
    pfApplicable = compPf === 1;
    pfSource = 'company_default';
  }

  let esiApplicable: boolean | null = null;
  let esiSource: ApplicabilitySource = 'unconfigured';
  if (empEsi !== null) {
    esiApplicable = empEsi === 1;
    esiSource = 'employee_override';
  } else if (compEsi !== null) {
    esiApplicable = compEsi === 1;
    esiSource = 'company_default';
  }

  return {
    pfApplicable,
    esiApplicable,
    pfSource,
    esiSource,
    hasUnconfigured: pfApplicable === null || esiApplicable === null,
  };
}
