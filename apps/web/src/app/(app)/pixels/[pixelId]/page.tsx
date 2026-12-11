"use client";
import { use } from "react";
import { TrackedDetail } from "@/components/Tracked";
export default function Page({ params }: { params: Promise<{ pixelId: string }> }) {
  const { pixelId } = use(params);
  return <TrackedDetail kind="pixel" id={pixelId} />;
}
