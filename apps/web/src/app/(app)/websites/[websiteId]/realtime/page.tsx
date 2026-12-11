"use client";
import { use } from "react";
import { RealtimeView } from "@/components/website/RealtimeView";
export default function RealtimePage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <RealtimeView websiteId={websiteId} />;
}
