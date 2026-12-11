"use client";
import { use } from "react";
import { ExportsView } from "@/components/website/OpsViews";
export default function ExportsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <ExportsView websiteId={websiteId} />;
}
