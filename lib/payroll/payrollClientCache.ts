'use client';

const CACHE_TTL_MS = 2 * 60 * 1000; // 2m cache for tab & module switches; invalidated on any mutation

const processCache = new Map<string, { data: any; timestamp: number }>();
const processInFlight = new Map<string, Promise<any>>();

const deductionsCache = new Map<string, { data: any; timestamp: number }>();
const deductionsInFlight = new Map<string, Promise<any>>();

export function invalidatePayrollProcessCache(clientId?: string, period?: string) {
  if (!clientId && !period) {
    processCache.clear();
    return;
  }
  for (const key of Array.from(processCache.keys())) {
    if ((!clientId || key.startsWith(`${clientId}|`)) && (!period || key.includes(`|${period}|`))) {
      processCache.delete(key);
    }
  }
}

export function invalidatePayrollDeductionsCache(clientId?: string, period?: string) {
  if (!clientId && !period) {
    deductionsCache.clear();
    return;
  }
  for (const key of Array.from(deductionsCache.keys())) {
    if ((!clientId || key.startsWith(`${clientId}|`)) && (!period || key.endsWith(`|${period}`))) {
      deductionsCache.delete(key);
    }
  }
}

export async function fetchPayrollProcessShared(
  clientId: string,
  period: string,
  options?: { includeRuns?: boolean; force?: boolean }
): Promise<any> {
  const includeRuns = options?.includeRuns ? '1' : '0';
  const key = `${clientId}|${period}|${includeRuns}`;

  if (!options?.force) {
    const cached = processCache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }
  }

  let promise = options?.force ? undefined : processInFlight.get(key);
  if (!promise) {
    promise = (async () => {
      const qs = new URLSearchParams({ clientId, period });
      if (options?.includeRuns) qs.set('includeRuns', 'true');
      const res = await fetch(`/api/v1/payroll/process?${qs.toString()}`);
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || `Failed to load payroll data (${res.status})`);
      }
      processCache.set(key, { data, timestamp: Date.now() });
      return data;
    })().finally(() => {
      if (processInFlight.get(key) === promise) {
        processInFlight.delete(key);
      }
    });
    processInFlight.set(key, promise);
  }
  return promise;
}

export async function fetchPayrollDeductionsShared(
  clientId: string,
  period: string,
  options?: { force?: boolean }
): Promise<any> {
  const key = `${clientId}|${period}`;

  if (!options?.force) {
    const cached = deductionsCache.get(key);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }
  }

  let promise = options?.force ? undefined : deductionsInFlight.get(key);
  if (!promise) {
    promise = (async () => {
      const qs = new URLSearchParams({ clientId, period });
      const res = await fetch(`/api/v1/payroll/deductions?${qs.toString()}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.ok === false) {
        throw new Error(data?.error || `Failed to load deductions (HTTP ${res.status})`);
      }
      deductionsCache.set(key, { data, timestamp: Date.now() });
      return data;
    })().finally(() => {
      if (deductionsInFlight.get(key) === promise) {
        deductionsInFlight.delete(key);
      }
    });
    deductionsInFlight.set(key, promise);
  }
  return promise;
}
