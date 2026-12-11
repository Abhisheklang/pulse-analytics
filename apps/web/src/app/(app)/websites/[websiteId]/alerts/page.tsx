"use client";
import { use } from "react";
import { AlertsView } from "@/components/website/PulseTools";
export default function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <AlertsView websiteId={websiteId} />;
}
