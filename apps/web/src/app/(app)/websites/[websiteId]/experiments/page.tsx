"use client";
import { use } from "react";
import { ExperimentsView } from "@/components/website/PulseTools";
export default function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <ExperimentsView websiteId={websiteId} />;
}
