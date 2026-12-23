import "server-only";
import { cookies } from "next/headers";
import { TZ_COOKIE, safeTimeZone } from "./timezone";

export async function getTimeZone(): Promise<string> {
  return safeTimeZone((await cookies()).get(TZ_COOKIE)?.value);
}
