"use client";
import { use } from "react";
import { ErrorDetailView } from "@/components/website/ErrorsView";
export default function ErrorDetailPage({ params }: {
  params: Promise<{ websiteId: string; issueId: string }>;
}) {
  const { websiteId, issueId } = use(params);
  return <ErrorDetailView websiteId={websiteId} issueId={issueId} />;
}
