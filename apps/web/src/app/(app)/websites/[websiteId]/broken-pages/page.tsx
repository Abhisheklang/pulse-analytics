"use client";
import { use } from "react";
import { BrokenPagesView } from "@/components/website/Batch2Views";
export default function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <BrokenPagesView websiteId={websiteId} />;
}
