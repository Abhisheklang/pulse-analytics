"use client";
import AudiencePage from "@/components/AudiencePage";

export function CohortsView({ websiteId }: { websiteId: string }) {
  return <AudiencePage websiteId={websiteId} type="cohort" />;
}

