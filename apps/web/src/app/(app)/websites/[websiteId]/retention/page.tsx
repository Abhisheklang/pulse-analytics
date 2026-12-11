"use client";
import { use } from "react";
import { RetentionView } from "@/components/website/RetentionView";
export default function RetentionPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <RetentionView websiteId={websiteId} />;
}
