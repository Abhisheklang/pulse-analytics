"use client";
import { use } from "react";
import { TrackedDetail } from "@/components/Tracked";
export default function Page({ params }: { params: Promise<{ linkId: string }> }) {
  const { linkId } = use(params);
  return <TrackedDetail kind="link" id={linkId} />;
}
