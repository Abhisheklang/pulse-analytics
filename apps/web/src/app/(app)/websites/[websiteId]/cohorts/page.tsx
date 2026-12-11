"use client";
import { use } from "react";
import { CohortsView } from "@/components/website/CohortsView";
export default function CohortsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <CohortsView websiteId={websiteId} />;
}
