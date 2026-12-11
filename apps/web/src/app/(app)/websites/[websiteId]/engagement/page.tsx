"use client";
import { use } from "react";
import { EngagementView } from "@/components/website/Batch3Views";
export default function EngagementPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <EngagementView websiteId={websiteId} />;
}
