"use client";
import { use } from "react";
import { HeatmapsView } from "@/components/website/HeatmapsView";
export default function HeatmapsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <HeatmapsView websiteId={websiteId} />;
}
