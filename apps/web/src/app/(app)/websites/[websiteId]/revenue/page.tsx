"use client";
import { use } from "react";
import { RevenueView } from "@/components/website/RevenueView";
export default function RevenuePage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <RevenueView websiteId={websiteId} />;
}
