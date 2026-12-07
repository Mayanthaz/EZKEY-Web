"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { hasEnvVars } from "@/lib/utils";

/**
 * Whether the signed-in user can use the seller dashboard. Mirrors the server rule in
 * app/dashboard/seller/layout.tsx and SellerAuthService: role seller/admin, or an
 * admin-verified seller application. `null` while loading or when signed out.
 */
export function useSellerAccess(): boolean | null {
  const supabase = useMemo(() => (hasEnvVars ? createClient() : null), []);
  const [isSeller, setIsSeller] = useState<boolean | null>(null);

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;

    const check = async (userId: string | undefined) => {
      if (!userId) {
        if (!cancelled) setIsSeller(null);
        return;
      }
      const [{ data: profile }, { data: verification }] = await Promise.all([
        supabase.from("profiles").select("role").eq("id", userId).maybeSingle(),
        supabase
          .from("seller_verifications")
          .select("application_status")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (cancelled) return;
      setIsSeller(
        profile?.role === "seller" ||
          profile?.role === "admin" ||
          verification?.application_status === "verified"
      );
    };

    supabase.auth.getUser().then(({ data: { user } }) => check(user?.id));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      check(session?.user?.id);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [supabase]);

  return isSeller;
}
