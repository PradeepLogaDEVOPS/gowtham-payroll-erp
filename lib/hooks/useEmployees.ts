'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase/client';
import type { Employee, RecordStatus } from '@/lib/types/domain';

const PAGE_SIZE = 25;
const EMP_CACHE_TTL_MS = 20000; // 20s cache

const employeesCache = new Map<string, { data: Employee[]; total: number; timestamp: number }>();
const inFlightRequests = new Map<string, Promise<{ data: Employee[]; total: number }>>();

export function invalidateEmployeesCache() {
  employeesCache.clear();
}

interface UseEmployeesOptions {
  clientId?: string | 'all';
  status?: RecordStatus | 'all';
  pageSize?: number;
  search?: string;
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

export function useEmployees({
  clientId = 'all',
  status = 'active',
  pageSize = PAGE_SIZE,
  search = '',
}: UseEmployeesOptions = {}): UseEmployeesReturn {
  // Debounce search by 250ms to avoid firing queries on every rapid keystroke
  const [debouncedSearch, setDebouncedSearch] = useState(search);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const cacheKey = `emp_${clientId}_${status}_${pageSize}_${debouncedSearch}`;
  const getCachedEntry = () => {
    return employeesCache.get(`${cacheKey}_off_0`) || employeesCache.get(cacheKey);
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
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState<number | undefined>(() => {
    const cached = getCachedEntry();
    return cached ? cached.total : undefined;
  });
  const [refreshKey, setRefreshKey] = useState(0);
  const offsetRef = useRef(0);

  const load = useCallback(
    async (isLoadMore = false, bypassCache = false) => {
      const currentOffset = isLoadMore ? offsetRef.current : 0;
      const key = `${cacheKey}_off_${currentOffset}`;

      if (!isLoadMore && !bypassCache) {
        const cached = employeesCache.get(key);
        if (cached && Date.now() - cached.timestamp < EMP_CACHE_TTL_MS) {
          setEmployees(cached.data);
          setTotalCount(cached.total);
          setHasMore(cached.total > cached.data.length);
          setLoading(false);
          return;
        }
      }

      setLoading(true);
      setError(null);

      let fetchPromise = inFlightRequests.get(key);
      if (!fetchPromise || bypassCache) {
        fetchPromise = (async () => {
          // 1. Fast path: High-speed server-side REST API with SQL indexes (<4ms)
          try {
            const params = new URLSearchParams();
            if (clientId !== 'all') params.set('clientId', clientId);
            if (status !== 'all') params.set('status', status);
            if (debouncedSearch && debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
            params.set('limit', String(pageSize));
            params.set('offset', String(currentOffset));

            const res = await fetch(`/api/v1/employees?${params.toString()}`);
            if (res.ok) {
              const json = await res.json();
              if (json.ok && Array.isArray(json.employees)) {
                // If SQLite returned 0 records and no filters, check if browser has localStore data to auto-sync
                if (json.employees.length === 0 && currentOffset === 0 && clientId === 'all' && !debouncedSearch) {
                  try {
                    const { localStore } = await import('@/lib/local/store');
                    const localDocs = localStore.getCollection('employees');
                    const localList = Object.values(localDocs || {}).filter(Boolean);
                    if (localList.length > 0) {
                      // Fire-and-forget sync of local data to SQLite
                      fetch('/api/v1/employees/bulk', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ employees: localList }),
                      }).catch(() => {});

                      return {
                        data: localList.map(mapRowToEmployee),
                        total: localList.length,
                      };
                    }
                  } catch {
                    // localStore unavailable
                  }
                }

                return {
                  data: json.employees.map(mapRowToEmployee),
                  total: json.total || 0,
                };
              }
            } else {
              const errJson = await res.json().catch(() => null);
              if (errJson?.error) {
                console.warn('API error from /api/v1/employees:', errJson.error);
              }
            }
          } catch (fetchErr) {
            console.warn('Error querying /api/v1/employees:', fetchErr);
          }

          // 2. Direct Supabase query fallback (only if configured)
          if (isSupabaseConfigured()) {
            const supabase = getSupabaseBrowserClient();
            let query = supabase
              .from('employees')
              .select('*', { count: 'exact' })
              .order('name')
              .range(currentOffset, currentOffset + pageSize - 1);

            if (status !== 'all') {
              query = query.eq('status', status);
            }
            if (clientId !== 'all') {
              query = query.eq('current_client_id', clientId);
            }
            if (debouncedSearch && debouncedSearch.trim()) {
              query = query.ilike('name', `%${debouncedSearch.trim()}%`);
            }

            const { data, count, error: supError } = await query;
            if (supError) throw supError;

            return {
              data: (data || []).map(mapRowToEmployee),
              total: count || 0,
            };
          }

          // 3. Fallback to localStore
          try {
            const { localStore } = await import('@/lib/local/store');
            const localDocs = localStore.getCollection('employees');
            const localList = Object.values(localDocs || {}).filter(Boolean);
            if (localList.length > 0) {
              return {
                data: localList.map(mapRowToEmployee),
                total: localList.length,
              };
            }
          } catch {}

          return { data: [], total: 0 };
        })();

        inFlightRequests.set(key, fetchPromise);
      }

      try {
        const { data: results, total } = await fetchPromise;
        if (!isLoadMore) {
          const entry = { data: results, total, timestamp: Date.now() };
          employeesCache.set(key, entry);
          employeesCache.set(cacheKey, entry);
        }

        if (isLoadMore) {
          setEmployees((prev) => [...prev, ...results]);
        } else {
          setEmployees(results);
        }
        offsetRef.current = currentOffset + results.length;
        setTotalCount(total);
        setHasMore(currentOffset + results.length < total);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load employees');
      } finally {
        inFlightRequests.delete(key);
        setLoading(false);
      }
    },
    [clientId, status, pageSize, debouncedSearch, cacheKey]
  );

  useEffect(() => {
    offsetRef.current = 0;
    load(false, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, clientId, pageSize, debouncedSearch, refreshKey]);

  const loadMore = useCallback(() => {
    if (!loading && hasMore) load(true);
  }, [loading, hasMore, load]);

  const refresh = useCallback(() => {
    employeesCache.clear();
    inFlightRequests.clear();
    offsetRef.current = 0;
    setRefreshKey((k) => k + 1);
  }, []);

  return { employees, loading, error, hasMore, totalCount, loadMore, refresh };
}
