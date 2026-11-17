'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase/client';
import type { ClientCompany } from '@/lib/types/domain';

const PAGE_SIZE = 25;
const CACHE_TTL_MS = 30000; // 30 seconds in-memory cache for ultra-fast tab switches

const clientsCache = new Map<string, { data: ClientCompany[]; timestamp: number }>();
const inFlightRequests = new Map<string, Promise<ClientCompany[]>>();

export function invalidateClientsCache() {
  clientsCache.clear();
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
  const refreshCountRef = useRef(0);

  const load = useCallback(async (bypassCache = false) => {
    const cacheKey = `clients_${status}`;

    if (!bypassCache) {
      const cached = clientsCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        setClients(cached.data);
        setLoading(false);
        return;
      }

      // Check if we already have the full list cached under 'clients_all'
      const allCached = clientsCache.get('clients_all');
      if (allCached && Date.now() - allCached.timestamp < CACHE_TTL_MS && status !== 'all') {
        const filtered = allCached.data.filter((c) => c.status === status);
        clientsCache.set(cacheKey, { data: filtered, timestamp: allCached.timestamp });
        setClients(filtered);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    setError(null);

    // Reuse in-flight fetch promise if another component requested it simultaneously
    let fetchPromise = inFlightRequests.get(cacheKey);
    if (!fetchPromise || bypassCache) {
      fetchPromise = (async () => {
        // 1. Fast path: SQLite / PostgreSQL backend REST API with indexed queries (<3ms)
        try {
          const params = new URLSearchParams();
          if (status !== 'all') params.set('status', status);
          const res = await fetch(`/api/v1/clients?${params.toString()}`);
          if (res.ok) {
            const json = await res.json();
            if (json.ok && Array.isArray(json.clients)) {
              return json.clients.map((c: any) => ({
                id: c.id,
                name: c.name,
                code: c.code,
                companyCode: c.code,
                status: c.status,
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
            }
          }
        } catch {
          // Fall back to Supabase client query below
        }

        // 2. Direct Supabase fallback (only if configured)
        if (isSupabaseConfigured()) {
          const supabase = getSupabaseBrowserClient();
          let query = supabase.from('client_companies').select('*').order('name');
          if (status !== 'all') {
            query = query.eq('status', status);
          }
          const { data, error: supError } = await query;
          if (supError) throw supError;

          return (data || []).map((c: any) => ({
            id: c.id,
            name: c.name,
            code: c.code,
            companyCode: c.code,
            status: c.status,
            contactPerson: c.contact_person,
            email: c.email,
            phone: c.phone,
            pan: c.pan,
            gstin: c.gstin,
            address: c.address,
            activeEmployeeCount: 0,
            totalEmployeeCount: 0,
            createdAt: c.created_at,
            updatedAt: c.updated_at,
          } as unknown as ClientCompany));
        }

        return [];
      })();

      inFlightRequests.set(cacheKey, fetchPromise);
    }

    try {
      const results = await fetchPromise;
      clientsCache.set(cacheKey, { data: results, timestamp: Date.now() });
      setClients(results);
      setHasMore(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load clients');
    } finally {
      inFlightRequests.delete(cacheKey);
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, pageSize, refreshCountRef.current]);

  const loadMore = useCallback(() => {
    // Single page loads all clients when count < 100
  }, []);

  const refresh = useCallback(() => {
    clientsCache.clear();
    refreshCountRef.current += 1;
    load(true);
  }, [load]);

  return { clients, loading, error, hasMore, loadMore, refresh };
}
