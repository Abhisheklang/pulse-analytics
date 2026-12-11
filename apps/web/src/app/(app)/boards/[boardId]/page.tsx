"use client";
import { use } from "react";
import { BoardViewPage } from "@/components/BoardScreens";
export default function Page({ params }: { params: Promise<{ boardId: string }> }) {
  const { boardId } = use(params);
  return <BoardViewPage boardId={boardId} />;
}
