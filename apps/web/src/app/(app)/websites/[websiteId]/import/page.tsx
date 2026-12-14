"use client";
import { use } from "react";
import { ImportView } from "@/components/website/OpsViews";
import { GoogleImportPanel } from "@/components/website/GoogleImportPanel";
export default function ImportPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return (
    <>
      <GoogleImportPanel websiteId={websiteId} />
      <ImportView websiteId={websiteId} />
    </>
  );
}
