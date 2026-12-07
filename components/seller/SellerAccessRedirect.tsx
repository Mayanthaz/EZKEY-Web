"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSellerAccess } from "@/lib/use-seller-access";

/** Sends users who already have seller access to their dashboard instead of the application. */
export function SellerAccessRedirect() {
  const router = useRouter();
  const isSeller = useSellerAccess();

  useEffect(() => {
    if (isSeller) router.replace("/dashboard/seller");
  }, [isSeller, router]);

  return null;
}
