"use client";
import { use } from "react";
import { SearchKeywordsView } from "@/components/website/Batch3Views";
import { SearchConsolePanel } from "@/components/website/SearchConsolePanel";
export default function SearchesPage({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = use(params);
  return (
    <>
      <SearchKeywordsView websiteId={websiteId} />
      <SearchConsolePanel websiteId={websiteId} />
    </>
  );
}
