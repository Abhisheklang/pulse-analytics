"use client";
import { use } from "react";
import { SegmentsView } from "@/components/website/SegmentsView";
export default function SegmentsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <SegmentsView websiteId={websiteId} />;
}
