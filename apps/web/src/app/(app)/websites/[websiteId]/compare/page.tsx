"use client";
import { use } from "react";
import { CompareView } from "@/components/website/CompareView";
export default function ComparePage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <CompareView websiteId={websiteId} />;
}
