"use client";
import { use } from "react";
import { QualityView } from "@/components/website/PulseOps";
export default function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <QualityView websiteId={websiteId} />;
}
