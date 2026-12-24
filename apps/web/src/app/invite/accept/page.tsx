"use client";
import { translate as pulseT } from "../../../i18n";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AcceptInvite } from "@/components/TeamInvites";

function AcceptFromQuery() {
  const params = useSearchParams();
  return <AcceptInvite token={params.get("token") || ""} />;
}

export default function Page() {
  return (
    <Suspense fallback={<div className="card empty" style={{ margin: 24 }}> {pulseT("Loading invitation")} </div>}>
      <AcceptFromQuery />
    </Suspense>
  );
}
