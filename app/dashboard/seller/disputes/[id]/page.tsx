"use client";

import { useParams } from "next/navigation";
import { DisputeView } from "@/components/disputes/DisputeView";

export default function SellerDisputePage() {
  const { id } = useParams<{ id: string }>();
  return <DisputeView id={id} backHref="/dashboard/seller/disputes" />;
}
