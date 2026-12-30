"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { hasEnvVars } from "@/lib/utils";

/**
 * Whether the signed-in user can use the seller dashboard. Mirrors the server rule in
 * app/dashboard/seller/layout.tsx and SellerAuthService: profiles.role is
 * "seller" (set by an admin approval). `null` while loading or when signed out.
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
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", userId)
        .maybeSingle();
      if (cancelled) return;
      setIsSeller(profile?.role === "seller");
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
