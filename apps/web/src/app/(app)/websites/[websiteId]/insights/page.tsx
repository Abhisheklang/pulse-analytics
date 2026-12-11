"use client";
import { use } from "react";
import { InsightsView } from "@/components/website/PulseTools";
export default function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <InsightsView websiteId={websiteId} />;
}
