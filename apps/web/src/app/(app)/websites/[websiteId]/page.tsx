"use client";
import { use } from "react";
import { OverviewView } from "@/components/website/OverviewView";
export default function OverviewPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <OverviewView websiteId={websiteId} />;
}
