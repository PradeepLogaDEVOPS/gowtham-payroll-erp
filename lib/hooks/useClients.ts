'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import type { ClientCompany } from '@/lib/types/domain';
import { invalidateDashboardStatsCache } from '@/lib/dashboard/cache';
import { sortClientsByCode } from '@/lib/utils/clientSorting';

const PAGE_SIZE = 25;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes in-memory cache (invalidated immediately on mutations)

const clientsCache = new Map<string, { data: ClientCompany[]; timestamp: number }>();
const inFlightRequests = new Map<string, Promise<ClientCompany[]>>();

/**
 * Returns fresh cached clients if available (for cross-module metadata reuse without duplicate /api/v1/clients calls).
 */
export function getCachedClientsSnapshot(status: 'active' | 'inactive' | 'all' = 'all'): ClientCompany[] | null {
  const cached = clientsCache.get(`clients_${status}`);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }
  if (status !== 'all') {
    const allCached = clientsCache.get('clients_all');
    if (allCached && Date.now() - allCached.timestamp < CACHE_TTL_MS) {
      return allCached.data.filter((c) => c.status === status);
    }
  }
  return null;
}

export function invalidateClientsCache() {
  clientsCache.clear();
  inFlightRequests.clear();
  invalidateDashboardStatsCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('erp:dashboard-invalidate'));
    window.dispatchEvent(new CustomEvent('erp:clients-invalidate'));
  }
}

interface UseClientsOptions {
  status?: 'active' | 'inactive' | 'all';
  pageSize?: number;
}

interface UseClientsReturn {
  clients: ClientCompany[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
  refresh: () => void;
}

export function useClients({
  status = 'all',
  pageSize = PAGE_SIZE,
}: UseClientsOptions = {}): UseClientsReturn {
  const [clients, setClients] = useState<ClientCompany[]>(() => {
    const cached = clientsCache.get(`clients_${status}`);
    if (cached) return cached.data;
    if (status !== 'all') {
      const allCached = clientsCache.get('clients_all');
      if (allCached) return allCached.data.filter((c) => c.status === status);
    }
    return [];
  });
  const [loading, setLoading] = useState(() => {
    const cached = clientsCache.get(`clients_${status}`);
    if (cached) return false;
    if (status !== 'all') {
      const allCached = clientsCache.get('clients_all');
      if (allCached) return false;
    }
    return true;
  });
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const clientsRef = useRef<ClientCompany[]>(clients);
  clientsRef.current = clients;
  const mountedRef = useRef(true);

  const load = useCallback(async (bypassCache = false, signal?: AbortSignal) => {
    const cacheKey = `clients_${status}`;

    if (!bypassCache) {
      const cached = clientsCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        if (!signal?.aborted && mountedRef.current) {
          setClients(cached.data);
          setLoading(false);
        }
        return;
      }

      // Check if we already have the full list cached under 'clients_all'
      const allCached = clientsCache.get('clients_all');
      if (allCached && Date.now() - allCached.timestamp < CACHE_TTL_MS && status !== 'all') {
        const filtered = allCached.data.filter((c) => c.status === status);
        clientsCache.set(cacheKey, { data: filtered, timestamp: allCached.timestamp });
        if (!signal?.aborted && mountedRef.current) {
          setClients(filtered);
          setLoading(false);
        }
        return;
      }
    }

    // Only show skeleton loading when we have no data to display yet (stale-while-revalidate on return visits)
    if (clientsRef.current.length === 0) {
      setLoading(true);
    }
    setError(null);

    // Reuse in-flight fetch promise if another component requested it simultaneously.
    // Do not bind a single caller's AbortSignal to the shared fetch so Strict Mode
    // unmount/remount or sibling unmounts never abort an active subscriber's request.
    let fetchPromise = inFlightRequests.get(cacheKey);
    if (!fetchPromise || bypassCache) {
      fetchPromise = (async () => {
        const params = new URLSearchParams();
        if (status !== 'all') params.set('status', status);
        const res = await fetch(`/api/v1/clients?${params.toString()}`);
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok || !Array.isArray(json.clients)) {
          throw new Error(json?.error || `Unable to load clients (${res.status})`);
        }

        const mapped = json.clients.map((c: any) => ({
          id: c.id,
          name: c.name,
          code: c.code,
          companyCode: c.code,
          employeeIdPrefix: c.employee_id_prefix || c.employeeIdPrefix || '',
          status: c.status,
          defaultPfApplicable:
            c.default_pf_applicable !== undefined
              ? c.default_pf_applicable
              : c.defaultPfApplicable ?? null,
          defaultEsiApplicable:
            c.default_esi_applicable !== undefined
              ? c.default_esi_applicable
              : c.defaultEsiApplicable ?? null,
          contactPerson: c.contact_person || c.contactPerson,
          email: c.email,
          phone: c.phone,
          pan: c.pan,
          gstin: c.gstin,
          address: c.address,
          activeEmployeeCount: c.activeEmployeeCount || c.active_employee_count || 0,
          totalEmployeeCount: c.totalEmployeeCount || c.total_employee_count || 0,
          createdAt: c.created_at,
          updatedAt: c.updated_at,
        } as unknown as ClientCompany));
        return sortClientsByCode(mapped);
      })();

      inFlightRequests.set(cacheKey, fetchPromise);
    }

    try {
      const results = await fetchPromise;
      clientsCache.set(cacheKey, { data: results, timestamp: Date.now() });
      if (!signal?.aborted && mountedRef.current) {
        setClients(results);
        setHasMore(false);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError' && !signal?.aborted && mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to load clients');
      }
    } finally {
      if (inFlightRequests.get(cacheKey) === fetchPromise) {
        inFlightRequests.delete(cacheKey);
      }
      if (!signal?.aborted && mountedRef.current) {
        setLoading(false);
      }
    }
  }, [status]);

  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();
    load(false, controller.signal);
    const onInvalidate = () => {
      clientsCache.clear();
      load(true);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('erp:clients-invalidate', onInvalidate);
    }
    return () => {
      mountedRef.current = false;
      controller.abort();
      if (typeof window !== 'undefined') {
        window.removeEventListener('erp:clients-invalidate', onInvalidate);
      }
    };
  }, [status, pageSize, load]);

  const loadMore = useCallback(() => {
    // Single page loads all clients when count < 100
  }, []);

  const refresh = useCallback(() => {
    clientsCache.clear();
    inFlightRequests.clear();
    load(true);
  }, [load]);

  return { clients, loading, error, hasMore, loadMore, refresh };
}
