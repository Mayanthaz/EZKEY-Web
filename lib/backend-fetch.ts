import { createClient } from "@/lib/supabase/client";

/**
 * fetch() for routes served by the Spring Boot backend (proxied via next.config.ts rewrites).
 * Sends the signed-in user's Supabase access token as a Bearer header so the backend can
 * authenticate the request without parsing Supabase's SSR cookies.
 */
export async function backendFetch(input: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  try {
    const { data } = await createClient().auth.getSession();
    const token = data.session?.access_token;
    if (token) headers.set("Authorization", `Bearer ${token}`);
  } catch {
    // Not signed in or Supabase not configured: the backend will answer 401.
  }
  return fetch(input, { ...init, headers });
}
