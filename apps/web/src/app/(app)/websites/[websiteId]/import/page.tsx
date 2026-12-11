"use client";
import { use } from "react";
import { ImportView } from "@/components/website/OpsViews";
export default function ImportPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <ImportView websiteId={websiteId} />;
}
