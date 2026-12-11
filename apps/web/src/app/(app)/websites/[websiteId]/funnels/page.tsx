"use client";
import { use } from "react";
import { FunnelsView } from "@/components/website/FunnelsView";
export default function FunnelsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <FunnelsView websiteId={websiteId} />;
}
