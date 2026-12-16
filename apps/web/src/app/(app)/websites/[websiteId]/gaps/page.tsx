"use client";
import { use } from "react";
import { GapViews } from "@/components/website/GapViews";
export default function GapsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <GapViews websiteId={websiteId} />;
}
