import { describe, expect, it } from 'vitest';
import { paiseToRupees, rupeesToPaise, formatDate, formatDateTime, formatPayrollPeriod } from '../lib/utils';

describe('paise conversion', () => {
  it('converts rupees to paise without float remainder', () => {
    expect(rupeesToPaise(12.34)).toBe(1234);
    expect(rupeesToPaise('100.10')).toBe(10010);
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
  });

  it('converts paise to rupees', () => {
    expect(paiseToRupees(1234)).toBe(12.34);
  });
});

describe('safe date formatting', () => {
  it('handles null and undefined without throwing', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate(undefined)).toBe('—');
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime(undefined)).toBe('—');
  });

  it('handles invalid time values gracefully without throwing RangeError', () => {
    expect(formatDate('invalid date')).toBe('—');
    expect(formatDateTime('invalid date')).toBe('—');
    expect(formatDate(NaN as any)).toBe('—');
    expect(formatDate({} as any)).toBe('—');
    expect(formatPayrollPeriod('invalid-format' as any)).toBe('invalid-format');
    expect(formatPayrollPeriod(null as any)).toBe('—');
  });

  it('formats plain serialized JSON timestamps from localStore or firestore', () => {
    const serializedTimestamp = { seconds: 1730678400, nanoseconds: 0 };
    const formatted = formatDateTime(serializedTimestamp);
    expect(formatted).not.toBe('—');
    expect(formatted).toContain('2024');
  });

  it('formats Date and ISO string correctly', () => {
    const formattedDate = formatDate(new Date('2026-11-04T00:00:00Z'));
    expect(formattedDate).toBe('04 Nov 2026');

    const formattedIso = formatDate('2026-11-04T00:00:00Z');
    expect(formattedIso).toBe('04 Nov 2026');
  });
});
