import "server-only";
import { cookies, headers } from "next/headers";
import { TZ_COOKIE, isTimeZone } from "@/lib/timezone";

/** The browser's zone (cookie), else Vercel's IP-based guess, else UTC. */
export async function getTimeZone(): Promise<string> {
  const cookie = (await cookies()).get(TZ_COOKIE)?.value;
  if (isTimeZone(cookie)) return cookie;
  const guess = (await headers()).get("x-vercel-ip-timezone");
  return isTimeZone(guess) ? guess : "UTC";
}
