"use client";
import { use } from "react";
import { BreakdownView } from "@/components/website/BreakdownView";
export default function BreakdownPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <BreakdownView websiteId={websiteId} />;
}
