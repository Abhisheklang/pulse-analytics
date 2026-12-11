"use client";
import { use } from "react";
import { ReportsDigestView } from "@/components/website/PulseTools";
export default function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <ReportsDigestView websiteId={websiteId} />;
}
