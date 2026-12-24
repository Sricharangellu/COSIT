import { env } from "@/lib/env";

/** The support address as a link, or `fallback` where none is set. */
export function SupportLink({ children, fallback = null }: { children?: string; fallback?: string | null }) {
  const email = env.supportEmail();
  if (!email) return fallback;
  return (
    <a href={`mailto:${email}`} className={children ? undefined : "underline"}>
      {children ?? email}
    </a>
  );
}
