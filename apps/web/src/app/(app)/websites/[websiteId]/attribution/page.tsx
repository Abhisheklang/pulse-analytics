"use client";
import { use } from "react";
import { AttributionView } from "@/components/website/AttributionView";
export default function AttributionPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <AttributionView websiteId={websiteId} />;
}
