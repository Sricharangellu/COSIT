import Link from "next/link";
import { Card, CardTitle, PageHeader, buttonClass } from "@/components/ui";
import { requireWorkspace } from "@/lib/workspace";

export default async function WorkspaceHome({ params }: { params: Promise<{ id: string }> }) {
  const { workspace, can } = await requireWorkspace((await params).id);
  const personal = workspace.type === "personal";
  return (
    <>
      <PageHeader title={workspace.name} description={personal ? "Your personal workspace" : "Organization workspace"} />
      <Card>
        <CardTitle>{personal ? "Only you can see this workspace" : "This workspace is shared with your team"}</CardTitle>
        <p className="text-sm text-slate-600">
          {personal
            ? "Nothing here is visible to any organization you belong to."
            : "People see only what their role allows. Your other workspaces stay separate."}
        </p>
        {!personal && can("members.manage") ? (
          <Link href={`/w/${workspace.id}/team`} className={`${buttonClass.primary} mt-4`}>
            Invite people
          </Link>
        ) : null}
      </Card>
    </>
  );
}
