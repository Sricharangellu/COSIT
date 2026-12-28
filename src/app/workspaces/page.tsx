import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LAST_WORKSPACE_COOKIE, listWorkspaces } from "@/lib/workspace";

/** Opens the workspace used last, or the first one, or the set-up page. */
export default async function OpenWorkspace() {
  const workspaces = await listWorkspaces();
  const last = (await cookies()).get(LAST_WORKSPACE_COOKIE)?.value;
  const target = workspaces.find((w) => w.id === last) ?? workspaces[0];
  redirect(target ? `/w/${target.id}` : "/onboarding");
}
