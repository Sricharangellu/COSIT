"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { TZ_COOKIE } from "@/lib/timezone";

/** Tells the server which zone to read and show dates in. */
export function TimeZoneCookie({ current }: { current: string }) {
  const router = useRouter();
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone || zone === current) return;
    document.cookie = `${TZ_COOKIE}=${zone}; path=/; max-age=31536000; samesite=lax`;
    // Refresh only if the cookie stuck, so blocked cookies can't cause a loop.
    if (document.cookie.includes(`${TZ_COOKIE}=${zone}`)) router.refresh();
  }, [current, router]);
  return null;
}
