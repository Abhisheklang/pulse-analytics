"use client";
import { use } from "react";
import SharePage from "@/components/SharePage";
export default function Page({ params }: {
  params: Promise<{ slug: string; path?: string[] }>;
}) {
  const { slug, path } = use(params);
  return <SharePage slug={slug} path={path || []} />;
}
