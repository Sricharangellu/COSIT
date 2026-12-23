import Link from "next/link";
import { Input, buttonClass } from "@/components/ui";

export function SearchBox({
  id,
  label,
  placeholder,
  q,
  clearHref,
  hidden,
}: {
  id: string;
  label: string;
  placeholder: string;
  q: string;
  clearHref: string;
  hidden?: Record<string, string>;
}) {
  return (
    <form className="flex w-full items-center gap-2 sm:w-96">
      {Object.entries(hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label htmlFor={id} className="sr-only">{label}</label>
      <Input key={q} id={id} name="q" type="search" defaultValue={q} placeholder={placeholder} />
      <button type="submit" className={buttonClass.secondary}>Search</button>
      {q ? <Link href={clearHref} className={buttonClass.ghost}>Clear</Link> : null}
    </form>
  );
}
