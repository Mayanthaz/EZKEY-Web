import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/auth/login");
  }

  // Sellers (and admins) land on the seller dashboard; everyone else on the buyer one.
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  redirect(
    profile?.role === "seller" || profile?.role === "admin"
      ? "/dashboard/seller"
      : "/dashboard/buyer"
  );
}
