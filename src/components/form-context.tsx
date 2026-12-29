"use client";

import { createContext, useContext } from "react";

export const FormContext = createContext<{
  pending: boolean;
  clean: boolean;
  fieldErrors: Record<string, string>;
}>({ pending: false, clean: false, fieldErrors: {} });

export function FieldError({ name }: { name?: string }) {
  const message = useContext(FormContext).fieldErrors[name ?? ""];
  return message ? (
    <p data-field-error className="mt-1 text-xs text-red-700">
      {message}
    </p>
  ) : null;
}
