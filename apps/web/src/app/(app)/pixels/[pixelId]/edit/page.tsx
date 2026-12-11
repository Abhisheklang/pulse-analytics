"use client";
import { use } from "react";
import { TrackedEditPage } from "@/components/Tracked";
export default function Page({ params }: { params: Promise<{ pixelId: string }> }) {
  const { pixelId } = use(params);
  return <TrackedEditPage kind="pixel" id={pixelId} />;
}
