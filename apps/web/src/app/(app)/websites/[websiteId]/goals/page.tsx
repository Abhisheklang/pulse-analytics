"use client";
import { use } from "react";
import { GoalsView } from "@/components/website/GoalsView";
import { ScrollGoalsPanel } from "@/components/ScrollGoalsPanel";
export default function GoalsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return (<><GoalsView websiteId={websiteId} /><ScrollGoalsPanel websiteId={websiteId} /></>);
}
