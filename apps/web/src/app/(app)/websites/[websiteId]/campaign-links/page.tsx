"use client";
import { use } from "react";
import { CampaignLinksView } from "@/components/website/Batch2Views";
export default function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <CampaignLinksView websiteId={websiteId} />;
}
