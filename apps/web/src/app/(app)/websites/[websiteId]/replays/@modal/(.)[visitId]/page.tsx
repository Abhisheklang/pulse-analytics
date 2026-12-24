"use client";
import { translate as pulseT } from "../../../../../../../i18n";
import { use } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@pulse/ui";
import { ReplayPlayerView } from "@/components/website/ReplaysView";

// Opening a replay from the list plays it over the list. Loading the
// same address directly shows the full page instead.
export default function ReplayModalPage({ params }: {
  params: Promise<{ websiteId: string; visitId: string }>;
}) {
  const { websiteId, visitId } = use(params);
  const router = useRouter();
  return (
    <Dialog title={pulseT("Replay")} width={980} onClose={() => router.back()}>
      <ReplayPlayerView websiteId={websiteId} visitId={visitId} />
    </Dialog>
  );
}
