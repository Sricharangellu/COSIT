"use client";

import { createContext, useContext, useSyncExternalStore } from "react";

export const FieldErrors = createContext<Record<string, string> | undefined>(undefined);

/** Shows the server's validation message under the control it belongs to. */
export function FieldError({ htmlFor }: { htmlFor: string }) {
  const errors = useContext(FieldErrors);
  const name = useSyncExternalStore(
    () => () => {},
    () => document.getElementById(htmlFor)?.getAttribute("name") ?? "",
    () => "",
  );
  const message = name ? errors?.[name] : undefined;
  return message ? (
    <p role="alert" className="mt-1 text-sm text-red-700">
      {message}
    </p>
  ) : null;
}
