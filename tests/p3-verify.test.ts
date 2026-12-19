import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  fetchPayrollProcessShared,
  fetchPayrollDeductionsShared,
  invalidatePayrollProcessCache,
  invalidatePayrollDeductionsCache,
} from '../lib/payroll/payrollClientCache';

describe('P3 Verification — Payroll API Deduplication & Cache Invalidation', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    invalidatePayrollProcessCache();
    invalidatePayrollDeductionsCache();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('deduplicates concurrent /api/v1/payroll/process calls and isolates by company + period', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, url, existingRun: { id: url } }),
    })) as any;
    globalThis.fetch = fetchMock;

    // 3 concurrent calls for same company & period -> 1 fetch
    const [a, b, c] = await Promise.all([
      fetchPayrollProcessShared('comp_1', '2026-09', { includeRuns: true }),
      fetchPayrollProcessShared('comp_1', '2026-09', { includeRuns: true }),
      fetchPayrollProcessShared('comp_1', '2026-09', { includeRuns: true }),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    expect(b).toEqual(c);

    // Tab switch (cached) -> 0 additional fetches
    await fetchPayrollProcessShared('comp_1', '2026-09', { includeRuns: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Switching period or company -> new fetch (never stale data)
    await fetchPayrollProcessShared('comp_1', '2026-10', { includeRuns: true });
    await fetchPayrollProcessShared('comp_2', '2026-09', { includeRuns: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Invalidation forces fresh fetch
    invalidatePayrollProcessCache('comp_1', '2026-09');
    await fetchPayrollProcessShared('comp_1', '2026-09', { includeRuns: true });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('deduplicates /api/v1/payroll/deductions and invalidates on save', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, deductions: [{ id: url }] }),
    })) as any;
    globalThis.fetch = fetchMock;

    await Promise.all([
      fetchPayrollDeductionsShared('comp_1', '2026-09'),
      fetchPayrollDeductionsShared('comp_1', '2026-09'),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    invalidatePayrollDeductionsCache('comp_1', '2026-09');
    await fetchPayrollDeductionsShared('comp_1', '2026-09');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
