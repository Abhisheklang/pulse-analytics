"use client";
import { use } from "react";
import { BadgeWebhooksView } from "@/components/website/PulseOps";
export default function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <BadgeWebhooksView websiteId={websiteId} />;
}
