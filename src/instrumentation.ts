import type { Instrumentation } from "next";
import { codeOf } from "@/lib/log";
import { finishLater, recordError } from "@/lib/record-error";

/**
 * Next.js calls this for errors on the server that nothing else handled. It records the kind of page and its pattern (/app/jobs/[id]),
 * never the real address, and the number that the error page shows. It must not wait: Next.js sends some error pages only afterwards.
 */
export const onRequestError: Instrumentation.onRequestError = (error, _request, context) => {
  const digest = typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : "";
  const reference = /^[0-9]{1,10}(@E[0-9]{1,5})?$/.test(digest) ? digest : "";
  const route = context.routePath.replace(/\/(page|route)$/, "").replace(/\/\([^/]+\)/g, "") || "/";
  const place = `${context.routeType} ${route}`;
  // Next.js has logged the error itself. This line makes it possible to find it by its number.
  console.error(JSON.stringify({ level: "error", place, code: codeOf(error), reference }));
  finishLater(recordError(place, codeOf(error), reference));
};
