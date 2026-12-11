"use client";
import { use } from "react";
import { UtmView } from "@/components/website/UtmView";
export default function UtmPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <UtmView websiteId={websiteId} />;
}
