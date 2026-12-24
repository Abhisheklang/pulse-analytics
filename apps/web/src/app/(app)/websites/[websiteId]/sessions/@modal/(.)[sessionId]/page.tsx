"use client";
import { translate as pulseT } from "../../../../../../../i18n";
import { use } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@pulse/ui";
import SessionProfile from "@/components/SessionProfile";

// Opening a visitor from the list shows the profile over the list.
// Loading the same address directly shows the full page instead.
export default function SessionModalPage({ params }: {
  params: Promise<{ websiteId: string; sessionId: string }>;
}) {
  const { websiteId, sessionId } = use(params);
  const router = useRouter();
  return (
    <Dialog title={pulseT("Visitor profile")} width={860} onClose={() => router.back()}
      description={pulseT("Everything recorded for this visitor on this website.")}>
      <SessionProfile websiteId={websiteId} sessionId={sessionId} />
    </Dialog>
  );
}
