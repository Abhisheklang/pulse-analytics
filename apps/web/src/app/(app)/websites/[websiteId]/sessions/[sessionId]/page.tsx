"use client";
import { translate as pulseT } from "../../../../../../i18n";
import Link from "next/link";
import { use } from "react";
import { ArrowLeft } from "lucide-react";
import SessionProfile from "@/components/SessionProfile";

export default function SessionPage({ params }: {
  params: Promise<{ websiteId: string; sessionId: string }>;
}) {
  const { websiteId, sessionId } = use(params);
  return (
    <>
      <div className="page-header">
        <div>
          <h1> {pulseT("Visitor profile")} </h1>
          <p> {pulseT("Everything recorded for this visitor on this website.")} </p>
        </div>
        <Link prefetch={false} className="btn outline" href={`/websites/${websiteId}/sessions`}>
          <ArrowLeft size={16} />  {pulseT("All sessions")}
</Link>
      </div>
      <SessionProfile websiteId={websiteId} sessionId={sessionId} />
    </>
  );
}
