"use client";
import { use } from "react";
import { VitalsView } from "@/components/website/PulseOps";
export default function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <VitalsView websiteId={websiteId} />;
}
