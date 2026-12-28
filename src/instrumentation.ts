import type { Instrumentation } from "next";
import { codeOf } from "@/lib/log";
import { recordError } from "@/lib/record-error";

/**
 * Next.js calls this for every error on the server that nothing else handled. It records the kind of page and its pattern
 * (/app/jobs/[id]), never the real address, and the number that the error page shows.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  const digest = typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : "";
  const route = context.routePath.replace(/\/(page|route)$/, "") || "/";
  const place = `${context.routeType} ${route}`;
  // Next.js has logged the error itself. This line makes it possible to find it by its number.
  console.error(JSON.stringify({ level: "error", place, code: codeOf(error), reference: digest }));
  await recordError(place, codeOf(error), digest);
};
