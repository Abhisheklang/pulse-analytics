"use client";
import { use } from "react";
import { ErrorsView } from "@/components/website/ErrorsView";
export default function ErrorsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <ErrorsView websiteId={websiteId} />;
}
