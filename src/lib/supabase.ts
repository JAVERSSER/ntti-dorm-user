import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

let client: SupabaseClient | null = null;

const RETRY_DELAYS_MS = [300, 1000];

/**
 * fetch that retries reads (GET/HEAD) when the request fails before any
 * response arrives ("TypeError: fetch failed": network blip, DNS, sleep/wake).
 * HTTP errors are returned as-is, and writes are never retried, so a
 * payment row cannot be stored twice.
 */
const retryingFetch: typeof fetch = async (input, init) => {
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const retries = method === "GET" || method === "HEAD" ? RETRY_DELAYS_MS : [];
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetch(input, init);
    } catch (error) {
      if (attempt >= retries.length || init?.signal?.aborted) throw error;
      console.warn(`[supabase] ${method} failed (${(error as Error).message}), retrying`);
      await new Promise((resolve) => setTimeout(resolve, retries[attempt]));
    }
  }
};

/**
 * Server-only Supabase client (service-role key). The key never reaches the
 * browser: this module imports "server-only". Only used to read the form's
 * dropdown options and to store a resident's payment submission.
 */
export function db(): SupabaseClient {
  if (!client) {
    client = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { "x-application-name": "dormpay-user" }, fetch: retryingFetch },
    });
  }
  return client;
}
