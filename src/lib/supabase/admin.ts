import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabasePublicEnv, getSupabaseServiceRoleKey } from './env';

let adminClient: SupabaseClient | null = null;

/**
 * Server-only Supabase client using the service_role key.
 * Bypasses RLS and MUST ONLY be used after explicit server-side session/role verification.
 */
export function createSupabaseAdminClient(): SupabaseClient {
  if (typeof window !== 'undefined') {
    throw new Error('SECURITY VIOLATION: Admin Supabase client cannot run in the browser.');
  }
  if (adminClient) return adminClient;

  const { url } = getSupabasePublicEnv();
  const serviceKey = getSupabaseServiceRoleKey();

  adminClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return adminClient;
}
