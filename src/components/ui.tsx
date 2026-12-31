import Link from "next/link";
import { isValidElement, type ComponentProps, type ReactNode } from "react";
import { FieldError } from "@/components/form-context";

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export const buttonClass = {
  primary:
    "inline-flex items-center justify-center gap-2 rounded-md bg-indigo-600 px-3.5 py-2 max-sm:min-h-11 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60",
  secondary:
    "inline-flex items-center justify-center gap-2 rounded-md bg-white px-3.5 py-2 max-sm:min-h-11 text-sm font-medium text-slate-900 shadow-sm ring-1 ring-slate-300 ring-inset hover:bg-slate-50 disabled:opacity-60",
  danger:
    "inline-flex items-center justify-center gap-2 rounded-md bg-white px-3 py-1.5 max-sm:min-h-11 text-sm font-medium text-red-700 ring-1 ring-red-200 ring-inset hover:bg-red-50 disabled:opacity-60",
  ghost: "inline-flex items-center gap-1 rounded-md px-2 py-1 max-sm:min-h-11 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-60",
};

const inputBase =
  "block w-full min-w-0 rounded-md border-0 bg-white px-3 py-2 max-sm:min-h-11 text-sm text-slate-900 shadow-sm ring-1 ring-slate-500 ring-inset placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-600 focus:ring-inset";

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={cn(inputBase, props.className)} />;
}
export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea rows={3} {...props} className={cn(inputBase, props.className)} />;
}
export function Select(props: ComponentProps<"select">) {
  return <select {...props} className={cn(inputBase, "pr-8", props.className)} />;
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  const control = isValidElement<{ name?: string; required?: boolean }>(children) ? children.props : undefined;
  return (
    <div className={cn("min-w-0 [&:has([data-field-error])_:is(input,select,textarea)]:ring-red-500", className)}>
      <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-slate-700">
        {label}
        {control?.required ? (
          // Drawn with CSS so the field's name stays "Email", not "Email *".
          <span aria-hidden className="text-red-700 after:content-['_*']" />
        ) : null}
      </label>
      {children}
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
      <FieldError name={control?.name} />
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5", className)}>
      {children}
    </section>
  );
}

export function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="min-w-0 break-words text-base font-semibold text-slate-900">{children}</h2>
      {action}
    </div>
  );
}

const badgeTones = {
  slate: "bg-slate-100 text-slate-700",
  indigo: "bg-indigo-50 text-indigo-700",
  green: "bg-green-50 text-green-700",
  amber: "bg-amber-50 text-amber-800",
  red: "bg-red-50 text-red-700",
  blue: "bg-sky-50 text-sky-700",
};
export type BadgeTone = keyof typeof badgeTones;

export function Badge({ children, tone = "slate" }: { children: ReactNode; tone?: BadgeTone }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", badgeTones[tone])}>
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  action,
  back,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="mb-6">
      {back ? (
        <Link href={back.href} className="mb-2 inline-block text-sm text-slate-500 hover:text-slate-800">
          ← {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-full wrap-anywhere">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          {description ? <div className="mt-1 text-sm text-slate-600">{description}</div> : null}
        </div>
        {action}
      </div>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 p-5 text-center sm:p-8">
      <p className="text-sm font-medium text-slate-900">{title}</p>
      {children ? <div className="mt-1 text-sm text-slate-500">{children}</div> : null}
    </div>
  );
}

/** `plain`: without a frame of its own, for use inside a card. */
export function Details({ summary, children, open, plain }: { summary: string; children: ReactNode; open?: boolean; plain?: boolean }) {
  return (
    <details open={open} className={cn("group", !plain && "rounded-lg bg-white shadow-sm ring-1 ring-slate-200")}>
      <summary className={cn("cursor-pointer list-none text-sm font-medium text-indigo-700 select-none", plain ? "w-fit rounded-md py-2 hover:underline" : "px-5 py-3 hover:bg-slate-50")}>
        <span className="group-open:hidden">+ </span>
        <span className="hidden group-open:inline">− </span>
        {summary}
      </summary>
      <div className={plain ? "pt-3" : "border-t border-slate-100 p-5"}>{children}</div>
    </details>
  );
}

export function formatDate(value: string | null | undefined, withTime = false, timeZone?: string): string {
  if (!value) return "—";
  const d = new Date(value);
  const year = (x: Date) => x.toLocaleString("en-US", { year: "numeric", timeZone });
  return d.toLocaleString("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: year(d) === year(new Date()) ? undefined : "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  });
}
