"use client";
import { use } from "react";
import { BoardEditorPage } from "@/components/BoardScreens";
export default function Page({ params }: { params: Promise<{ boardId: string }> }) {
  const { boardId } = use(params);
  return <BoardEditorPage boardId={boardId} mode="design" />;
}
