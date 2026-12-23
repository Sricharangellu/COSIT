"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** Brief "Created." confirmation after a create form redirects to the new record. */
export function CreatedNotice() {
  const router = useRouter();
  const pathname = usePathname();
  const created = useSearchParams().get("created") === "1";
  const [show, setShow] = useState(created);
  const [seen, setSeen] = useState(created);
  if (created !== seen) {
    setSeen(created);
    if (created) setShow(true);
  }
  useEffect(() => {
    if (created) router.replace(pathname, { scroll: false });
  }, [created, pathname, router]);
  useEffect(() => {
    if (!show) return;
    const timer = setTimeout(() => setShow(false), 4000);
    return () => clearTimeout(timer);
  }, [show]);
  return show ? (
    <p role="status" className="fixed right-4 bottom-4 z-50 rounded-md bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">
      Created.
    </p>
  ) : null;
}
