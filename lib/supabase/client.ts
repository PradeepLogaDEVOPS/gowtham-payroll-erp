import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.placeholder';

class DummyWebSocket {
  onopen: any = null;
  onclose: any = null;
  onerror: any = null;
  onmessage: any = null;
  close() {}
  send() {}
}

export function getSupabaseBrowserClient(): SupabaseClient {
  if (client) return client;

  const transport =
    typeof window !== 'undefined' && 'WebSocket' in window
      ? undefined
      : (DummyWebSocket as any);

  client = createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    realtime: {
      transport,
    },
  });
  return client;
}

export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const inst = getSupabaseBrowserClient();
    const val = (inst as any)[prop];
    return typeof val === 'function' ? val.bind(inst) : val;
  },
});

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(
    url &&
    anonKey &&
    !url.includes('placeholder') &&
    !anonKey.includes('placeholder') &&
    !url.includes('127.0.0.1:54321') &&
    !url.includes('localhost:54321')
  );
}
