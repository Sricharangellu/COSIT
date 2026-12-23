import Link from "next/link";
import { Logo } from "@/components/logo";
import { buttonClass } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";

const links = [
  { href: "#features", label: "Features" },
  { href: "#how", label: "How it works" },
  { href: "#pricing", label: "Pricing" },
];

function initials(name: string, email: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]].map((w) => w[0]).join("") : (words[0] ?? email)[0];
  return (letters ?? "?").toUpperCase();
}

export async function LandingHeader() {
  // Display only: decides which links to show. /app pages verify the user with requireUser().
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto grid max-w-6xl grid-cols-[1fr_auto] items-center px-6 py-4 md:grid-cols-[1fr_auto_1fr]">
        <Link href="/" className="justify-self-start">
          <Logo />
        </Link>
        <nav aria-label="Main" className="hidden gap-8 md:flex">
          {links.map((l) => (
            <a key={l.href} href={l.href} className="text-sm font-medium text-slate-600 hover:text-slate-900">
              {l.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-4 justify-self-end">
          {claims ? (
            <AccountMenu email={claims.email ?? ""} name={String(claims.user_metadata?.full_name ?? "")} />
          ) : (
            <>
              <Link href="/login" className="text-sm font-medium text-slate-700 hover:text-slate-900">
                Log in
              </Link>
              <Link href="/signup" className={buttonClass.primary}>
                Get started
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function AccountMenu({ email, name }: { email: string; name: string }) {
  return (
    <details className="relative">
      <summary
        aria-label="Account menu"
        className="grid h-9 w-9 cursor-pointer list-none place-items-center rounded-full bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 [&::-webkit-details-marker]:hidden"
      >
        {initials(name, email)}
      </summary>
      <div className="absolute right-0 mt-2 w-56 rounded-lg bg-white p-1 shadow-lg ring-1 ring-slate-200">
        <p className="truncate px-3 py-2 text-xs text-slate-500" title={email}>
          {email}
        </p>
        <Link href="/app" className="block rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-100">
          Dashboard
        </Link>
        <form action="/auth/signout" method="post">
          <button className="w-full cursor-pointer rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100">
            Log out
          </button>
        </form>
      </div>
    </details>
  );
}
