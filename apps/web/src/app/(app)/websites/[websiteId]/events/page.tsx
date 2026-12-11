"use client";
import { use } from "react";
import { EventsView } from "@/components/website/EventsView";
export default function EventsPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return <EventsView websiteId={websiteId} />;
}
