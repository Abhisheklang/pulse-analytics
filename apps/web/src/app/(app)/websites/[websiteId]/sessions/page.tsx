"use client";
import { use } from "react";
import { SessionsView } from "@/components/website/SessionsView";
export default function SessionsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <SessionsView websiteId={websiteId} />;
}
