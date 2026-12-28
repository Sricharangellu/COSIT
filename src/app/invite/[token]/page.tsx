import Link from "next/link";
import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Logo } from "@/components/logo";
import { Card, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { safeNext } from "@/lib/next-path";
import { acceptInvitation } from "../../workspace-actions";

export const metadata: Metadata = { title: "Invitation", referrer: "no-referrer" };

type Preview = { workspace_name: string; role_name: string; email: string; usable: boolean };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { supabase, user } = await requireUser();
  const path = safeNext(`/invite/${token}`);
  const { data, error } = path
    ? await supabase.rpc("invitation_preview", { p_token: token }).maybeSingle<Preview>()
    : { data: null, error: null };
  if (error) throw new Error(`Could not load the invitation: ${error.message}`);
  const rightAccount = data?.email === user.email?.toLowerCase();

  return (
    <main className="mx-auto w-full max-w-lg px-4 py-12">
      <Logo />
      <Card className="mt-8">
        {!data?.usable ? (
          <>
            <h1 className="text-xl font-semibold">This invitation is no longer valid</h1>
            <p className="mt-2 mb-4 text-sm text-slate-600">
              It was used, cancelled or has expired. Ask the person who invited you for a new link.
            </p>
            <Link href="/workspaces" className={buttonClass.secondary}>
              Go to your workspaces
            </Link>
          </>
        ) : (
          <>
            <h1 className="text-xl font-semibold">Join {data.workspace_name}</h1>
            <p className="mt-2 mb-4 text-sm text-slate-600">
              You are invited as {data.role_name}. The invitation is for {data.email}.
            </p>
            {rightAccount ? (
              <ActionForm action={acceptInvitation}>
                <input type="hidden" name="$token" value={token} />
                <SubmitButton pendingText="Joining…">Join workspace</SubmitButton>
              </ActionForm>
            ) : (
              <form action="/auth/signout" method="post">
                <p className="mb-4 text-sm text-amber-800">You are signed in as {user.email}.</p>
                <input type="hidden" name="next" value={path ?? ""} />
                <button className={buttonClass.primary}>Use another account</button>
              </form>
            )}
          </>
        )}
      </Card>
    </main>
  );
}
