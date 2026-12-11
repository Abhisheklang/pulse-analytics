"use client";
import { use } from "react";
import { MonthlyCohortsView } from "@/components/website/Batch3Views";
export default function MonthlyCohortsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <MonthlyCohortsView websiteId={websiteId} />;
}
