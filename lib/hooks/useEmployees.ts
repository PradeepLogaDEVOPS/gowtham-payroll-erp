'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import type { Employee, RecordStatus } from '@/lib/types/domain';
import { invalidateDashboardStatsCache } from '@/lib/dashboard/cache';
import { invalidateClientsCache } from '@/lib/hooks/useClients';
import { useAuth } from '@/lib/hooks/useAuth';

const PAGE_SIZE = 25;
const EMP_CACHE_TTL_MS = 5 * 60 * 1000; // 5m cache (invalidated immediately on mutations)

const employeesCache = new Map<string, { data: Employee[]; total: number; timestamp: number }>();
const inFlightRequests = new Map<string, Promise<{ data: Employee[]; total: number }>>();

export function invalidateEmployeesCache() {
  employeesCache.clear();
  inFlightRequests.clear();
  invalidateClientsCache();
  invalidateDashboardStatsCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('erp:dashboard-invalidate'));
    window.dispatchEvent(new CustomEvent('erp:employees-invalidate'));
  }
}

interface UseEmployeesOptions {
  clientId?: string | 'all';
  status?: RecordStatus | 'all';
  pageSize?: number;
  search?: string;
  fields?: 'summary' | 'full';
  sortBy?: 'code' | 'recent';
  enabled?: boolean;
}

interface UseEmployeesReturn {
  employees: Employee[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  totalCount?: number;
  loadMore: () => void;
  refresh: () => void;
}

function mapRowToEmployee(r: any): Employee {
  return {
    id: r.id,
    employeeCode: r.employee_code || r.employeeCode,
    employeeId: r.employee_code || r.employeeId,
    oldCode: r.old_code || r.oldCode || undefined,
    name: r.name,
    gender: (r.gender as any) || '',
    dateOfBirth: r.date_of_birth || r.dateOfBirth || null,
    dateOfJoining: r.date_of_joining || r.dateOfJoining,
    fatherName: r.father_name || r.fatherName || '',
    husbandName: r.husband_name || r.husbandName || '',
    designation: r.designation,
    department: r.department,
    currentClientId: r.current_client_id || r.currentClientId || '',
    currentClientName: r.current_client_name || r.currentClientName || '',
    workLocation: r.work_location || r.workLocation || '',
    status: r.status,
    actualGrossSalary: r.actual_gross_salary_paise ? r.actual_gross_salary_paise / 100 : (r.actualGrossSalary || null),
    noticeGivenDate: r.notice_given_date || r.noticeGivenDate || null,
    spotResignationDate: r.spot_resignation_date || r.spotResignationDate || null,
    relievingDate: r.relieving_date || r.relievingDate || null,
    reasonForLeaving: r.reason_for_leaving || r.reasonForLeaving || null,
    qualification: r.qualification || null,
    mobile: r.mobile,
    email: r.email || null,
    pan: r.pan || '',
    panNo: r.pan || r.panNo || undefined,
    aadharCard: r.aadhar_card || r.aadharCard || null,
    bloodGroup: r.blood_group || r.bloodGroup || null,
    bankAccountNo: r.bank_account_no || r.bankAccountNo || null,
    ifscCode: r.ifsc_code || r.ifscCode || null,
    bankName: r.bank_name || r.bankName || null,
    esiNumber: r.esi_number || r.esiNumber || '',
    esiNo: r.esi_number || r.esiNo || undefined,
    uan: r.uan || '',
    uanNo: r.uan || r.uanNo || undefined,
    pfNo: r.pf_number || r.pfNo || null,
    pfApplicable:
      r.pf_applicable !== undefined
        ? r.pf_applicable
        : r.pfApplicable !== undefined
        ? r.pfApplicable
        : null,
    esiApplicable:
      r.esi_applicable !== undefined
        ? r.esi_applicable
        : r.esiApplicable !== undefined
        ? r.esiApplicable
        : null,
    presentAddress: r.present_address || r.presentAddress || null,
    permanentAddress: r.permanent_address || r.permanentAddress || null,
    address: r.present_address || r.permanent_address || r.address || '',
    reportingHead: r.reporting_head || r.reportingHead || null,
    remarks: r.remarks || null,
    bank: (r.bank_account_no || r.bankAccountNo)
      ? {
          accountHolderName: r.name,
          accountNumberLast4: (r.bank_account_no || r.bankAccountNo || '').slice(-4),
          ifsc: r.ifsc_code || r.ifscCode || '',
          bankName: r.bank_name || r.bankName || '',
        }
      : null,
    currentSalaryStructureId: null,
    createdAt: r.created_at || r.createdAt,
    createdBy: 'system',
    updatedAt: r.updated_at || r.updatedAt,
    updatedBy: 'system',
  };
}

/**
 * Append incoming employee rows while deduplicating by stable database `id`.
 */
export function mergeUniqueEmployeesById(
  existing: Employee[],
  incoming: Employee[]
): Employee[] {
  if (incoming.length === 0) return existing;
  const seenIds = new Set(existing.map((e) => e.id));
  const uniqueIncoming = incoming.filter((e) => {
    if (seenIds.has(e.id)) return false;
    seenIds.add(e.id);
    return true;
  });
  if (uniqueIncoming.length === 0) return existing;
  return [...existing, ...uniqueIncoming];
}

export function useEmployees({
  clientId = 'all',
  status = 'active',
  pageSize = PAGE_SIZE,
  search = '',
  fields = 'full',
  sortBy = 'code',
  enabled = true,
}: UseEmployeesOptions = {}): UseEmployeesReturn {
  const { userDoc } = useAuth();
  const userId = userDoc?.uid || 'anon';

  // Debounce search by 250ms to avoid firing queries on every rapid keystroke
  const [debouncedSearch, setDebouncedSearch] = useState(search);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const cacheKey = `emp_${userId}_${clientId}_${status}_${pageSize}_${debouncedSearch}_${fields}_${sortBy}`;
  const latestCacheKeyRef = useRef(cacheKey);
  latestCacheKeyRef.current = cacheKey;
  const getCachedEntry = () => {
    if (userId === 'anon') return undefined;
    const entry =
      employeesCache.get(`${cacheKey}_off_0_lim_${pageSize}`) ||
      employeesCache.get(cacheKey);
    if (!entry) return undefined;
    if (Date.now() - entry.timestamp >= EMP_CACHE_TTL_MS) return undefined;
    return entry;
  };

  const [employees, setEmployees] = useState<Employee[]>(() => {
    const cached = getCachedEntry();
    return cached ? cached.data : [];
  });
  const [loading, setLoading] = useState(() => {
    const cached = getCachedEntry();
    return !cached;
  });
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(() => {
    const cached = getCachedEntry();
    return cached ? cached.total > cached.data.length : false;
  });
  const [totalCount, setTotalCount] = useState<number | undefined>(() => {
    const cached = getCachedEntry();
    return cached ? cached.total : undefined;
  });
  const [refreshKey, setRefreshKey] = useState(0);
  const offsetRef = useRef(employees.length);
  const employeesRef = useRef<Employee[]>(employees);
  employeesRef.current = employees;
  const preserveScrollYRef = useRef<number | null>(null);
  const preserveLimitRef = useRef<number | null>(null);
  const prevCacheKeyRef = useRef(cacheKey);
  const prevUserIdRef = useRef(userId);

  useEffect(() => {
    if (prevUserIdRef.current !== userId) {
      prevUserIdRef.current = userId;
      employeesCache.clear();
      inFlightRequests.clear();
      offsetRef.current = 0;
    }
  }, [userId]);

  const load = useCallback(
    async (isLoadMore = false, bypassCache = false, signal?: AbortSignal) => {
      const currentOffset = isLoadMore ? offsetRef.current : 0;
      const effectiveLimit =
        !isLoadMore && preserveLimitRef.current
          ? preserveLimitRef.current
          : pageSize;
      const key = `${cacheKey}_off_${currentOffset}_lim_${effectiveLimit}`;

      const reqKey = cacheKey;
      if (!isLoadMore && !bypassCache) {
        const cached = employeesCache.get(key);
        if (cached && Date.now() - cached.timestamp < EMP_CACHE_TTL_MS) {
          if (!signal?.aborted && latestCacheKeyRef.current === reqKey) {
            setEmployees(cached.data);
            offsetRef.current = cached.data.length;
            setTotalCount(cached.total);
            setHasMore(cached.total > cached.data.length);
            setLoading(false);
          }
          return;
        }
      }

      const isInPlaceRefresh =
        !isLoadMore &&
        employeesRef.current.length > 0 &&
        (bypassCache || !employeesCache.has(key));
      if (!isLoadMore && !isInPlaceRefresh && latestCacheKeyRef.current === reqKey) {
        setEmployees([]);
        setTotalCount(undefined);
      }
      if (!isInPlaceRefresh) {
        setLoading(true);
      }
      setError(null);

      let fetchPromise = bypassCache ? undefined : inFlightRequests.get(key);
      if (!fetchPromise) {
        fetchPromise = (async () => {
          const params = new URLSearchParams();
          if (clientId !== 'all') params.set('clientId', clientId);
          if (status !== 'all') params.set('status', status);
          if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
          if (fields === 'summary') params.set('fields', 'summary');
          if (sortBy === 'recent') params.set('sortBy', 'recent');
          params.set('limit', String(effectiveLimit));
          params.set('offset', String(currentOffset));

          const res = await fetch(`/api/v1/employees?${params.toString()}`);
          const json = await res.json().catch(() => null);
          if (!res.ok || !json?.ok || !Array.isArray(json.employees)) {
            throw new Error(json?.error || `Unable to load employees (${res.status})`);
          }

          return {
            data: json.employees.map(mapRowToEmployee),
            total: json.total || 0,
          };
        })();

        inFlightRequests.set(key, fetchPromise);
      }

      try {
        const { data: results, total } = await fetchPromise;
        if (signal?.aborted || latestCacheKeyRef.current !== reqKey) return;
        if (!isLoadMore) {
          const entry = { data: results, total, timestamp: Date.now() };
          employeesCache.set(key, entry);
          employeesCache.set(cacheKey, entry);
        }

        if (isLoadMore) {
          setEmployees((prev) => mergeUniqueEmployeesById(prev, results));
        } else {
          setEmployees(results);
        }
        offsetRef.current = currentOffset + results.length;
        setTotalCount(total);
        setHasMore(currentOffset + results.length < total);
        preserveLimitRef.current = null;

        if (preserveScrollYRef.current !== null && typeof window !== 'undefined') {
          const targetY = preserveScrollYRef.current;
          preserveScrollYRef.current = null;
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              window.scrollTo({ top: targetY, behavior: 'auto' });
            });
          });
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError' && !signal?.aborted && latestCacheKeyRef.current === reqKey) {
          setError(err instanceof Error ? err.message : 'Failed to load employees');
        }
      } finally {
        if (inFlightRequests.get(key) === fetchPromise) {
          inFlightRequests.delete(key);
        }
        if (!signal?.aborted && latestCacheKeyRef.current === reqKey) {
          setLoading(false);
        }
      }
    },
    [clientId, status, pageSize, debouncedSearch, fields, sortBy, cacheKey]
  );

  useEffect(() => {
    if (!enabled) return;
    const filterChanged = prevCacheKeyRef.current !== cacheKey;
    prevCacheKeyRef.current = cacheKey;
    if (filterChanged) {
      preserveLimitRef.current = null;
      preserveScrollYRef.current = null;
      employeesRef.current = [];
      setEmployees([]);
      setTotalCount(undefined);
    }

    const controller = new AbortController();
    offsetRef.current = 0;
    load(false, refreshKey > 0 && !filterChanged, controller.signal);
    const onInvalidate = () => {
      if (typeof window !== 'undefined' && preserveScrollYRef.current === null) {
        preserveScrollYRef.current = window.scrollY;
      }
      preserveLimitRef.current = Math.max(pageSize, employeesRef.current.length);
      employeesCache.clear();
      inFlightRequests.clear();
      offsetRef.current = 0;
      setRefreshKey((k) => k + 1);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('erp:employees-invalidate', onInvalidate);
    }
    return () => {
      controller.abort();
      if (typeof window !== 'undefined') {
        window.removeEventListener('erp:employees-invalidate', onInvalidate);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, status, clientId, pageSize, debouncedSearch, sortBy, refreshKey, enabled]);

  const loadMore = useCallback(() => {
    if (!loading && hasMore) load(true);
  }, [loading, hasMore, load]);

  const refresh = useCallback(() => {
    if (typeof window !== 'undefined') {
      preserveScrollYRef.current = window.scrollY;
    }
    preserveLimitRef.current = Math.max(pageSize, employeesRef.current.length);
    employeesCache.clear();
    inFlightRequests.clear();
    offsetRef.current = 0;
    setRefreshKey((k) => k + 1);
  }, [pageSize]);

  return { employees, loading, error, hasMore, totalCount, loadMore, refresh };
}
