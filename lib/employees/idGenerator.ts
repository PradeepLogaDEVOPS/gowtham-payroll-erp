/**
 * Centralized Client-Based ERP Employee ID Generator Helper
 * Format: {PREFIX}{001} (e.g. PPE001, GEE001, AME001; supports 1000+ naturally)
 */

export function deriveClientPrefix(
  clientName?: string | null,
  configuredPrefix?: string | null,
  clientCode?: string | null
): string {
  if (configuredPrefix && configuredPrefix.trim()) {
    const clean = configuredPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length >= 2) return clean.slice(0, 10);
  }

  if (clientName && clientName.trim()) {
    const lower = clientName.trim().toLowerCase();
    if (lower.includes('paharpur')) return 'PPE';
    if (lower.includes('gowtham')) return 'GEE';
    if (lower.includes('ammega')) return 'AME';

    const letters = clientName.trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (letters.length >= 2) return `${letters.slice(0, 2)}E`;
    const alnum = clientName.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (alnum.length >= 2) return `${alnum.slice(0, 2)}E`;
  }

  if (clientCode && clientCode.trim()) {
    const cleanCode = clientCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanCode.length >= 2) return cleanCode.slice(0, 6);
  }

  return 'EMP';
}

export function formatErpEmployeeId(prefix: string, sequenceNumber: number): string {
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'EMP';
  return `${cleanPrefix}${String(sequenceNumber).padStart(3, '0')}`;
}

export function extractSequenceForPrefix(employeeCode: string, prefix: string): number {
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const escaped = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const upper = employeeCode.trim().toUpperCase();

  // Primary format: {PREFIX}001..{PREFIX}999, {PREFIX}1000+
  let match = upper.match(new RegExp(`^${escaped}(\\d+)$`));
  if (match) {
    const num = parseInt(match[1], 10);
    return isNaN(num) ? 0 : num;
  }

  // Legacy format fallback: {PREFIX}-EMP0001
  match = upper.match(new RegExp(`^${escaped}-EMP(\\d+)$`));
  if (match) {
    const num = parseInt(match[1], 10);
    return isNaN(num) ? 0 : num;
  }

  return 0;
}
