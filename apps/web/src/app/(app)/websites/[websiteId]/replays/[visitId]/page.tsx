"use client";
import { use } from "react";
import { ReplayPlayerView } from "@/components/website/ReplaysView";
export default function ReplayPlayerPage({ params }: {
  params: Promise<{ websiteId: string; visitId: string }>;
}) {
  const { websiteId, visitId } = use(params);
  return <ReplayPlayerView websiteId={websiteId} visitId={visitId} />;
}
