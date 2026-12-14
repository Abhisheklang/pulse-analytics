"use client";
import { use } from "react";
import { GoogleAdsPanel } from "@/components/website/GoogleAdsPanel";
export default function AdsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <GoogleAdsPanel websiteId={websiteId} />;
}
