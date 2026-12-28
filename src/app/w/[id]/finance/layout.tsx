import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { requireWorkspace } from "@/lib/workspace";
import { Tabs } from "./tabs";

export default async function FinanceLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { workspace, can } = await requireWorkspace((await params).id);
  if (workspace.type !== "organization" || !can("finance.read")) notFound();
  return (
    <>
      <Tabs base={`/w/${workspace.id}/finance`} />
      {children}
    </>
  );
}
