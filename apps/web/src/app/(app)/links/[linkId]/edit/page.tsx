"use client";
import { use } from "react";
import { TrackedEditPage } from "@/components/Tracked";
export default function Page({ params }: { params: Promise<{ linkId: string }> }) {
  const { linkId } = use(params);
  return <TrackedEditPage kind="link" id={linkId} />;
}
