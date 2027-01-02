"use client";

import { createContext, useContext, useEffect, useState, type RefObject } from "react";
import type { FormState } from "@/lib/validation";

type Errors = Record<string, string>;

export const FormContext = createContext<{
  /** Makes the ids of the messages unique on the page. */
  id: string;
  pending: boolean;
  clean: boolean;
  /** The answer to the last submit, until the next answer. */
  outcome?: FormState;
  /** The last submit was saved, and nothing was edited since. */
  saved?: boolean;
  fieldErrors: Errors;
  /** Questions of the last submit, for the parts of a form that ask them. Gone once the person edits or submits again. */
  conflict?: FormState["conflict"];
  confirm?: FormState["confirm"];
  similar?: FormState["similar"];
}>({ id: "", pending: false, clean: false, fieldErrors: {} });

const messageId = (form: string, field: string) => `${form}-${field}-error`;

export function FieldError({ name = "" }: { name?: string }) {
  const { id, fieldErrors } = useContext(FormContext);
  const message = fieldErrors[name];
  return message ? (
    <p data-field-error id={messageId(id, name)} role="alert" className="mt-1 text-xs text-red-700">
      {message}
    </p>
  ) : null;
}

/**
 * Takes people to the first field with an error, and tells screen readers which message belongs to which field.
 * Returns true when no field of the form shows a message, so that the form must show it itself.
 */
export function useFieldErrors(form: RefObject<HTMLFormElement | null>, id: string, errors: Errors | undefined) {
  const [noField, setNoField] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only the page knows which messages its fields show
    setNoField(Boolean(errors) && !form.current?.querySelector("[data-field-error]"));
    if (!errors) return;
    const fields = Array.from(form.current?.elements ?? []).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el.getAttribute("type") !== "hidden" && Object.hasOwn(errors, el.getAttribute("name") ?? ""),
    );
    for (const field of fields) {
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", messageId(id, field.getAttribute("name")!));
    }
    fields[0]?.focus();
    return () => {
      for (const field of fields) for (const name of ["aria-invalid", "aria-describedby"]) field.removeAttribute(name);
    };
  }, [form, id, errors]);
  return noField;
}

/** What a form holds that people would miss: "password" for sign-in forms, "text" when something is typed in, otherwise nothing. */
export function contentOf(form: HTMLFormElement | null): "password" | "text" | null {
  const fields = Array.from(form?.elements ?? []);
  if (fields.some((el) => el instanceof HTMLInputElement && el.type === "password")) return "password";
  const typed = (el: Element) =>
    el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !["hidden", "checkbox", "radio", "file", "submit", "button"].includes(el.type));
  return fields.some((el) => typed(el) && (el as HTMLInputElement).value.trim()) ? "text" : null;
}

/** Fields the browser cannot read, such as a date without its time. It would send them as empty, and what was typed would be lost. */
export function unreadable(form: HTMLFormElement): Errors | null {
  const errors: Errors = {};
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement) || !el.validity.badInput) continue;
    errors[el.name] =
      el.type === "datetime-local" ? "Add a time too, or clear the date" : el.type === "date" ? "Complete the date, or clear it" : "Correct this, or clear it";
  }
  return Object.keys(errors).length ? errors : null;
}
