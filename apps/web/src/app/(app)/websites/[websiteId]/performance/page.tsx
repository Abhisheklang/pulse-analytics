"use client";
import { use } from "react";
import { PerformanceView } from "@/components/website/PerformanceView";
export default function PerformancePage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <PerformanceView websiteId={websiteId} />;
}
