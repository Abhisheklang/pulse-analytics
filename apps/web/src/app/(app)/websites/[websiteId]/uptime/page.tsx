"use client";
import { use } from "react";
import { UptimeView } from "@/components/website/PulseOps";
export default function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <UptimeView websiteId={websiteId} />;
}
