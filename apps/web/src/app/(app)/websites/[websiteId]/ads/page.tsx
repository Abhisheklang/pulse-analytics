"use client";
import { use } from "react";
import { ConnectedView } from "@/components/website/ConnectedView";
export default function AdsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <ConnectedView websiteId={websiteId} kind="ads" />;
}
