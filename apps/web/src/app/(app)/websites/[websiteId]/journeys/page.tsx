"use client";
import { use } from "react";
import { JourneysView } from "@/components/website/JourneysView";
export default function JourneysPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <JourneysView websiteId={websiteId} />;
}
