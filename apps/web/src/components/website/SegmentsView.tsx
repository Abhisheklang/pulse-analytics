"use client";
import AudiencePage from "@/components/AudiencePage";

export function SegmentsView({ websiteId }: { websiteId: string }) {
  return <AudiencePage websiteId={websiteId} type="segment" />;
}

