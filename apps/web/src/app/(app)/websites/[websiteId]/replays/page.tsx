"use client";
import { use } from "react";
import { ReplaysView } from "@/components/website/ReplaysView";
export default function ReplaysPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <ReplaysView websiteId={websiteId} />;
}
