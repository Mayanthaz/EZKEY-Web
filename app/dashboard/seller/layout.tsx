import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { createClient } from "@/lib/supabase/server";


type SellerDashboardGateProps = {
  children: ReactNode;
};

export default async function SellerDashboardGate({
  children,
}: SellerDashboardGateProps) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/auth/login");
  }

  // Same rule as the backend (SellerAuthService): only the role an admin approval sets counts,
  // so a demoted seller loses access even if an old application still says "verified".
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== "seller") {
    redirect("/become-a-seller");
  }

  return <>{children}</>;
}
