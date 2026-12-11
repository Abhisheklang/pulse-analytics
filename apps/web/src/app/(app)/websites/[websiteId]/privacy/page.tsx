"use client";
import { use } from "react";
import { PrivacyView } from "@/components/website/OpsViews";
export default function PrivacyPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <PrivacyView websiteId={websiteId} />;
}
