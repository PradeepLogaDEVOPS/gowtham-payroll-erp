/**
 * Utilities for masking sensitive employee PII and calculating tenure.
 */

export function maskAadhaar(aadhaar: string | null | undefined): string {
  if (!aadhaar) return '—';
  const clean = aadhaar.replace(/\s+/g, '');
  if (clean.length < 4) return '••••';
  const last4 = clean.slice(-4);
  return `•••• •••• ${last4}`;
}

export function maskBankAccount(accountNo: string | null | undefined): string {
  if (!accountNo) return '—';
  const clean = accountNo.trim();
  if (clean.length < 4) return '••••';
  const last4 = clean.slice(-4);
  return `••••••••${last4}`;
}

export function maskPan(pan: string | null | undefined): string {
  if (!pan) return '—';
  const clean = pan.trim().toUpperCase();
  if (clean.length < 4) return '••••';
  const last3 = clean.slice(-3);
  return `•••••••${last3}`;
}

export function maskUan(uan: string | null | undefined): string {
  if (!uan) return '—';
  const clean = uan.trim();
  if (clean.length < 4) return '••••';
  const last4 = clean.slice(-4);
  return `••••••••${last4}`;
}

export function maskPf(pf: string | null | undefined): string {
  if (!pf) return '—';
  const clean = pf.trim();
  if (clean.length < 4) return '••••';
  const last4 = clean.slice(-4);
  return `••••••••${last4}`;
}

export function maskEsi(esi: string | null | undefined): string {
  if (!esi) return '—';
  const clean = esi.trim();
  if (clean.length < 4) return '••••';
  const last4 = clean.slice(-4);
  return `••••••••${last4}`;
}

/**
 * Calculates human-readable tenure "X Year(s) Y Month(s)" from DOJ to end date or today.
 */
export function calculateTenure(
  doj: string | null | undefined,
  endDate?: string | null | undefined
): string {
  if (!doj) return '—';
  const start = new Date(doj);
  if (Number.isNaN(start.getTime())) return '—';

  const end = endDate && !Number.isNaN(new Date(endDate).getTime()) ? new Date(endDate) : new Date();
  if (end < start) return '0 Months';

  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();

  if (end.getDate() < start.getDate()) {
    months -= 1;
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const parts: string[] = [];
  if (years > 0) {
    parts.push(`${years} ${years === 1 ? 'Year' : 'Years'}`);
  }
  if (months > 0 || years === 0) {
    parts.push(`${months} ${months === 1 ? 'Month' : 'Months'}`);
  }

  return parts.join(' ') || '0 Months';
}
